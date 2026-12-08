// Dedicated test PostgreSQL only. Exercises the actual hosted command; no AI calls.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {spawn, type ChildProcess} from 'node:child_process';
import {createRequire} from 'node:module';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import type {PgPoolLike} from '../src/core/postgres_store.ts';

const url = process.env.TEST_DATABASE_URL;
if (!url || process.env.TMA_RUN_PG_TEST !== '1') throw new Error('Dedicated TEST_DATABASE_URL and TMA_RUN_PG_TEST=1 required');
const {Pool} = createRequire(import.meta.url)('pg') as {Pool: new(opts: Record<string, unknown>) => PgPoolLike};
const admin = new Pool({connectionString: url});
const schema = 'translator_hosted_test_' + crypto.randomUUID().replace(/-/g, '');
let child: ChildProcess | undefined;
try {
  await admin.query(`CREATE SCHEMA ${schema}`);
  const database = new URL(url);
  database.searchParams.set('options', `-c search_path=${schema}`);
  const portProbe = net.createServer();
  await new Promise<void>(resolve => portProbe.listen(0, '127.0.0.1', resolve));
  const port = (portProbe.address() as net.AddressInfo).port;
  await new Promise<void>((resolve, reject) => portProbe.close(error => error ? reject(error) : resolve()));
  child = spawn('npm', ['run', 'start:hosted'], {
    detached: true, stdio: 'ignore',
    env: {...process.env, DATABASE_URL: database.href, TMA_BETA_DB_INIT: '1',
      NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port),
      TELEGRAM_BOT_TOKEN: '12345:local-test-token', BETA_TELEGRAM_USER_IDS: '101',
      LLM_API_KEY: 'fixture-local-only', LLM_BASE_URL: 'https://127.0.0.1:1/v1'},
  });
  let spawnError: Error | undefined;
  child.on('error', error => { spawnError = error; });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (spawnError) throw spawnError;
    assert.equal(child.exitCode, null, 'Hosted process exited before readiness');
    try {
      const response = await fetch(base + '/readyz', {signal: AbortSignal.timeout(1000)});
      if (response.ok) {
        assert.deepEqual(await response.json(), {ok: true, database: true, live_llm_verified: false});
        ready = true;
        break;
      }
    } catch { /* Wait for migration and listening socket. */ }
    await delay(200);
  }
  assert.ok(ready, 'Hosted command did not become ready');
  assert.equal((await fetch(base + '/healthz')).status, 200);
  const page = await fetch(base + '/work-translator');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /draftRuInput/);
  assert.equal((await fetch(base + '/api/v1/work-translator/translate', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}',
  })).status, 401);
  const tables = await admin.query<{count: number}>(
    'SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema=$1 AND table_name IN ($2,$3)',
    [schema, 'translator_beta_users', 'translator_beta_requests'],
  );
  assert.equal(tables.rows[0]?.count, 2, 'Hosted startup did not initialize the isolated schema');
  console.log('PASS: hosted migration, database readiness, client path and unauthenticated API rejection; no live AI calls');
} finally {
  if (child?.pid) {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* Already stopped. */ }
    for (let attempt = 0; attempt < 25 && child.exitCode === null && child.signalCode === null; attempt++) await delay(200);
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* Process group stopped. */ }
  }
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
}
