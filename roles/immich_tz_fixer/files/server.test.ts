import { test, expect } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';

for (const dryRun of [true, false]) test(`webhook authentication, durable queue and correction (dryRun=${dryRun})`, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'immich-tz-test-'));
  const id = 'b6236b35-32ab-4f04-b883-5868d24072ba';
  let updates = 0;
  const asset = { id, type: 'IMAGE', localDateTime: '2026-12-03T12:08:39.100Z', exifInfo: { make: 'DJI', model: 'PP-041', timeZone: 'UTC', dateTimeOriginal: '2026-12-03T12:08:39.100Z' } };
  const api = Bun.serve({ port: 0, async fetch(req) {
    expect(req.headers.get('x-api-key')).toBe('test-key');
    expect(new URL(req.url).pathname).toBe(`/api/assets/${id}`);
    if (req.method === 'PUT') {
      const body = await req.json();
      expect(body).toEqual({ dateTimeOriginal: '2026-12-03T12:08:39.100+05:30' });
      asset.exifInfo.timeZone = 'UTC+5:30';
      asset.exifInfo.dateTimeOriginal = body.dateTimeOriginal;
      updates++;
    }
    return Response.json(asset);
  } });
  await Bun.write(join(dir, 'config.json'), JSON.stringify({ apiKey: 'test-key', webhookSecret: 'test-secret', immichUrl: `http://127.0.0.1:${api.port}`, dryRun }));
  const process = Bun.spawn([Bun.which('bun')!, join(import.meta.dir, 'server.ts')], { env: { ...Bun.env, CONFIG_PATH: join(dir, 'config.json'), DB_PATH: join(dir, 'jobs.sqlite'), PORT: '0' }, stdout: 'pipe', stderr: 'pipe' });
  try {
    const reader = process.stdout.getReader();
    const { value } = await reader.read();
    const port = JSON.parse(new TextDecoder().decode(value).trim()).listening;
    reader.releaseLock();
    const url = `http://127.0.0.1:${port}`;
    const body = JSON.stringify({ type: 'AssetV1', trigger: 'AssetMetadataExtraction', data: { asset: { id } } });
    expect((await fetch(url + '/webhook', { method: 'POST', body })).status).toBe(401);
    for (let i = 0; i < 2; i++) expect((await fetch(url + '/webhook', { method: 'POST', headers: { authorization: 'Bearer test-secret' }, body })).status).toBe(202);
    const db = new Database(join(dir, 'jobs.sqlite'));
    try {
      expect((db.query('SELECT count(*) AS n FROM jobs').get() as any).n).toBe(1);
      for (let n = 0; n < 100; n++) {
        if ((db.query('SELECT status FROM jobs').get() as any).status === 'done') break;
        await Bun.sleep(50);
      }
      expect((db.query('SELECT status FROM jobs').get() as any).status).toBe('done');
      expect(updates).toBe(dryRun ? 0 : 1);
      expect((db.query('SELECT count(*) AS n FROM history').get() as any).n).toBeGreaterThan(0);
    } finally { db.close(); }
  } finally {
    process.kill('SIGTERM'); await process.exited; await api.stop(true); await rm(dir, { recursive: true, force: true });
  }
}, 15000);
