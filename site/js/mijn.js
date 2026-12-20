/* Mijn account: overzicht, abonnement, afspeellijsten, apparaten en beveiliging */
{
const {esc, toast, ask, copy} = UI, F = IBS_fmt, $ = s => document.querySelector(s);
const IC = {
  tv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4.5" width="20" height="12.5" rx="1.5"/><path d="M7 20.5h10"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M11 18.5h2"/></svg>',
  pc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9H4z"/><path d="M2 18.5h20l-1 1.5H3z"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="13" rx="2"/><path d="M8 21h8"/></svg>',
  doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>'
};
const devIcon = n => /tv/i.test(n) ? IC.tv : /telefoon|android|iphone/i.test(n) ? IC.phone : IC.pc;

const u0 = IBS.user();

function start(){
  $('#meMail').textContent = u0.email;
  $('#meAv').textContent = u0.email[0].toUpperCase();
  $('#meSince').textContent = 'Lid sinds ' + new Date(u0.created).toLocaleDateString('nl-NL', {month: 'long', year: 'numeric'});
  document.querySelector('[data-act=logout]').onclick = () => { IBS.signOut(); location.href = 'index.html'; };
  const m = SS.getItem('ibs.msg'); if(m){ SS.removeItem('ibs.msg'); setTimeout(() => toast(m), 300); }
  addEventListener('hashchange', tab); tab();
}

function subText(s){
  if(!s) return {cls: 'off', label: 'Geen abonnement', meta: ''};
  const left = Math.max(0, Math.ceil((s.until - Date.now()) / 864e5));
  if(s.status === 'trial') return {cls: 'trial', label: 'Proefperiode', meta: `Nog ${left} ${left === 1 ? 'dag' : 'dagen'} gratis, tot ${F.date(s.until)}`};
  if(s.status === 'active') return {cls: 'on', label: s.plan === 'year' ? 'Jaarabonnement' : 'Maandabonnement', meta: `Wordt verlengd op ${F.date(s.renews)} voor ${F.euro(s.price)}`};
  if(s.status === 'canceled') return {cls: 'trial', label: 'Opgezegd', meta: `Je kunt kijken tot ${F.date(s.renews)}`};
  return {cls: 'off', label: 'Verlopen', meta: 'Kies een abonnement om verder te kijken'};
}

async function tab(){
  const t = (location.hash || '#overzicht').slice(1);
  const known = ['overzicht', 'abonnement', 'afspeellijsten', 'apparaten', 'beveiliging'];
  const cur = known.includes(t) ? t : 'overzicht';
  document.querySelectorAll('[data-tab]').forEach(s => s.hidden = s.dataset.tab !== cur);
  document.querySelectorAll('.side nav a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + cur));
  await VIEWS[cur](document.querySelector(`[data-tab="${cur}"]`));
}
const greet = () => { const h = new Date().getHours(); return h < 6 ? 'Goedenacht' : h < 12 ? 'Goedemorgen' : h < 18 ? 'Goedemiddag' : 'Goedenavond'; };

const VIEWS = {
  async overzicht(el){
    const s = subText(await IBS.subscription()), devs = await IBS.devices(), pls = await IBS.playlists(), res = (await IBS.resumeItems())[0];
    el.innerHTML = `<h1>${greet()}</h1><p class="sub">Hier beheer je je IBStv-account, je abonnement en je apparaten.</p>
      <div class="cards">
        <a class="card" href="#abonnement" style="text-decoration:none"><h3>Abonnement</h3><span class="stat ${s.cls}">${esc(s.label)}</span><div class="meta">${esc(s.meta)}</div></a>
        <a class="card" href="#apparaten" style="text-decoration:none"><h3>Apparaten</h3><div class="big">${devs.length}</div><div class="meta">${devs[0] ? 'Laatst gebruikt: ' + esc(devs[0].name) : ''}</div></a>
        <a class="card" href="#afspeellijsten" style="text-decoration:none"><h3>Afspeellijsten</h3><div class="big">${pls.length}</div><div class="meta">${pls.length ? 'Versleuteld bewaard' : 'Nog geen afspeellijsten'}</div></a>
        <div class="card wide"><h3>Verder kijken</h3>${res ? `<div class="resume"><div class="po"></div><div><b>${esc(res.title)}</b> <span class="tag">${esc(res.ep)}</span><div class="meta">Gestopt op de ${esc(res.where)}, ${F.when(res.at)}</div><div class="prog"><i style="width:${res.pct}%"></i></div></div></div>` : '<div class="empty">Nog niets bekeken.</div>'}
          ${IBS.demo ? '<p class="note" style="margin-top:14px">Voorbeeld: in de echte versie komt dit uit de apps.</p>' : ''}</div>
        <div class="card"><h3>Tv koppelen</h3><div class="meta" style="margin:0 0 14px">Staat er een code op je tv? Vul hem hier in.</div><a class="btn sm" href="tv.html">Code invullen</a></div>
      </div>`;
  },

  async abonnement(el){
    const sub = await IBS.subscription(), s = subText(sub), inv = await IBS.invoices();
    const active = sub && (sub.status === 'active' || sub.status === 'canceled');
    el.innerHTML = `<h1>Abonnement</h1><p class="sub"><span class="stat ${s.cls}">${esc(s.label)}</span> &nbsp;${esc(s.meta)}</p>
      ${active ? `<div class="panel"><h2>Je abonnement</h2>
          <div class="item"><span class="ic">${IC.doc}</span><div class="tx"><b>${sub.plan === 'year' ? 'Per jaar' : 'Per maand'} · ${F.euro(sub.price)}</b><small>${sub.status === 'canceled' ? 'Opgezegd. Je kunt kijken tot ' + F.date(sub.renews) : 'Volgende betaling op ' + F.date(sub.renews)}</small></div>
          ${sub.status === 'canceled' ? '<button class="btn sm" type="button" data-a="resume">Toch doorgaan</button>' : '<button class="btn ghost sm" type="button" data-a="cancel">Opzeggen</button>'}</div></div>` : `
        <div class="plans" style="margin:0 0 26px">
          <div class="plan"><h3>Per maand</h3><div class="price">€4,99 <small>per maand</small></div><ul><li>Maandelijks opzegbaar</li></ul><button class="btn ghost wide" type="button" data-plan="month">Kies per maand</button></div>
          <div class="plan pick"><h3>Per jaar <span class="save">2 maanden gratis</span></h3><div class="price">€49,99 <small>per jaar</small></div><ul><li>Eén keer per jaar betalen</li></ul><button class="btn wide" type="button" data-plan="year">Kies per jaar</button></div>
        </div>`}
      <div class="panel"><h2>Facturen</h2>
        ${inv.length ? inv.map(i => `<div class="item"><span class="ic">${IC.doc}</span><div class="tx"><b>${esc(i.nr)} · ${F.euro(i.amount)}</b><small>${i.plan === 'year' ? 'Jaarabonnement' : 'Maandabonnement'} · ${F.date(i.date)}</small></div><button class="btn ghost sm" type="button" data-a="pdf">Bekijken</button></div>`).join('') : '<div class="empty">Nog geen facturen.</div>'}
      </div>
      <p class="note">Straks betaal je via Stripe of Mollie, met iDEAL, creditcard of automatische incasso. Daar wijzig je ook je betaalgegevens.</p>`;
    el.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => pay(b.dataset.plan));
    el.querySelector('[data-a=cancel]')?.addEventListener('click', async () => {
      const r = await ask({title: 'Abonnement opzeggen?', text: `Je kunt nog kijken tot ${esc(F.date(sub.renews))}. Daarna wordt er niets meer afgeschreven.`, ok: 'Opzeggen', danger: true, run: () => IBS.cancel()});
      if(r){ toast('Je abonnement is opgezegd.'); tab(); }
    });
    el.querySelector('[data-a=resume]')?.addEventListener('click', async () => { await IBS.resume(); toast('Je abonnement loopt gewoon door.'); tab(); });
    el.querySelectorAll('[data-a=pdf]').forEach(b => b.onclick = () => toast('Facturen komen straks van Stripe of Mollie.'));
  },

  async afspeellijsten(el){
    const pls = await IBS.playlists(), open = await IBS.unlocked();
    el.innerHTML = `<h1>Afspeellijsten</h1><p class="sub">De logins van je IPTV-aanbieder. Ze worden in je browser versleuteld met je wachtwoord, voordat ze worden opgeslagen.</p>
      ${open ? '' : '<div class="lockbar"><span>Vul je wachtwoord in om afspeellijsten toe te voegen of te bekijken.</span><button class="btn sm" type="button" data-a="unlock">Wachtwoord invullen</button></div>'}
      <div class="panel">${pls.length ? pls.map(p => `<div class="item" data-id="${esc(p.id)}"><span class="ic">${IC.list}</span><div class="tx"><b>${esc(p.name)}</b><small>Toegevoegd op ${F.date(p.added)}</small></div>
          <button class="btn ghost sm" type="button" data-a="show">Bekijken</button><button class="btn ghost sm" type="button" data-a="rename">Naam wijzigen</button><button class="btn danger sm" type="button" data-a="del">Verwijderen</button></div>`).join('')
        : '<div class="empty">Nog geen afspeellijsten. Voeg er een toe, of doe het in de app.</div>'}</div>
      <button class="btn" type="button" data-a="add">Afspeellijst toevoegen</button>`;
    el.querySelector('[data-a=unlock]')?.addEventListener('click', unlockDlg);
    el.querySelector('[data-a=add]').onclick = async () => {
      if(!(await IBS.unlocked()) && !(await unlockDlg())) return;
      const r = await ask({title: 'Afspeellijst toevoegen', text: 'De Xtream Codes-gegevens van je IPTV-aanbieder.', ok: 'Toevoegen', fields: [
        {name: 'server', label: 'Server-URL', placeholder: 'http://server.voorbeeld.nl:8080'},
        {name: 'user', label: 'Gebruikersnaam', auto: 'off'},
        {name: 'pass', label: 'Wachtwoord', type: 'password', auto: 'off'},
        {name: 'name', label: 'Naam (mag leeg)', placeholder: 'Bijvoorbeeld Thuis'}], run: v => IBS.addPlaylist(v)});
      if(r){ toast('Afspeellijst versleuteld opgeslagen.'); tab(); }
    };
    el.querySelectorAll('.item[data-id]').forEach(it => {
      const id = it.dataset.id, name = it.querySelector('b').textContent;
      it.querySelector('[data-a=rename]').onclick = async () => { const r = await ask({title: 'Naam wijzigen', fields: [{name: 'name', label: 'Naam', value: name}], run: v => IBS.renamePlaylist(id, v.name)}); if(r) tab(); };
      it.querySelector('[data-a=del]').onclick = async () => { const r = await ask({title: `${name} verwijderen?`, text: 'De afspeellijst verdwijnt van al je apparaten.', ok: 'Verwijderen', danger: true, run: () => IBS.removePlaylist(id)}); if(r){ toast('Verwijderd.'); tab(); } };
      it.querySelector('[data-a=show]').onclick = async () => {
        if(!(await IBS.unlocked()) && !(await unlockDlg())) return;
        const p = await IBS.readPlaylist(id), raw = await IBS.rawPlaylist(id);
        await ask({title: name, ok: 'Sluiten', text: `<b>Server:</b> ${esc(p.server)}<br><b>Gebruikersnaam:</b> ${esc(p.user)}<br><b>Wachtwoord:</b> ${'•'.repeat(Math.min(12, p.pass.length))}
          <br><br>Zo staat hij opgeslagen op de server (onleesbaar zonder je wachtwoord):<div class="secret">${esc(raw.ct.slice(0, 160))}…</div>`});
      };
    });
  },

  async apparaten(el){
    const devs = await IBS.devices();
    el.innerHTML = `<h1>Apparaten</h1><p class="sub">Waar je met dit account bent ingelogd. Afmelden kan op afstand, bijvoorbeeld als je een apparaat kwijt bent.</p>
      <div class="panel">${devs.map(d => `<div class="item" data-id="${esc(d.id)}"><span class="ic">${devIcon(d.name)}</span><div class="tx"><b>${esc(d.name)}</b><small>${d.here ? 'Dit apparaat' : 'Laatst gebruikt ' + F.when(d.seen)}</small></div>
        ${d.here ? '<span class="tag">Nu actief</span>' : '<button class="btn ghost sm" type="button">Afmelden</button>'}</div>`).join('')}</div>
      <a class="btn ghost" href="tv.html">Tv koppelen</a>`;
    el.querySelectorAll('.item[data-id] button').forEach(b => b.onclick = async () => {
      const it = b.closest('.item'), n = it.querySelector('b').textContent;
      const r = await ask({title: `${n} afmelden?`, text: 'Op dat apparaat moet je daarna opnieuw inloggen.', ok: 'Afmelden', danger: true, run: () => IBS.signOutDevice(it.dataset.id)});
      if(r){ toast(n + ' is afgemeld.'); tab(); }
    });
  },

  async beveiliging(el){
    const u = IBS.user();
    el.innerHTML = `<h1>Beveiliging</h1><p class="sub">Je inloggegevens en je herstelcode.</p>
      <div class="panel">
        <div class="item"><div class="tx"><b>E-mailadres</b><small>${esc(u.email)}</small></div><button class="btn ghost sm" type="button" data-a="mail">Wijzigen</button></div>
        <div class="item"><div class="tx"><b>Wachtwoord</b><small>Je afspeellijsten worden met je nieuwe wachtwoord opnieuw beveiligd.</small></div><button class="btn ghost sm" type="button" data-a="pw">Wijzigen</button></div>
        <div class="item"><div class="tx"><b>Herstelcode</b><small>Kwijt? Maak een nieuwe. De oude werkt dan niet meer.</small></div><button class="btn ghost sm" type="button" data-a="rec">Nieuwe herstelcode</button></div>
      </div>
      <div class="panel"><div class="item"><div class="tx"><b>Account verwijderen</b><small>Je account, voortgang, favorieten en afspeellijsten worden definitief verwijderd. Een lopend abonnement wordt eerst opgezegd.</small></div><button class="btn danger sm" type="button" data-a="del">Verwijderen</button></div></div>`;
    el.querySelector('[data-a=mail]').onclick = () => ask({title: 'E-mailadres wijzigen', text: 'Je krijgt een mail op het nieuwe adres om het te bevestigen.', ok: 'Bevestigingsmail sturen', fields: [{name: 'email', label: 'Nieuw e-mailadres', type: 'email'}], run: v => IBS.changeEmail(v.email)});
    el.querySelector('[data-a=pw]').onclick = async () => {
      const r = await ask({title: 'Wachtwoord wijzigen', ok: 'Opslaan', fields: [{name: 'old', label: 'Huidig wachtwoord', type: 'password', auto: 'current-password'}, {name: 'nw', label: 'Nieuw wachtwoord (minstens 10 tekens)', type: 'password', auto: 'new-password'}],
        run: v => IBS.changePassword(v.old, v.nw)});
      if(r) toast('Je wachtwoord is gewijzigd.');
    };
    el.querySelector('[data-a=rec]').onclick = async () => {
      const code = await ask({title: 'Nieuwe herstelcode', text: 'Vul je wachtwoord in. Je oude herstelcode werkt daarna niet meer.', ok: 'Maak een nieuwe code', fields: [{name: 'pw', label: 'Wachtwoord', type: 'password', auto: 'current-password'}], run: v => IBS.newRecovery(v.pw)});
      if(typeof code === 'string'){
        const w = await ask({title: 'Je nieuwe herstelcode', text: `<div class="codebox">${esc(code)}</div>Bewaar hem goed, je ziet hem maar één keer.`, ok: 'Kopiëren en sluiten'});
        if(w) copy(code);
      }
    };
    el.querySelector('[data-a=del]').onclick = async () => {
      const r = await ask({title: 'Account definitief verwijderen?', text: 'Dit kan niet ongedaan worden gemaakt. Vul je wachtwoord in om te bevestigen.', ok: 'Definitief verwijderen', danger: true, fields: [{name: 'pw', label: 'Wachtwoord', type: 'password', auto: 'current-password'}], run: v => IBS.deleteAccount(v.pw)});
      if(r) location.href = 'index.html';
    };
  }
};

async function unlockDlg(){
  const r = await ask({title: 'Wachtwoord invullen', text: 'Je afspeellijsten zijn versleuteld met je wachtwoord. Na het invullen kun je ze beheren zolang dit tabblad open is.', ok: 'Ontgrendelen', fields: [{name: 'pw', label: 'Wachtwoord', type: 'password', auto: 'current-password'}], run: v => IBS.unlock(v.pw)});
  if(r){ toast('Ontgrendeld.'); tab(); return true; }
  return false;
}

async function pay(plan){
  const price = plan === 'year' ? '€49,99 per jaar' : '€4,99 per maand', sub = await IBS.subscription();
  const after = sub && sub.status === 'trial' ? ` De eerste betaling is na je proefperiode, op ${esc(F.date(sub.until))}.` : '';
  if(!IBS.demo){ toast('Betalen kan binnenkort. Tot die tijd kijk je gratis met je proefperiode.'); return; }
  const r = await ask({title: 'Betalen (voorbeeld)', text: `Je kiest <b>${price}</b>.${after}<br><br>Straks ga je hier naar de betaalpagina van Stripe of Mollie, met iDEAL, creditcard of automatische incasso. In dit voorbeeld slaagt de betaling meteen.`,
    ok: 'Betaling nabootsen', run: () => IBS.checkout(plan)});
  if(r){ toast('Gelukt: je abonnement is actief.'); tab(); }
}

if(!u0){ location.replace('account.html'); }
else start();
}
