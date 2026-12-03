import { Database } from 'bun:sqlite';
import { timingSafeEqual } from 'node:crypto';
import { correction, assetId } from './correction';

const config = await Bun.file(process.env.CONFIG_PATH ?? '/run/config.json').json();
if (!config.apiKey || !config.webhookSecret || typeof config.dryRun !== 'boolean') throw new Error('Invalid configuration');
const db = new Database(process.env.DB_PATH ?? '/data/jobs.sqlite', { create: true });
db.exec(`PRAGMA journal_mode=WAL;
  CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, attempts INTEGER DEFAULT 0, next INTEGER DEFAULT 0, status TEXT DEFAULT 'pending');
  CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY, asset TEXT, at TEXT, result TEXT, details TEXT);`);
function log(id: string, result: string, details: unknown) {
  db.query('INSERT INTO history(asset,at,result,details) VALUES(?,?,?,?)').run(id, new Date().toISOString(), result, JSON.stringify(details));
  console.log(JSON.stringify({ assetId: id, result }));
}
async function api(id: string, body?: object) {
  const response = await fetch(`${config.immichUrl}/api/assets/${id}`, {
    method: body ? 'PUT' : 'GET', headers: { 'x-api-key': config.apiKey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Immich HTTP ${response.status}`);
  return response.json();
}
let busy = false;
async function work() {
  if (busy) return;
  busy = true;
  try {
    const job = db.query("SELECT * FROM jobs WHERE status='pending' AND next<=? ORDER BY next LIMIT 1").get(Date.now()) as any;
    if (!job) return;
    try {
      const before = await api(job.id);
      const proposed = correction(before);
      if (proposed) {
        log(job.id, config.dryRun ? 'dry-run' : 'before-update', { before, proposed });
        if (!config.dryRun) {
          await api(job.id, { dateTimeOriginal: proposed });
          const after = await api(job.id);
          if (after.exifInfo?.timeZone !== 'UTC+5:30' || Date.parse(after.exifInfo.dateTimeOriginal) !== Date.parse(proposed) || after.localDateTime !== before.localDateTime) throw new Error('Verification failed');
          log(job.id, 'updated', { localDateTime: after.localDateTime, exifInfo: after.exifInfo });
        }
      } else log(job.id, 'skipped', {});
      db.query("UPDATE jobs SET status='done' WHERE id=?").run(job.id);
    } catch (error) {
      const attempts = job.attempts + 1;
      db.query('UPDATE jobs SET attempts=?,next=?,status=? WHERE id=?').run(attempts, Date.now() + Math.min(3600000, 5000 * 2 ** attempts), attempts >= 8 ? 'failed' : 'pending', job.id);
      log(job.id, attempts >= 8 ? 'failed' : 'retry', { error: String(error), attempts });
    }
  } finally { busy = false; }
}
const server = Bun.serve({
  port: Number(process.env.PORT ?? 8080), maxRequestBodySize: 1024 * 1024,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') return Response.json({ ok: true });
    if (path !== '/webhook' || request.method !== 'POST') return new Response('Not found', { status: 404 });
    const supplied = Buffer.from(request.headers.get('authorization') ?? '');
    const expected = Buffer.from(`Bearer ${config.webhookSecret}`);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return new Response('Unauthorized', { status: 401 });
    let id: string | null;
    try { id = assetId(await request.json()); } catch { return new Response('Invalid event', { status: 400 }); }
    if (!id) return new Response(null, { status: 204 });
    // Persist before acknowledging. Duplicate pending events coalesce; later extractions recheck metadata.
    db.query("INSERT INTO jobs(id) VALUES(?) ON CONFLICT(id) DO UPDATE SET status='pending',attempts=0,next=0 WHERE jobs.status IN ('done','failed')").run(id);
    return new Response(null, { status: 202 });
  },
});
console.log(JSON.stringify({ listening: server.port }));
const timer = setInterval(() => { work().catch(error => console.error(String(error))); }, 1000);
process.on('SIGTERM', async () => { clearInterval(timer); await server.stop(); while (busy) await Bun.sleep(100); db.close(); process.exit(0); });
