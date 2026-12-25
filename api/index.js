import app, { ensureDatabase } from '../backend/server.js';

export default async function handler(req, res) {
  await ensureDatabase();
  return app(req, res);
}
