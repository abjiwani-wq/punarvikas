// server/index.js — Punarvikas enquiry server. Serves the built app (dist/) and a small JSON API:
//   GET    /api/health              public   liveness check
//   GET    /api/project             public   project details shown on the enquiry form
//   PUT    /api/project             staff    update project details
//   POST   /api/enquiries           public   submit an enquiry (consent required); staff may also add one
//   GET    /api/enquiries           staff    list enquiries
//   PATCH  /api/enquiries/:id       staff    update stage, next action, owner, notes
//   DELETE /api/enquiries/:id       staff    erase an enquiry (data deletion request)
// Staff requests carry "Authorization: Bearer <STAFF_TOKEN>". No dependencies beyond Node 18+.
import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));

export const CONTACT = ['email', 'phone', 'whatsapp'];
export const STAGES = ['new', 'contacted', 'visit', 'negotiation', 'eoi', 'booked', 'lost', 'optout'];
const PROJECT_FIELDS = { name: 120, location: 200, rera: 40, company: 120, email: 120, units: 200 };
const DEFAULT_PROJECT = { name: '', location: '', rera: '', company: '', email: '', units: '3 BHK, 4 BHK, 5 BHK / duplex' };

export const consentText = p => `I agree that ${p.company || 'the developer'} may contact me by my chosen method about ${p.name || 'this project'}. I can withdraw this consent at any time by replying STOP${p.email ? ` or writing to ${p.email}` : ''}.`;
const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 120;
const cleanMobile = v => { let d = String(v || '').replace(/\D/g, ''); if (d.length === 12 && d.startsWith('91')) d = d.slice(2); if (d.length === 11 && d.startsWith('0')) d = d.slice(1); return d; };
const validMobile = m => /^[6-9][0-9]{9}$/.test(m);
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const isDate = v => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v);

export function validateEnquiry(b) {
  if (!b || typeof b !== 'object') return { err: 'Invalid request.' };
  const e = {
    name: str(b.name, 100), email: str(b.email, 120), mobile: b.mobile ? cleanMobile(b.mobile) : '', contact: CONTACT.includes(b.contact) ? b.contact : null,
    unit: str(b.unit, 60), budget: str(b.budget, 60), timeline: str(b.timeline, 60), source: str(b.source, 80), message: str(b.message, 1000),
  };
  if (!e.name) return { err: 'Please enter your name.' };
  if (!e.contact) return { err: 'Choose how you would like to be contacted.' };
  if (e.contact === 'email' && !validEmail(e.email)) return { err: 'Please enter a valid email address, or choose another way to be contacted.' };
  if (e.contact !== 'email' && !validMobile(e.mobile)) return { err: 'Please enter a valid 10-digit Indian mobile number, or choose email.' };
  if (e.email && !validEmail(e.email)) return { err: 'That email address does not look right.' };
  if (e.mobile && !validMobile(e.mobile)) return { err: 'That mobile number does not look right. Use 10 digits.' };
  if (b.consent !== true) return { err: 'Please tick the consent box so we are allowed to contact you.' };
  return { ok: e };
}

// ── storage: two JSON files, written atomically, one write at a time ──
function makeStore(dir) {
  const files = { enquiries: join(dir, 'enquiries.json'), project: join(dir, 'project.json') };
  let chain = Promise.resolve();
  const read = async (k, dflt) => { try { return JSON.parse(await readFile(files[k], 'utf8')); } catch (e) { if (e.code === 'ENOENT') return dflt; throw e; } };
  const write = async (k, v) => { const tmp = `${files[k]}.${process.pid}.tmp`; await writeFile(tmp, JSON.stringify(v, null, 1)); await rename(tmp, files[k]); };
  // Every read-modify-write runs in sequence, so concurrent requests can't overwrite each other.
  const tx = fn => { const run = chain.then(fn); chain = run.catch(() => {}); return run; };
  return {
    init: () => mkdir(dir, { recursive: true }),
    project: async () => ({ ...DEFAULT_PROJECT, ...(await read('project', {})) }),
    setProject: patch => tx(async () => { const p = { ...DEFAULT_PROJECT, ...(await read('project', {})), ...patch }; await write('project', p); return p; }),
    list: () => read('enquiries', []),
    add: e => tx(async () => { const l = await read('enquiries', []); l.unshift(e); await write('enquiries', l); return e; }),
    update: (id, fn) => tx(async () => { const l = await read('enquiries', []); const i = l.findIndex(x => x.id === id); if (i < 0) return null; l[i] = fn(l[i]); await write('enquiries', l); return l[i]; }),
    remove: id => tx(async () => { const l = await read('enquiries', []); const n = l.filter(x => x.id !== id); if (n.length === l.length) return false; await write('enquiries', n); return true; }),
  };
}

// ── rate limit for the public form: per client, sliding window ──
function makeLimiter(max, windowMs) {
  const hits = new Map();
  setInterval(() => { const cut = Date.now() - windowMs; for (const [k, v] of hits) { const r = v.filter(t => t > cut); r.length ? hits.set(k, r) : hits.delete(k); } }, windowMs).unref();
  return key => { const now = Date.now(); const r = (hits.get(key) || []).filter(t => t > now - windowMs); if (r.length >= max) { hits.set(key, r); return false; } r.push(now); hits.set(key, r); return true; };
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

// With no STAFF_TOKEN set, make a key once and keep it beside the data, so it survives restarts.
function staffTokenFile(dir) {
  const f = join(dir, 'staff-key.txt');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  mkdirSync(dir, { recursive: true });
  const k = randomBytes(24).toString('hex');
  writeFileSync(f, k + '\n', { mode: 0o600 });
  return k;
}

export function createApp(opts = {}) {
  const dataDir = resolve(opts.dataDir ?? process.env.DATA_DIR ?? join(HERE, 'data'));
  const token = opts.staffToken ?? process.env.STAFF_TOKEN ?? staffTokenFile(dataDir);
  if (token.length < 24) throw new Error('STAFF_TOKEN must be a random secret of at least 24 characters. Leave it unset and the server makes one for you.');
  const tokenHash = createHash('sha256').update(token).digest();
  const store = makeStore(dataDir);
  const staticDir = resolve(opts.staticDir ?? process.env.STATIC_DIR ?? join(HERE, '..', 'dist'));
  const origins = String(opts.allowedOrigins ?? process.env.ALLOWED_ORIGINS ?? '').split(',').map(x => x.trim()).filter(Boolean);
  const trustProxy = opts.trustProxy ?? process.env.TRUST_PROXY === '1';
  const limit = makeLimiter(opts.rateMax ?? 10, opts.rateWindowMs ?? 60 * 60 * 1000);

  const isStaff = req => { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return false; return timingSafeEqual(createHash('sha256').update(m[1]).digest(), tokenHash); };
  const clientKey = req => (trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || 'unknown';

  const headers = (req, extra = {}) => {
    const h = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN', ...extra };
    const o = req.headers.origin;
    if (o && (origins.includes('*') || origins.includes(o))) { h['Access-Control-Allow-Origin'] = o; h.Vary = 'Origin'; h['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'; h['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS'; h['Access-Control-Max-Age'] = '600'; }
    return h;
  };
  const send = (req, res, code, body) => { res.writeHead(code, headers(req, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })); res.end(JSON.stringify(body)); };
  const readBody = req => new Promise((ok, fail) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 16 * 1024) { fail(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { fail(Object.assign(new Error('bad json'), { status: 400 })); } });
    req.on('error', fail);
  });

  async function api(req, res, path) {
    const staff = isStaff(req);
    const needStaff = () => { send(req, res, 401, { error: 'Staff key missing or wrong.' }); return false; };
    if (path === '/api/health' && req.method === 'GET') return send(req, res, 200, { ok: true, service: 'punarvikas-enquiries', staff });

    if (path === '/api/project') {
      if (req.method === 'GET') return send(req, res, 200, await store.project());
      if (req.method === 'PUT') {
        if (!staff) return needStaff();
        const b = await readBody(req); const patch = {};
        for (const [k, max] of Object.entries(PROJECT_FIELDS)) if (k in b) patch[k] = str(b[k], max);
        if (patch.email && !validEmail(patch.email)) return send(req, res, 400, { error: 'The opt-out email does not look right.' });
        return send(req, res, 200, await store.setProject(patch));
      }
    }

    if (path === '/api/enquiries') {
      if (req.method === 'GET') { if (!staff) return needStaff(); return send(req, res, 200, await store.list()); }
      if (req.method === 'POST') {
        if (!staff && !limit(clientKey(req))) return send(req, res, 429, { error: 'Too many enquiries from this connection. Please try again later.' });
        const b = await readBody(req);
        if (!staff && b.website) return send(req, res, 201, { ok: true }); // honeypot: bots fill the hidden field
        const v = validateEnquiry(b);
        if (v.err) return send(req, res, 400, { error: staff ? v.err.replace('Please tick the consent box so we are allowed to contact you.', 'Confirm that this person agreed to be contacted.') : v.err });
        const p = await store.project();
        // The consent wording is taken from the server's project details, never from the request.
        const e = { ...v.ok, id: randomUUID(), createdAt: Date.now(), stage: 'new', next: '', nextDate: '', owner: '', notes: '',
          consentText: consentText(p), consentAt: Date.now(), consentVia: staff ? `Recorded by staff (${v.ok.source || 'source not given'})` : 'Enquiry form (ticked by the enquirer)' };
        await store.add(e);
        return send(req, res, 201, staff ? e : { ok: true });
      }
    }

    const m = /^\/api\/enquiries\/([0-9a-f-]{36})$/.exec(path);
    if (m) {
      if (!staff) return needStaff();
      if (req.method === 'PATCH') {
        const b = await readBody(req); const patch = {};
        if ('stage' in b) { if (!STAGES.includes(b.stage)) return send(req, res, 400, { error: 'Unknown stage.' }); patch.stage = b.stage; }
        if ('next' in b) patch.next = str(b.next, 200);
        if ('nextDate' in b) { const d = str(b.nextDate, 10); if (!isDate(d)) return send(req, res, 400, { error: 'Use a date like 2026-12-31.' }); patch.nextDate = d; }
        if ('owner' in b) patch.owner = str(b.owner, 80);
        if ('notes' in b) patch.notes = str(b.notes, 2000);
        const e = await store.update(m[1], cur => {
          const n = { ...cur, ...patch, updatedAt: Date.now() };
          if (patch.stage === 'optout' && cur.stage !== 'optout') n.optedOutAt = Date.now();
          if (patch.stage && patch.stage !== 'optout') n.optedOutAt = null;
          return n;
        });
        return e ? send(req, res, 200, e) : send(req, res, 404, { error: 'Enquiry not found.' });
      }
      if (req.method === 'DELETE') return (await store.remove(m[1])) ? send(req, res, 200, { ok: true }) : send(req, res, 404, { error: 'Enquiry not found.' });
    }
    return send(req, res, 404, { error: 'Not found.' });
  }

  async function serveStatic(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, headers(req)); return res.end(); }
    let rel; try { rel = normalize(decodeURIComponent(path)).replace(/^([/\\])+/, ''); } catch (e) { res.writeHead(400, headers(req)); return res.end(); }
    let file = resolve(staticDir, rel);
    if (file !== staticDir && !file.startsWith(staticDir + sep)) { res.writeHead(403, headers(req)); return res.end(); }
    let st = await stat(file).catch(() => null);
    // Unknown paths such as /enquire get the app shell; the app decides what to show.
    if (!st || st.isDirectory()) { file = join(staticDir, 'index.html'); st = await stat(file).catch(() => null); }
    if (!st) { res.writeHead(404, headers(req, { 'Content-Type': 'text/plain' })); return res.end('App not built. Run `npm run build` first.'); }
    const hashed = /[\\/]assets[\\/].+-[A-Za-z0-9_-]{8}\.\w+$/.test(file);
    res.writeHead(200, headers(req, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' }));
    if (req.method === 'HEAD') return res.end();
    res.end(await readFile(file));
  }

  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204, headers(req)); return res.end(); }
      if (path.startsWith('/api/')) return await api(req, res, path);
      if (/^\/enquire\/+$/.test(path)) { res.writeHead(301, headers(req, { Location: '/enquire' })); return res.end(); }
      return await serveStatic(req, res, path);
    } catch (e) {
      if (!res.headersSent) send(req, res, e.status || 500, { error: e.status ? e.message : 'Server error.' });
      if (!e.status) console.error(e);
    }
  });
  return { server, ready: store.init(), staffToken: token };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, ready, staffToken } = createApp();
  const port = Number(process.env.PORT || 8080);
  const site = String(process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  ready.then(() => server.listen(port, () => console.log([
    '', 'Punarvikas enquiry server is running.', '',
    `  Enquiry form for buyers:  ${site}/enquire`,
    `  App for staff:            ${site}/`, '',
    '  Staff connect link (keep it private; send it only to your sales team):',
    `  ${site}/#connect=${staffToken}`, '',
  ].join('\n'))));
}
