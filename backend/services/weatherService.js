const USER_AGENT = 'WeatherPulse-PMA-Assessment/2.0 (https://github.com/saivaibhavtamiri1306)';
const GEOCODE_TTL_MS = 15 * 60 * 1000;
const geocodeCache = new Map();

const WMO_CODES = {
  0: { label: 'Clear Sky', icon: '☀️', theme: 'clear' },
  1: { label: 'Mainly Clear', icon: '🌤️', theme: 'clear' },
  2: { label: 'Partly Cloudy', icon: '⛅', theme: 'cloudy' },
  3: { label: 'Overcast', icon: '☁️', theme: 'cloudy' },
  45: { label: 'Fog', icon: '🌫️', theme: 'fog' },
  48: { label: 'Rime Fog', icon: '🌫️', theme: 'fog' },
  51: { label: 'Light Drizzle', icon: '🌦️', theme: 'rain' },
  53: { label: 'Moderate Drizzle', icon: '🌦️', theme: 'rain' },
  55: { label: 'Dense Drizzle', icon: '🌧️', theme: 'rain' },
  61: { label: 'Slight Rain', icon: '🌧️', theme: 'rain' },
  63: { label: 'Moderate Rain', icon: '🌧️', theme: 'rain' },
  65: { label: 'Heavy Rain', icon: '⛈️', theme: 'storm' },
  71: { label: 'Slight Snow', icon: '🌨️', theme: 'snow' },
  73: { label: 'Moderate Snow', icon: '❄️', theme: 'snow' },
  75: { label: 'Heavy Snow', icon: '❄️', theme: 'snow' },
  80: { label: 'Rain Showers', icon: '🌦️', theme: 'rain' },
  81: { label: 'Heavy Showers', icon: '🌧️', theme: 'rain' },
  82: { label: 'Violent Showers', icon: '⛈️', theme: 'storm' },
  95: { label: 'Thunderstorm', icon: '⛈️', theme: 'storm' },
  96: { label: 'Thunderstorm & Hail', icon: '⛈️', theme: 'storm' },
  99: { label: 'Severe Thunderstorm', icon: '⛈️', theme: 'storm' }
};

export function decodeWmo(code) {
  return WMO_CODES[code] || { label: 'Variable Conditions', icon: '🌡️', theme: 'cloudy' };
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Upstream API failed (${res.status}) for ${url}`);
  return res.json();
}

function extractGoogleMapsCoords(input) {
  const patterns = [
    /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /[?&]q=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/
  ];
  for (const re of patterns) {
    const m = input.match(re);
    if (m) return { lat: parseFloat(m[1]), lon: parseFloat(m[2]) };
  }
  return null;
}

export async function resolveLocation(rawInput) {
  const query = String(rawInput || '').trim();
  if (!query || query.length < 2) {
    const err = new Error('Please enter a valid city, zip/postal code, landmark, GPS coordinates, or Google Maps URL.');
    err.status = 400;
    throw err;
  }

  const cacheKey = query.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < GEOCODE_TTL_MS) {
    return cached.value;
  }

  let resolved = null;

  // 1. Google Maps URL or direct GPS coordinates ("17.6868, 83.2185")
  const mapsCoords = extractGoogleMapsCoords(query);
  const gpsMatch = !mapsCoords && query.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (mapsCoords || gpsMatch) {
    const lat = mapsCoords ? mapsCoords.lat : parseFloat(gpsMatch[1]);
    const lon = mapsCoords ? mapsCoords.lon : parseFloat(gpsMatch[2]);
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      const err = new Error('Invalid GPS coordinates. Latitude must be -90..90 and longitude -180..180.');
      err.status = 400;
      throw err;
    }
    try {
      const rev = await fetchJson(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&addressdetails=1`,
        { 'User-Agent': USER_AGENT }
      );
      const addr = rev.address || {};
      const place =
        addr.neighbourhood ||
        addr.suburb ||
        addr.road ||
        addr.city ||
        addr.town ||
        addr.village ||
        addr.county ||
        addr.state ||
        `Coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
      resolved = {
        name: place,
        displayName: rev.display_name || `${place} (${lat.toFixed(5)}, ${lon.toFixed(5)})`,
        country: addr.country || '',
        latitude: lat,
        longitude: lon,
        inputType: mapsCoords ? 'Google Maps Pin' : 'GPS Coordinates'
      };
    } catch {
      resolved = {
        name: `GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
        displayName: `GPS (${lat.toFixed(5)}, ${lon.toFixed(5)})`,
        country: '',
        latitude: lat,
        longitude: lon,
        inputType: 'GPS Coordinates'
      };
    }
  }

  // 2. Primary Geocoder: OpenStreetMap Nominatim
  if (!resolved) {
    try {
      const nom = await fetchJson(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1&addressdetails=1`,
        { 'User-Agent': USER_AGENT }
      );
      if (Array.isArray(nom) && nom.length > 0) {
        const top = nom[0];
        const addr = top.address || {};
        const shortName = top.name || addr.city || addr.town || addr.village || query;
        resolved = {
          name: shortName,
          displayName: top.display_name,
          country: addr.country || '',
          latitude: parseFloat(top.lat),
          longitude: parseFloat(top.lon),
          inputType: /^\d{4,6}$/.test(query) ? 'Postal/Zip Code' : 'Place / Landmark'
        };
      }
    } catch {
      // Fall through to Open-Meteo geocoder
    }
  }

  // 3. Fallback Geocoder: Open-Meteo Geocoding API (fuzzy city/town matching)
  if (!resolved) {
    const om = await fetchJson(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`
    );
    if (om.results && om.results.length > 0) {
      const r = om.results[0];
      resolved = {
        name: r.name,
        displayName: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
        country: r.country || '',
        latitude: r.latitude,
        longitude: r.longitude,
        inputType: 'Fuzzy City Match'
      };
    }
  }

  if (!resolved) {
    const err = new Error(`Location "${query}" could not be found. Try a city name, postal code, landmark, or "lat, lon".`);
    err.status = 404;
    throw err;
  }

  geocodeCache.set(cacheKey, { ts: Date.now(), value: resolved });
  return resolved;
}

export async function getLiveWeather(location) {
  const { latitude, longitude } = location;

  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m` +
    `&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,relative_humidity_2m,is_day` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max,wind_speed_10m_max` +
    `&timezone=auto&forecast_days=6`;

  const aqiUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${latitude}&longitude=${longitude}&current=us_aqi,pm2_5,pm10`;

  const [weatherData, aqiData] = await Promise.all([
    fetchJson(weatherUrl),
    fetchJson(aqiUrl).catch(() => null)
  ]);

  const cur = weatherData.current;
  const curCond = decodeWmo(cur.weather_code);
  const daily = weatherData.daily;

  const forecast = daily.time.slice(0, 5).map((date, idx) => ({
    date,
    tempMax: daily.temperature_2m_max[idx],
    tempMin: daily.temperature_2m_min[idx],
    precipitationSum: daily.precipitation_sum[idx],
    precipitationProb: daily.precipitation_probability_max[idx],
    uvMax: daily.uv_index_max[idx],
    windMax: daily.wind_speed_10m_max[idx],
    sunrise: daily.sunrise[idx],
    sunset: daily.sunset[idx],
    condition: decodeWmo(daily.weather_code[idx])
  }));

  const currentHourPrefix = cur.time.slice(0, 13);
  const startIdx = Math.max(0, weatherData.hourly.time.findIndex((t) => t.startsWith(currentHourPrefix)));
  const hourly = weatherData.hourly.time.slice(startIdx, startIdx + 24).map((time, offset) => {
    const idx = startIdx + offset;
    return {
      time,
      hourLabel: time.slice(11, 16),
      tempC: weatherData.hourly.temperature_2m[idx],
      feelsLikeC: weatherData.hourly.apparent_temperature[idx],
      rainProb: weatherData.hourly.precipitation_probability[idx] ?? 0,
      humidity: weatherData.hourly.relative_humidity_2m[idx],
      windKmh: weatherData.hourly.wind_speed_10m[idx],
      isDay: weatherData.hourly.is_day[idx] === 1,
      condition: decodeWmo(weatherData.hourly.weather_code[idx])
    };
  });

  const aqi = aqiData?.current
    ? { us_aqi: aqiData.current.us_aqi, pm2_5: aqiData.current.pm2_5, pm10: aqiData.current.pm10 }
    : null;

  return {
    location,
    timezone: weatherData.timezone,
    current: {
      tempC: cur.temperature_2m,
      feelsLikeC: cur.apparent_temperature,
      humidity: cur.relative_humidity_2m,
      windSpeedKmh: cur.wind_speed_10m,
      windDirection: cur.wind_direction_10m,
      pressureHpa: cur.pressure_msl,
      cloudCover: cur.cloud_cover,
      precipitationMm: cur.precipitation,
      isDay: cur.is_day === 1,
      condition: curCond,
      observedAt: cur.time
    },
    airQuality: aqi,
    hourly,
    forecast
  };
}

export function validateDateRange(startDate, endDate) {
  const isoRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!isoRegex.test(startDate || '') || !isoRegex.test(endDate || '')) {
    const err = new Error('Dates must use YYYY-MM-DD format.');
    err.status = 400;
    throw err;
  }

  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    const err = new Error('Invalid calendar date provided.');
    err.status = 400;
    throw err;
  }
  if (start > end) {
    const err = new Error('Start date cannot be after end date.');
    err.status = 400;
    throw err;
  }

  const diffDays = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
  if (diffDays > 31) {
    const err = new Error('Date range cannot exceed 31 days per record.');
    err.status = 400;
    throw err;
  }

  const minAllowed = new Date('1940-01-01T00:00:00Z');
  const maxAllowed = new Date();
  maxAllowed.setUTCDate(maxAllowed.getUTCDate() + 14);
  if (start < minAllowed) {
    const err = new Error('Historical data is supported from 1940-01-01 onward.');
    err.status = 400;
    throw err;
  }
  if (end > maxAllowed) {
    const err = new Error('Forecast date range cannot extend more than 14 days into the future.');
    err.status = 400;
    throw err;
  }
  return { start, end, diffDays };
}

export async function getDateRangeWeather(location, startDate, endDate) {
  validateDateRange(startDate, endDate);

  const fiveDaysAgo = new Date();
  fiveDaysAgo.setUTCDate(fiveDaysAgo.getUTCDate() - 5);
  const endObj = new Date(`${endDate}T00:00:00Z`);

  const baseUrl =
    endObj <= fiveDaysAgo
      ? 'https://archive-api.open-meteo.com/v1/archive'
      : 'https://api.open-meteo.com/v1/forecast';

  const url = `${baseUrl}?latitude=${location.latitude}&longitude=${location.longitude}&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,weather_code&start_date=${startDate}&end_date=${endDate}&timezone=auto`;
  const data = await fetchJson(url);

  if (!data.daily || !data.daily.time?.length) {
    const err = new Error('Weather data unavailable for the requested date range.');
    err.status = 502;
    throw err;
  }

  const daily = data.daily.time.map((date, i) => ({
    date,
    tempMin: data.daily.temperature_2m_min[i],
    tempMax: data.daily.temperature_2m_max[i],
    tempMean: data.daily.temperature_2m_mean[i],
    precipitationSum: data.daily.precipitation_sum[i],
    condition: decodeWmo(data.daily.weather_code[i]).label
  }));

  const validMeans = daily.map((d) => d.tempMean).filter((v) => typeof v === 'number');
  const validMins = daily.map((d) => d.tempMin).filter((v) => typeof v === 'number');
  const validMaxs = daily.map((d) => d.tempMax).filter((v) => typeof v === 'number');

  const avgTemp = validMeans.length
    ? Number((validMeans.reduce((a, b) => a + b, 0) / validMeans.length).toFixed(1))
    : null;
  const minTemp = validMins.length ? Number(Math.min(...validMins).toFixed(1)) : null;
  const maxTemp = validMaxs.length ? Number(Math.max(...validMaxs).toFixed(1)) : null;

  return { daily, avgTemp, minTemp, maxTemp };
}

export async function getLocationEnrichment(locationName, lat, lon) {
  const mapEmbedUrl = `https://maps.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}&z=16&output=embed`;
  const mapExternalUrl = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;

  let wiki = null;
  try {
    const cleanTitle = locationName.split(',')[0].trim();
    const wikiData = await fetchJson(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanTitle)}`,
      { 'User-Agent': USER_AGENT }
    );
    if (wikiData && wikiData.extract) {
      wiki = {
        title: wikiData.title,
        extract: wikiData.extract,
        thumbnail: wikiData.thumbnail?.source || null,
        url: wikiData.content_urls?.desktop?.page || null
      };
    }
  } catch {
    wiki = null;
  }

  let videos = [];
  const ytKey = process.env.YOUTUBE_API_KEY;
  const cleanPlace = locationName.split(',')[0].trim();

  if (ytKey) {
    try {
      const ytUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=3&type=video&q=${encodeURIComponent(`${cleanPlace} travel guide weather`)}&key=${ytKey}`;
      const ytData = await fetchJson(ytUrl);
      videos = (ytData.items || []).map((item) => ({
        title: item.snippet.title,
        channel: item.snippet.channelTitle,
        thumbnail: item.snippet.thumbnails?.medium?.url || '',
        url: `https://www.youtube.com/watch?v=${item.id.videoId}`,
        embedUrl: `https://www.youtube.com/embed/${item.id.videoId}`
      }));
    } catch {
      videos = [];
    }
  }

  if (videos.length === 0) {
    videos = [
      {
        title: `${cleanPlace} — 4K Walking Tour & Local Atmosphere`,
        channel: 'YouTube Live Search',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${cleanPlace} walking tour 4k`)}`,
        isSearchFallback: true
      },
      {
        title: `Best Time to Visit ${cleanPlace} — Travel & Climate Guide`,
        channel: 'YouTube Live Search',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${cleanPlace} travel guide weather`)}`,
        isSearchFallback: true
      },
      {
        title: `Top Things to Do in ${cleanPlace}`,
        channel: 'YouTube Live Search',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`top things to do in ${cleanPlace}`)}`,
        isSearchFallback: true
      }
    ];
  }

  return {
    maps: { embedUrl: mapEmbedUrl, externalUrl: mapExternalUrl, latitude: lat, longitude: lon },
    wikipedia: wiki,
    youtube: videos
  };
}
