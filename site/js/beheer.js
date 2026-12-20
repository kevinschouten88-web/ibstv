/* Beheerdersportaal: dashboard, klanten, betalingen en instellingen */
{
const {esc, toast, ask} = UI, F = IBS_fmt, $ = s => document.querySelector(s), DAY = 864e5;
const ST = {trial: ['trial', 'Proefperiode'], active: ['on', 'Actief'], canceled: ['trial', 'Opgezegd'], expired: ['off', 'Verlopen']};
const st = u => ST[u.sub?.status] || ['off', 'Geen'];
const pill = u => `<span class="stat ${st(u)[0]}">${st(u)[1]}</span>`;
const plan = u => u.sub?.plan === 'year' ? 'Per jaar' : u.sub?.plan === 'month' ? 'Per maand' : '–';
const lastSeen = u => Math.max(u.created, ...(u.devices || []).map(d => d.seen || 0));
let filter = {q: '', s: ''};

function gate(){
  const ok = IBS.adminSignedIn();
  $('#gate').hidden = ok; $('#adm').hidden = !ok; $('#aOut').hidden = !ok;
  if(ok) route();
}
$('#aLogin').addEventListener('submit', async e => {
  e.preventDefault(); const v = Object.fromEntries(new FormData(e.target));
  const b = e.target.querySelector('[type=submit]'); b.disabled = true; e.target.querySelector('.err').textContent = '';
  try{ step(await IBS.adminSignIn(v.email || '', v.password || '')); }catch(x){ e.target.querySelector('.err').textContent = x.message; }
  b.disabled = false;
});
$('#aDemo').onclick = () => { IBS.adminDemo(); gate(); };
// Tweede stap: code uit een app (alleen op de echte site)
let mfa = null;
function step(r){
  if(!r || r.step === 'ok' || r.step === 'none'){ $('#aMfa').hidden = true; $('#aLogin').hidden = false; gate(); return; }
  mfa = r; $('#aLogin').hidden = true; $('#aMfa').hidden = false;
  $('#aMfa [data-m=enroll]').hidden = r.step !== 'enroll'; $('#aMfa [data-m=verify]').hidden = r.step !== 'verify';
  if(r.step === 'enroll'){ $('#mfaQr').src = r.qr; $('#mfaSecret').textContent = r.secret.replace(/(.{4})/g, '$1 ').trim(); }
  const c = $('#aMfa [name=code]'); c.value = ''; setTimeout(() => c.focus(), 30);
}
$('#aMfa').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, err = f.querySelector('.err'), b = f.querySelector('[type=submit]'); err.textContent = ''; b.disabled = true;
  try{ step(await IBS.adminVerifyCode(mfa.factorId, f.code.value)); }catch(x){ err.textContent = x.message; }
  b.disabled = false;
});
$('#mfaBack').onclick = () => { IBS.signOut(); $('#aMfa').hidden = true; $('#aLogin').hidden = false; };
$('#aOut').onclick = () => { IBS.adminSignOut(); location.hash = ''; gate(); };
addEventListener('hashchange', () => IBS.adminSignedIn() && route());

async function route(){
  const h = (location.hash || '#dashboard').slice(1), [tab, id] = h.split('-k-');
  const t = ['dashboard', 'klanten', 'betalingen', 'instellingen', 'logboek'].includes(tab) ? tab : 'dashboard';
  document.querySelectorAll('.side nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + t));
  let users;
  try{ users = await IBS.adminUsers(); }catch(x){ $('#view').innerHTML = `<h1>Kan de gegevens niet laden</h1><p class="sub">${esc(x.message)}</p>`; return; }
  if(t === 'klanten' && id) return klant($('#view'), users.find(u => u.id === id));
  V[t]($('#view'), users);
}

const V = {
  async logboek(el){
    const NAMES = {trial7: 'Proefperiode +7 dagen', month: 'Maand gratis', block: 'Geblokkeerd', unblock: 'Gedeblokkeerd', cancel: 'Abonnement opgezegd', delete: 'Account verwijderd', abonnement: 'Abonnement ingesteld', instellingen: 'Prijzen gewijzigd'};
    const STN = {trial: 'proefperiode', active: 'actief', canceled: 'opgezegd', expired: 'verlopen'};
    const det = l => !l.detail ? '' : l.action === 'abonnement' ? `${STN[l.detail.status] || l.detail.status}${l.detail.plan && (l.detail.status === 'active' || l.detail.status === 'canceled') ? ', ' + (l.detail.plan === 'year' ? 'per jaar' : 'per maand') : ''}${l.detail.tot && l.detail.status !== 'expired' ? ', tot ' + F.date(l.detail.tot) : ''}`
      : l.action === 'instellingen' ? `${F.euro(+l.detail.maand)} per maand, ${F.euro(+l.detail.jaar)} per jaar, ${l.detail.proefdagen} proefdagen` : '';
    let log = [];
    try{ log = await IBS.adminLog(); }catch(x){ el.innerHTML = `<h1>Logboek</h1><p class="sub">${esc(x.message)}</p>`; return; }
    el.innerHTML = `<h1>Logboek</h1><p class="sub">Alles wat beheerders aan klanten en instellingen veranderen. Dit kan niemand wijzigen of wissen via de site.</p>
      <div class="panel">${log.map(l => `<div class="item"><div class="tx"><b>${esc(NAMES[l.action] || l.action)}${l.target ? ' · ' + esc(l.target) : ''}</b><small>${esc(det(l))}${det(l) ? ' · ' : ''}${F.when(l.at)} door ${esc(l.admin || 'onbekend')}</small></div></div>`).join('') || '<div class="empty">Nog niets gebeurd.</div>'}</div>`;
  },
  dashboard(el, users){
    const act = users.filter(u => u.sub?.status === 'active'), tri = users.filter(u => u.sub?.status === 'trial');
    const mrr = act.reduce((s, u) => s + (u.sub.plan === 'year' ? u.sub.price / 12 : u.sub.price), 0);
    const since30 = Date.now() - 30 * DAY;
    const newU = users.filter(u => u.created > since30).length, canc = users.filter(u => u.sub?.status === 'canceled').length;
    const paid = users.flatMap(u => u.invoices || []).filter(i => i.date > since30 && !i.refunded).reduce((s, i) => s + i.amount, 0);
    // aanmeldingen per dag, laatste 14 dagen
    const days = Array.from({length: 14}, (_, k) => { const d0 = new Date(); d0.setHours(0, 0, 0, 0); const a = +d0 - (13 - k) * DAY;
      return {a, n: users.filter(u => u.created >= a && u.created < a + DAY).length, lab: new Date(a).toLocaleDateString('nl-NL', {day: 'numeric'})}; });
    const mx = Math.max(1, ...days.map(d => d.n));
    const groups = [['Actief', act.length, '#7EF0C0'], ['Proefperiode', tri.length, '#FFD66E'], ['Opgezegd', canc, '#9686FF'], ['Verlopen', users.filter(u => u.sub?.status === 'expired').length, '#FF4F64']];
    const tot = users.length || 1;
    el.innerHTML = `<h1>${act.length} betalende klanten</h1><p class="sub">Samen goed voor ${F.euro(mrr)} per maand aan abonnementen.</p>
      <div class="kpis">
        <div class="kpi"><small>Omzet per maand (MRR)</small><b>${F.euro(mrr)}</b><span>jaarabonnementen gedeeld door 12</span></div>
        <div class="kpi"><small>Klanten</small><b>${users.length}</b><span>${newU} nieuw in 30 dagen</span></div>
        <div class="kpi"><small>In proefperiode</small><b>${tri.length}</b><span>kunnen nog klant worden</span></div>
        <div class="kpi"><small>Ontvangen, 30 dagen</small><b>${F.euro(paid)}</b><span>zonder terugbetalingen</span></div>
      </div>
      <div class="grid2">
        <div class="panel"><h2>Aanmeldingen per dag</h2><p>Laatste 14 dagen</p>
          <div class="bars">${days.map(d => `<div title="${d.n} aanmeldingen"><em>${d.n || ''}</em><i style="height:${d.n / mx * 100}%"></i><em>${d.lab}</em></div>`).join('')}</div><div style="height:14px"></div></div>
        <div class="panel"><h2>Verdeling van klanten</h2><p>Op status van het abonnement</p>
          <div class="split">${groups.map(g => `<span style="width:${g[1] / tot * 100}%;background:${g[2]}"></span>`).join('')}</div>
          <div class="legend">${groups.map(g => `<span><i style="background:${g[2]}"></i>${g[0]}: <b>${g[1]}</b></span>`).join('')}</div>
          <h2 style="margin-top:26px">Proefperiode loopt binnenkort af</h2>
          ${tri.filter(u => u.sub.until - Date.now() < 3 * DAY).slice(0, 5).map(u => `<div class="item"><div class="tx"><b>${esc(u.email)}</b><small>Nog ${Math.max(0, Math.ceil((u.sub.until - Date.now()) / DAY))} dag(en)</small></div><a class="btn ghost sm" href="#klanten-k-${esc(u.id)}">Bekijken</a></div>`).join('') || '<div class="empty">Geen.</div>'}
        </div>
      </div>`;
  },

  klanten(el, users){
    el.innerHTML = `<h1>Klanten</h1><p class="sub">${users.length} accounts. Klik op een klant voor details en acties.</p>
      <div class="tools"><input id="q" type="search" placeholder="Zoek op e-mailadres" value="${esc(filter.q)}" aria-label="Zoek op e-mailadres">
        <select id="s" aria-label="Filter op status"><option value="">Alle statussen</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${filter.s === k ? 'selected' : ''}>${v[1]}</option>`).join('')}</select></div>
      <div class="tbl"><table><thead><tr><th>Klant</th><th>Status</th><th class="hide-s">Abonnement</th><th class="hide-s">Aangemeld</th><th class="hide-s">Apparaten</th><th class="hide-s">Laatst actief</th></tr></thead><tbody id="rows"></tbody></table></div>`;
    const draw = () => {
      const q = filter.q.toLowerCase(), list = users.filter(u => (!q || u.email.includes(q)) && (!filter.s || u.sub?.status === filter.s));
      $('#rows').innerHTML = list.map(u => `<tr data-id="${esc(u.id)}"><td><b>${esc(u.email)}</b>${u.sample ? '<span class="samp">voorbeeld</span>' : ''}${u.blocked ? '<span class="blocked">geblokkeerd</span>' : ''}</td><td>${pill(u)}</td>
        <td class="hide-s">${plan(u)}</td><td class="hide-s mut">${F.date(u.created)}</td><td class="hide-s">${(u.devices || []).length}</td><td class="hide-s mut">${F.when(lastSeen(u))}</td></tr>`).join('')
        || '<tr><td colspan="6" class="empty">Geen klanten gevonden.</td></tr>';
      $('#rows').querySelectorAll('tr[data-id]').forEach(r => r.onclick = () => location.hash = '#klanten-k-' + r.dataset.id);
    };
    $('#q').oninput = e => { filter.q = e.target.value; draw(); };
    $('#s').onchange = e => { filter.s = e.target.value; draw(); };
    draw();
  },

  betalingen(el, users){
    const rows = users.flatMap(u => (u.invoices || []).map(i => ({...i, u}))).sort((a, b) => b.date - a.date);
    const tot = rows.filter(r => !r.refunded).reduce((s, r) => s + r.amount, 0);
    el.innerHTML = `<h1>Betalingen</h1><p class="sub">${rows.length} facturen, samen ${F.euro(tot)}. Straks komen deze rechtstreeks van Stripe of Mollie.</p>
      <div class="tbl"><table><thead><tr><th>Factuur</th><th>Klant</th><th>Bedrag</th><th class="hide-s">Datum</th><th class="hide-s">Abonnement</th></tr></thead><tbody>
      ${rows.slice(0, 200).map(r => `<tr data-id="${esc(r.u.id)}"><td><b>${esc(r.nr)}</b></td><td>${esc(r.u.email)}</td><td>${r.refunded ? `<s class="mut">${F.euro(r.amount)}</s> <span class="blocked">terugbetaald</span>` : F.euro(r.amount)}</td><td class="hide-s mut">${F.date(r.date)}</td><td class="hide-s">${r.plan === 'year' ? 'Per jaar' : 'Per maand'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nog geen betalingen.</td></tr>'}
      </tbody></table></div>`;
    el.querySelectorAll('tr[data-id]').forEach(r => r.onclick = () => location.hash = '#klanten-k-' + r.dataset.id);
  },

  async instellingen(el){
    const s = await IBS.adminSettings();
    el.innerHTML = `<h1>Instellingen</h1><p class="sub">Prijzen en proefperiode. In dit voorbeeld veranderen ze alleen hier; straks stel je de prijzen in bij Stripe of Mollie.</p>
      <form class="panel" id="setf" style="padding:22px;max-width:520px">
        <label class="field"><span>Prijs per maand (€)</span><input name="month" type="number" step="0.01" min="0" value="${s.month}"></label>
        <label class="field"><span>Prijs per jaar (€)</span><input name="year" type="number" step="0.01" min="0" value="${s.year}"></label>
        <label class="field"><span>Proefperiode (dagen)</span><input name="trial" type="number" step="1" min="0" value="${s.trial}"></label>
        <button class="btn" type="submit">Opslaan</button><div class="err" role="alert"></div></form>
      <div class="panel"><h2>Beheerders</h2><p>Wie in dit portaal mag. Straks voeg je hier collega's toe met hun IBStv-account.</p>
        <div class="item"><div class="tx"><b>beheer@ibstv.nl</b><small>Eigenaar</small></div><span class="tag">Jij</span></div></div>`;
    $('#setf').onsubmit = async e => { e.preventDefault(); try{ await IBS.saveAdminSettings(Object.fromEntries(new FormData(e.target))); toast('Opgeslagen.'); }catch(x){ e.target.querySelector('.err').textContent = x.message; } };
  }
};

function klant(el, u){
  if(!u){ el.innerHTML = '<h1>Klant niet gevonden</h1><a class="btn ghost" href="#klanten">Terug naar klanten</a>'; return; }
  const s = u.sub || {};
  const info = s.status === 'trial' ? `Proefperiode tot ${F.date(s.until)}` : s.status === 'active' ? `${plan(u)} · ${F.euro(s.price)} · verlengt op ${F.date(s.renews)}` : s.status === 'canceled' ? `Opgezegd, kan kijken tot ${F.date(s.renews)}` : s.status === 'expired' ? `Proefperiode verlopen op ${F.date(s.until)}` : 'Geen abonnement';
  el.innerHTML = `<a class="link" href="#klanten">← Alle klanten</a>
    <h1 style="margin-top:12px">${esc(u.email)}</h1><p class="sub">${pill(u)} &nbsp;Klant sinds ${F.date(u.created)}${u.sample ? ' · <span class="samp" style="margin:0">voorbeeldklant</span>' : ''}${u.blocked ? ' · <span class="blocked" style="margin:0">geblokkeerd</span>' : ''}</p>
    <div class="acts">
      <button class="btn ghost sm" type="button" data-a="trial7">Proefperiode +7 dagen</button>
      <button class="btn ghost sm" type="button" data-a="month">Maand gratis</button>
      <button class="btn ghost sm" type="button" data-a="reset">Wachtwoordmail sturen</button>
      ${s.status === 'active' ? '<button class="btn ghost sm" type="button" data-a="cancel">Abonnement opzeggen</button>' : ''}
      <button class="btn ghost sm" type="button" data-a="block">${u.blocked ? 'Deblokkeren' : 'Blokkeren'}</button>
      <button class="btn danger sm" type="button" data-a="delete">Account verwijderen</button>
    </div>
    <div class="grid2">
      <div class="panel"><h2>Abonnement</h2><p>${esc(info)}</p>
        <form class="subf" id="subf">
          <label class="field"><span>Status</span><select name="status">
            ${[['trial', 'Proefperiode'], ['active', 'Actief'], ['canceled', 'Opgezegd'], ['expired', 'Verlopen']].map(([v, l]) => `<option value="${v}"${(s.status || 'expired') === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="field"><span>Abonnement</span><select name="plan">
            <option value="month"${s.plan !== 'year' ? ' selected' : ''}>Per maand</option><option value="year"${s.plan === 'year' ? ' selected' : ''}>Per jaar</option></select></label>
          <label class="field"><span data-l="until">Loopt tot</span><input type="date" name="until"></label>
          <div class="row2"><button class="btn sm" type="submit">Abonnement opslaan</button><small data-l="hint"></small></div>
          <div class="err" role="alert" style="grid-column:1/-1"></div>
        </form>
        ${(u.invoices || []).slice(0, 6).map((i, k) => `<div class="item"><div class="tx"><b>${esc(i.nr)} · ${F.euro(i.amount)}</b><small>${F.date(i.date)}${i.refunded ? ' · terugbetaald' : ''}</small></div>${k === 0 && !i.refunded ? '<button class="btn ghost sm" type="button" data-a="refund">Terugbetalen</button>' : ''}</div>`).join('') || '<div class="empty">Nog geen facturen.</div>'}</div>
      <div class="panel"><h2>Apparaten</h2><p>${(u.devices || []).length} apparaten</p>
        ${(u.devices || []).map(d => `<div class="item"><div class="tx"><b>${esc(d.name)}</b><small>Laatst gebruikt ${F.when(d.seen)}</small></div></div>`).join('') || '<div class="empty">Geen apparaten.</div>'}
        <h2 style="margin-top:20px">Afspeellijsten</h2><p>${(u.playlists || []).length} ${(u.playlists || []).length === 1 ? "afspeellijst" : "afspeellijsten"}. Versleuteld: ook beheer kan de logins niet inzien.</p>
        ${(u.playlists || []).map(p => `<div class="item"><div class="tx"><b>${esc(p.name)}</b><small>Toegevoegd op ${F.date(p.added)}</small></div></div>`).join('')}</div>
    </div>`;
  const labels = {trial7: ['Proefperiode verlengen?', '7 dagen extra gratis.', 'Verlengen'], month: ['Een maand gratis geven?', 'De volgende betaling of het einde van de proefperiode schuift 30 dagen op.', 'Geven'],
    cancel: ['Abonnement opzeggen?', 'De klant kan kijken tot het einde van de betaalde periode.', 'Opzeggen'], block: [u.blocked ? 'Account deblokkeren?' : 'Account blokkeren?', u.blocked ? 'De klant kan weer inloggen.' : 'De klant kan niet meer inloggen op de site en in de apps.', u.blocked ? 'Deblokkeren' : 'Blokkeren'],
    refund: ['Laatste factuur terugbetalen?', 'Straks gaat de terugbetaling via Stripe of Mollie.', 'Terugbetalen'], delete: ['Account definitief verwijderen?', 'Account, voortgang, favorieten en afspeellijsten worden gewist. Dit kan niet ongedaan worden.', 'Verwijderen']};
  // Abonnement handmatig zetten: status, maand of jaar, en tot wanneer
  const sf = el.querySelector('#subf'), iso = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const cur = s.status === 'trial' || s.status === 'expired' ? s.until : s.renews;
  let touched = false;
  const sync = () => {
    const st = sf.status.value, pl = sf.plan.value;
    sf.plan.closest('.field').hidden = !(st === 'active' || st === 'canceled');
    sf.until.closest('.field').hidden = st === 'expired';
    sf.querySelector('[data-l=until]').textContent = st === 'trial' ? 'Proefperiode tot' : st === 'canceled' ? 'Kan kijken tot' : 'Volgende betaling op';
    if(!touched){
      const keep = st === s.status && (st !== 'active' && st !== 'canceled' || pl === s.plan) && cur > Date.now();
      sf.until.value = iso(keep ? cur : Date.now() + (st === 'trial' ? 7 : pl === 'year' ? 365 : 30) * DAY);
    }
    sf.querySelector('[data-l=hint]').textContent = st === 'active' ? `Prijs: ${pl === 'year' ? 'jaarprijs' : 'maandprijs'} uit Instellingen. Er wordt niets afgeschreven: dit zet je zelf.` : st === 'expired' ? 'De klant kan niet meer kijken tot er een abonnement is.' : st === 'canceled' ? 'De klant kijkt tot de datum en wordt daarna niet verlengd.' : 'Gratis kijken tot de datum.';
  };
  sf.until.oninput = () => { touched = true; };
  sf.status.onchange = sf.plan.onchange = sync; sync();
  sf.onsubmit = async e => {
    e.preventDefault(); const err = sf.querySelector('.err'), b = sf.querySelector('[type=submit]'); err.textContent = ''; b.disabled = true;
    try{ await IBS.adminSetSub(u.id, {status: sf.status.value, plan: sf.plan.value, until: sf.until.value}); toast('Abonnement opgeslagen.'); route(); }
    catch(x){ err.textContent = x.message; b.disabled = false; }
  };
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
    const a = b.dataset.a;
    if(a === 'reset'){ if(IBS.demo){ toast(`Voorbeeld: straks krijgt ${u.email} een mail om een nieuw wachtwoord te kiezen.`); return; }
      try{ await IBS.adminResetMail(u.email); toast(`${u.email} krijgt een mail om een nieuw wachtwoord te kiezen.`); }catch(x){ toast(x.message, false); } return; }
    const [t, x, ok] = labels[a];
    const r = await ask({title: t, text: esc(x), ok, danger: a === 'delete' || a === 'block' && !u.blocked, run: () => IBS.adminAction(u.id, a)});
    if(r){ toast('Gedaan.'); if(a === 'delete') location.hash = '#klanten'; else route(); }
  });
}
// Echte site: de beheerderssessie na herladen opnieuw controleren
if(!IBS.demo){
  $('#aDemo').hidden = true; $('#aDemo').previousElementSibling.hidden = true;
  const f = $('#aLogin'); f.email.value = ''; f.password.value = ''; f.querySelector('.note').textContent = 'Log in met je IBStv-account. Alleen accounts met de rol beheerder komen erin.';
  document.querySelectorAll('#adm .note').forEach(n => { if(/Voorbeeld/.test(n.textContent)) n.hidden = true; });
  if(IBS.user()) IBS.adminCheck().then(ok => ok ? gate() : IBS.adminNextStep(true).then(r => { gate(); if(r.step !== 'none') step(r); }).catch(() => gate())); else gate();
} else gate();
}
