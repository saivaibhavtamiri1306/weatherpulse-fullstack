<div align="center">

# 🌦️ WeatherPulse AI — Full-Stack 3D Weather Intelligence Studio

**PM Accelerator — AI Engineer Intern Technical Assessment (Full Stack: Tech Assessment #1 & #2)**  
Built by **Tamiri Sai Vaibhav** · [GitHub](https://github.com/saivaibhavtamiri1306)

[![Track](https://img.shields.io/badge/Track-Full%20Stack%20(%231%20%26%20%232)-0284c7?style=for-the-badge)](https://pmaccelerator.io)
[![Frontend](https://img.shields.io/badge/React%2018%20%2B%20Vite%20%2B%20Three.js-3D%20WebGL-10b981?style=for-the-badge)](#)
[![Backend](https://img.shields.io/badge/Node.js%20%2B%20Express%20%2B%20SQLite-REST%20API-6366f1?style=for-the-badge)](#)
[![API Keys](https://img.shields.io/badge/Required%20API%20Keys-ZERO-f59e0b?style=for-the-badge)](#api-keys--environment-variables)
[![Deploy](https://img.shields.io/badge/Vercel-Single%20Project%20Ready-000000?style=for-the-badge&logo=vercel)](#deploy-to-vercel)

</div>

> [!TIP]
> **Evaluator Quick-Start:** Clone, run `npm run install:all`, and launch! **Zero paid API keys are required.** Every live weather, geocoding, 3D WebGL model, map, Wikipedia, SQLite CRUD, and 5-format export feature works immediately out of the box.

---

## ✅ Assessment Coverage Matrix (Tech Assessment #1 & #2)

| Requirement | Status | Implementation Highlights |
|---|:---:|---|
| **JS Frontend Framework (#1)** | ✅ | React 18 + Vite 5 + Tailwind CSS + Recharts + Three.js WebGL (Responsive Desktop/Tablet/Mobile) |
| **Universal Location Input (#1)** | ✅ | Cities, Towns, Postal/Zip Codes (`530017`, `10001`), Landmarks (`Taj Mahal`), GPS (`lat, lon`), and Google Maps URLs |
| **Real-Time Weather & Current Location (#1)** | ✅ | 2-Stage Hardware GPS + Wi-Fi + IP fallback, live `watchPosition`, 60s auto-sync, live city timezone clock |
| **5-Day Forecast & Error Handling (1.1 & 1.2)** | ✅ | Thermal-bar 5-day forecast + interactive 24-hour Recharts curve + clear inline error alerts |
| **SQLite Database CRUD (2.1)** | ✅ | Pure-JS `sql.js` (SQLite WASM) with strict location + date-range validation across historical archives (1940+) & 14-day forecasts |
| **Additional API Integrations (2.2)** | ✅ | Interactive Exact-Pin Google Maps + OpenStreetMap + Wikipedia REST Summary API + YouTube Location Guides |
| **Multi-Format Data Export (2.3)** | ✅ | Export saved SQLite records in **JSON, CSV, XML, Markdown, and Multi-Page PDF** |
| **Mandatory App Info** | ✅ | Author name (**Tamiri Sai Vaibhav**) + **About PM Accelerator** modal with official LinkedIn & website links |

---

## ✨ Standout Engineering & UX Features

- **Interactive Three.js 3D Weather Models & 3D Earth Telemetry Globe:** Live WebGL 3D sculptures (Sun, Cratered Moon, Volumetric Clouds, Rain, Lightning Bolt, Snow, Wind Rings) + procedural 3D Earth with an orbiting weather satellite and a pulsing 3D GPS beacon at your exact coordinates.
- **24-Hour Time-Travel Sky Scrubber:** Slide across the next 24 hours to morph temperatures, animated sky canvas, astronomical day/night (`hourly=is_day`), and the city-timezone SVG Solar Trajectory arc.
- **Procedural Web Audio Sky Soundscape:** Synthesizes live rain/wind harmonics directly via Web Audio API with smooth `setTargetAtTime()` volume control.
- **6-Index Micro-Climate Lifestyle Radar:** Computes Laundry Dry Time, Hair Frizz Index, 72h Car Wash Window, Stargazing Clarity, Barometric Sinus Index (`pressure_msl`), and Terrace Dining comfort.
- **Hybrid AI Weather Copilot:** Uses `/api/copilot` (Gemini 2.5 Flash when `GEMINI_API_KEY` is set) or an optional session BYOK key, with a deterministic telemetry fallback and live Context JSON inspector.
- **Exact Current Location Map:** 6-decimal GPS pinning, Street/Satellite/Terrain/OSM Exact Pin layers, live distance readout, **Route From Me**, and a 1-line **Refine Pin** calibrator.

---

## 🏗️ System Architecture

```mermaid
flowchart LR
    UI["React 18 + Vite + Tailwind
Three.js 3D Studio · Recharts · Web Audio"] -->|"/api/*"| API["Express.js REST API
(Local Node / Vercel Serverless)"]
    API --> DB[("SQLite WASM (sql.js)
weather_records")]
    API --> OM["Open-Meteo APIs
Forecast · Archive · AQI"]
    API --> GEO["OpenStreetMap Nominatim
+ Open-Meteo Geocoding"]
    API --> ENRICH["Wikipedia REST API
Google Maps · YouTube"]
    API --> AI["Gemini 2.5 Flash
(Optional + Local Fallback)"]
```

---

## 🔑 API Keys & Environment Variables

| Variable | Required? | Purpose | Fallback Without Key |
|---|:---:|---|---|
| `PORT` | Optional | Local backend port (default `5000`) | Uses `5000` |
| `GEMINI_API_KEY` | Optional | Live Gemini 2.5 Flash in `/api/copilot` | Grounded Local Telemetry Engine |
| `YOUTUBE_API_KEY` | Optional | Live YouTube video thumbnails/embeds | Curated live YouTube search guides + Maps + Wikipedia |

> **Security:** Never commit `.env` files. Only empty placeholders belong in `backend/.env.example`.

---

## 🚀 Run Locally

```bash
# 1. Install all dependencies (root, backend, frontend)
npm run install:all

# 2. Terminal 1 — Start Backend API (http://localhost:5000)
npm run dev:backend

# 3. Terminal 2 — Start Frontend Studio (http://localhost:5173)
npm run dev:frontend
```

---

## ☁️ Deploy to Vercel

1. Push this repository to GitHub.
2. Open [vercel.com/new](https://vercel.com/new) and import your repository.
3. Keep **Root Directory** as `./` and click **Deploy** (`vercel.json` automatically builds `frontend/dist` and bundles `api/index.js` with SQLite WASM & PDFKit fonts).
4. Optional: Add `GEMINI_API_KEY` or `YOUTUBE_API_KEY` in **Project Settings → Environment Variables**.

---

## 📡 REST API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | API status, DB mode & optional key checks |
| `GET` | `/api/weather?q=<query>` or `?lat=&lon=` | Live weather, 24h hourly, 5-day forecast, AQI, Maps, Wikipedia & YouTube |
| `GET` | `/api/records` | Read all saved weather queries from SQLite |
| `POST` | `/api/records` | Validate location + date range, fetch live temps, persist to SQLite |
| `PUT` | `/api/records/:id` | Update saved record & re-fetch live temperatures if location/dates changed |
| `DELETE` | `/api/records/:id` | Delete saved record from SQLite |
| `GET` | `/api/export?format=json\|csv\|xml\|markdown\|pdf` | Download saved database records in 5 formats |
| `POST` | `/api/copilot` | Grounded weather Q&A (Gemini 2.5 Flash or local telemetry engine) |

---

## 📜 Attributions

- Weather, Archive & Air Quality data provided by **[Open-Meteo](https://open-meteo.com/)** (CC-BY 4.0).
- Geocoding & Exact Pin map tiles provided by **© [OpenStreetMap](https://www.openstreetmap.org/copyright)** contributors.
- Location summaries powered by **[Wikipedia REST API](https://en.wikipedia.org/api/rest_v1/)**.
