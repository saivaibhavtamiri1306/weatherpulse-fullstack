import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { initDatabase, all, get, run } from './db.js';
import {
  resolveLocation,
  getLiveWeather,
  getDateRangeWeather,
  getLocationEnrichment
} from './services/weatherService.js';
import { toCsv, toXml, toMarkdown, streamPdf } from './services/exportService.js';

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json({ limit: '1mb' }));

export async function ensureDatabase() {
  await initDatabase();
}

app.use(async (_req, _res, next) => {
  try {
    await ensureDatabase();
    next();
  } catch (err) {
    next(err);
  }
});

// Health Check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'WeatherPulse Full-Stack API',
    database: process.env.VERCEL ? 'SQLite WASM (/tmp)' : 'SQLite WASM (local)',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    youtubeConfigured: Boolean(process.env.YOUTUBE_API_KEY),
    timestamp: new Date().toISOString()
  });
});

// Tech Assessment #1 & #2: Live Weather + 24h Hourly + 5-Day Forecast + Enrichment
app.get('/api/weather', async (req, res, next) => {
  try {
    const { q, lat, lon } = req.query;
    const rawQuery = lat && lon ? `${lat}, ${lon}` : q;
    const location = await resolveLocation(rawQuery);
    const [weather, enrichment] = await Promise.all([
      getLiveWeather(location),
      getLocationEnrichment(location.name, location.latitude, location.longitude)
    ]);
    res.json({ ...weather, enrichment });
  } catch (err) {
    next(err);
  }
});

// 2.1 CRUD — READ ALL
app.get('/api/records', (req, res) => {
  const { search } = req.query;
  const rows = search
    ? all(
        `SELECT * FROM weather_records WHERE LOWER(resolved_location) LIKE ? OR LOWER(notes) LIKE ? ORDER BY id DESC`,
        [`%${search.toLowerCase()}%`, `%${search.toLowerCase()}%`]
      )
    : all(`SELECT * FROM weather_records ORDER BY id DESC`);

  const parsed = rows.map((r) => ({ ...r, daily_data: JSON.parse(r.daily_data_json || '[]') }));
  res.json(parsed);
});

// 2.1 CRUD — READ ONE
app.get('/api/records/:id', (req, res) => {
  const row = get(`SELECT * FROM weather_records WHERE id = ?`, [Number(req.params.id)]);
  if (!row) return res.status(404).json({ error: 'Weather record not found.' });
  res.json({ ...row, daily_data: JSON.parse(row.daily_data_json || '[]') });
});

// 2.1 CRUD — CREATE
app.post('/api/records', async (req, res, next) => {
  try {
    const { locationQuery, startDate, endDate, notes = '' } = req.body;
    const location = await resolveLocation(locationQuery);
    const rangeData = await getDateRangeWeather(location, startDate, endDate);

    const result = run(
      `INSERT INTO weather_records
        (input_query, resolved_location, country, latitude, longitude, start_date, end_date, avg_temp_c, min_temp_c, max_temp_c, daily_data_json, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        locationQuery.trim(),
        location.displayName,
        location.country,
        location.latitude,
        location.longitude,
        startDate,
        endDate,
        rangeData.avgTemp,
        rangeData.minTemp,
        rangeData.maxTemp,
        JSON.stringify(rangeData.daily),
        String(notes).trim()
      ]
    );

    const created = get(`SELECT * FROM weather_records WHERE id = ?`, [result.lastInsertRowid]);
    res.status(201).json({ ...created, daily_data: JSON.parse(created.daily_data_json) });
  } catch (err) {
    next(err);
  }
});

// 2.1 CRUD — UPDATE
app.put('/api/records/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = get(`SELECT * FROM weather_records WHERE id = ?`, [id]);
    if (!existing) return res.status(404).json({ error: 'Weather record not found.' });

    const nextQuery = req.body.locationQuery !== undefined ? String(req.body.locationQuery).trim() : existing.input_query;
    const nextStart = req.body.startDate !== undefined ? String(req.body.startDate).trim() : existing.start_date;
    const nextEnd = req.body.endDate !== undefined ? String(req.body.endDate).trim() : existing.end_date;
    const nextNotes = req.body.notes !== undefined ? String(req.body.notes).trim() : existing.notes;

    const locationChanged = nextQuery !== existing.input_query;
    const datesChanged = nextStart !== existing.start_date || nextEnd !== existing.end_date;

    let resolved = {
      displayName: existing.resolved_location,
      country: existing.country,
      latitude: existing.latitude,
      longitude: existing.longitude
    };

    if (locationChanged) {
      resolved = await resolveLocation(nextQuery);
    }

    let rangeData = {
      avgTemp: existing.avg_temp_c,
      minTemp: existing.min_temp_c,
      maxTemp: existing.max_temp_c,
      daily: JSON.parse(existing.daily_data_json)
    };

    if (locationChanged || datesChanged) {
      rangeData = await getDateRangeWeather(resolved, nextStart, nextEnd);
    }

    run(
      `UPDATE weather_records
       SET input_query = ?, resolved_location = ?, country = ?, latitude = ?, longitude = ?,
           start_date = ?, end_date = ?, avg_temp_c = ?, min_temp_c = ?, max_temp_c = ?,
           daily_data_json = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [
        nextQuery,
        resolved.displayName,
        resolved.country,
        resolved.latitude,
        resolved.longitude,
        nextStart,
        nextEnd,
        rangeData.avgTemp,
        rangeData.minTemp,
        rangeData.maxTemp,
        JSON.stringify(rangeData.daily),
        nextNotes,
        id
      ]
    );

    const updated = get(`SELECT * FROM weather_records WHERE id = ?`, [id]);
    res.json({ ...updated, daily_data: JSON.parse(updated.daily_data_json) });
  } catch (err) {
    next(err);
  }
});

// 2.1 CRUD — DELETE
app.delete('/api/records/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = run(`DELETE FROM weather_records WHERE id = ?`, [id]);
  if (result.changes === 0) return res.status(404).json({ error: 'Weather record not found.' });
  res.json({ deleted: true, id });
});

// 2.3 Data Export (JSON, CSV, XML, Markdown, PDF)
app.get('/api/export', (req, res) => {
  const format = String(req.query.format || 'json').toLowerCase();
  const records = all(`SELECT * FROM weather_records ORDER BY id DESC`);

  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="weather-records.csv"');
    return res.send(toCsv(records));
  }
  if (format === 'xml') {
    res.setHeader('Content-Type', 'application/xml');
    res.setHeader('Content-Disposition', 'attachment; filename="weather-records.xml"');
    return res.send(toXml(records));
  }
  if (format === 'markdown' || format === 'md') {
    res.setHeader('Content-Type', 'text/markdown');
    res.setHeader('Content-Disposition', 'attachment; filename="weather-records.md"');
    return res.send(toMarkdown(records));
  }
  if (format === 'pdf') {
    return streamPdf(records, res);
  }

  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="weather-records.json"');
  return res.send(
    JSON.stringify(records.map((r) => ({ ...r, daily_data: JSON.parse(r.daily_data_json) })), null, 2)
  );
});

// Grounded AI Weather Copilot (Gemini 2.5 Flash + deterministic telemetry fallback)
function buildFallbackCopilot(question, ctx) {
  const q = String(question || '').toLowerCase();
  const loc = ctx?.location || 'this location';
  const temp = ctx?.tempDisplay || `${ctx?.tempC ?? '--'}°C`;
  const cond = ctx?.condition || 'current conditions';
  const rain = ctx?.rainProbToday ?? 0;
  const wind = ctx?.windKmh ?? 0;
  const aqi = ctx?.usAqi;

  if (q.includes('wear') || q.includes('cloth') || q.includes('outfit')) {
    const advice =
      (ctx?.tempC ?? 22) >= 30
        ? 'lightweight breathable cotton, sunglasses, and SPF 30+ sunscreen'
        : (ctx?.tempC ?? 22) <= 12
          ? 'thermal base layers, a warm mid-layer, and a windproof outer jacket'
          : 'comfortable smart-casual layers with a light overshirt for evening breezes';
    return `In ${loc} (${temp}, ${cond}), go with ${advice}.${rain >= 35 ? ` Also pack a compact umbrella (${rain}% rain chance).` : ''}`;
  }
  if (q.includes('umbrella') || q.includes('rain')) {
    return rain >= 40
      ? `Yes — bring an umbrella in ${loc}. Today's peak precipitation probability is ${rain}% under ${cond}.`
      : `Low rain risk in ${loc} (${rain}% max probability today), so you can travel light.`;
  }
  if (q.includes('drone') || q.includes('cycl') || q.includes('wind') || q.includes('run')) {
    return wind >= 28 || rain >= 50
      ? `Use caution for cycling/drones in ${loc}: winds are ${wind} km/h with ${rain}% rain risk.`
      : `Good outdoor conditions in ${loc}: winds are steady at ${wind} km/h, ${temp}, and ${aqi != null ? `US AQI ${aqi}` : 'clean visibility'}.`;
  }
  return `Live telemetry for ${loc}: ${temp} (${cond}), wind ${wind} km/h, max rain probability ${rain}%${aqi != null ? `, US AQI ${aqi}` : ''}. Ideal for planning outdoor stops around peak daylight hours.`;
}

app.post('/api/copilot', async (req, res) => {
  const { question, telemetry } = req.body || {};
  if (!question || !String(question).trim()) {
    return res.status(400).json({ error: 'Please ask a weather or travel question.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    try {
      const prompt = `You are WeatherPulse Copilot, a concise travel & meteorology assistant. Answer strictly using this live telemetry JSON in 2-3 practical sentences:\n${JSON.stringify(telemetry || {})}\n\nUser question: ${question}`;
      const gemRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: 220 }
          })
        }
      );
      if (gemRes.ok) {
        const gemJson = await gemRes.json();
        const text = gemJson?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) {
          return res.json({ answer: text, engine: 'Gemini 2.5 Flash (Live Server API)' });
        }
      }
    } catch {
      // Fall back cleanly
    }
  }

  return res.json({
    answer: buildFallbackCopilot(question, telemetry),
    engine: 'Grounded Local Telemetry Engine'
  });
});

// Global Error Handler
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  res.status(status).json({ error: err.message || 'Internal server error.' });
});

if (!process.env.VERCEL) {
  ensureDatabase().then(() => {
    app.listen(PORT, () => {
      console.log(`WeatherPulse Full-Stack API listening at http://localhost:${PORT}`);
    });
  });
}

export default app;
