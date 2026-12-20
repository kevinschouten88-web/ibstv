/* IBStv-account in de app (Android, Google TV, Mac, Windows, iPhone, Samsung).
 * - Inloggen met e-mail en wachtwoord, of op een tv met een code die je op je telefoon bevestigt.
 * - Afspeellijsten worden hier versleuteld met de datasleutel van het account; de server ziet alleen versleutelde tekst.
 * - Voortgang (Verder kijken) en favorieten gaan mee naar je andere apparaten.
 * - Abonnement: na de proefperiode zonder abonnement kan alleen een account niet meer kijken.
 * Dit bestand wordt vóór de hoofdcode geladen; het gebruikt PLS, gset, store enz. pas als de app draait.
 */
(function(){
'use strict';
const URL_ = 'https://amhemszydmerwqspvomc.supabase.co';
const KEY = 'sb_publishable_xiUR9lO_BCkNhXfgpB-UEA_itlgxzbh';   // publieke sleutel; rechten regelt de database
const SITE_ = 'https://kevinschouten88-web.github.io/ibstv';
const isTV = () => { try{ return !!TV; }catch(e){ return false; } };
const ok = !!(window.supabase && window.crypto && crypto.subtle);
const sb = ok ? supabase.createClient(URL_, KEY, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'ibs.auth'}}) : null;

// ---------- Versleuteling (zelfde formaat als de website) ----------
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = buf => { const a = new Uint8Array(buf); let s = ''; for(let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
async function kekFrom(secret, salt){
  const base = await crypto.subtle.importKey('raw', enc.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['wrapKey', 'unwrapKey']);
}
async function wrap(dk, secret){
  const salt = rnd(16), iv = rnd(12), kek = await kekFrom(secret, salt);
  return {salt: b64(salt), iv: b64(iv), key: b64(await crypto.subtle.wrapKey('raw', dk, kek, {name: 'AES-GCM', iv}))};
}
async function unwrap(box, secret){
  const kek = await kekFrom(secret, unb64(box.salt));
  return crypto.subtle.unwrapKey('raw', unb64(box.key), kek, {name: 'AES-GCM', iv: unb64(box.iv)}, {name: 'AES-GCM', length: 256}, true, ['encrypt', 'decrypt']);
}
async function seal(dk, obj){ const iv = rnd(12); return {iv: b64(iv), ct: b64(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, dk, enc.encode(JSON.stringify(obj))))}; }
async function open(dk, box){ return JSON.parse(dec.decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(box.iv)}, dk, unb64(box.ct)))); }
const newCode = () => { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', b = rnd(25); return [...b].map(x => A[x % A.length]).join('').match(/.{5}/g).join('-'); };
const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').match(/.{1,5}/g)?.join('-') || '';

// Datasleutel op dit apparaat bewaren (net als de IPTV-login zelf), zodat de app na herstarten meteen verder kan
const LSK = 'ibs.acct';
const st = () => { try{ return JSON.parse(localStorage.getItem(LSK)) || {}; }catch(e){ return {}; } };
const setSt = o => { try{ localStorage.setItem(LSK, JSON.stringify(Object.assign(st(), o))); }catch(e){} };
let DK = null;
async function dk(){
  if(DK) return DK;
  const s = st(); if(!s.dk) return null;
  DK = await crypto.subtle.importKey('raw', unb64(s.dk), {name: 'AES-GCM', length: 256}, true, ['encrypt', 'decrypt']);
  return DK;
}
async function keep(key){ DK = key; setSt({dk: b64(await crypto.subtle.exportKey('raw', key))}); }

function nl(e){
  const m = (e && (e.message || e.error_description || String(e))) || '';
  if(/invalid login credentials/i.test(m)) return 'E-mailadres of wachtwoord klopt niet.';
  if(/email not confirmed/i.test(m)) return 'Bevestig eerst je e-mailadres via de mail die we je stuurden.';
  if(/banned/i.test(m)) return 'Dit account is geblokkeerd. Neem contact op met IBStv.';
  if(/rate limit|too many/i.test(m)) return 'Even te veel pogingen. Probeer het over een paar minuten opnieuw.';
  if(/failed to fetch|network|load failed/i.test(m)) return 'Geen verbinding met IBStv. Controleer je internet.';
  return m || 'Er ging iets mis. Probeer het opnieuw.';
}
const chk = r => { if(r.error) throw new Error(nl(r.error)); return r.data; };
const DEVKIND = () => window.IBSTIZEN ? 'samsung' : (isTV() ? 'tv' : /IBStvPhone/.test(navigator.userAgent) ? 'android' : /IBStviOS/.test(navigator.userAgent) ? 'iphone' : /Mac/.test(navigator.platform) ? 'mac' : 'pc');
const DEVNAME = () => ({samsung: 'Samsung-tv', tv: 'Google TV', android: 'Android-telefoon', iphone: 'iPhone', mac: 'Mac', pc: 'Computer'})[DEVKIND()];
function devId(){ let s = st(); if(!s.dev){ setSt({dev: (crypto.randomUUID ? crypto.randomUUID() : b64(rnd(16)).replace(/\W/g, '').slice(0, 22))}); s = st(); } return s.dev; }
const isUuid = s => /^[0-9a-f-]{36}$/i.test(s || '');

let USER = null;   // {id, email}
async function session(){ if(!sb) return null; const {data} = await sb.auth.getSession(); USER = data.session ? {id: data.session.user.id, email: data.session.user.email} : null; return data.session; }
async function touch(){
  if(!USER) return;
  let id = devId(); if(!isUuid(id)){ id = crypto.randomUUID(); setSt({dev: id}); }
  await sb.from('devices').upsert({id, user_id: USER.id, name: DEVNAME(), kind: DEVKIND(), last_seen: new Date().toISOString()});
}

// ---------- Afspeellijsten ----------
const samePl = (a, b) => a.server.replace(/\/+$/, '').toLowerCase() === b.server.replace(/\/+$/, '').toLowerCase() && a.user === b.user;
async function syncDown(){
  const key = await dk(); if(!USER || !key) return {added: 0};
  const rows = chk(await sb.from('playlists').select('id,name,box,updated_at').order('created_at'));
  let added = 0, changed = false;
  for(const r of rows){
    let p; try{ p = await open(key, r.box); }catch(e){ continue; }
    if(!p || !p.server) continue;
    let local = PLS.find(x => x.cid === r.id) || PLS.find(x => !x.cid && samePl(x, p));
    if(local){
      if(local.cid !== r.id || local.pass !== p.pass || local.server !== p.server || (r.name && local.name !== r.name)){
        Object.assign(local, {cid: r.id, server: p.server, user: p.user, pass: p.pass, name: r.name || local.name}); changed = true;
      }
    }else{
      let n = 1; while(PLS.some(x => x.id === 'p' + n)) n++;
      PLS.push({id: 'p' + n, name: r.name || '', server: p.server, user: p.user, pass: p.pass, cid: r.id}); added++; changed = true;
    }
  }
  // Lijsten die in het account zijn verwijderd, ook hier weghalen
  const ids = new Set(rows.map(r => r.id));
  const gone = PLS.filter(x => x.cid && !ids.has(x.cid));
  if(gone.length){ gone.forEach(pl => removePl(pl)); changed = true; }
  if(changed) gset('playlists', PLS);
  return {added, rows: rows.length, gone: gone.length};
}
async function pushPlaylist(pl){
  const key = await dk(); if(!USER || !key || !pl || !pl.server) return;
  const box = await seal(key, {server: pl.server, user: pl.user, pass: pl.pass});
  const name = (pl.name || plName(pl)).slice(0, 80);
  if(pl.cid){
    const r = await sb.from('playlists').update({name, box, updated_at: new Date().toISOString()}).eq('id', pl.cid).select('id');
    if(!r.error && r.data && r.data.length) return;
  }
  const r = await sb.from('playlists').insert({user_id: USER.id, name, box}).select('id').single();
  if(!r.error){ pl.cid = r.data.id; gset('playlists', PLS); }
}
async function deleteCloud(cid){ if(USER && cid) await sb.from('playlists').delete().eq('id', cid); }

// ---------- Voortgang en favorieten ----------
let pending = {}, favDirty = false, timer = null;
function changed(k){
  if(!USER || st().share === false) return;
  if(k === 'resume') pending.resume = true;
  if(k === 'fav') favDirty = true;
  if(k === 'watched') pending.resume = true;
  clearTimeout(timer); timer = setTimeout(flush, 4000);
}
// Lijsten van deze sessie (één, of allemaal samen) en hun account-id. In "samen" hebben ids een eigen reeks per lijst;
// naar het account gaan altijd de echte ids van de provider, zodat andere apparaten (ook met één lijst) ze begrijpen.
const M = () => window.IBSMERGE || {tag: (p, id) => id, pl: () => ACTIVE, raw: id => id, pls: () => [ACTIVE]};
const cidOf = pl => (PLS.find(x => x.id === pl) || {}).cid;
const splitKey = k => { const i = k.indexOf(':'); return [k.slice(0, i), k.slice(i + 1)]; };
const rawItem = it => { const o = Object.assign({}, it || {}); if(o.id != null) o.id = M().raw(o.id); if(o.seriesId != null) o.seriesId = M().raw(o.seriesId); delete o.pl; return o; };
const tagItem = (pl, it) => { const o = Object.assign({}, it || {}); if(o.id != null) o.id = M().tag(pl, o.id); if(o.seriesId != null) o.seriesId = M().tag(pl, o.seriesId); if(M().on) o.pl = pl; return o; };
let lastPushed = {};
async function flush(){
  if(!USER) return;
  try{
    if(pending.resume){
      pending.resume = false;
      const rows = [];
      const keyFor = (k) => { const [t, id] = splitKey(k), pl = M().pl(id), cid = cidOf(pl); return cid ? cid + ':' + t + ':' + M().raw(id) : null; };
      for(const [k, r] of Object.entries(RES)){
        if(lastPushed[k] === r.at) continue;
        const key = keyFor(k); if(!key) continue;
        const it = rawItem(r.item);
        rows.push({user_id: USER.id, item_key: key, updated_at: new Date(r.at).toISOString(),
          data: {t: Math.round(r.t), d: Math.round(r.d), at: r.at, item: it, title: it.series || it.name || '', ep: it.type === 'episode' ? `S${it.season} E${it.ep}` : '', where: DEVNAME(), pct: r.d ? Math.round(r.t / r.d * 100) : 0}});
        lastPushed[k] = r.at;
      }
      for(const [k, at] of Object.entries(WATCHED)){
        if(RES[k] || lastPushed[k] === at || Date.now() - at > 3 * 864e5) continue;
        const key = keyFor(k); if(!key) continue;
        rows.push({user_id: USER.id, item_key: key, updated_at: new Date(at).toISOString(), data: {done: true, at}});
        lastPushed[k] = at;
      }
      for(let i = 0; i < rows.length; i += 200) await sb.from('progress').upsert(rows.slice(i, i + 200));
    }
    if(favDirty){
      favDirty = false;
      const per = {};
      for(const pl of M().pls()){ const cid = cidOf(pl); if(cid) per[cid] = {live: [], movie: [], series: []}; }
      for(const t of ['live', 'movie', 'series']) for(const x of (S.fav[t] || [])){
        const cid = cidOf(M().pl(x.id)); if(cid && per[cid]) per[cid][t].push(rawItem(x));
      }
      if(!Object.keys(per).length) return;
      const cur = chk(await sb.from('user_state').select('favorites').maybeSingle()) || {favorites: {}};
      await sb.from('user_state').upsert({user_id: USER.id, favorites: Object.assign({}, cur.favorites || {}, per), updated_at: new Date().toISOString()});
    }
  }catch(e){}
}
async function syncProgress(){
  if(!USER || st().share === false) return false;
  let ch = false;
  const sf = chk(await sb.from('user_state').select('favorites').maybeSingle());
  for(const pl of M().pls()){
    const cid = cidOf(pl); if(!cid) continue;
    const rows = chk(await sb.from('progress').select('item_key,data').like('item_key', cid + ':%').order('updated_at', {ascending: false}).limit(400));
    for(const row of rows){
      const [t, rid] = splitKey(row.item_key.slice(cid.length + 1)), k = t + ':' + M().tag(pl, rid), d = row.data || {};
      const mine = RES[k];
      if(d.done){ if(mine && mine.at < d.at){ delete RES[k]; WATCHED[k] = d.at; ch = true; } continue; }
      if(!mine || mine.at < d.at){ if(WATCHED[k] && WATCHED[k] >= d.at) continue; RES[k] = {t: d.t, d: d.d, at: d.at, item: tagItem(pl, d.item)}; lastPushed[k] = d.at; ch = true; }
    }
    const fav = sf && sf.favorites && sf.favorites[cid];
    if(fav) for(const t of ['live', 'movie', 'series']){
      const have = new Set((S.fav[t] || []).map(x => String(x.id)));
      for(const x of (fav[t] || [])){ const y = tagItem(pl, x); if(!have.has(String(y.id))){ (S.fav[t] = S.fav[t] || []).push(y); have.add(String(y.id)); ch = true; } }
    }
  }
  if(ch){ store('resume', RES); store('watched', WATCHED); store('fav', S.fav); try{ updateBadge(); }catch(e){} }
  return ch;
}

// ---------- Abonnement ----------
async function subscription(force){
  const s = st();
  if(!force && s.sub && Date.now() - s.subAt < 6 * 3600e3) return s.sub;
  try{
    const r = chk(await sb.from('my_subscription').select('status,plan,trial_until,renews_at').maybeSingle());
    const sub = r ? {status: r.status, plan: r.plan, until: r.status === 'trial' ? r.trial_until : r.renews_at} : {status: 'expired'};
    setSt({sub, subAt: Date.now()}); return sub;
  }catch(e){
    // Geen internet: laatst bekende status gebruiken (tot 3 dagen oud)
    if(s.sub && Date.now() - s.subAt < 3 * 864e5) return s.sub;
    return s.sub || {status: 'trial'};
  }
}
const canWatch = sub => sub && (sub.status === 'active' || sub.status === 'canceled' || sub.status === 'trial');
const fmtDate = t => t ? new Date(t).toLocaleDateString('nl-NL', {day: 'numeric', month: 'long', year: 'numeric'}) : '';
function subText(sub){
  if(!sub) return ['Onbekend', ''];
  if(sub.status === 'trial') return ['Proefperiode', 'Gratis kijken tot ' + fmtDate(sub.until)];
  if(sub.status === 'active') return [sub.plan === 'year' ? 'Jaarabonnement' : 'Maandabonnement', 'Wordt verlengd op ' + fmtDate(sub.until)];
  if(sub.status === 'canceled') return ['Opgezegd', 'Je kunt kijken tot ' + fmtDate(sub.until)];
  return ['Verlopen', 'Kies een abonnement om verder te kijken'];
}

// ---------- Schermen ----------
const MARK = '<div class="mark"><i></i><span>IBS<em>tv</em></span></div>';
const box = () => document.getElementById('acctBox');
function showBox(html, cls){
  const L = document.getElementById('login'), B = box();
  document.documentElement.classList.remove('boot');
  document.getElementById('app').classList.add('hidden');
  L.classList.remove('hidden');
  document.getElementById('loginForm').classList.add('hidden');
  B.className = 'lbox ' + (cls || ''); B.innerHTML = html; B.classList.remove('hidden');
  if(isTV()) setTimeout(() => { try{ tvFocus(B.querySelector('[data-first]') || B.querySelector('button, input')); }catch(e){} }, 60);
  return B;
}
function showXtream(text){
  const B = box(); B.classList.add('hidden'); B.innerHTML = '';
  document.getElementById('loginForm').classList.remove('hidden');
  if(text){ document.getElementById('lText').textContent = text; }
  if(isTV()) setTimeout(() => { try{ tvFocus(tvDefault(document.getElementById('login'))); }catch(e){} }, 60);
}
function openSite(path){
  const u = SITE_ + '/' + path;
  try{ const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }catch(e){ location.href = u; }
}
function qrSvg(text){
  if(!window.qrcode) return '';
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({cellSize: 8, margin: 0, scalable: true}).replace('<svg ', '<svg width="100%" height="100%" ');
}

function startScreen(err){
  if(isTV()) return tvCodeScreen();
  const B = showBox(`${MARK}<h1>Welkom bij IBStv</h1><p>Log in met je IBStv-account. Dan staan je afspeellijsten en waar je gebleven bent op al je apparaten klaar.</p>
    <form id="aForm" autocomplete="on">
      <label class="field"><span>E-mailadres</span><input name="email" type="email" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" required></label>
      <label class="field"><span>Wachtwoord</span><input name="pw" type="password" autocomplete="current-password" required></label>
      <div class="linkrow"><span></span><button type="button" class="tlink" data-a="forgot">Wachtwoord vergeten?</button></div>
      <button class="btn full" type="submit" data-first>Inloggen</button>
      <div class="err" id="aErr">${err ? esc(err) : ''}</div>
    </form>
    <div class="or">nog geen account</div>
    <button class="btn ghost full" type="button" data-a="make">Account maken</button>
    <button class="quiet" type="button" data-a="skip">Zonder account verder (alleen op dit apparaat)</button>`);
  const f = B.querySelector('#aForm');
  f.onsubmit = async e => {
    e.preventDefault(); const b = f.querySelector('[type=submit]'), er = B.querySelector('#aErr'); er.textContent = ''; b.disabled = true; b.textContent = 'Inloggen…';
    try{ await signIn(f.email.value, f.pw.value); afterSignIn(); }
    catch(x){ er.textContent = x.message; b.disabled = false; b.textContent = 'Inloggen'; }
  };
  B.querySelector('[data-a=forgot]').onclick = () => openSite('account.html#vergeten');
  B.querySelector('[data-a=make]').onclick = () => { openSite('account.html#maken'); };
  B.querySelector('[data-a=skip]').onclick = () => { setSt({skip: true}); showXtream('Log in met de Xtream Codes-gegevens van je IPTV-provider.'); };
}

let pairTimer = null;
async function tvCodeScreen(){
  clearInterval(pairTimer);
  const B = showBox(`<div class="qr"></div><div>${MARK}<h1 style="margin-top:14px">Inloggen op deze tv</h1>
    <ol><li>Scan de code met je telefoon</li><li>Log in met je IBStv-account</li><li>Tik op <b>Inloggen op tv</b></li></ol>
    <div class="sm">Of open de IBStv-website, kies <b>Tv koppelen</b> en vul deze code in:</div><div class="pair">···-···</div><div class="err" id="aErr"></div>
    <div class="lbtns"><button class="btn ghost" type="button" data-a="mail" data-first>Inloggen met e-mail</button><button class="btn ghost" type="button" data-a="skip">Zonder account verder</button></div></div>`, 'tvq');
  B.querySelector('[data-a=mail]').onclick = () => { clearInterval(pairTimer); tvMailScreen(); };
  B.querySelector('[data-a=skip]').onclick = () => { clearInterval(pairTimer); setSt({skip: true}); showXtream('Log in met de Xtream Codes-gegevens van je IPTV-provider.'); };
  try{
    const kp = await crypto.subtle.generateKey({name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['wrapKey', 'unwrapKey']);
    const pub = await crypto.subtle.exportKey('jwk', kp.publicKey), secret = b64(rnd(24));
    const code = chk(await sb.rpc('create_tv_pairing', {p_device_name: DEVNAME(), p_tv_public_key: pub, p_poll_secret: secret}));
    if(!box() || box().classList.contains('hidden')) return;
    B.querySelector('.pair').textContent = code;
    B.querySelector('.qr').innerHTML = qrSvg(SITE_ + '/tv.html?c=' + code.replace('-', ''));
    const started = Date.now();
    pairTimer = setInterval(async () => {
      if(!document.body.contains(B) || B.classList.contains('hidden')){ clearInterval(pairTimer); return; }
      if(Date.now() - started > 14 * 60e3){ clearInterval(pairTimer); tvCodeScreen(); return; }   // nieuwe code
      try{
        const r = await fetch(URL_ + '/functions/v1/tv-login', {method: 'POST', headers: {'Content-Type': 'application/json', apikey: KEY}, body: JSON.stringify({code, secret})});
        if(r.status === 202) return;
        const d = await r.json();
        if(!r.ok){ if(r.status === 410 || r.status === 404){ clearInterval(pairTimer); tvCodeScreen(); } else B.querySelector('#aErr').textContent = d.error || 'Inloggen lukte niet.'; return; }
        clearInterval(pairTimer);
        chk(await sb.auth.setSession({access_token: d.access_token, refresh_token: d.refresh_token}));
        if(d.wrapped_key && d.wrapped_key.key){
          await keep(await crypto.subtle.unwrapKey('raw', unb64(d.wrapped_key.key), kp.privateKey, {name: 'RSA-OAEP'}, {name: 'AES-GCM', length: 256}, true, ['encrypt', 'decrypt']));
        }
        await session(); await touch().catch(() => {}); setSt({skip: false});
        afterSignIn();
      }catch(e){}
    }, 3000);
  }catch(e){ B.querySelector('#aErr').textContent = nl(e) + ' Probeer het opnieuw of log in met e-mail.'; }
}
function tvMailScreen(){
  const B = showBox(`${MARK}<h1>Inloggen met e-mail</h1><p>Vul het e-mailadres en wachtwoord van je IBStv-account in.</p>
    <form id="aForm"><label class="field"><span>E-mailadres</span><input name="email" type="email" autocapitalize="off" autocorrect="off" spellcheck="false" required></label>
    <label class="field"><span>Wachtwoord</span><input name="pw" type="password" required></label>
    <div class="lbtns"><button class="btn ghost" type="button" data-a="back">Terug</button><button class="btn" type="submit">Inloggen</button></div><div class="err" id="aErr"></div></form>`);
  const f = B.querySelector('#aForm');
  f.onsubmit = async e => {
    e.preventDefault(); const b = f.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Inloggen…';
    try{ await signIn(f.email.value, f.pw.value); afterSignIn(); }
    catch(x){ B.querySelector('#aErr').textContent = x.message; b.disabled = false; b.textContent = 'Inloggen'; }
  };
  B.querySelector('[data-a=back]').onclick = () => tvCodeScreen();
}

function expiredScreen(sub){
  const recheck = async b => { b.disabled = true; b.textContent = 'Controleren…'; const s = await subscription(true); if(canWatch(s)) location.reload(); else { b.disabled = false; b.textContent = 'Opnieuw controleren'; } };
  const out = () => { signOut(true); };
  if(isTV()){
    const B = showBox(`<div class="qr">${qrSvg(SITE_ + '/mijn.html#abonnement')}</div><div>${MARK}<h1 style="margin-top:14px">${sub.status === 'expired' && st().sub && st().sub.plan ? 'Je abonnement is verlopen' : 'Je proefperiode is voorbij'}</h1>
      <p class="big">Scan de code met je telefoon en kies een abonnement. Je afspeellijsten, voortgang en favorieten blijven bewaard.</p>
      <div class="sm">Of ga naar <b>${SITE_.replace('https://', '')}</b> en log in.</div>
      <div class="lbtns"><button class="btn" type="button" data-a="re" data-first>Opnieuw controleren</button><button class="btn ghost" type="button" data-a="out">Uitloggen</button></div></div>`, 'tvq');
    B.querySelector('[data-a=re]').onclick = e => recheck(e.currentTarget); B.querySelector('[data-a=out]').onclick = out;
    return;
  }
  const B = showBox(`${MARK}<div class="bigicon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></div>
    <h1>Je proefperiode is voorbij</h1><p>Kies een abonnement om verder te kijken. Je afspeellijsten, voortgang en favorieten blijven gewoon bewaard.</p>
    <div class="who"><div class="tvic">€</div><div><b>Vanaf €4,99 per maand</b><small>Of €49,99 per jaar · maandelijks opzegbaar</small></div></div>
    <button class="btn full" type="button" data-a="pay" data-first>Abonnement kiezen</button>
    <div class="row2" style="margin-top:10px"><button class="btn ghost" type="button" data-a="re">Opnieuw controleren</button><button class="btn ghost" type="button" data-a="out">Uitloggen</button></div>
    <p class="note">Je betaalt veilig op de website van IBStv. Daarna kun je hier meteen verder.</p>`);
  B.querySelector('[data-a=pay]').onclick = () => openSite('mijn.html#abonnement');
  B.querySelector('[data-a=re]').onclick = e => recheck(e.currentTarget); B.querySelector('[data-a=out]').onclick = out;
}

// ---------- Inloggen en uitloggen ----------
async function signIn(email, pw){
  if(!sb) throw new Error('Inloggen met een account werkt niet op dit apparaat.');
  email = String(email || '').trim().toLowerCase();
  chk(await sb.auth.signInWithPassword({email, password: pw}));
  await session();
  const p = chk(await sb.from('profiles').select('key_pw,blocked').eq('id', USER.id).single());
  if(p.blocked){ await sb.auth.signOut({scope: 'local'}); throw new Error('Dit account is geblokkeerd. Neem contact op met IBStv.'); }
  if(p.key_pw){ try{ await keep(await unwrap(p.key_pw, pw)); }catch(e){ throw new Error('Je afspeellijsten konden niet worden geopend.'); } }
  else {
    const key = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, true, ['encrypt', 'decrypt']);
    await sb.from('profiles').update({key_pw: await wrap(key, pw), key_rc: await wrap(key, normCode(newCode()))}).eq('id', USER.id);
    await keep(key);
  }
  setSt({skip: false, email});
  await touch().catch(() => {});
}
// Na inloggen: lijsten ophalen, en anders vragen om de eerste afspeellijst
async function afterSignIn(){
  try{ await syncDown(); }catch(e){}
  // Lijsten die al op dit apparaat stonden, ook in het account zetten
  for(const pl of PLS) if(!pl.cid) await pushPlaylist(pl).catch(() => {});
  const sub = await subscription(true);
  if(!canWatch(sub)){ expiredScreen(sub); return; }
  if(!PLS.length){ showXtream('Voeg je eerste afspeellijst toe. Die wordt versleuteld in je IBStv-account bewaard, zodat je hem op al je apparaten hebt.'); return; }
  if(!PLS.some(x => x.id === ACTIVE)) gset('activePl', PLS[0].id);
  location.reload();
}
async function signOut(removeLocal){
  try{ await sb.from('devices').delete().eq('id', devId()); }catch(e){}
  try{ await sb.auth.signOut({scope: 'local'}); }catch(e){}
  try{ localStorage.removeItem('ibs.auth'); }catch(e){}
  DK = null; USER = null;
  const s = st(); try{ localStorage.setItem(LSK, JSON.stringify({dev: s.dev, skip: false})); }catch(e){}
  if(removeLocal){
    try{ stopVideo(); }catch(e){}
    PLS.filter(x => x.cid).forEach(pl => removePl(pl));
    gset('activePl', PLS[0] ? PLS[0].id : 'p1');
  }
  location.reload();
}

// ---------- Tv koppelen vanaf telefoon of computer ----------
function pairDialog(){
  dialog(`<h3>Tv koppelen</h3><p>Vul de code in die op de tv staat.</p><input class="pinin t" maxlength="7" autocapitalize="characters" autocomplete="off" placeholder="ABC-123">
    <div class="err"></div><div class="row2"><button class="btn ghost" data-x>Annuleren</button><button class="btn" data-ok>Volgende</button></div>`, (B, close) => {
    const inp = B.querySelector('input'), er = B.querySelector('.err'); setTimeout(() => inp.focus(), 30);
    B.querySelector('[data-x]').onclick = close;
    B.querySelector('[data-ok]').onclick = async () => {
      er.textContent = '';
      const code = String(inp.value).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{3})/, '$1-');
      try{
        const r = chk(await sb.rpc('get_tv_pairing', {p_code: code}));
        if(!r || !r.length) throw new Error('Deze code is niet (meer) geldig. Kijk of de code op de tv klopt.');
        const p = r[0];
        B.innerHTML = `<h3>Inloggen op deze tv?</h3><div class="who"><div class="tvic">📺</div><div><b>${esc(p.device_name)}</b><small>Code ${esc(p.code)}</small></div></div>
          <p>Klopt de code met wat er op je tv staat? Dan kun je op de tv verder kijken met dezelfde afspeellijsten en voortgang.</p>
          <div class="err"></div><div class="row2"><button class="btn ghost" data-x>Niet ik</button><button class="btn" data-ok>Inloggen op tv</button></div>`;
        B.querySelector('[data-x]').onclick = close;
        B.querySelector('[data-ok]').onclick = async () => {
          try{
            const key = await dk(); let wrapped = null;
            if(key && p.tv_public_key){
              const pub = await crypto.subtle.importKey('jwk', p.tv_public_key, {name: 'RSA-OAEP', hash: 'SHA-256'}, false, ['wrapKey']);
              wrapped = {alg: 'RSA-OAEP-256', key: b64(await crypto.subtle.wrapKey('raw', key, pub, {name: 'RSA-OAEP'}))};
            }
            chk(await sb.rpc('confirm_tv_pairing', {p_code: p.code, p_wrapped_key: wrapped}));
            B.innerHTML = `<h3>Gelukt</h3><p>De tv logt nu in. Je kunt dit venster sluiten.</p><div class="row2"><button class="btn" data-x>Klaar</button></div>`;
            B.querySelector('[data-x]').onclick = close;
          }catch(x){ B.querySelector('.err').textContent = nl(x); }
        };
      }catch(x){ er.textContent = x.message; }
    };
  });
}

// ---------- Instellingen ----------
function settingsHtml(){
  const pill = (txt, cls) => `<span class="apill ${cls || ''}"><i></i>${esc(txt)}</span>`;
  if(!USER) return `<div class="setgroup acct"><h3>IBStv-account</h3>${row('Niet ingelogd', 'Log in om je afspeellijsten en voortgang op al je apparaten te hebben.', '<button class="btn small" id="acIn">Inloggen</button>')}</div>`;
  const s = st(), sub = s.sub, [a, b] = subText(sub), n = PLS.filter(x => x.cid).length;
  return `<div class="setgroup acct"><h3>IBStv-account</h3>` +
    row('Ingelogd als', '', `<span class="vl">${esc(USER.email)}</span>`) +
    row('Abonnement', esc(b), pill(a, sub && sub.status === 'active' ? 'ok' : sub && sub.status === 'expired' ? 'bad' : '')) +
    row('Afspeellijsten', 'Versleuteld bewaard in je account, op al je apparaten klaar', pill(n + ' bijgewerkt', 'ok')) +
    row('Verder kijken en favorieten delen', isTV() ? 'Ga op deze tv verder waar je op je telefoon stopte' : 'Ga op de tv verder waar je op je telefoon stopte',
      `<button class="tg${s.share === false ? '' : ' on'}" id="acShare" role="switch" aria-checked="${s.share !== false}"></button>`) +
    `</div><div class="acts">${isTV() ? '' : '<button class="btn" id="acPair">Tv koppelen</button>'}<button class="btn ghost" id="acSite">Account beheren</button><button class="btn danger" id="acOut">Uitloggen bij IBStv</button></div>`;
}
function bindSettings(L){
  const on = (id, fn) => { const el = L.querySelector('#' + id); if(el) el.onclick = fn; };
  on('acIn', () => { stopVideo(); startScreen(); });
  on('acPair', pairDialog);
  on('acSite', () => openSite('mijn.html'));
  on('acShare', e => { const v = st().share === false; setSt({share: v}); e.currentTarget.classList.toggle('on', v); e.currentTarget.setAttribute('aria-checked', v); if(v){ pending.resume = true; favDirty = true; flush(); } });
  on('acOut', () => dialog(`<h3>Uitloggen bij IBStv?</h3><p>De afspeellijsten uit je account worden van dit apparaat gehaald. Ze blijven veilig in je account staan.</p>
    <div class="row2"><button class="btn ghost" data-x>Annuleren</button><button class="btn danger" data-ok>Uitloggen</button></div>`, (B, close) => {
      B.querySelector('[data-x]').onclick = close; B.querySelector('[data-ok]').onclick = () => { close(); signOut(true); };
    }));
}

// ---------- Opstarten ----------
// Geeft true als de app zelf verder mag starten.
async function boot(){
  if(!sb) return true;
  const ses = await session().catch(() => null);
  if(!USER){
    // Nog nooit gekozen en nog geen afspeellijst: eerst het welkomstscherm met account
    if(!PLS.length && !st().skip && !gget('addFrom', null)){ startScreen(); return false; }
    return true;
  }
  touch().catch(() => {});
  const sub = await subscription(false);
  if(!canWatch(sub)){ expiredScreen(sub); return false; }
  // Op de achtergrond: lijsten, voortgang en abonnement bijwerken
  setTimeout(async () => {
    try{
      const r = await syncDown();
      if(r.added && !PLS.some(x => x.id === ACTIVE)){ gset('activePl', PLS[0].id); location.reload(); return; }
      // Nieuwe lijst uit het account en "samen" staat aan: opnieuw opstarten zodat hij erbij komt
      if((r.added || r.gone) && gget('together', true) !== false && PLS.filter(x => x.server && !x.off).length >= 2){ location.reload(); return; }
      for(const pl of PLS) if(!pl.cid) await pushPlaylist(pl).catch(() => {});
      await syncProgress();
      const s2 = await subscription(true); if(!canWatch(s2)) { try{ stopVideo(); }catch(e){} expiredScreen(s2); }
    }catch(e){}
  }, 1500);
  setInterval(() => { syncProgress().catch(() => {}); }, 5 * 60e3);
  setInterval(async () => { const s = await subscription(true); if(!canWatch(s)){ try{ stopVideo(); }catch(e){} expiredScreen(s); } }, 6 * 3600e3);
  if(!PLS.length){ showXtream('Voeg je eerste afspeellijst toe. Die wordt versleuteld in je IBStv-account bewaard, zodat je hem op al je apparaten hebt.'); return false; }
  return true;
}

window.ACC = {
  available: ok, boot, signedIn: () => !!USER, user: () => USER, changed, flush, pushPlaylist, deleteCloud, startScreen,
  settingsHtml, bindSettings, pairDialog, syncProgress, syncDown, subscription, _sb: sb
};
// Voortgang wegschrijven als de app naar de achtergrond gaat
document.addEventListener('visibilitychange', () => { if(document.hidden) flush(); });
})();
