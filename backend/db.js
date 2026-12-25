import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import initSqlJs from 'sql.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL ? '/tmp/weatherpulse-data' : path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'weather.sqlite');

let db = null;
let initPromise = null;

function resolveWasmBinary() {
  const candidates = [];
  try {
    candidates.push(require.resolve('sql.js/dist/sql-wasm.wasm'));
  } catch {
    // ignore
  }
  candidates.push(
    path.join(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    path.join(__dirname, 'node_modules/sql.js/dist/sql-wasm.wasm'),
    path.join(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm')
  );
  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      return fs.readFileSync(p);
    }
  }
  return null;
}

export async function initDatabase() {
  if (db) return db;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const wasmBinary = resolveWasmBinary();
    const SQL = await initSqlJs(wasmBinary ? { wasmBinary } : undefined);

    db = fs.existsSync(DB_PATH)
      ? new SQL.Database(fs.readFileSync(DB_PATH))
      : new SQL.Database();

    db.run(`
      CREATE TABLE IF NOT EXISTS weather_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        input_query TEXT NOT NULL,
        resolved_location TEXT NOT NULL,
        country TEXT DEFAULT '',
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        avg_temp_c REAL,
        min_temp_c REAL,
        max_temp_c REAL,
        daily_data_json TEXT NOT NULL,
        notes TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
    `);
    persist();
    return db;
  })();

  return initPromise;
}

function persist() {
  if (!db) return;
  try {
    const binary = db.export();
    fs.writeFileSync(DB_PATH, Buffer.from(binary));
  } catch (err) {
    console.warn('SQLite persist warning:', err.message);
  }
}

export function all(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

export function get(sql, params = []) {
  return all(sql, params)[0] || null;
}

export function run(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  stmt.step();
  stmt.free();
  const changes = db.getRowsModified();
  const idRow = get('SELECT last_insert_rowid() AS id');
  persist();
  return { changes, lastInsertRowid: idRow?.id };
}
