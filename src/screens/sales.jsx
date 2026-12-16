// screens/sales.jsx — buyer enquiry form (no login, for the sales office or a preview event) and the buyer enquiry tracker
import React from 'react';
import { Btn, Field, Ico, Kpi, PageHead, Seg } from '../components/ui';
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

const leadId = e => 'L-' + String(e.id).slice(-5);
const projectOf = s => ({ name: '', location: '', rera: '', company: '', email: '', units: DEFAULT_UNITS, ...(s.salesProject || {}) });
const unitList = p => String(p.units || '').split(',').map(x => x.trim()).filter(Boolean);
const consentText = p => `I agree that ${p.company || 'the developer'} may contact me by my chosen method about ${p.name || 'this project'}. I can withdraw this consent at any time by replying STOP${p.email ? ` or writing to ${p.email}` : ''}.`;
const validEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const isOpen = e => !['booked', 'lost', 'optout'].includes(e.stage);

const blankForm = () => ({ name: '', email: '', mobile: '', contact: 'email', unit: '', budget: '', timeline: '', source: '', message: '', consent: false });

function checkForm(f) {
  const mobile = cleanMobile(f.mobile), email = String(f.email || '').trim();
  if (!f.name.trim()) return { err: 'Please enter your name.' };
  if (f.contact === 'email' && !validEmail(email)) return { err: 'Please enter a valid email address, or choose another way to be contacted.' };
  if (f.contact !== 'email' && !validMobile(mobile)) return { err: 'Please enter a valid 10-digit Indian mobile number, or choose email.' };
  if (email && !validEmail(email)) return { err: 'That email address does not look right.' };
  if (f.mobile && !validMobile(mobile)) return { err: 'That mobile number does not look right. Use 10 digits.' };
  if (!f.consent) return { err: 'Please tick the consent box so we are allowed to contact you.' };
  return { ok: { name: f.name.trim(), email, mobile: f.mobile ? mobile : '', contact: f.contact, unit: f.unit, budget: f.budget, timeline: f.timeline, source: f.source, message: f.message.trim() } };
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

// ── no-login enquiry form, opened at #enquire ──
function EnquiryPage({ s, a }) {
  const p = projectOf(s);
  const [f, setF] = React.useState(blankForm);
  const [err, setErr] = React.useState('');
  const [done, setDone] = React.useState(false);
  React.useEffect(() => { document.title = `${p.name || 'Project'} · Enquiry`; }, [p.name]);
  React.useEffect(() => { if (!done) return; const t = setTimeout(() => { setDone(false); setF(blankForm()); }, 20000); return () => clearTimeout(t); }, [done]);
  const submit = e => {
    e.preventDefault();
    const r = checkForm(f);
    if (r.err) { setErr(r.err); return; }
    a.addEnquiry({ ...r.ok, consentText: consentText(p), consentAt: Date.now(), consentVia: 'Enquiry form (ticked by the enquirer)' }, 'enquiry form');
    setErr(''); setDone(true); window.scrollTo(0, 0);
  };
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
              <label className="enq-consent"><input type="checkbox" checked={f.consent} onChange={e => setF({ ...f, consent: e.target.checked })} /><span>{consentText(p)}</span></label>
              {err && <div className="login-err" role="alert">{err}</div>}
              <Btn kind="primary" type="submit" icon="send">Send enquiry</Btn>
              <p className="footnote">We use these details only to respond to this enquiry about {p.name || 'the project'}. We don't share them with anyone else.</p>
            </form>
          )}
        </div>
      </div>
      <a className="enq-staff" href="#" onClick={e => { e.preventDefault(); location.hash = ''; }}>Staff sign-in</a>
    </div>
  );
}

// ── tracker for the PMC / sales team ──
function exportEnquiries(s, list) {
  const head = ['Lead ID', 'Date', 'Name', 'Email', 'Mobile', 'Preferred contact', 'Unit interest', 'Budget', 'Timeline', 'Source', 'Stage', 'Next action', 'Next action date', 'Owner', 'Notes', 'Message', 'Consent given at', 'Consent captured via', 'Consent text', 'Opted out at'];
  const lines = [head.join(',')];
  list.forEach(e => lines.push([leadId(e), new Date(e.createdAt).toLocaleString('en-IN'), e.name, e.email, e.mobile, CONTACT_LABEL[e.contact] || '', e.unit, e.budget, e.timeline, e.source, STAGE_LABEL[e.stage] || e.stage, e.next, e.nextDate, e.owner, e.notes, e.message,
    e.consentAt ? new Date(e.consentAt).toLocaleString('en-IN') : '', e.consentVia, e.consentText, e.optedOutAt ? new Date(e.optedOutAt).toLocaleString('en-IN') : ''].map(csvEscape).join(',')));
  downloadBlob('﻿' + lines.join('\n'), `${slug(projectOf(s).name || s.society.name)}-buyer-enquiries.csv`, 'text/csv');
}

function ProjectPanel({ s, a, close }) {
  const [p, setP] = React.useState(projectOf(s));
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
      <div className="row-gap" style={{ justifyContent: 'flex-start' }}><Btn kind="primary" icon="check" onClick={() => { a.setSalesProject(p); close(); }}>Save</Btn></div>
    </div>
  );
}

function ManualEnquiry({ s, a, close }) {
  const p = projectOf(s);
  const [f, setF] = React.useState({ ...blankForm(), contact: 'phone' });
  const [err, setErr] = React.useState('');
  const save = () => {
    const r = checkForm(f);
    if (r.err) { setErr(r.err.replace('Please tick the consent box so we are allowed to contact you.', 'Confirm that this person agreed to be contacted. Without their consent, don\'t add them.')); return; }
    a.addEnquiry({ ...r.ok, consentText: consentText(p), consentAt: Date.now(), consentVia: `Recorded by staff (${f.source || 'source not given'})` }, 'added by staff');
    close();
  };
  return (
    <div className="panel">
      <div className="panel-head"><h2>Add an enquiry</h2><Btn small icon="x" onClick={close}>Close</Btn></div>
      <p className="muted">For walk-ins, phone enquiries and introductions from brokers or bankers. Add someone only if they've agreed to be contacted.</p>
      <EnquiryFields f={f} set={setF} p={p} sources={MANUAL_SOURCES} />
      <label className="enq-consent"><input type="checkbox" checked={f.consent} onChange={e => setF({ ...f, consent: e.target.checked })} /><span>This person agreed to the consent text below, and I've told them how to withdraw it.<br /><em>{consentText(p)}</em></span></label>
      {err && <div className="login-err">{err}</div>}
      <div className="row-gap" style={{ justifyContent: 'flex-start' }}><Btn kind="primary" icon="check" onClick={save}>Add enquiry</Btn></div>
    </div>
  );
}

function EnquiryEditor({ e, a, close }) {
  const [d, setD] = React.useState({ stage: e.stage, next: e.next || '', nextDate: e.nextDate || '', owner: e.owner || '', notes: e.notes || '' });
  const save = () => {
    const patch = { ...d };
    if (d.stage === 'optout' && e.stage !== 'optout') patch.optedOutAt = Date.now();
    if (d.stage !== 'optout') patch.optedOutAt = null;
    a.updateEnquiry(e.id, patch, d.stage !== e.stage ? `Enquiry ${leadId(e)} moved to ${STAGE_LABEL[d.stage]}` : undefined);
    close();
  };
  const erase = () => { if (confirm(`Erase all details of ${e.name} (${leadId(e)})? Do this when they ask for their data to be deleted. It can't be recovered after you leave this screen.`)) { a.eraseEnquiry(e.id); close(); } };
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
      <div className="row-gap" style={{ justifyContent: 'flex-start' }}><Btn kind="primary" icon="check" onClick={save}>Save</Btn><Btn icon="trash" onClick={erase}>Erase on request</Btn></div>
    </div>
  );
}

function Enquiries({ s, a, openForm }) {
  const p = projectOf(s);
  const all = s.enquiries || [];
  const [panel, setPanel] = React.useState(null);
  const [sel, setSel] = React.useState(null);
  const [f, setF] = React.useState('open');
  const [q, setQ] = React.useState('');
  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = Date.now() - 7 * 864e5;
  const list = all.filter(e => f === 'all' || (f === 'open' ? isOpen(e) : e.stage === f))
    .filter(e => !q || [e.name, e.email, e.mobile, e.source, leadId(e)].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((x, y) => y.createdAt - x.createdAt);
  const selected = sel != null && all.find(e => e.id === sel);
  const reached = st => all.filter(e => ['visit', 'negotiation', 'eoi', 'booked'].slice(['visit', 'negotiation', 'eoi', 'booked'].indexOf(st)).includes(e.stage)).length;
  return (
    <div className="page">
      <PageHead title="Buyer enquiries" sub="Enquiries for the sale flats, with consent records. Collect them on the enquiry form, or add walk-ins and introductions yourself.">
        <Btn icon="screen" onClick={openForm}>Open enquiry form</Btn>
        <Btn icon="plus" onClick={() => { setSel(null); setPanel('add'); }}>Add enquiry</Btn>
        <Btn icon="download" disabled={!all.length} onClick={() => exportEnquiries(s, list)}>Export CSV</Btn>
      </PageHead>
      {(!p.name || !p.rera) && panel !== 'project' && <div className="quorum">Add the project name and MahaRERA number before you share the enquiry form. <button className="linkbtn" onClick={() => setPanel('project')}>Set project details</button></div>}
      <div className="kpis">
        <Kpi label="Open enquiries" value={all.filter(isOpen).length} sub={`${all.filter(e => e.createdAt >= weekAgo).length} new this week`} />
        <Kpi label="Reached site visit" value={reached('visit')} sub={all.length ? `${Math.round((reached('visit') / all.length) * 100)}% of all enquiries` : ''} />
        <Kpi label="Booked" value={all.filter(e => e.stage === 'booked').length} tone="up" />
        <Kpi label="Follow-ups due" value={all.filter(e => isOpen(e) && e.nextDate && e.nextDate <= today).length} sub="today or overdue" />
      </div>
      {panel === 'project' && <ProjectPanel s={s} a={a} close={() => setPanel(null)} />}
      {panel === 'add' && <ManualEnquiry s={s} a={a} close={() => setPanel(null)} />}
      {selected && <EnquiryEditor key={selected.id} e={selected} a={a} close={() => setSel(null)} />}
      <div className="toolbar">
        <Seg value={f} onChange={setF} options={[['open', 'Open'], ['all', 'All'], ...STAGES]} />
        <div className="row-gap" style={{ margin: 0, flexWrap: 'nowrap' }}>
          <div className="search"><Ico n="search" s={18} /><input placeholder="Search name, email, mobile…" value={q} onChange={e => setQ(e.target.value)} /></div>
          {panel !== 'project' && <Btn small icon="sliders" onClick={() => setPanel('project')}>Project</Btn>}
        </div>
      </div>
      {all.length === 0 ? <div className="empty"><Ico n="users" s={40} c="var(--primary)" /><h3>No enquiries yet</h3><p>Open the enquiry form on a tablet at the sales office or a preview event, or add walk-ins yourself.</p></div>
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
      <p className="footnote">Enquiries are stored on this device with the rest of the society's data and are included in backups. Only signed-in committee or PMC users can see this list.</p>
    </div>
  );
}

export { EnquiryPage, Enquiries, consentText, STAGES };
