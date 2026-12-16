// screens/sales.jsx — buyer enquiry form (no login: online at /enquire, or on a sales-office tablet) and the buyer enquiry tracker.
// Enquiries go to the enquiry server when one is reachable (server/index.js); otherwise they are kept on this device.
import React from 'react';
import { Btn, Field, Ico, Kpi, PageHead, Seg } from '../components/ui';
import { apiFetch, checkServer, getApiConfig, setApiConfig, trimUrl } from '../lib/api';
import { cleanMobile, csvEscape, downloadBlob, fmtDate, slug, validMobile } from '../lib/data';

const STAGES = [['new', 'New'], ['contacted', 'Contacted'], ['visit', 'Site visit'], ['negotiation', 'Negotiation'], ['eoi', 'EOI / token'], ['booked', 'Booked'], ['lost', 'Lost'], ['optout', 'Opted out']];
const STAGE_LABEL = Object.fromEntries(STAGES);
const STAGE_TONE = { new: 'b-pending', contacted: 'b-pending', visit: 'b-amber', negotiation: 'b-amber', eoi: 'b-amber', booked: 'b-yes', lost: 'b-no', optout: 'b-no' };
const CONTACT = [['email', 'Email'], ['phone', 'Phone call'], ['whatsapp', 'WhatsApp']];
const CONTACT_LABEL = Object.fromEntries(CONTACT);
const BUDGETS = ['Up to ₹5 Cr', '₹5–8 Cr', '₹8–12 Cr', '₹12–20 Cr', 'Above ₹20 Cr', 'Prefer not to say'];
const TIMELINES = ['Ready to buy now', 'Within 3 months', '3–12 months', 'Just exploring'];
const SOURCES = ['Referral from a society member', 'Broker / channel partner', 'Bank or wealth manager', 'Preview event', 'LinkedIn', 'Instagram / Facebook', 'Google', 'Newspaper or hoarding', 'Other'];
const MANUAL_SOURCES = ['Walk-in at sales office', 'Phone enquiry', ...SOURCES];
const DEFAULT_UNITS = '3 BHK, 4 BHK, 5 BHK / duplex';
const CONSENT_ERR = 'Please tick the consent box so we are allowed to contact you.';
const STAFF_CONSENT_ERR = 'Confirm that this person agreed to be contacted. Without their consent, don\'t add them.';

const leadId = e => 'L-' + String(e.id).replace(/-/g, '').slice(-5).toUpperCase();
const withDefaults = p => ({ name: '', location: '', rera: '', company: '', email: '', units: DEFAULT_UNITS, ...(p || {}) });
const unitList = p => String(p.units || '').split(',').map(x => x.trim()).filter(Boolean);
const consentText = p => `I agree that ${p.company || 'the developer'} may contact me by my chosen method about ${p.name || 'this project'}. I can withdraw this consent at any time by replying STOP${p.email ? ` or writing to ${p.email}` : ''}.`;
const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const isOpen = e => !['booked', 'lost', 'optout'].includes(e.stage);
const formLink = () => `${location.origin}${location.pathname.replace(/\/(enquire\/?)?$/, '')}/enquire`;

const blankForm = () => ({ name: '', email: '', mobile: '', contact: 'email', unit: '', budget: '', timeline: '', source: '', message: '', consent: false, website: '' });

function checkForm(f) {
  const mobile = cleanMobile(f.mobile), email = String(f.email || '').trim();
  if (!f.name.trim()) return { err: 'Please enter your name.' };
  if (f.contact === 'email' && !validEmail(email)) return { err: 'Please enter a valid email address, or choose another way to be contacted.' };
  if (f.contact !== 'email' && !validMobile(mobile)) return { err: 'Please enter a valid 10-digit Indian mobile number, or choose email.' };
  if (email && !validEmail(email)) return { err: 'That email address does not look right.' };
  if (f.mobile && !validMobile(mobile)) return { err: 'That mobile number does not look right. Use 10 digits.' };
  if (!f.consent) return { err: CONSENT_ERR };
  return { ok: { name: f.name.trim(), email, mobile: f.mobile ? mobile : '', contact: f.contact, unit: f.unit, budget: f.budget, timeline: f.timeline, source: f.source, message: f.message.trim() } };
}

// ── one interface over the server and on-device storage ──
function useEnquiryStore(s, a, { staff } = {}) {
  const [cfg, setCfg] = React.useState(getApiConfig);
  const [mode, setMode] = React.useState('checking'); // checking | remote | local
  const [project, setProject] = React.useState(null);
  const [list, setList] = React.useState(null);
  const [error, setError] = React.useState('');
  const [authed, setAuthed] = React.useState(false);

  const load = React.useCallback(async c => {
    try { setProject(withDefaults(await apiFetch(c, '/api/project'))); } catch (e) { setError(e.message); }
    if (!staff) return;
    if (!c.key) { setAuthed(false); setList(null); return; }
    try { setList(await apiFetch(c, '/api/enquiries', { staff: true })); setAuthed(true); setError(''); }
    catch (e) { if (e.status === 401) { setAuthed(false); setList(null); setError('The staff key was not accepted. Enter it again.'); } else setError(e.message); }
  }, [staff]);

  React.useEffect(() => {
    let live = true;
    setMode('checking');
    checkServer(cfg).then(h => { if (!live) return; setMode(h ? 'remote' : 'local'); if (h) load(cfg); });
    return () => { live = false; };
  }, [cfg, load]);
  React.useEffect(() => {
    if (mode !== 'remote' || !staff || !authed) return;
    const t = setInterval(() => load(cfg), 30000);
    return () => clearInterval(t);
  }, [mode, staff, authed, cfg, load]);

  const remote = mode === 'remote';
  const run = async (fn, okMsg) => { try { await fn(); await load(cfg); return { ok: true, msg: okMsg }; } catch (e) { if (e.status === 401) setAuthed(false); return { err: e.message }; } };
  const stamp = via => ({ consentAt: Date.now(), consentVia: via });

  return {
    mode, remote, cfg, error, authed,
    project: remote ? (project || withDefaults()) : withDefaults(s.salesProject),
    enquiries: remote ? (list || []) : (s.enquiries || []),
    canRead: remote ? authed : true,
    refresh: () => remote && load(cfg),
    connect: (url, key) => { const c = { url: trimUrl(url), key: key.trim() }; setApiConfig(c); setError(''); setCfg(c); },
    disconnect: () => { setApiConfig({ url: cfg.url, key: '' }); setCfg({ url: cfg.url, key: '' }); },
    // visitor submits the form
    submit: async f => {
      const r = checkForm(f);
      if (r.err) return r;
      if (remote) { try { await apiFetch(cfg, '/api/enquiries', { method: 'POST', body: { ...r.ok, consent: true, website: f.website } }); return { ok: true }; } catch (e) { return { err: e.message }; } }
      a.addEnquiry({ ...r.ok, consentText: consentText(withDefaults(s.salesProject)), ...stamp('Enquiry form (ticked by the enquirer)') }, 'enquiry form');
      return { ok: true };
    },
    // staff record a walk-in or introduction
    addByStaff: async f => {
      const r = checkForm(f);
      if (r.err) return { err: r.err === CONSENT_ERR ? STAFF_CONSENT_ERR : r.err };
      if (remote) return run(() => apiFetch(cfg, '/api/enquiries', { method: 'POST', staff: true, body: { ...r.ok, consent: true } }));
      a.addEnquiry({ ...r.ok, consentText: consentText(withDefaults(s.salesProject)), ...stamp(`Recorded by staff (${f.source || 'source not given'})`) }, 'added by staff');
      return { ok: true };
    },
    update: async (e, patch) => {
      if (remote) return run(() => apiFetch(cfg, `/api/enquiries/${e.id}`, { method: 'PATCH', staff: true, body: patch }));
      const p = { ...patch };
      if (patch.stage === 'optout' && e.stage !== 'optout') p.optedOutAt = Date.now();
      if (patch.stage && patch.stage !== 'optout') p.optedOutAt = null;
      a.updateEnquiry(e.id, p, patch.stage !== e.stage ? `Enquiry ${leadId(e)} moved to ${STAGE_LABEL[patch.stage]}` : undefined);
      return { ok: true };
    },
    erase: async e => {
      if (remote) return run(() => apiFetch(cfg, `/api/enquiries/${e.id}`, { method: 'DELETE', staff: true }));
      a.eraseEnquiry(e.id); return { ok: true };
    },
    saveProject: async p => {
      if (remote) return run(() => apiFetch(cfg, '/api/project', { method: 'PUT', staff: true, body: p }));
      a.setSalesProject(p); return { ok: true };
    },
  };
}

function Select({ value, onChange, options, placeholder }) {
  return <span className="field-box"><select className="sel-plain" value={value} onChange={e => onChange(e.target.value)}><option value="">{placeholder || 'Select…'}</option>{options.map(o => <option key={o} value={o}>{o}</option>)}</select></span>;
}

function EnquiryFields({ f, set, p, sources }) {
  const units = unitList(p);
  return (
    <>
      <Field label="Full name" value={f.name} onChange={v => set({ ...f, name: v })} placeholder="Your name" />
      <Field label="How should we contact you?"><Seg value={f.contact} onChange={v => set({ ...f, contact: v })} options={CONTACT} /></Field>
      <div className="form-grid">
        <Field label={`Email${f.contact === 'email' ? '' : ' (optional)'}`} type="email" value={f.email} onChange={v => set({ ...f, email: v })} placeholder="name@example.com" />
        <Field label={`Mobile${f.contact === 'email' ? ' (optional)' : ''}`} type="tel" prefix="+91" value={f.mobile} onChange={v => set({ ...f, mobile: v })} placeholder="10-digit number" />
      </div>
      {units.length > 0 && <Field label="Home you're interested in"><Seg value={f.unit} onChange={v => set({ ...f, unit: f.unit === v ? '' : v })} options={units.map(u => [u, u])} /></Field>}
      <div className="form-grid">
        <Field label="Budget"><Select value={f.budget} onChange={v => set({ ...f, budget: v })} options={BUDGETS} /></Field>
        <Field label="When are you looking to buy?"><Select value={f.timeline} onChange={v => set({ ...f, timeline: v })} options={TIMELINES} /></Field>
      </div>
      <Field label="How did you hear about us?"><Select value={f.source} onChange={v => set({ ...f, source: v })} options={sources} /></Field>
      <label className="field"><span className="field-label">Anything else? (optional)</span><textarea className="ta" rows="3" value={f.message} onChange={e => set({ ...f, message: e.target.value })} placeholder="Floor preference, parking, questions…"></textarea></label>
    </>
  );
}

// ── no-login enquiry form, at /enquire or #enquire ──
function EnquiryPage({ s, a }) {
  const st = useEnquiryStore(s, a);
  const p = st.project;
  const [f, setF] = React.useState(blankForm);
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  React.useEffect(() => { document.title = `${p.name || 'Project'} · Enquiry`; }, [p.name]);
  React.useEffect(() => { if (!done) return; const t = setTimeout(() => { setDone(false); setF(blankForm()); }, 20000); return () => clearTimeout(t); }, [done]);
  const submit = async e => {
    e.preventDefault(); if (busy) return;
    setBusy(true); const r = await st.submit(f); setBusy(false);
    if (r.err) { setErr(r.err); return; }
    setErr(''); setDone(true); window.scrollTo(0, 0);
  };
  if (st.mode === 'checking') return <div className="login-wrap enq-wrap"><div className="login-main enq-loading"><p className="muted">Loading…</p></div></div>;
  return (
    <div className="login-wrap enq-wrap">
      <div className="login-side">
        <div className="brand"><div className="brand-mark"><Ico n="building" s={22} c="#fff" /></div><div><b>{p.company || 'Punarvikas'}</b><span>New homes</span></div></div>
        <div>
          <span className="eyebrow light">Register your interest</span>
          <h1>{p.name || 'New residential project'}</h1>
          {p.location && <p>{p.location}</p>}
          {unitList(p).length > 0 && <ul className="login-points">{unitList(p).map(u => <li key={u}><Ico n="check" s={18} c="#fff" w={2.4} /> {u}</li>)}</ul>}
        </div>
        <div className="enq-rera">{p.rera ? <>MahaRERA registration no. <b>{p.rera}</b><br /><span>Available at maharera.maharashtra.gov.in</span></> : <span>MahaRERA registration details will be shown here.</span>}</div>
      </div>
      <div className="login-main">
        <div className="login-card enq-card">
          {done ? (
            <div className="login-form enq-done">
              <div className="enq-tick"><Ico n="check" s={34} c="#0F7E68" w={2.6} /></div>
              <h2>Thank you, we've got your details</h2>
              <p className="muted">{`Our team will contact you by ${CONTACT_LABEL[f.contact].toLowerCase()} about ${p.name || 'the project'}. You can withdraw your consent at any time by replying STOP${p.email ? ` or writing to ${p.email}` : ''}.`}</p>
              <Btn kind="primary" icon="plus" onClick={() => { setDone(false); setF(blankForm()); }}>Start a new enquiry</Btn>
              <p className="footnote">This form clears itself in 20 seconds, so the next visitor can't see your details.</p>
            </div>
          ) : (
            <form className="login-form" onSubmit={submit} noValidate>
              <h2>Enquire about {p.name || 'this project'}</h2>
              <p className="muted">Share your details and we'll send the brochure, floor plans and prices.</p>
              <EnquiryFields f={f} set={setF} p={p} sources={SOURCES} />
              <label className="enq-hp" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={e => setF({ ...f, website: e.target.value })} /></label>
              <label className="enq-consent"><input type="checkbox" checked={f.consent} onChange={e => setF({ ...f, consent: e.target.checked })} /><span>{consentText(p)}</span></label>
              {err && <div className="login-err" role="alert">{err}</div>}
              <Btn kind="primary" type="submit" icon="send" disabled={busy}>{busy ? 'Sending…' : 'Send enquiry'}</Btn>
              <p className="footnote">We use these details only to respond to this enquiry about {p.name || 'the project'}. We don't share them with anyone else.</p>
            </form>
          )}
        </div>
      </div>
      <a className="enq-staff" href="./" onClick={e => { e.preventDefault(); if (/\/enquire\/?$/.test(location.pathname)) location.href = location.pathname.replace(/enquire\/?$/, ''); else location.hash = ''; }}>Staff sign-in</a>
    </div>
  );
}

// ── tracker for the PMC / sales team ──
function exportEnquiries(p, s, list) {
  const head = ['Lead ID', 'Date', 'Name', 'Email', 'Mobile', 'Preferred contact', 'Unit interest', 'Budget', 'Timeline', 'Source', 'Stage', 'Next action', 'Next action date', 'Owner', 'Notes', 'Message', 'Consent given at', 'Consent captured via', 'Consent text', 'Opted out at'];
  const lines = [head.join(',')];
  list.forEach(e => lines.push([leadId(e), new Date(e.createdAt).toLocaleString('en-IN'), e.name, e.email, e.mobile, CONTACT_LABEL[e.contact] || '', e.unit, e.budget, e.timeline, e.source, STAGE_LABEL[e.stage] || e.stage, e.next, e.nextDate, e.owner, e.notes, e.message,
    e.consentAt ? new Date(e.consentAt).toLocaleString('en-IN') : '', e.consentVia, e.consentText, e.optedOutAt ? new Date(e.optedOutAt).toLocaleString('en-IN') : ''].map(csvEscape).join(',')));
  downloadBlob('﻿' + lines.join('\n'), `${slug(p.name || s.society.name)}-buyer-enquiries.csv`, 'text/csv');
}

function Msg({ r }) { return r && r.err ? <div className="login-err">{r.err}</div> : null; }

function ServerPanel({ st, close }) {
  const [url, setUrl] = React.useState(st.cfg.url);
  const [key, setKey] = React.useState('');
  return (
    <div className="panel">
      <div className="panel-head"><h2>Enquiry server</h2><Btn small icon="x" onClick={close}>Close</Btn></div>
      <p className="muted">{st.remote ? (st.authed ? 'Connected. Enquiries from the online form arrive here.' : 'The server was found. Enter the staff key to see and manage enquiries.') : 'No enquiry server was found, so enquiries are kept on this device only. Enter the server address to collect enquiries online.'}</p>
      <div className="form-grid">
        <Field label="Server address" value={url} onChange={setUrl} placeholder="Blank = this website, or https://enquiries.example.com" hint="Leave blank when the app is opened from the server's own address." />
        <Field label="Staff key" type="password" value={key} onChange={setKey} placeholder={st.cfg.key ? 'Saved · enter a new key to replace it' : 'The STAFF_TOKEN set on the server'} />
      </div>
      {st.error && <div className="login-err">{st.error}</div>}
      <div className="row-gap" style={{ justifyContent: 'flex-start' }}>
        <Btn kind="primary" icon="check" onClick={() => st.connect(url, key || st.cfg.key)}>Connect</Btn>
        {st.cfg.key && <Btn icon="lock" onClick={st.disconnect}>Forget staff key on this device</Btn>}
      </div>
    </div>
  );
}

function ProjectPanel({ st, close }) {
  const [p, setP] = React.useState(st.project);
  const [r, setR] = React.useState(null);
  const save = async () => { const x = await st.saveProject(p); if (x.err) setR(x); else close(); };
  return (
    <div className="panel">
      <div className="panel-head"><h2>Project details on the enquiry form</h2><Btn small icon="x" onClick={close}>Close</Btn></div>
      <div className="form-grid">
        <Field label="Project name" value={p.name} onChange={v => setP({ ...p, name: v })} placeholder="e.g. Sea Breeze Residences" />
        <Field label="Location" value={p.location} onChange={v => setP({ ...p, location: v })} placeholder="e.g. Carter Road, Bandra West" />
        <Field label="MahaRERA registration no." value={p.rera} onChange={v => setP({ ...p, rera: v })} placeholder="P51800000000" hint="Shown on the form. Required on all project advertising." />
        <Field label="Developer / company" value={p.company} onChange={v => setP({ ...p, company: v })} placeholder="Name shown in the consent text" />
        <Field label="Contact email for opt-outs" type="email" value={p.email} onChange={v => setP({ ...p, email: v })} placeholder="sales@example.com" />
        <Field label="Home types (comma-separated)" value={p.units} onChange={v => setP({ ...p, units: v })} placeholder={DEFAULT_UNITS} />
      </div>
      <div className="mini-label">Consent text visitors will tick</div>
      <p className="muted enq-quote">{consentText(p)}</p>
      <Msg r={r} />
      <div className="row-gap" style={{ justifyContent: 'flex-start' }}><Btn kind="primary" icon="check" onClick={save}>Save</Btn></div>
    </div>
  );
}

function ManualEnquiry({ st, close }) {
  const [f, setF] = React.useState({ ...blankForm(), contact: 'phone' });
  const [r, setR] = React.useState(null);
  const save = async () => { const x = await st.addByStaff(f); if (x.err) setR(x); else close(); };
  return (
    <div className="panel">
      <div className="panel-head"><h2>Add an enquiry</h2><Btn small icon="x" onClick={close}>Close</Btn></div>
      <p className="muted">For walk-ins, phone enquiries and introductions from brokers or bankers. Add someone only if they've agreed to be contacted.</p>
      <EnquiryFields f={f} set={setF} p={st.project} sources={MANUAL_SOURCES} />
      <label className="enq-consent"><input type="checkbox" checked={f.consent} onChange={e => setF({ ...f, consent: e.target.checked })} /><span>This person agreed to the consent text below, and I've told them how to withdraw it.<br /><em>{consentText(st.project)}</em></span></label>
      <Msg r={r} />
      <div className="row-gap" style={{ justifyContent: 'flex-start' }}><Btn kind="primary" icon="check" onClick={save}>Add enquiry</Btn></div>
    </div>
  );
}

function EnquiryEditor({ e, st, close }) {
  const [d, setD] = React.useState({ stage: e.stage, next: e.next || '', nextDate: e.nextDate || '', owner: e.owner || '', notes: e.notes || '' });
  const [r, setR] = React.useState(null);
  const save = async () => { const x = await st.update(e, d); if (x.err) setR(x); else close(); };
  const erase = async () => { if (!confirm(`Erase all details of ${e.name} (${leadId(e)})? Do this when they ask for their data to be deleted. This can't be undone.`)) return; const x = await st.erase(e); if (x.err) setR(x); else close(); };
  const contactLine = [e.email, e.mobile && '+91 ' + e.mobile].filter(Boolean).join(' · ');
  return (
    <div className="panel">
      <div className="panel-head"><h2>{`${e.name} · ${leadId(e)}`}</h2><Btn small icon="x" onClick={close}>Close</Btn></div>
      <dl className="terms">
        <dt>Contact</dt><dd>{contactLine || '—'}</dd>
        <dt>Prefers</dt><dd>{CONTACT_LABEL[e.contact] || '—'}</dd>
        <dt>Interested in</dt><dd>{[e.unit, e.budget, e.timeline].filter(Boolean).join(' · ') || '—'}</dd>
        <dt>Source</dt><dd>{e.source || '—'}</dd>
        <dt>Received</dt><dd>{new Date(e.createdAt).toLocaleString('en-IN')}</dd>
      </dl>
      {e.message && <p className="notice-body">{e.message}</p>}
      {d.stage === 'optout' ? <div className="login-err">Opted out. Don't contact this person again. Erase their details if they ask.</div> : (
        <div className="row-gap" style={{ justifyContent: 'flex-start' }}>
          {e.email && <a className="btn btn-ghost btn-sm" href={`mailto:${e.email}`}><Ico n="send" s={16} /><span>Email</span></a>}
          {e.mobile && e.contact !== 'email' && <a className="btn btn-ghost btn-sm" href={`tel:+91${e.mobile}`}><Ico n="bell" s={16} /><span>Call</span></a>}
          {e.mobile && e.contact === 'whatsapp' && <a className="btn btn-wa btn-sm" target="_blank" rel="noopener" href={`https://wa.me/91${e.mobile}`}><Ico n="share" s={16} /><span>WhatsApp</span></a>}
        </div>
      )}
      <Field label="Stage"><Seg value={d.stage} onChange={v => setD({ ...d, stage: v })} options={STAGES} /></Field>
      <div className="form-grid">
        <Field label="Next action" value={d.next} onChange={v => setD({ ...d, next: v })} placeholder="e.g. Send floor plans, book site visit" />
        <Field label="Next action date" type="date" value={d.nextDate} onChange={v => setD({ ...d, nextDate: v })} />
        <Field label="Owner" value={d.owner} onChange={v => setD({ ...d, owner: v })} placeholder="Who on the team is handling it" />
      </div>
      <label className="field"><span className="field-label">Notes</span><textarea className="ta" rows="3" value={d.notes} onChange={ev => setD({ ...d, notes: ev.target.value })} placeholder="Objections, family decision-makers, financing…"></textarea></label>
      <details className="enq-consent-rec"><summary>Consent record</summary><p className="muted">{`${e.consentVia || '—'}, ${e.consentAt ? new Date(e.consentAt).toLocaleString('en-IN') : '—'}`}</p><p className="muted enq-quote">{e.consentText || '—'}</p>{e.optedOutAt && <p className="muted">{`Opted out ${new Date(e.optedOutAt).toLocaleString('en-IN')}`}</p>}</details>
      <Msg r={r} />
      <div className="row-gap" style={{ justifyContent: 'flex-start' }}><Btn kind="primary" icon="check" onClick={save}>Save</Btn><Btn icon="trash" onClick={erase}>Erase on request</Btn></div>
    </div>
  );
}

function Enquiries({ s, a, openForm }) {
  const st = useEnquiryStore(s, a, { staff: true });
  const p = st.project;
  const all = st.enquiries;
  const [panel, setPanel] = React.useState(null);
  const [sel, setSel] = React.useState(null);
  const [f, setF] = React.useState('open');
  const [q, setQ] = React.useState('');
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => { if (st.mode === 'remote' && !st.authed && st.cfg.key === '') setPanel('server'); }, [st.mode, st.authed, st.cfg.key]);
  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = Date.now() - 7 * 864e5;
  const list = all.filter(e => f === 'all' || (f === 'open' ? isOpen(e) : e.stage === f))
    .filter(e => !q || [e.name, e.email, e.mobile, e.source, leadId(e)].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((x, y) => y.createdAt - x.createdAt);
  const selected = sel != null && all.find(e => e.id === sel);
  const later = ['visit', 'negotiation', 'eoi', 'booked'];
  const reached = all.filter(e => later.includes(e.stage)).length;
  const copyLink = () => { navigator.clipboard && navigator.clipboard.writeText(formLink()).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); };
  const status = st.mode === 'checking' ? <span className="badge b-pending">Checking server…</span>
    : st.remote ? <span className={`badge ${st.authed ? 'b-yes' : 'b-amber'}`}>{st.authed ? 'Online · server' : 'Server · staff key needed'}</span>
    : <span className="badge b-pending">On this device only</span>;
  return (
    <div className="page">
      <PageHead title="Buyer enquiries" sub="Enquiries for the sale flats, with consent records. Collect them on the enquiry form, or add walk-ins and introductions yourself.">
        <Btn icon="screen" onClick={openForm}>Open form on this device</Btn>
        <Btn icon="plus" disabled={!st.canRead} onClick={() => { setSel(null); setPanel('add'); }}>Add enquiry</Btn>
        <Btn icon="download" disabled={!all.length} onClick={() => exportEnquiries(p, s, list)}>Export CSV</Btn>
      </PageHead>
      <div className="enq-status">
        {status}
        {st.remote && <span className="enq-link"><span className="muted">Public form:</span> <a href={formLink()} target="_blank" rel="noopener">{formLink()}</a> <button className="linkbtn" onClick={copyLink}>{copied ? 'Copied' : 'Copy link'}</button></span>}
        {st.remote && st.authed && <button className="linkbtn" onClick={st.refresh}>Refresh</button>}
        <button className="linkbtn" onClick={() => setPanel('server')}>Server settings</button>
      </div>
      {!st.remote && st.mode === 'local' && <div className="quorum">Enquiries are saved on this device only, so the form works only on this device. Connect an enquiry server to collect enquiries online.</div>}
      {st.remote && (s.enquiries || []).length > 0 && <div className="quorum">{`${s.enquiries.length} older enquiries are saved on this device, not on the server. Export them from a device without the server, or keep this device's backup.`}</div>}
      {st.canRead && (!p.name || !p.rera) && panel !== 'project' && <div className="quorum">Add the project name and MahaRERA number before you share the enquiry form. <button className="linkbtn" onClick={() => setPanel('project')}>Set project details</button></div>}
      {panel === 'server' && <ServerPanel st={st} close={() => setPanel(null)} />}
      {panel === 'project' && <ProjectPanel key={st.mode} st={st} close={() => setPanel(null)} />}
      {panel === 'add' && <ManualEnquiry st={st} close={() => setPanel(null)} />}
      {selected && <EnquiryEditor key={selected.id} e={selected} st={st} close={() => setSel(null)} />}
      {st.canRead && st.mode !== 'checking' && <>
        <div className="kpis">
          <Kpi label="Open enquiries" value={all.filter(isOpen).length} sub={`${all.filter(e => e.createdAt >= weekAgo).length} new this week`} />
          <Kpi label="Reached site visit" value={reached} sub={all.length ? `${Math.round((reached / all.length) * 100)}% of all enquiries` : ''} />
          <Kpi label="Booked" value={all.filter(e => e.stage === 'booked').length} tone="up" />
          <Kpi label="Follow-ups due" value={all.filter(e => isOpen(e) && e.nextDate && e.nextDate <= today).length} sub="today or overdue" />
        </div>
        <div className="toolbar">
          <Seg value={f} onChange={setF} options={[['open', 'Open'], ['all', 'All'], ...STAGES]} />
          <div className="row-gap" style={{ margin: 0, flexWrap: 'nowrap' }}>
            <div className="search"><Ico n="search" s={18} /><input placeholder="Search name, email, mobile…" value={q} onChange={e => setQ(e.target.value)} /></div>
            {panel !== 'project' && <Btn small icon="sliders" onClick={() => setPanel('project')}>Project</Btn>}
          </div>
        </div>
        {all.length === 0 ? <div className="empty"><Ico n="home" s={40} c="var(--primary)" /><h3>No enquiries yet</h3><p>{st.remote ? 'Share the public form link, or add walk-ins yourself.' : 'Open the form on a tablet at the sales office or a preview event, or add walk-ins yourself.'}</p></div>
          : list.length === 0 ? <div className="empty"><h3>No enquiries match</h3><p>Try another stage or search.</p></div> : (
            <div className="table-wrap"><table className="tbl">
              <thead><tr><th>Name</th><th>Stage</th><th>Interest</th><th>Source</th><th>Next action</th><th>Received</th></tr></thead>
              <tbody>{list.map(e => {
                const due = isOpen(e) && e.nextDate && e.nextDate <= today;
                return (
                  <tr key={e.id} onClick={() => { setPanel(null); setSel(e.id); window.scrollTo(0, 0); }}>
                    <td><b>{e.name}</b><span className="sub-area">{`${leadId(e)} · ${CONTACT_LABEL[e.contact] || ''}`}</span></td>
                    <td><span className={`badge ${STAGE_TONE[e.stage] || 'b-pending'}`}>{STAGE_LABEL[e.stage] || e.stage}</span></td>
                    <td>{[e.unit, e.budget].filter(Boolean).join(' · ') || '—'}</td>
                    <td>{e.source || '—'}</td>
                    <td className={due ? 'enq-due' : ''}>{e.next || '—'}{e.nextDate && <span className="sub-area">{fmtDate(e.nextDate)}{due ? ' · due' : ''}</span>}</td>
                    <td>{fmtDate(new Date(e.createdAt).toISOString())}</td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
      </>}
      <p className="footnote">{st.remote ? 'Enquiries are stored on the enquiry server. Only someone with the staff key can see or change them.' : 'Enquiries are stored on this device with the rest of the society\'s data and are included in backups. Only signed-in committee or PMC users can see this list.'}</p>
    </div>
  );
}

export { EnquiryPage, Enquiries, consentText, STAGES };
