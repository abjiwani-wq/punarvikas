// lib/api.js — connection to the Punarvikas enquiry server (server/index.js)
// Address: blank means the site the app is served from. Set at build time with VITE_API_URL, or in the app (Buyer enquiries → Server).
const API_KEY = 'srm_api';

function getApiConfig() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(API_KEY)) || {}; } catch (e) {}
  return { url: saved.url ?? (import.meta.env.VITE_API_URL || ''), key: saved.key || '' };
}
function setApiConfig(cfg) { try { cfg ? localStorage.setItem(API_KEY, JSON.stringify(cfg)) : localStorage.removeItem(API_KEY); } catch (e) {} }

const trimUrl = u => String(u || '').trim().replace(/\/+$/, '');

async function apiFetch(cfg, path, { method = 'GET', body, staff, timeout = 8000 } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(trimUrl(cfg.url) + path, {
      method, signal: ctl.signal, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(staff && cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}) },
    });
    const type = r.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await r.json() : null;
    if (!r.ok) { const e = new Error((data && data.error) || `Server error (${r.status})`); e.status = r.status; throw e; }
    if (!data) { const e = new Error('Not an enquiry server.'); e.status = 0; throw e; }
    return data;
  } catch (e) {
    if (e.name === 'AbortError') { const x = new Error('The server took too long to answer.'); x.status = 0; throw x; }
    if (e.status === undefined) { const x = new Error('Could not reach the server. Check the internet connection.'); x.status = 0; throw x; }
    throw e;
  } finally { clearTimeout(t); }
}

async function checkServer(cfg) {
  try { const h = await apiFetch(cfg, '/api/health', { staff: true, timeout: 5000 }); return h && h.service === 'punarvikas-enquiries' ? h : null; } catch (e) { return null; }
}

export { getApiConfig, setApiConfig, apiFetch, checkServer, trimUrl };

// A staff connect link (…/#connect=<key>) saves the key on this device, then removes it from the address bar.
function consumeConnectLink() {
  const m = /^#connect=([A-Za-z0-9_\-+/=.]{24,200})$/.exec(location.hash);
  if (!m) return false;
  setApiConfig({ url: '', key: decodeURIComponent(m[1]) });
  try { sessionStorage.setItem('srm_just_connected', '1'); localStorage.setItem('srm_route', 'enquiries'); } catch (e) {}
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}
const appBase = cfg => trimUrl(cfg.url) || (location.origin + location.pathname.replace(/\/(enquire\/?)?$/, '').replace(/\/index\.html$/, '')).replace(/\/+$/, '');
const staffLink = cfg => `${appBase(cfg)}/#connect=${cfg.key}`;

export { consumeConnectLink, appBase, staffLink };
