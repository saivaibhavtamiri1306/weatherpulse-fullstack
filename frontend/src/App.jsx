import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search, MapPin, Gauge, Sun, Moon, Compass, Info, Plus, Trash2, Edit3,
  Download, Youtube, Map as MapIcon, BookOpen, AlertCircle, X, Check,
  Radio, RefreshCw, Navigation, Volume2, VolumeX, Share2, Sparkles,
  CheckSquare, Square, Bot, ArrowRightLeft, ChevronDown, ChevronUp,
  Layers, LocateFixed, ShieldCheck, Database, Clock
} from 'lucide-react';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid
} from 'recharts';
import Weather3DStudio from './components/Weather3DStudio.jsx';

const STORAGE_KEY = 'weatherpulse_records_v2';
const GEOCODE_CACHE = new Map();
const GEOCODE_TTL_MS = 15 * 60 * 1000;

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

const ROUTE_STOPS = [
  { name: 'Visakhapatnam', lat: 17.6868, lon: 83.2185 },
  { name: 'Bengaluru', lat: 12.9716, lon: 77.5946 },
  { name: 'Mumbai', lat: 19.076, lon: 72.8777 },
  { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
  { name: 'London', lat: 51.5072, lon: -0.1276 },
  { name: 'Reykjavik', lat: 64.1466, lon: -21.9426 }
];

const COMPARE_PRESETS = ['London', 'Tokyo', 'New York', 'Dubai', 'Reykjavik', 'Singapore'];

const decodeWmo = (code) => WMO_CODES[code] || { label: 'Variable Conditions', icon: '🌡️', theme: 'cloudy' };
const todayIso = () => new Date().toISOString().slice(0, 10);
const addDaysIso = (days) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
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

async function resolveLocationClient(rawInput) {
  const query = String(rawInput || '').trim();
  if (!query || query.length < 2) {
    throw new Error('Please enter a valid city, zip/postal code, landmark, GPS coordinates, or Google Maps URL.');
  }

  const key = query.toLowerCase();
  const cached = GEOCODE_CACHE.get(key);
  if (cached && Date.now() - cached.ts < GEOCODE_TTL_MS) return cached.value;

  let resolved = null;
  const mapsCoords = extractGoogleMapsCoords(query);
  const gpsMatch = !mapsCoords && query.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);

  if (mapsCoords || gpsMatch) {
    const lat = mapsCoords ? mapsCoords.lat : parseFloat(gpsMatch[1]);
    const lon = mapsCoords ? mapsCoords.lon : parseFloat(gpsMatch[2]);
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      throw new Error('Invalid GPS coordinates. Latitude must be -90..90 and longitude -180..180.');
    }
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&addressdetails=1`);
      if (r.ok) {
        const rev = await r.json();
        const a = rev.address || {};
        const name = a.neighbourhood || a.suburb || a.road || a.city || a.town || a.village || a.state || `GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
        resolved = {
          name,
          displayName: rev.display_name || `${name} (${lat.toFixed(5)}, ${lon.toFixed(5)})`,
          country: a.country || '',
          latitude: lat,
          longitude: lon,
          inputType: mapsCoords ? 'Google Maps Pin' : 'GPS Coordinates'
        };
      }
    } catch {
      // Fallback to BigDataCloud CORS-safe reverse geocode
      try {
        const b = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
        if (b.ok) {
          const bj = await b.json();
          const name = bj.locality || bj.city || bj.principalSubdivision || `GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
          resolved = {
            name,
            displayName: [bj.locality, bj.city, bj.principalSubdivision, bj.countryName].filter(Boolean).join(', '),
            country: bj.countryName || '',
            latitude: lat,
            longitude: lon,
            inputType: 'GPS Coordinates'
          };
        }
      } catch {
        // ignore
      }
    }
    if (!resolved) {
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

  if (!resolved) {
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1&addressdetails=1`);
      if (r.ok) {
        const nom = await r.json();
        if (Array.isArray(nom) && nom.length > 0) {
          const top = nom[0];
          const a = top.address || {};
          resolved = {
            name: top.name || a.city || a.town || a.village || query,
            displayName: top.display_name,
            country: a.country || '',
            latitude: parseFloat(top.lat),
            longitude: parseFloat(top.lon),
            inputType: /^\d{4,6}$/.test(query) ? 'Postal/Zip Code' : 'Place / Landmark'
          };
        }
      }
    } catch {
      // fallback
    }
  }

  if (!resolved) {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`);
    const om = await r.json();
    if (om.results?.length) {
      const top = om.results[0];
      resolved = {
        name: top.name,
        displayName: [top.name, top.admin1, top.country].filter(Boolean).join(', '),
        country: top.country || '',
        latitude: top.latitude,
        longitude: top.longitude,
        inputType: 'Fuzzy City Match'
      };
    }
  }

  if (!resolved) {
    throw new Error(`Location "${query}" could not be found. Try a city, postal code, landmark, or "lat, lon".`);
  }

  GEOCODE_CACHE.set(key, { ts: Date.now(), value: resolved });
  return resolved;
}

async function fetchWeatherBundleClient(location) {
  const { latitude, longitude } = location;
  const wUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m` +
    `&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,relative_humidity_2m,is_day` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max,wind_speed_10m_max` +
    `&timezone=auto&forecast_days=6`;
  const aqiUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${latitude}&longitude=${longitude}&current=us_aqi,pm2_5,pm10`;
  const wikiTitle = location.name.split(',')[0].trim();
  const wikiUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTitle)}`;

  const [wRes, aqiRes, wikiRes] = await Promise.all([
    fetch(wUrl),
    fetch(aqiUrl).catch(() => null),
    fetch(wikiUrl).catch(() => null)
  ]);

  if (!wRes.ok) throw new Error('Failed to fetch live Open-Meteo telemetry.');
  const weatherData = await wRes.json();
  const aqiData = aqiRes && aqiRes.ok ? await aqiRes.json() : null;
  const wikiData = wikiRes && wikiRes.ok ? await wikiRes.json() : null;

  const cur = weatherData.current;
  const daily = weatherData.daily;

  const forecast = daily.time.slice(0, 5).map((date, idx) => ({
    date,
    tempMax: daily.temperature_2m_max[idx],
    tempMin: daily.temperature_2m_min[idx],
    precipitationSum: daily.precipitation_sum[idx],
    precipitationProb: daily.precipitation_probability_max[idx] ?? 0,
    uvMax: daily.uv_index_max[idx] ?? 0,
    windMax: daily.wind_speed_10m_max[idx] ?? 0,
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

  const cleanPlace = wikiTitle;
  return {
    location,
    timezone: weatherData.timezone || 'UTC',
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
      condition: decodeWmo(cur.weather_code),
      observedAt: cur.time
    },
    airQuality: aqiData?.current
      ? { us_aqi: aqiData.current.us_aqi, pm2_5: aqiData.current.pm2_5, pm10: aqiData.current.pm10 }
      : null,
    hourly,
    forecast,
    enrichment: {
      maps: {
        embedUrl: `https://maps.google.com/maps?q=${latitude.toFixed(6)},${longitude.toFixed(6)}&z=16&output=embed`,
        externalUrl: `https://www.google.com/maps/search/?api=1&query=${latitude.toFixed(6)},${longitude.toFixed(6)}`,
        latitude,
        longitude
      },
      wikipedia: wikiData?.extract
        ? {
            title: wikiData.title,
            extract: wikiData.extract,
            thumbnail: wikiData.thumbnail?.source || null,
            url: wikiData.content_urls?.desktop?.page || null
          }
        : null,
      youtube: [
        {
          title: `${cleanPlace} — 4K Walking Tour & Local Atmosphere`,
          channel: 'YouTube Live Search',
          url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${cleanPlace} walking tour 4k`)}`
        },
        {
          title: `Best Time to Visit ${cleanPlace} — Travel & Climate Guide`,
          channel: 'YouTube Live Search',
          url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${cleanPlace} travel guide weather`)}`
        },
        {
          title: `Top Things to Do in ${cleanPlace}`,
          channel: 'YouTube Live Search',
          url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`top things to do in ${cleanPlace}`)}`
        }
      ]
    }
  };
}

async function fetchDateRangeClient(location, startDate, endDate) {
  const isoRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!isoRegex.test(startDate) || !isoRegex.test(endDate)) throw new Error('Dates must use YYYY-MM-DD format.');
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  if (s > e) throw new Error('Start date cannot be after end date.');
  const diffDays = Math.round((e - s) / 86400000) + 1;
  if (diffDays > 31) throw new Error('Date range cannot exceed 31 days.');
  const maxDate = new Date();
  maxDate.setUTCDate(maxDate.getUTCDate() + 14);
  if (e > maxDate) throw new Error('Forecast date range cannot extend beyond 14 days from today.');

  const fiveDaysAgo = new Date();
  fiveDaysAgo.setUTCDate(fiveDaysAgo.getUTCDate() - 5);
  const baseUrl =
    e <= fiveDaysAgo
      ? 'https://archive-api.open-meteo.com/v1/archive'
      : 'https://api.open-meteo.com/v1/forecast';
  const r = await fetch(
    `${baseUrl}?latitude=${location.latitude}&longitude=${location.longitude}&daily=temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,weather_code&start_date=${startDate}&end_date=${endDate}&timezone=auto`
  );
  if (!r.ok) throw new Error('Failed to retrieve date-range weather telemetry.');
  const data = await r.json();
  const daily = data.daily.time.map((date, i) => ({
    date,
    tempMin: data.daily.temperature_2m_min[i],
    tempMax: data.daily.temperature_2m_max[i],
    tempMean: data.daily.temperature_2m_mean[i],
    precipitationSum: data.daily.precipitation_sum[i],
    condition: decodeWmo(data.daily.weather_code[i]).label
  }));
  const means = daily.map((d) => d.tempMean).filter((n) => typeof n === 'number');
  const mins = daily.map((d) => d.tempMin).filter((n) => typeof n === 'number');
  const maxs = daily.map((d) => d.tempMax).filter((n) => typeof n === 'number');
  return {
    daily,
    avgTemp: means.length ? Number((means.reduce((a, b) => a + b, 0) / means.length).toFixed(1)) : null,
    minTemp: mins.length ? Number(Math.min(...mins).toFixed(1)) : null,
    maxTemp: maxs.length ? Number(Math.max(...maxs).toFixed(1)) : null
  };
}

function AnimatedSkyOverlay({ theme, isDay }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
      {isDay && theme === 'clear' && (
        <div className="animate-solar absolute -top-16 -right-16 w-64 h-64 rounded-full bg-amber-300/30 blur-3xl" />
      )}
      {!isDay && (
        <>
          {[...Array(18)].map((_, i) => (
            <span
              key={i}
              className="animate-twinkle absolute w-1 h-1 rounded-full bg-sky-100"
              style={{
                top: `${(i * 19) % 75}%`,
                left: `${(i * 29 + 7) % 94}%`,
                animationDelay: `${(i % 5) * 0.6}s`
              }}
            />
          ))}
        </>
      )}
      {(theme === 'cloudy' || theme === 'fog') && (
        <div className="animate-cloud absolute top-6 left-10 w-72 h-24 rounded-full bg-white/15 blur-2xl" />
      )}
      {(theme === 'rain' || theme === 'storm') && (
        <>
          {[...Array(22)].map((_, i) => (
            <span
              key={i}
              className="animate-rain absolute w-[1.5px] h-10 bg-sky-200/60"
              style={{
                left: `${(i * 4.7) % 100}%`,
                animationDuration: `${0.7 + (i % 4) * 0.2}s`,
                animationDelay: `${(i % 6) * 0.18}s`
              }}
            />
          ))}
          {theme === 'storm' && <div className="animate-lightning absolute inset-0 bg-sky-100" />}
        </>
      )}
      {theme === 'snow' && (
        <>
          {[...Array(18)].map((_, i) => (
            <span
              key={i}
              className="animate-snow absolute w-2 h-2 rounded-full bg-white/80 blur-[0.5px]"
              style={{
                left: `${(i * 5.8) % 100}%`,
                animationDuration: `${3.2 + (i % 4) * 1.1}s`,
                animationDelay: `${(i % 5) * 0.5}s`
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}

function SunPathArc({ sunrise, sunset, timezone, scrubHourOffset = 0, isDay = true }) {
  const parseMin = (iso) => {
    if (!iso || iso.length < 16) return 0;
    return parseInt(iso.slice(11, 13), 10) * 60 + parseInt(iso.slice(14, 16), 10);
  };
  const srMin = parseMin(sunrise) || 360;
  const ssMin = parseMin(sunset) || 1080;

  let cityMin = 720;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone || 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date());
    const hh = Number(parts.find((p) => p.type === 'hour')?.value || 12);
    const mm = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    cityMin = (hh * 60 + mm + scrubHourOffset * 60) % 1440;
  } catch {
    cityMin = (720 + scrubHourOffset * 60) % 1440;
  }

  const progress = Math.max(0, Math.min(1, (cityMin - srMin) / Math.max(60, ssMin - srMin)));
  const angle = Math.PI * (1 - progress);
  const cx = 110 + Math.cos(angle) * 84;
  const cy = 92 - Math.sin(angle) * 68;

  return (
    <div className="bg-slate-950/30 rounded-xl p-3 border border-white/15">
      <div className="flex justify-between text-[11px] text-sky-100/90 mb-1">
        <span>Solar Trajectory ({timezone})</span>
        <span>{Math.round(progress * 100)}% daylight</span>
      </div>
      <svg viewBox="0 0 220 108" className="w-full h-24">
        <path d="M 26 92 A 84 68 0 0 1 194 92" fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="2.5" strokeDasharray="4 4" />
        <line x1="16" y1="92" x2="204" y2="92" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
        <circle cx={cx} cy={cy} r="7.5" fill={isDay ? '#fbbf24' : '#e2e8f0'} stroke="#ffffff" strokeWidth="2" />
        <text x="16" y="105" fill="#e0f2fe" fontSize="9">{sunrise ? sunrise.slice(11, 16) : '06:00'}</text>
        <text x="174" y="105" fill="#e0f2fe" fontSize="9">{sunset ? sunset.slice(11, 16) : '18:00'}</text>
      </svg>
    </div>
  );
}

function RadialScoreRing({ score, label, color = '#38bdf8', darkMode }) {
  const radius = 26;
  const circ = 2 * Math.PI * radius;
  const offset = circ * (1 - score / 100);
  return (
    <div className={`p-3 rounded-xl border flex items-center gap-3 ${darkMode ? 'bg-slate-800/70 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
      <svg width="64" height="64" className="shrink-0">
        <circle cx="32" cy="32" r={radius} fill="none" stroke={darkMode ? '#334155' : '#e2e8f0'} strokeWidth="6" />
        <circle
          cx="32" cy="32" r={radius} fill="none" stroke={color} strokeWidth="6"
          strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
          transform="rotate(-90 32 32)"
          className="transition-all duration-700"
        />
        <text x="32" y="36" textAnchor="middle" fontSize="13" fontWeight="700" fill={darkMode ? '#f8fafc' : '#0f172a'}>
          {score}
        </text>
      </svg>
      <div>
        <div className="font-semibold text-sm">{label}</div>
        <div className={`text-xs ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
          {score >= 80 ? 'Optimal window' : score >= 55 ? 'Favorable' : 'Use caution'}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [darkMode, setDarkMode] = useState(true);
  const [unit, setUnit] = useState('C');
  const [query, setQuery] = useState('Visakhapatnam');
  const [weather, setWeather] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Real-time location + auto-sync state
  const [liveTracking, setLiveTracking] = useState(false);
  const [trackingSource, setTrackingSource] = useState('Detecting...');
  const [userCoords, setUserCoords] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [gpsDiagnostic, setGpsDiagnostic] = useState('');
  const [autoSync, setAutoSync] = useState(true);
  const [syncCountdown, setSyncCountdown] = useState(60);
  const [liveClock, setLiveClock] = useState('');
  const [simulatingRoute, setSimulatingRoute] = useState(false);
  const [routeIndex, setRouteIndex] = useState(0);

  // Interactive studio state
  const [scrubIndex, setScrubIndex] = useState(0);
  const [chartMetric, setChartMetric] = useState('temp');
  const [intelTab, setIntelTab] = useState('readiness');
  const [checkedPack, setCheckedPack] = useState({});
  const [audioOn, setAudioOn] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0.25);
  const [copiedToast, setCopiedToast] = useState('');

  // Map controls
  const [mapLayer, setMapLayer] = useState('m'); // m=Street, k=Satellite, p=Terrain, osm=OSM Exact Pin
  const [mapZoom, setMapZoom] = useState(16);
  const [showRouteFromMe, setShowRouteFromMe] = useState(false);
  const [calibrateInput, setCalibrateInput] = useState('');

  // Copilot state
  const [copilotQ, setCopilotQ] = useState('');
  const [copilotReply, setCopilotReply] = useState(null);
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [geminiByok, setGeminiByok] = useState('');
  const [showContextJson, setShowContextJson] = useState(false);

  // Comparator state
  const [compareCity, setCompareCity] = useState('Tokyo');
  const [compareData, setCompareData] = useState(null);
  const [compareLoading, setCompareLoading] = useState(false);

  // CRUD + Backend Bridge state
  const [backendLive, setBackendLive] = useState(false);
  const [records, setRecords] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [crudForm, setCrudForm] = useState({
    locationQuery: 'Visakhapatnam',
    startDate: todayIso(),
    endDate: addDaysIso(4),
    notes: ''
  });
  const [editingId, setEditingId] = useState(null);
  const [expandedRow, setExpandedRow] = useState(null);
  const [crudStatus, setCrudStatus] = useState({ type: '', msg: '' });
  const [savingCrud, setSavingCrud] = useState(false);
  const [showInfoModal, setShowInfoModal] = useState(false);

  const watchIdRef = useRef(null);
  const lastFetchedCoordsRef = useRef(null);
  const gpsAccuracyRef = useRef(null);
  const audioCtxRef = useRef(null);
  const masterGainRef = useRef(null);
  const audioVolumeRef = useRef(audioVolume);
  const backendLiveRef = useRef(false);

  useEffect(() => { audioVolumeRef.current = audioVolume; }, [audioVolume]);
  useEffect(() => { backendLiveRef.current = backendLive; }, [backendLive]);

  const fmtTemp = useCallback((c) => {
    if (c === null || c === undefined || Number.isNaN(c)) return '--';
    return unit === 'C' ? `${Math.round(c)}°C` : `${Math.round((c * 9) / 5 + 32)}°F`;
  }, [unit]);

  // Save fallback records locally
  useEffect(() => {
    if (!backendLive) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(records)); } catch { /* ignore */ }
    }
  }, [records, backendLive]);

  // Escape closes modal
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') setShowInfoModal(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const loadRecords = useCallback(async (forceBackend) => {
    const useApi = forceBackend !== undefined ? forceBackend : backendLiveRef.current;
    if (!useApi) return;
    try {
      const r = await fetch('/api/records');
      if (r.ok) {
        const list = await r.json();
        setRecords(list);
      }
    } catch {
      // keep existing
    }
  }, []);

  const fetchWeatherForQuery = useCallback(async (targetQuery, opts = {}) => {
    setLoading(true);
    setError('');
    try {
      let data = null;
      if (backendLiveRef.current) {
        const r = await fetch(`/api/weather?q=${encodeURIComponent(targetQuery)}`);
        if (r.ok) data = await r.json();
        else {
          const errJson = await r.json().catch(() => ({}));
          throw new Error(errJson.error || `Request failed (${r.status})`);
        }
      } else {
        const loc = await resolveLocationClient(targetQuery);
        data = await fetchWeatherBundleClient(loc);
      }
      setWeather(data);
      setScrubIndex(0);
      if (!opts.keepSearchText) setQuery(data.location.name);
      setCrudForm((prev) => ({ ...prev, locationQuery: data.location.name }));
      lastFetchedCoordsRef.current = { lat: data.location.latitude, lon: data.location.longitude };
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchWeatherByCoords = useCallback(async (lat, lon, sourceLabel) => {
    setLoading(true);
    setError('');
    try {
      let data = null;
      if (backendLiveRef.current) {
        const r = await fetch(`/api/weather?lat=${lat}&lon=${lon}`);
        if (r.ok) data = await r.json();
      }
      if (!data) {
        const loc = await resolveLocationClient(`${lat.toFixed(6)}, ${lon.toFixed(6)}`);
        data = await fetchWeatherBundleClient(loc);
      }
      setWeather(data);
      setScrubIndex(0);
      setQuery(data.location.name);
      setCrudForm((prev) => ({ ...prev, locationQuery: data.location.name }));
      setTrackingSource(sourceLabel);
      lastFetchedCoordsRef.current = { lat, lon };
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const activateLiveTracking = useCallback((highZoomOnLock = false) => {
    stopGpsWatch();
    setSimulatingRoute(false);
    setGpsDiagnostic('');

    const fallbackToIp = async (reason) => {
      setGpsDiagnostic(reason);
      try {
        const ipRes = await fetch('https://ipwho.is/');
        if (ipRes.ok) {
          const ip = await ipRes.json();
          if (ip.success && ip.latitude && ip.longitude) {
            setUserCoords({ lat: ip.latitude, lon: ip.longitude });
            setLiveTracking(true);
            await fetchWeatherByCoords(ip.latitude, ip.longitude, `Network IP (${ip.city || 'Auto'})`);
            return;
          }
        }
      } catch {
        // ignore
      }
      await fetchWeatherForQuery('Visakhapatnam');
      setTrackingSource('Default City (Manual)');
    };

    if (!navigator.geolocation) {
      fallbackToIp('Browser Geolocation API unavailable — fell back to IP location.');
      return;
    }

    const handlePos = (pos, label) => {
      const { latitude, longitude, accuracy } = pos.coords;
      const prevAcc = gpsAccuracyRef.current;
      gpsAccuracyRef.current = accuracy;
      setGpsAccuracy(Math.round(accuracy));
      setUserCoords({ lat: latitude, lon: longitude });
      setLiveTracking(true);
      if (highZoomOnLock) setMapZoom(17);

      const last = lastFetchedCoordsRef.current;
      const movedKm = last ? haversineKm(last.lat, last.lon, latitude, longitude) : 999;
      const improvedSignificantly = prevAcc && accuracy < prevAcc * 0.5 && movedKm > 0.05;
      if (movedKm > 0.25 || improvedSignificantly || !last) {
        fetchWeatherByCoords(latitude, longitude, `${label} (±${Math.round(accuracy)}m)`);
      }
    };

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handlePos(pos, 'Live Hardware GPS');
        watchIdRef.current = navigator.geolocation.watchPosition(
          (wPos) => handlePos(wPos, 'Live Hardware GPS'),
          () => {},
          { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
        );
      },
      () => {
        // Stage 2: OS Wi-Fi / Network geolocation
        navigator.geolocation.getCurrentPosition(
          (pos) => handlePos(pos, 'OS Wi-Fi Location'),
          (err2) => {
            const msg =
              err2.code === 1
                ? 'Location permission blocked in browser/sandbox. Allow GPS or use "Refine Pin" below.'
                : 'GPS lock timed out — switched to approximate IP location. Use "Refine Pin" for exact street lock.';
            fallbackToIp(msg);
          },
          { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 }
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 9000 }
    );
  }, [fetchWeatherByCoords, fetchWeatherForQuery, stopGpsWatch]);

  // Initial mount: probe backend /api/health + activate real-time tracking
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/health');
        if (active && res.ok) {
          setBackendLive(true);
          backendLiveRef.current = true;
          await loadRecords(true);
        }
      } catch {
        // Standalone client mode
      }
      if (active) activateLiveTracking(false);
    })();
    return () => {
      active = false;
      stopGpsWatch();
    };
  }, [activateLiveTracking, loadRecords, stopGpsWatch]);

  // Live ticking local clock for active city timezone
  useEffect(() => {
    const tick = () => {
      try {
        setLiveClock(
          new Intl.DateTimeFormat('en-US', {
            timeZone: weather?.timezone || 'Asia/Kolkata',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          }).format(new Date())
        );
      } catch {
        setLiveClock(new Date().toLocaleTimeString());
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [weather?.timezone]);

  // 60-second Auto-Sync countdown
  useEffect(() => {
    if (!autoSync) return;
    const id = setInterval(() => {
      setSyncCountdown((prev) => (prev <= 1 ? 60 : prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [autoSync]);

  useEffect(() => {
    if (autoSync && syncCountdown === 60 && weather && !loading) {
      fetchWeatherForQuery(`${weather.location.latitude}, ${weather.location.longitude}`, { keepSearchText: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncCountdown]);

  // Travel Movement Simulator (demo feature)
  useEffect(() => {
    if (!simulatingRoute) return;
    const stop = ROUTE_STOPS[routeIndex % ROUTE_STOPS.length];
    fetchWeatherByCoords(stop.lat, stop.lon, `Simulated Live Route (${stop.name})`);
    const id = setInterval(() => {
      setRouteIndex((i) => (i + 1) % ROUTE_STOPS.length);
    }, 8000);
    return () => clearInterval(id);
  }, [simulatingRoute, routeIndex, fetchWeatherByCoords]);

  // Procedural Web Audio Sky Soundscape
  const stopAmbientAudio = useCallback(() => {
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch { /* ignore */ }
      audioCtxRef.current = null;
      masterGainRef.current = null;
    }
    setAudioOn(false);
  }, []);

  const startAmbientAudio = useCallback((theme) => {
    stopAmbientAudio();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, ctx.currentTime);
    master.gain.setTargetAtTime(audioVolumeRef.current, ctx.currentTime, 0.25);
    master.connect(ctx.destination);

    // Filtered pink/white noise for wind/rain
    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) output[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = theme === 'rain' || theme === 'storm' ? 'bandpass' : 'lowpass';
    filter.frequency.value = theme === 'rain' || theme === 'storm' ? 1100 : 340;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = theme === 'rain' || theme === 'storm' ? 0.28 : 0.14;
    noise.connect(filter).connect(noiseGain).connect(master);
    noise.start();

    // Soft ambient harmonic pad
    [220, 277.18, 329.63].forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = 0.035;
      osc.connect(g).connect(master);
      osc.start();
    });

    audioCtxRef.current = ctx;
    masterGainRef.current = master;
    setAudioOn(true);
  }, [stopAmbientAudio]);

  useEffect(() => {
    if (masterGainRef.current && audioCtxRef.current) {
      masterGainRef.current.gain.setTargetAtTime(audioVolume, audioCtxRef.current.currentTime, 0.08);
    }
  }, [audioVolume]);

  useEffect(() => () => stopAmbientAudio(), [stopAmbientAudio]);

  // Active display weather (respects 24-Hour Time-Travel Scrubber)
  const displayWeather = useMemo(() => {
    if (!weather) return null;
    if (scrubIndex === 0 || !weather.hourly?.[scrubIndex]) {
      return {
        tempC: weather.current.tempC,
        feelsLikeC: weather.current.feelsLikeC,
        humidity: weather.current.humidity,
        windSpeedKmh: weather.current.windSpeedKmh,
        condition: weather.current.condition,
        isDay: weather.current.isDay,
        label: 'Live Now'
      };
    }
    const h = weather.hourly[scrubIndex];
    return {
      tempC: h.tempC,
      feelsLikeC: h.feelsLikeC,
      humidity: h.humidity,
      windSpeedKmh: h.windKmh,
      condition: h.condition,
      isDay: h.isDay,
      label: `+${scrubIndex}h (${h.hourLabel})`
    };
  }, [weather, scrubIndex]);

  // 6-Index Micro-Climate Lifestyle Radar (100% synced with °C/°F)
  const microLife = useMemo(() => {
    if (!weather || !displayWeather) return [];
    const t = displayWeather.tempC;
    const h = displayWeather.humidity;
    const w = displayWeather.windSpeedKmh;
    const p = weather.current.pressureHpa || 1013;
    const rainNext = weather.forecast?.slice(0, 3).reduce((acc, d) => Math.max(acc, d.precipitationProb || 0), 0) || 0;
    const clouds = weather.current.cloudCover ?? 30;

    const dryHrs = Math.max(1.5, Number((6.5 - (t - 15) * 0.12 + (h - 50) * 0.06 - w * 0.04).toFixed(1)));
    const frizz = h >= 75 ? 'High Frizz' : h >= 55 ? 'Moderate' : 'Smooth';
    const carWash = rainNext >= 45 ? `Wait (${rainNext}% rain)` : 'Clear 72h Window';
    const stargaze = clouds <= 25 ? 'Crystal Clear' : clouds <= 60 ? 'Partial View' : 'Cloud Blocked';
    const sinus = p < 1006 || p > 1024 ? 'Elevated Shift' : 'Balanced';
    const dining = t >= 18 && t <= 29 && rainNext < 30 ? `Ideal (${fmtTemp(t)})` : `Indoor Best (${fmtTemp(t)})`;

    return [
      { title: 'Laundry Dry Time', value: `~${dryHrs} hrs`, note: `Humidity ${h}% · Wind ${Math.round(w)} km/h` },
      { title: 'Hair & Frizz Index', value: frizz, note: `Dew & humidity load ${h}%` },
      { title: 'Car Wash Window', value: carWash, note: 'Next 72h rain outlook' },
      { title: 'Stargazing Clarity', value: stargaze, note: `Cloud cover ${clouds}%` },
      { title: 'Barometric Sinus', value: sinus, note: `Sea-level ${Math.round(p)} hPa` },
      { title: 'Terrace Dining', value: dining, note: 'Thermal & rain comfort' }
    ];
  }, [weather, displayWeather, fmtTemp]);

  // Activity Readiness Scores
  const readinessScores = useMemo(() => {
    if (!weather || !displayWeather) return [];
    const t = displayWeather.tempC;
    const rain = weather.forecast?.[0]?.precipitationProb ?? 0;
    const wind = displayWeather.windSpeedKmh;
    const aqi = weather.airQuality?.us_aqi ?? 40;
    const clouds = weather.current.cloudCover ?? 30;

    const clamp = (v) => Math.max(12, Math.min(99, Math.round(v)));
    const run = clamp(100 - Math.abs(t - 20) * 2.2 - rain * 0.55 - Math.max(0, aqi - 50) * 0.35);
    const sightseeing = clamp(100 - Math.abs(t - 23) * 1.9 - rain * 0.65 - wind * 0.4);
    const photo = clamp(100 - Math.abs(clouds - 35) * 0.6 - rain * 0.5);
    const commute = clamp(100 - rain * 0.7 - Math.max(0, wind - 20) * 1.1);

    return [
      { label: 'Outdoor Run & Walk', score: run, color: '#10b981' },
      { label: 'City Sightseeing', score: sightseeing, color: '#38bdf8' },
      { label: 'Golden Hour Photos', score: photo, color: '#f59e0b' },
      { label: 'Commute & Driving', score: commute, color: '#a855f7' }
    ];
  }, [weather, displayWeather]);

  // Smart Packing List (synced to °C/°F)
  const packingItems = useMemo(() => {
    if (!weather || !weather.forecast?.length) return [];
    const maxT = Math.max(...weather.forecast.map((d) => d.tempMax));
    const minT = Math.min(...weather.forecast.map((d) => d.tempMin));
    const maxRain = Math.max(...weather.forecast.map((d) => d.precipitationProb));
    const maxUv = Math.max(...weather.forecast.map((d) => d.uvMax));
    const aqi = weather.airQuality?.us_aqi ?? 30;

    const list = [`Primary outfits tuned for ${fmtTemp(minT)} – ${fmtTemp(maxT)} range`];
    if (maxT >= 30) list.push('Breathable linen/cotton & insulated hydration bottle');
    if (minT <= 14) list.push('Thermal layering fleece & windproof outer shell');
    if (maxRain >= 35) list.push(`Compact travel umbrella & waterproof footwear (${maxRain}% rain risk)`);
    if (maxUv >= 6) list.push(`Broad-spectrum SPF 30+ sunscreen & UV sunglasses (UV ${maxUv.toFixed(1)})`);
    if (aqi > 100) list.push(`N95 particulate mask (Elevated US AQI ${aqi})`);
    list.push('Power bank & offline location map backup');
    return list;
  }, [weather, fmtTemp]);

  // Telemetry snapshot for AI Copilot
  const copilotContext = useMemo(() => {
    if (!weather || !displayWeather) return null;
    return {
      location: weather.location.name,
      country: weather.location.country,
      tempC: displayWeather.tempC,
      tempDisplay: fmtTemp(displayWeather.tempC),
      feelsLikeDisplay: fmtTemp(displayWeather.feelsLikeC),
      condition: displayWeather.condition.label,
      humidity: displayWeather.humidity,
      windKmh: displayWeather.windSpeedKmh,
      pressureMslHpa: weather.current.pressureHpa,
      usAqi: weather.airQuality?.us_aqi ?? null,
      rainProbToday: weather.forecast?.[0]?.precipitationProb ?? 0
    };
  }, [weather, displayWeather, fmtTemp]);

  async function askCopilot(customPrompt) {
    const q = (customPrompt ?? copilotQ).trim();
    if (!q || !copilotContext) return;
    setCopilotQ(q);
    setCopilotLoading(true);
    try {
      // 1. Try BYOK Gemini directly if user entered key in session
      if (geminiByok.trim()) {
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiByok.trim())}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{
                parts: [{
                  text: `You are WeatherPulse Copilot. Answer in 2-3 crisp sentences strictly using this telemetry JSON: ${JSON.stringify(copilotContext)}\nQuestion: ${q}`
                }]
              }]
            })
          }
        );
        if (gRes.ok) {
          const gJson = await gRes.json();
          const text = gJson?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (text) {
            setCopilotReply({ answer: text, engine: 'Gemini 2.5 Flash (BYOK Session)' });
            return;
          }
        }
      }

      // 2. Try Backend /api/copilot if live
      if (backendLive) {
        const res = await fetch('/api/copilot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: q, telemetry: copilotContext })
        });
        if (res.ok) {
          const data = await res.json();
          setCopilotReply(data);
          return;
        }
      }

      // 3. Local grounded telemetry engine
      const ql = q.toLowerCase();
      let answer = `Live telemetry for ${copilotContext.location}: ${copilotContext.tempDisplay} (${copilotContext.condition}), wind ${Math.round(copilotContext.windKmh)} km/h, rain chance ${copilotContext.rainProbToday}%.`;
      if (ql.includes('wear')) {
        answer = copilotContext.tempC >= 30
          ? `Wear breathable cotton, sunglasses, and SPF 30+ in ${copilotContext.location} (${copilotContext.tempDisplay}).`
          : copilotContext.tempC <= 13
            ? `Layer up with a warm jacket in ${copilotContext.location} (${copilotContext.tempDisplay}, feels like ${copilotContext.feelsLikeDisplay}).`
            : `Light smart-casual layers are ideal for ${copilotContext.location} at ${copilotContext.tempDisplay}.`;
      } else if (ql.includes('umbrella') || ql.includes('rain')) {
        answer = copilotContext.rainProbToday >= 40
          ? `Yes — pack an umbrella. ${copilotContext.location} shows a ${copilotContext.rainProbToday}% precipitation chance today.`
          : `No umbrella needed right now (${copilotContext.rainProbToday}% rain probability in ${copilotContext.location}).`;
      }
      setCopilotReply({ answer, engine: 'Local Telemetry Engine' });
    } catch (err) {
      setCopilotReply({ answer: `Copilot notice: ${err.message}`, engine: 'Fallback' });
    } finally {
      setCopilotLoading(false);
    }
  }

  async function handleCompare(targetCity) {
    const city = targetCity || compareCity;
    setCompareCity(city);
    setCompareLoading(true);
    try {
      const loc = await resolveLocationClient(city);
      const bundle = await fetchWeatherBundleClient(loc);
      setCompareData(bundle);
    } catch {
      setCompareData(null);
    } finally {
      setCompareLoading(false);
    }
  }

  async function handleCalibrateExactPin(e) {
    e.preventDefault();
    if (!calibrateInput.trim()) return;
    setGpsDiagnostic('');
    await fetchWeatherForQuery(calibrateInput.trim());
    setMapZoom(17);
    setCalibrateInput('');
  }

  async function handleCrudSubmit(e) {
    e.preventDefault();
    setSavingCrud(true);
    setCrudStatus({ type: '', msg: '' });
    try {
      if (backendLive) {
        const url = editingId ? `/api/records/${editingId}` : '/api/records';
        const method = editingId ? 'PUT' : 'POST';
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(crudForm)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to save weather record.');
        await loadRecords(true);
        setCrudStatus({
          type: 'success',
          msg: editingId
            ? `Record #${editingId} updated in SQLite with live Open-Meteo temperatures.`
            : `Record #${data.id} validated & saved to SQLite database.`
        });
        setEditingId(null);
      } else {
        const loc = await resolveLocationClient(crudForm.locationQuery);
        const range = await fetchDateRangeClient(loc, crudForm.startDate, crudForm.endDate);
        if (editingId) {
          setRecords((prev) =>
            prev.map((r) =>
              r.id === editingId
                ? {
                    ...r,
                    input_query: crudForm.locationQuery,
                    resolved_location: loc.displayName,
                    country: loc.country,
                    latitude: loc.latitude,
                    longitude: loc.longitude,
                    start_date: crudForm.startDate,
                    end_date: crudForm.endDate,
                    avg_temp_c: range.avgTemp,
                    min_temp_c: range.minTemp,
                    max_temp_c: range.maxTemp,
                    daily_data: range.daily,
                    notes: crudForm.notes
                  }
                : r
            )
          );
          setCrudStatus({ type: 'success', msg: `Record #${editingId} updated.` });
          setEditingId(null);
        } else {
          const nextId = records.length ? Math.max(...records.map((r) => r.id)) + 1 : 1;
          setRecords((prev) => [
            {
              id: nextId,
              input_query: crudForm.locationQuery,
              resolved_location: loc.displayName,
              country: loc.country,
              latitude: loc.latitude,
              longitude: loc.longitude,
              start_date: crudForm.startDate,
              end_date: crudForm.endDate,
              avg_temp_c: range.avgTemp,
              min_temp_c: range.minTemp,
              max_temp_c: range.maxTemp,
              daily_data: range.daily,
              notes: crudForm.notes,
              created_at: new Date().toISOString()
            },
            ...prev
          ]);
          setCrudStatus({ type: 'success', msg: 'Validated date-range query saved.' });
        }
      }
      setCrudForm((prev) => ({ ...prev, notes: '' }));
    } catch (err) {
      setCrudStatus({ type: 'error', msg: err.message });
    } finally {
      setSavingCrud(false);
    }
  }

  async function handleDeleteRecord(id) {
    try {
      if (backendLive) {
        const res = await fetch(`/api/records/${id}`, { method: 'DELETE' });
        if (!res.ok) throw new Error('Delete failed.');
        await loadRecords(true);
      } else {
        setRecords((prev) => prev.filter((r) => r.id !== id));
      }
      setCrudStatus({ type: 'success', msg: `Record #${id} deleted.` });
    } catch (err) {
      setCrudStatus({ type: 'error', msg: err.message });
    }
  }

  function handleExport(format) {
    if (backendLive) {
      window.location.href = `/api/export?format=${format}`;
      return;
    }
    let content = '';
    let mime = 'application/json';
    let ext = format;
    if (format === 'json') {
      content = JSON.stringify(records, null, 2);
    } else if (format === 'csv') {
      mime = 'text/csv';
      const head = 'id,location,start_date,end_date,min_c,avg_c,max_c,notes';
      const rows = records.map((r) => `${r.id},"${r.resolved_location}",${r.start_date},${r.end_date},${r.min_temp_c},${r.avg_temp_c},${r.max_temp_c},"${(r.notes || '').replace(/"/g, '""')}"`);
      content = [head, ...rows].join('\n');
    } else if (format === 'xml') {
      mime = 'application/xml';
      content = `<?xml version="1.0" encoding="UTF-8"?>\n<weatherRecords>\n${records.map((r) => `  <record id="${r.id}"><location>${r.resolved_location}</location><range>${r.start_date}..${r.end_date}</range><avgC>${r.avg_temp_c}</avgC></record>`).join('\n')}\n</weatherRecords>`;
    } else {
      mime = 'text/markdown';
      ext = 'md';
      content = `# WeatherPulse Records\n\n| ID | Location | Dates | Avg °C |\n|---|---|---|---:|\n${records.map((r) => `| ${r.id} | ${r.resolved_location} | ${r.start_date} to ${r.end_date} | ${r.avg_temp_c} |`).join('\n')}`;
    }
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `weather-records.${ext}`;
    a.click();
  }

  function handleCopyPostcard() {
    if (!weather || !displayWeather) return;
    const text = `WeatherPulse Live Postcard — ${weather.location.name}: ${fmtTemp(displayWeather.tempC)} (${displayWeather.condition.label}), Wind ${Math.round(displayWeather.windSpeedKmh)} km/h, Humidity ${displayWeather.humidity}%. Built by Tamiri Sai Vaibhav.`;
    navigator.clipboard?.writeText(text);
    setCopiedToast('Weather Postcard copied!');
    setTimeout(() => setCopiedToast(''), 2500);
  }

  // Hero gradient based on live theme + day/night
  const heroGradient = useMemo(() => {
    const th = displayWeather?.condition?.theme || 'clear';
    const day = displayWeather?.isDay ?? true;
    if (!day) return 'from-slate-950 via-indigo-950 to-slate-900';
    if (th === 'storm') return 'from-slate-900 via-indigo-950 to-slate-800';
    if (th === 'rain') return 'from-slate-800 via-sky-900 to-cyan-950';
    if (th === 'snow') return 'from-sky-700 via-blue-800 to-indigo-900';
    if (th === 'cloudy' || th === 'fog') return 'from-slate-700 via-slate-800 to-sky-900';
    return 'from-sky-600 via-blue-700 to-indigo-800';
  }, [displayWeather]);

  // Exact Map URL (Google Maps Street/Satellite/Terrain + Route From Me + OSM Exact Pin)
  const mapEmbedUrl = useMemo(() => {
    if (!weather) return '';
    const lat = weather.location.latitude.toFixed(6);
    const lon = weather.location.longitude.toFixed(6);
    if (mapLayer === 'osm') {
      const delta = mapZoom >= 17 ? 0.004 : mapZoom >= 14 ? 0.025 : 0.09;
      const bbox = `${(Number(lon) - delta).toFixed(6)},${(Number(lat) - delta).toFixed(6)},${(Number(lon) + delta).toFixed(6)},${(Number(lat) + delta).toFixed(6)}`;
      return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lon}`;
    }
    if (showRouteFromMe && userCoords) {
      return `https://maps.google.com/maps?saddr=${userCoords.lat.toFixed(6)},${userCoords.lon.toFixed(6)}&daddr=${lat},${lon}&t=${mapLayer}&output=embed`;
    }
    return `https://maps.google.com/maps?q=${lat},${lon}&t=${mapLayer}&z=${mapZoom}&output=embed`;
  }, [weather, mapLayer, mapZoom, showRouteFromMe, userCoords]);

  const distanceFromMeKm = useMemo(() => {
    if (!userCoords || !weather) return null;
    return haversineKm(userCoords.lat, userCoords.lon, weather.location.latitude, weather.location.longitude);
  }, [userCoords, weather]);

  const shellClass = darkMode
    ? 'min-h-screen bg-slate-950 text-slate-100'
    : 'min-h-screen bg-slate-100 text-slate-900';
  const cardClass = darkMode
    ? 'rounded-2xl border border-slate-800 bg-slate-900/80 backdrop-blur-xl p-5 shadow-lg'
    : 'rounded-2xl border border-slate-200 bg-white/95 backdrop-blur-xl p-5 shadow-sm';
  const mutedClass = darkMode ? 'text-slate-400' : 'text-slate-600';

  const weeklyMin = weather?.forecast?.length ? Math.min(...weather.forecast.map((d) => d.tempMin)) : 0;
  const weeklyMax = weather?.forecast?.length ? Math.max(...weather.forecast.map((d) => d.tempMax)) : 40;

  return (
    <div className={shellClass}>
      <div className="max-w-7xl mx-auto px-4 py-5 space-y-5">
        {/* Real-Time Telemetry Bar */}
        <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl border text-xs ${
          darkMode ? 'bg-slate-900/90 border-slate-800 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
        }`}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-500">
              <Radio className="w-3.5 h-3.5 animate-pulse" />
              {trackingSource}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-sky-500" />
              {liveClock}
            </span>
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${
              backendLive ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'
            }`}>
              <Database className="w-3 h-3" />
              {backendLive ? 'SQLite API Live' : 'Standalone Preview Mode'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoSync((s) => !s)}
              className={`px-2.5 py-1 rounded-lg border font-medium ${darkMode ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-200 hover:bg-slate-100'}`}
            >
              Auto-Sync: {autoSync ? `${syncCountdown}s` : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setSimulatingRoute((s) => !s)}
              className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 ${
                simulatingRoute ? 'bg-rose-600 text-white' : 'bg-sky-600/15 text-sky-500 hover:bg-sky-600/25'
              }`}
            >
              <Navigation className="w-3 h-3" />
              {simulatingRoute ? 'Stop Route Sim' : 'Simulate Movement'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (audioOn) stopAmbientAudio();
                else startAmbientAudio(displayWeather?.condition?.theme || 'clear');
              }}
              className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1.5 ${
                audioOn ? 'bg-indigo-600 text-white' : darkMode ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-800'
              }`}
            >
              {audioOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              Sky Audio
              {audioOn && (
                <span className="inline-flex items-end gap-0.5 h-3">
                  <span className="animate-eq w-0.5 h-3 bg-sky-200" />
                  <span className="animate-eq w-0.5 h-2 bg-sky-200" style={{ animationDelay: '0.2s' }} />
                  <span className="animate-eq w-0.5 h-3 bg-sky-200" style={{ animationDelay: '0.4s' }} />
                </span>
              )}
            </button>
            {audioOn && (
              <input
                type="range" min="0.05" max="0.6" step="0.05"
                value={audioVolume}
                onChange={(e) => setAudioVolume(parseFloat(e.target.value))}
                className="w-16 accent-indigo-500"
                aria-label="Sky audio volume"
              />
            )}
          </div>
        </div>

        {/* Main Header */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5">
              WeatherPulse AI
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-sky-600/15 text-sky-500 border border-sky-500/30">
                Full-Stack 3D Studio
              </span>
            </h1>
            <p className={`text-sm mt-0.5 ${mutedClass}`}>
              Built by <strong className={darkMode ? 'text-white' : 'text-slate-900'}>Tamiri Sai Vaibhav</strong> · PM Accelerator AI Engineer Intern Assessment (#1 &amp; #2)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setUnit((u) => (u === 'C' ? 'F' : 'C'))}
              className={`px-3 py-2 rounded-xl border text-xs font-bold ${darkMode ? 'border-slate-700 bg-slate-900 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-50'}`}
            >
              °{unit}
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className={`p-2 rounded-xl border ${darkMode ? 'border-slate-700 bg-slate-900 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-50'}`}
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-600" />}
            </button>
            <button
              type="button"
              onClick={handleCopyPostcard}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 ${darkMode ? 'border-slate-700 bg-slate-900 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-50'}`}
            >
              <Share2 className="w-3.5 h-3.5" /> Share Card
            </button>
            <button
              type="button"
              onClick={() => setShowInfoModal(true)}
              className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow"
            >
              <Info className="w-4 h-4" /> About PM Accelerator
            </button>
          </div>
        </header>

        {copiedToast && (
          <div className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-2">
            <Check className="w-4 h-4" /> {copiedToast}
          </div>
        )}

        {/* Section Jump Nav */}
        <nav className="flex flex-wrap gap-2 text-xs">
          {[
            ['#hero', 'Live Weather'],
            ['#studio-3d', '3D Models & Globe'],
            ['#forecast', '24h & 5-Day'],
            ['#intel', 'AI Copilot & Radar'],
            ['#exact-map', 'Exact GPS Map'],
            ['#crud-db', 'SQLite CRUD & Export']
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className={`px-3 py-1.5 rounded-full border font-medium transition ${
                darkMode ? 'border-slate-800 bg-slate-900 hover:border-sky-500/60 text-slate-300' : 'border-slate-200 bg-white hover:border-sky-500 text-slate-700'
              }`}
            >
              {label}
            </a>
          ))}
        </nav>

        {/* Universal Search Bar */}
        <section className={cardClass}>
          <form
            className="flex flex-wrap gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              setLiveTracking(false);
              setSimulatingRoute(false);
              setTrackingSource('Manual Search');
              fetchWeatherForQuery(query);
            }}
          >
            <div className={`flex-1 min-w-[240px] flex items-center gap-2 px-3.5 rounded-xl border ${
              darkMode ? 'bg-slate-950/70 border-slate-700' : 'bg-slate-50 border-slate-300'
            }`}>
              <Search className="w-4 h-4 text-sky-500 shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="City, Zip/Postal (530017, 10001), Landmark (Taj Mahal), GPS (17.6868, 83.2185), or Google Maps link..."
                className="w-full py-2.5 bg-transparent outline-none text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-sm font-semibold disabled:opacity-60"
            >
              {loading ? 'Syncing...' : 'Get Weather'}
            </button>
            <button
              type="button"
              onClick={() => activateLiveTracking(true)}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-1.5"
            >
              <MapPin className="w-4 h-4" />
              {liveTracking ? 'Refresh Live GPS' : 'Resume Live Location'}
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-2 mt-3">
            {['Visakhapatnam', '530017', 'Taj Mahal', '10001', '35.6762, 139.6503', 'xyz999invalid'].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setQuery(chip);
                  setLiveTracking(false);
                  setTrackingSource('Quick Test');
                  fetchWeatherForQuery(chip);
                }}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                  chip === 'xyz999invalid'
                    ? 'border-rose-500/40 text-rose-500 bg-rose-500/10'
                    : darkMode ? 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700' : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {chip === 'xyz999invalid' ? 'Test Error Handling' : chip}
              </button>
            ))}
          </div>

          {error && (
            <div className="mt-3 p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-400 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {weather && displayWeather && (
          <>
            {/* Living Atmospheric Hero + Time-Travel Scrubber + Sun Arc + Wind Rose */}
            <section id="hero" className={`relative rounded-2xl p-6 text-white bg-gradient-to-br ${heroGradient} shadow-2xl overflow-hidden`}>
              <AnimatedSkyOverlay theme={displayWeather.condition.theme} isDay={displayWeather.isDay} />

              <div className="relative z-10 grid lg:grid-cols-3 gap-6 items-center">
                <div className="lg:col-span-2 space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-white/15 backdrop-blur">
                      {weather.location.inputType}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-400/20 text-sky-100">
                      {displayWeather.label}
                    </span>
                    {gpsAccuracy && liveTracking && (
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-400/20 text-emerald-100">
                        GPS ±{gpsAccuracy}m
                      </span>
                    )}
                  </div>

                  <div>
                    <h2 className="text-3xl sm:text-4xl font-extrabold">{weather.location.name}</h2>
                    <p className="text-sky-100/80 text-sm">{weather.location.displayName}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-5">
                    <span className="text-6xl">{displayWeather.condition.icon}</span>
                    <div>
                      <div className="text-5xl sm:text-6xl font-black tracking-tight">{fmtTemp(displayWeather.tempC)}</div>
                      <div className="text-sky-100 text-sm font-medium">
                        {displayWeather.condition.label} · Feels like {fmtTemp(displayWeather.feelsLikeC)}
                      </div>
                    </div>
                  </div>

                  {/* 24-Hour Time-Travel Sky Scrubber */}
                  {weather.hourly?.length > 1 && (
                    <div className="bg-slate-950/30 rounded-xl p-3.5 border border-white/15">
                      <div className="flex justify-between text-xs font-semibold text-sky-100 mb-1.5">
                        <span>24-Hour Time-Travel Sky Scrubber</span>
                        <span>{scrubIndex === 0 ? 'Live Telemetry' : `+${scrubIndex} hrs · ${weather.hourly[scrubIndex]?.hourLabel}`}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max={weather.hourly.length - 1}
                        value={scrubIndex}
                        onChange={(e) => setScrubIndex(Number(e.target.value))}
                        className="w-full accent-amber-400 cursor-pointer"
                      />
                    </div>
                  )}
                </div>

                {/* Right Column: SunPathArc + Wind Rose & MSL Barometer */}
                <div className="space-y-3">
                  <SunPathArc
                    sunrise={weather.forecast?.[0]?.sunrise}
                    sunset={weather.forecast?.[0]?.sunset}
                    timezone={weather.timezone}
                    scrubHourOffset={scrubIndex}
                    isDay={displayWeather.isDay}
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-slate-950/30 rounded-xl p-3 border border-white/15 text-center">
                      <div className="text-[11px] text-sky-100/80 mb-1">Wind Rose</div>
                      <div className="flex items-center justify-center">
                        <Compass
                          className="w-9 h-9 text-sky-300 transition-transform duration-500"
                          style={{ transform: `rotate(${weather.current.windDirection || 0}deg)` }}
                        />
                      </div>
                      <div className="text-sm font-bold mt-1">{Math.round(displayWeather.windSpeedKmh)} km/h</div>
                      <div className="text-[10px] text-sky-200/80">{weather.current.windDirection}° heading</div>
                    </div>

                    <div className="bg-slate-950/30 rounded-xl p-3 border border-white/15 text-center">
                      <div className="text-[11px] text-sky-100/80 mb-1">MSL Barometer</div>
                      <div className="flex items-center justify-center">
                        <Gauge className="w-9 h-9 text-amber-300" />
                      </div>
                      <div className="text-sm font-bold mt-1">{Math.round(weather.current.pressureHpa || 1013)} hPa</div>
                      <div className="text-[10px] text-sky-200/80">US AQI: {weather.airQuality?.us_aqi ?? 'N/A'}</div>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Three.js 3D Atmosphere & Live Earth Globe Studio */}
            <Weather3DStudio
              theme={displayWeather.condition.theme}
              isDay={displayWeather.isDay}
              latitude={weather.location.latitude}
              longitude={weather.location.longitude}
              locationName={weather.location.name}
              windSpeedKmh={displayWeather.windSpeedKmh}
              darkMode={darkMode}
            />

            {/* 24-Hour Recharts Trend + 5-Day Forecast */}
            <section id="forecast" className="grid lg:grid-cols-2 gap-5">
              <div className={cardClass}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-bold text-base">24-Hour Live Telemetry Curve</h3>
                  <div className="flex gap-1.5">
                    {['temp', 'rain'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setChartMetric(m)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                          chartMetric === m
                            ? 'bg-sky-600 text-white'
                            : darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {m === 'temp' ? `Temp (°${unit})` : 'Rain %'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={(weather.hourly || []).map((h) => ({
                        hour: h.hourLabel,
                        val: chartMetric === 'temp'
                          ? (unit === 'C' ? Math.round(h.tempC) : Math.round((h.tempC * 9) / 5 + 32))
                          : h.rainProb
                      }))}
                    >
                      <defs>
                        <linearGradient id="wpGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={chartMetric === 'temp' ? '#f59e0b' : '#38bdf8'} stopOpacity={0.5} />
                          <stop offset="95%" stopColor={chartMetric === 'temp' ? '#f59e0b' : '#38bdf8'} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1e293b' : '#e2e8f0'} />
                      <XAxis dataKey="hour" tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }} />
                      <YAxis tick={{ fontSize: 11, fill: darkMode ? '#94a3b8' : '#475569' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: darkMode ? '#0f172a' : '#ffffff',
                          borderColor: darkMode ? '#334155' : '#cbd5e1',
                          borderRadius: 10
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="val"
                        stroke={chartMetric === 'temp' ? '#f59e0b' : '#0284c7'}
                        strokeWidth={2.5}
                        fill="url(#wpGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 1.1 Five-Day Forecast with Thermal Bars */}
              <div className={cardClass}>
                <h3 className="font-bold text-base mb-3">5-Day Forecast &amp; Thermal Range</h3>
                <div className="space-y-2.5">
                  {weather.forecast.map((day) => {
                    const span = Math.max(1, weeklyMax - weeklyMin);
                    const leftPct = ((day.tempMin - weeklyMin) / span) * 100;
                    const widthPct = Math.max(10, ((day.tempMax - day.tempMin) / span) * 100);
                    return (
                      <div
                        key={day.date}
                        className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border ${
                          darkMode ? 'bg-slate-800/50 border-slate-800' : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="w-24 text-xs font-bold">
                          {new Date(`${day.date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                        </div>
                        <div className="flex items-center gap-2 w-32 text-xs">
                          <span className="text-xl">{day.condition.icon}</span>
                          <span className={mutedClass}>{day.condition.label}</span>
                        </div>
                        <div className="hidden sm:flex items-center gap-2 flex-1">
                          <span className={`text-xs w-10 text-right ${mutedClass}`}>{fmtTemp(day.tempMin)}</span>
                          <div className={`flex-1 h-2 rounded-full relative overflow-hidden ${darkMode ? 'bg-slate-700' : 'bg-slate-200'}`}>
                            <div
                              className="absolute top-0 bottom-0 rounded-full bg-gradient-to-r from-sky-400 to-amber-400"
                              style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                            />
                          </div>
                          <span className="text-xs font-bold w-10">{fmtTemp(day.tempMax)}</span>
                        </div>
                        <div className="text-xs font-semibold text-sky-500 w-14 text-right">
                          💧 {day.precipitationProb}%
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* 6-Index Micro-Climate Lifestyle Radar + 3-Tab AI Intelligence Studio */}
            <section id="intel" className="grid lg:grid-cols-2 gap-5">
              <div className={cardClass}>
                <h3 className="font-bold text-base mb-1">6-Index Micro-Climate Lifestyle Radar</h3>
                <p className={`text-xs mb-3 ${mutedClass}`}>Non-obvious real-world insights computed from live humidity, MSL pressure, cloud cover &amp; wind</p>
                <div className="grid sm:grid-cols-2 gap-3">
                  {microLife.map((m) => (
                    <div key={m.title} className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/60 border-slate-700/70' : 'bg-slate-50 border-slate-200'}`}>
                      <div className={`text-xs font-medium ${mutedClass}`}>{m.title}</div>
                      <div className="text-base font-bold mt-0.5 text-sky-500">{m.value}</div>
                      <div className={`text-[11px] mt-0.5 ${mutedClass}`}>{m.note}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="font-bold text-base flex items-center gap-2">
                    <Bot className="w-4 h-4 text-sky-500" /> Travel Intelligence Studio
                  </h3>
                  <div className="flex gap-1.5">
                    {[
                      ['readiness', 'Readiness'],
                      ['packing', 'Smart Packing'],
                      ['copilot', 'AI Copilot']
                    ].map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setIntelTab(id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                          intelTab === id
                            ? 'bg-sky-600 text-white'
                            : darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {intelTab === 'readiness' && (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {readinessScores.map((s) => (
                      <RadialScoreRing key={s.label} {...s} darkMode={darkMode} />
                    ))}
                  </div>
                )}

                {intelTab === 'packing' && (
                  <div className="space-y-2">
                    <div className={`text-xs font-semibold mb-1 ${mutedClass}`}>
                      Packed {Object.values(checkedPack).filter(Boolean).length} / {packingItems.length} essentials
                    </div>
                    {packingItems.map((item) => {
                      const done = Boolean(checkedPack[item]);
                      return (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setCheckedPack((p) => ({ ...p, [item]: !p[item] }))}
                          className={`w-full text-left p-2.5 rounded-xl border text-xs flex items-center gap-2.5 ${
                            darkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          {done ? <CheckSquare className="w-4 h-4 text-emerald-500 shrink-0" /> : <Square className="w-4 h-4 text-slate-400 shrink-0" />}
                          <span className={done ? 'line-through opacity-60' : ''}>{item}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {intelTab === 'copilot' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {['What should I wear?', 'Do I need an umbrella?', 'Safe for cycling or drones?'].map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => askCopilot(p)}
                          className={`px-2.5 py-1 rounded-full text-xs font-medium border ${
                            darkMode ? 'border-slate-700 bg-slate-800 text-sky-300' : 'border-slate-200 bg-sky-50 text-sky-700'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>

                    <form
                      className="flex gap-2"
                      onSubmit={(e) => { e.preventDefault(); askCopilot(); }}
                    >
                      <input
                        value={copilotQ}
                        onChange={(e) => setCopilotQ(e.target.value)}
                        placeholder="Ask WeatherPulse Copilot about this location..."
                        className={`flex-1 px-3 py-2 rounded-xl border text-xs outline-none ${
                          darkMode ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'
                        }`}
                      />
                      <button
                        type="submit"
                        disabled={copilotLoading}
                        className="px-3.5 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold"
                      >
                        {copilotLoading ? '...' : 'Ask'}
                      </button>
                    </form>

                    {copilotReply && (
                      <div className={`p-3 rounded-xl border text-xs space-y-1 ${darkMode ? 'bg-sky-950/40 border-sky-800/60' : 'bg-sky-50 border-sky-200'}`}>
                        <div className="font-bold text-sky-500 flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5" /> {copilotReply.engine}
                        </div>
                        <p className="leading-relaxed">{copilotReply.answer}</p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <input
                        type="password"
                        value={geminiByok}
                        onChange={(e) => setGeminiByok(e.target.value)}
                        placeholder="Optional: Gemini API Key (session only)"
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] w-60 ${darkMode ? 'bg-slate-950 border-slate-700' : 'bg-white border-slate-300'}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowContextJson((s) => !s)}
                        className="text-[11px] font-semibold text-sky-500 underline"
                      >
                        {showContextJson ? 'Hide Context JSON' : 'Inspect Telemetry JSON'}
                      </button>
                    </div>
                    {showContextJson && (
                      <pre className="p-2.5 rounded-lg bg-slate-950 text-sky-300 text-[10px] overflow-x-auto">
                        {JSON.stringify(copilotContext, null, 2)}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Live Travel Climate Comparator */}
            <section className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                  <h3 className="font-bold text-base flex items-center gap-2">
                    <ArrowRightLeft className="w-4 h-4 text-sky-500" /> Live Travel Climate Comparator
                  </h3>
                  <p className={`text-xs ${mutedClass}`}>Compare {weather.location.name} side-by-side against any destination</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {COMPARE_PRESETS.map((city) => (
                    <button
                      key={city}
                      type="button"
                      onClick={() => handleCompare(city)}
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                        compareData?.location?.name === city
                          ? 'bg-sky-600 text-white'
                          : darkMode ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      vs {city}
                    </button>
                  ))}
                </div>
              </div>

              {compareLoading && <p className={`text-xs ${mutedClass}`}>Fetching live comparison...</p>}
              {compareData && !compareLoading && (
                <div className="grid sm:grid-cols-3 gap-3 text-sm">
                  <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="font-bold">{weather.location.name}</div>
                    <div className="text-2xl font-black text-sky-500">{fmtTemp(weather.current.tempC)}</div>
                    <div className={`text-xs ${mutedClass}`}>{weather.current.condition.label} · {weather.current.humidity}% RH</div>
                  </div>
                  <div className={`p-3 rounded-xl border ${darkMode ? 'bg-slate-800/60 border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
                    <div className="font-bold">{compareData.location.name}</div>
                    <div className="text-2xl font-black text-amber-500">{fmtTemp(compareData.current.tempC)}</div>
                    <div className={`text-xs ${mutedClass}`}>{compareData.current.condition.label} · {compareData.current.humidity}% RH</div>
                  </div>
                  <div className={`p-3 rounded-xl border ${darkMode ? 'bg-sky-950/40 border-sky-800/60' : 'bg-sky-50 border-sky-200'}`}>
                    <div className="text-xs font-bold text-sky-500">Thermal Delta</div>
                    <div className="text-lg font-extrabold mt-0.5">
                      {Math.round(compareData.current.tempC - weather.current.tempC) >= 0 ? '+' : ''}
                      {unit === 'C'
                        ? `${Math.round(compareData.current.tempC - weather.current.tempC)}°C`
                        : `${Math.round((compareData.current.tempC - weather.current.tempC) * 1.8)}°F`}
                    </div>
                    <div className={`text-xs ${mutedClass}`}>
                      {compareData.current.tempC < weather.current.tempC
                        ? `Pack warmer layers for ${compareData.location.name}.`
                        : `${compareData.location.name} is warmer right now.`}
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Section 2.2: Exact Current Location Map + Wikipedia + YouTube */}
            <section id="exact-map" className="grid lg:grid-cols-2 gap-5">
              <div className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="font-bold text-base flex items-center gap-2">
                      <MapIcon className="w-4 h-4 text-sky-500" /> Exact GPS Location Map
                    </h3>
                    <p className={`text-xs ${mutedClass}`}>
                      Pin: {weather.location.latitude.toFixed(6)}, {weather.location.longitude.toFixed(6)}
                      {distanceFromMeKm !== null && distanceFromMeKm > 0.3 && ` · ${distanceFromMeKm.toFixed(1)} km from you`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => activateLiveTracking(true)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <LocateFixed className="w-3.5 h-3.5" /> Locate Me Exactly
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 mb-2.5 text-xs">
                  <Layers className="w-3.5 h-3.5 text-sky-500" />
                  {[
                    ['m', 'Street'],
                    ['k', 'Satellite'],
                    ['p', 'Terrain'],
                    ['osm', 'Exact Pin (OSM)']
                  ].map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setMapLayer(code)}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        mapLayer === code
                          ? 'bg-sky-600 text-white'
                          : darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {userCoords && distanceFromMeKm > 0.3 && mapLayer !== 'osm' && (
                    <button
                      type="button"
                      onClick={() => setShowRouteFromMe((r) => !r)}
                      className={`px-2.5 py-1 rounded-lg font-semibold ${
                        showRouteFromMe ? 'bg-amber-600 text-white' : 'bg-amber-500/15 text-amber-500'
                      }`}
                    >
                      {showRouteFromMe ? 'Showing Route' : 'Route From Me'}
                    </button>
                  )}
                </div>

                <iframe
                  title="Exact Location Map"
                  src={mapEmbedUrl}
                  loading="lazy"
                  className="w-full h-72 rounded-xl border border-slate-700/50"
                />

                {gpsDiagnostic && (
                  <p className="mt-2 text-xs text-amber-500">{gpsDiagnostic}</p>
                )}

                <form onSubmit={handleCalibrateExactPin} className="flex gap-2 mt-3">
                  <input
                    value={calibrateInput}
                    onChange={(e) => setCalibrateInput(e.target.value)}
                    placeholder="Refine pin: exact street, area, or Google Maps URL..."
                    className={`flex-1 px-3 py-1.5 rounded-lg border text-xs outline-none ${
                      darkMode ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'
                    }`}
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold">
                    Lock Pin
                  </button>
                </form>
              </div>

              <div className={cardClass}>
                <h3 className="font-bold text-base flex items-center gap-2 mb-3">
                  <Youtube className="w-4 h-4 text-rose-500" /> YouTube Location Guides &amp; Wikipedia
                </h3>
                <div className="space-y-2">
                  {(weather.enrichment?.youtube || []).map((v, idx) => (
                    <a
                      key={idx}
                      href={v.url}
                      target="_blank"
                      rel="noreferrer"
                      className={`flex items-center gap-3 p-2.5 rounded-xl border transition ${
                        darkMode ? 'bg-slate-800/60 border-slate-700 hover:border-sky-500/60' : 'bg-slate-50 border-slate-200 hover:border-sky-400'
                      }`}
                    >
                      {v.thumbnail && <img src={v.thumbnail} alt={v.title} className="w-20 h-12 object-cover rounded-lg" />}
                      <div className="text-xs">
                        <div className="font-bold">{v.title}</div>
                        <div className={mutedClass}>{v.channel}</div>
                      </div>
                    </a>
                  ))}
                </div>

                {weather.enrichment?.wikipedia && (
                  <div className={`mt-4 pt-3 border-t ${darkMode ? 'border-slate-800' : 'border-slate-200'}`}>
                    <h4 className="font-bold text-sm flex items-center gap-1.5 mb-1">
                      <BookOpen className="w-4 h-4 text-sky-500" /> {weather.enrichment.wikipedia.title}
                    </h4>
                    <p className={`text-xs leading-relaxed ${mutedClass}`}>{weather.enrichment.wikipedia.extract}</p>
                    {weather.enrichment.wikipedia.url && (
                      <a
                        href={weather.enrichment.wikipedia.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block mt-1.5 text-xs font-semibold text-sky-500 hover:underline"
                      >
                        Read full Wikipedia article ↗
                      </a>
                    )}
                  </div>
                )}
              </div>
            </section>
          </>
        )}

        {/* Section 2.1 & 2.3: Full SQLite CRUD + 5-Format Data Export */}
        <section id="crud-db" className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-bold text-base flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                Weather History &amp; Date-Range Planner (SQLite CRUD)
              </h3>
              <p className={`text-xs ${mutedClass}`}>
                Validated location + date-range persistence across historical archives &amp; 14-day forecasts
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Download className="w-4 h-4 text-sky-500" />
              {['json', 'csv', 'xml', 'markdown', 'pdf'].map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => handleExport(fmt)}
                  className={`px-2.5 py-1 rounded-lg font-bold border ${
                    darkMode ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-sky-300' : 'border-slate-200 bg-slate-100 hover:bg-slate-200 text-sky-700'
                  }`}
                >
                  {fmt.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-3 text-xs">
            <button
              type="button"
              onClick={() => setCrudForm((f) => ({ ...f, startDate: todayIso(), endDate: addDaysIso(4) }))}
              className="px-2.5 py-1 rounded-full bg-sky-600/15 text-sky-500 font-semibold"
            >
              Preset: Next 5 Days (Forecast)
            </button>
            <button
              type="button"
              onClick={() => setCrudForm((f) => ({ ...f, startDate: addDaysIso(-12), endDate: addDaysIso(-6) }))}
              className="px-2.5 py-1 rounded-full bg-indigo-600/15 text-indigo-400 font-semibold"
            >
              Preset: Past 7 Days (Archive)
            </button>
          </div>

          <form onSubmit={handleCrudSubmit} className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5 mb-3">
            <input
              required
              value={crudForm.locationQuery}
              onChange={(e) => setCrudForm({ ...crudForm, locationQuery: e.target.value })}
              placeholder="Location (city, zip, GPS)"
              className={`px-3 py-2 rounded-xl border text-xs outline-none ${darkMode ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'}`}
            />
            <input
              type="date"
              required
              value={crudForm.startDate}
              onChange={(e) => setCrudForm({ ...crudForm, startDate: e.target.value })}
              className={`px-3 py-2 rounded-xl border text-xs outline-none ${darkMode ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'}`}
            />
            <input
              type="date"
              required
              value={crudForm.endDate}
              onChange={(e) => setCrudForm({ ...crudForm, endDate: e.target.value })}
              className={`px-3 py-2 rounded-xl border text-xs outline-none ${darkMode ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'}`}
            />
            <input
              value={crudForm.notes}
              onChange={(e) => setCrudForm({ ...crudForm, notes: e.target.value })}
              placeholder="Trip / audit notes (optional)"
              className={`px-3 py-2 rounded-xl border text-xs outline-none ${darkMode ? 'bg-slate-950 border-slate-700' : 'bg-slate-50 border-slate-300'}`}
            />
            <div className="flex gap-1.5">
              <button
                type="submit"
                disabled={savingCrud}
                className="flex-1 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center justify-center gap-1"
              >
                {editingId ? <><Check className="w-3.5 h-3.5" /> Update #{editingId}</> : <><Plus className="w-3.5 h-3.5" /> Save</>}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className={`px-2.5 py-2 rounded-xl border text-xs ${darkMode ? 'border-slate-700' : 'border-slate-300'}`}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          {crudStatus.msg && (
            <div className={`p-2.5 rounded-xl text-xs font-medium mb-3 ${
              crudStatus.type === 'error'
                ? 'bg-rose-500/15 text-rose-400 border border-rose-500/40'
                : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
            }`}>
              {crudStatus.msg}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className={darkMode ? 'border-b border-slate-800 text-slate-400' : 'border-b border-slate-200 text-slate-600'}>
                  <th className="py-2.5 px-2">ID</th>
                  <th className="py-2.5 px-2">Location</th>
                  <th className="py-2.5 px-2">Date Range</th>
                  <th className="py-2.5 px-2">Min / Avg / Max</th>
                  <th className="py-2.5 px-2">Notes</th>
                  <th className="py-2.5 px-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {records.length === 0 ? (
                  <tr>
                    <td colSpan="6" className={`py-6 text-center ${mutedClass}`}>
                      No saved weather queries yet. Submit a date range above to test full CRUD persistence.
                    </td>
                  </tr>
                ) : (
                  records.map((r) => (
                    <React.Fragment key={r.id}>
                      <tr className={darkMode ? 'border-b border-slate-800/80' : 'border-b border-slate-200'}>
                        <td className="py-2.5 px-2 font-bold">#{r.id}</td>
                        <td className="py-2.5 px-2">
                          <div className="font-bold">{r.input_query}</div>
                          <div className={`text-[11px] ${mutedClass}`}>{r.resolved_location}</div>
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">{r.start_date} → {r.end_date}</td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          {fmtTemp(r.min_temp_c)} / <strong>{fmtTemp(r.avg_temp_c)}</strong> / {fmtTemp(r.max_temp_c)}
                        </td>
                        <td className="py-2.5 px-2">{r.notes || '—'}</td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setExpandedRow(expandedRow === r.id ? null : r.id)}
                              className={`p-1.5 rounded-lg ${darkMode ? 'bg-slate-800' : 'bg-slate-100'}`}
                              title="Daily Breakdown"
                            >
                              {expandedRow === r.id ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(r.id);
                                setCrudForm({
                                  locationQuery: r.input_query,
                                  startDate: r.start_date,
                                  endDate: r.end_date,
                                  notes: r.notes || ''
                                });
                              }}
                              className={`p-1.5 rounded-lg ${darkMode ? 'bg-slate-800 text-sky-400' : 'bg-sky-50 text-sky-700'}`}
                              title="Edit"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRecord(r.id)}
                              className="p-1.5 rounded-lg bg-rose-500/15 text-rose-500"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expandedRow === r.id && Array.isArray(r.daily_data) && (
                        <tr className={darkMode ? 'bg-slate-950/60' : 'bg-slate-50'}>
                          <td colSpan="6" className="p-3">
                            <div className="flex flex-wrap gap-2">
                              {r.daily_data.map((d) => (
                                <div key={d.date} className={`px-2.5 py-1.5 rounded-lg border text-[11px] ${darkMode ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'}`}>
                                  <div className="font-bold">{d.date}</div>
                                  <div>{fmtTemp(d.tempMin)} – {fmtTemp(d.tempMax)} · {d.condition}</div>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Footer with Mandatory Attributions & PM Accelerator Info */}
        <footer className={`flex flex-wrap items-center justify-between gap-2 pt-4 border-t text-xs ${
          darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'
        }`}>
          <div>
            Developed by <strong className={darkMode ? 'text-white' : 'text-slate-900'}>Tamiri Sai Vaibhav</strong> · Full-Stack Submission (Tech Assessment #1 &amp; #2)
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span>Weather data: Open-Meteo (CC-BY 4.0) · Maps/Geocode: © OpenStreetMap</span>
            <button type="button" onClick={() => setShowInfoModal(true)} className="font-bold text-sky-500 hover:underline">
              PM Accelerator Info
            </button>
          </div>
        </footer>
      </div>

      {/* Mandatory PM Accelerator Company Info Modal */}
      {showInfoModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowInfoModal(false)}
        >
          <div
            className={`max-w-lg w-full rounded-2xl border p-6 space-y-3 shadow-2xl ${
              darkMode ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-extrabold">About Product Manager Accelerator</h3>
              <button type="button" onClick={() => setShowInfoModal(false)} className="p-1 rounded-lg hover:bg-slate-800/40">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm leading-relaxed">
              The <strong>Product Manager Accelerator Program</strong> is designed to support PM and AI professionals through every stage of their careers—from students seeking entry-level opportunities to experienced leaders aiming for Director and VP roles.
            </p>
            <p className="text-sm leading-relaxed">
              PM Accelerator is a US-based AI learning and product development hub offering hands-on AI Product Management Bootcamps, executive mentorship from top tech leaders, and real-world cross-functional teams where engineers, designers, and product managers build and launch production AI applications.
            </p>
            <div className="flex flex-wrap gap-3 pt-2 text-xs font-semibold">
              <a
                href="https://www.linkedin.com/school/pmaccelerator/"
                target="_blank"
                rel="noreferrer"
                className="text-sky-500 hover:underline"
              >
                LinkedIn: Product Manager Accelerator ↗
              </a>
              <a
                href="https://www.pmaccelerator.io/"
                target="_blank"
                rel="noreferrer"
                className="text-sky-500 hover:underline"
              >
                Website: pmaccelerator.io ↗
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
