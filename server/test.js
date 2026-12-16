// server/test.js — run with `npm run test:server`
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './index.js';

const KEY = 'test-staff-key-0123456789abcdef';
let base, server, dir;
const req = (path, { method = 'GET', body, staff, origin } = {}) => fetch(base + path, {
  method, body: body && JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', ...(staff ? { Authorization: `Bearer ${staff === true ? KEY : staff}` } : {}), ...(origin ? { Origin: origin } : {}) },
});
const good = { name: 'Asha Rao', contact: 'email', email: 'asha@example.com', mobile: '+91 98200 00000', unit: '4 BHK', consent: true };

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pv-'));
  const app = createApp({ staffToken: KEY, dataDir: dir, staticDir: join(dir, 'none'), rateMax: 6, allowedOrigins: 'https://app.example.com' });
  server = app.server; await app.ready;
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

test('refuses a weak staff token', () => { assert.throws(() => createApp({ staffToken: 'short' })); });

test('staff project update; public read', async () => {
  assert.equal((await req('/api/project', { method: 'PUT', body: { name: 'X' } })).status, 401);
  const r = await req('/api/project', { method: 'PUT', staff: true, body: { name: 'Sea Breeze', rera: 'P51800099999', company: 'UB', email: 'sales@example.com', evil: 'x' } });
  assert.equal(r.status, 200);
  const p = await (await req('/api/project')).json();
  assert.equal(p.name, 'Sea Breeze'); assert.equal(p.evil, undefined);
});

test('public submit needs consent and valid contact; stores server-side consent text', async () => {
  let r = await req('/api/enquiries', { method: 'POST', body: { ...good, consent: false } });
  assert.equal(r.status, 400);
  r = await req('/api/enquiries', { method: 'POST', body: { ...good, contact: 'whatsapp', mobile: '123' } });
  assert.equal(r.status, 400);
  r = await req('/api/enquiries', { method: 'POST', body: { ...good, consentText: 'forged', stage: 'booked', id: 'x' } });
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { ok: true });
  const list = await (await req('/api/enquiries', { staff: true })).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].stage, 'new'); assert.equal(list[0].mobile, '9820000000');
  assert.match(list[0].consentText, /^I agree that UB may contact me .* Sea Breeze\./);
});

test('listing, editing and erasing need the staff key', async () => {
  assert.equal((await req('/api/enquiries')).status, 401);
  assert.equal((await req('/api/enquiries', { staff: 'wrong-key-wrong-key-wrong-key' })).status, 401);
  const [e] = await (await req('/api/enquiries', { staff: true })).json();
  assert.equal((await req(`/api/enquiries/${e.id}`, { method: 'PATCH', body: { stage: 'visit' } })).status, 401);
  let r = await req(`/api/enquiries/${e.id}`, { method: 'PATCH', staff: true, body: { stage: 'optout', notes: 'asked to stop', name: 'changed' } });
  const u = await r.json();
  assert.equal(u.stage, 'optout'); assert.ok(u.optedOutAt); assert.equal(u.name, 'Asha Rao');
  assert.equal((await req(`/api/enquiries/${e.id}`, { method: 'PATCH', staff: true, body: { stage: 'nope' } })).status, 400);
  assert.equal((await req(`/api/enquiries/${e.id}`, { method: 'DELETE' })).status, 401);
  assert.equal((await req(`/api/enquiries/${e.id}`, { method: 'DELETE', staff: true })).status, 200);
  assert.equal((await (await req('/api/enquiries', { staff: true })).json()).length, 0);
});

test('staff can add an enquiry; honeypot and rate limit stop floods', async () => {
  const r = await req('/api/enquiries', { method: 'POST', staff: true, body: { ...good, source: 'Walk-in at sales office' } });
  assert.equal(r.status, 201); assert.match((await r.json()).consentVia, /Recorded by staff/);
  assert.equal((await req('/api/enquiries', { method: 'POST', body: { ...good, website: 'spam.example' } })).status, 201);
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await req('/api/enquiries', { method: 'POST', body: good })).status);
  assert.ok(codes.includes(429));
  assert.equal((await (await req('/api/enquiries', { staff: true })).json()).length, 1 + codes.filter(c => c === 201).length);
});

test('CORS only for allowed origins', async () => {
  assert.equal((await req('/api/health', { origin: 'https://app.example.com' })).headers.get('access-control-allow-origin'), 'https://app.example.com');
  assert.equal((await req('/api/health', { origin: 'https://evil.example' })).headers.get('access-control-allow-origin'), null);
});

test('static path traversal is blocked', async () => {
  const r = await fetch(base + '/..%2f..%2fetc%2fpasswd');
  assert.notEqual(r.status, 200);
});

test('creates a staff key when none is set and keeps it across restarts', async () => {
  const d = await mkdtemp(join(tmpdir(), 'pv-key-'));
  const saved = process.env.STAFF_TOKEN; delete process.env.STAFF_TOKEN;
  try {
    const one = createApp({ dataDir: d }), two = createApp({ dataDir: d });
    assert.ok(one.staffToken.length >= 24);
    assert.equal(one.staffToken, two.staffToken);
  } finally { if (saved !== undefined) process.env.STAFF_TOKEN = saved; await rm(d, { recursive: true, force: true }); }
});
