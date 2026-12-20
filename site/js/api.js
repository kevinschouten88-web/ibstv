/* Veilige opslag: in sommige vensters (zoals de voorbeeldweergave in Claude) is sessionStorage geblokkeerd.
   Dan valt het terug op localStorage, en anders op het geheugen van de pagina. */
window.SS = (() => {
  const t = s => { try{ const k = '__t'; s.setItem(k, '1'); s.removeItem(k); return true; }catch(e){ return false; } };
  let ss = null; try{ ss = window.sessionStorage; }catch(e){}
  if(ss && t(ss)) return ss;
  let ls = null; try{ ls = window.localStorage; }catch(e){}
  if(ls && t(ls)) return {getItem: k => ls.getItem('ss.' + k), setItem: (k, v) => ls.setItem('ss.' + k, v), removeItem: k => ls.removeItem('ss.' + k),
    clear(){ Object.keys(ls).filter(k => k.startsWith('ss.')).forEach(k => ls.removeItem(k)); }};
  const m = {}; return {getItem: k => k in m ? m[k] : null, setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, clear(){ for(const k in m) delete m[k]; }};
})();
/* IBStv-account: één toegang voor website en apps.
 *
 * Dit bestand heeft twee delen:
 *  1. Versleuteling (echt, in de browser): afspeellijsten worden versleuteld met een datasleutel.
 *     Die datasleutel wordt twee keer ingepakt: met het wachtwoord, en met de herstelcode.
 *     De server ziet alleen ingepakte sleutels en versleutelde tekst.
 *  2. De achterkant. Nu een VOORBEELD dat alles in deze browser bewaart (localStorage).
 *     Straks wordt dit Supabase (accounts, tabellen) en Stripe/Mollie (betalen), met dezelfde functies.
 */
(function(){
'use strict';
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const ITER = 310000;

// ---------- 1. Versleuteling ----------
async function kekFrom(secret, salt){
  const base = await crypto.subtle.importKey('raw', enc.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['wrapKey', 'unwrapKey']);
}
async function wrap(dk, secret){
  const salt = rnd(16), iv = rnd(12), kek = await kekFrom(secret, salt);
  const w = await crypto.subtle.wrapKey('raw', dk, kek, {name: 'AES-GCM', iv});
  return {salt: b64(salt), iv: b64(iv), key: b64(w)};
}
async function unwrap(box, secret){
  const kek = await kekFrom(secret, unb64(box.salt));
  return crypto.subtle.unwrapKey('raw', unb64(box.key), kek, {name: 'AES-GCM', iv: unb64(box.iv)}, {name: 'AES-GCM', length: 256}, true, ['encrypt', 'decrypt']);
}
const newDataKey = () => crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, true, ['encrypt', 'decrypt']);
async function seal(dk, obj){
  const iv = rnd(12), ct = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, dk, enc.encode(JSON.stringify(obj)));
  return {iv: b64(iv), ct: b64(ct)};
}
async function open(dk, box){
  const pt = await crypto.subtle.decrypt({name: 'AES-GCM', iv: unb64(box.iv)}, dk, unb64(box.ct));
  return JSON.parse(dec.decode(pt));
}
// Herstelcode: 25 tekens zonder verwarrende letters (geen 0/O, 1/I/L), in groepjes van 5
function newRecoveryCode(){
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', b = rnd(25);
  return [...b].map(x => A[x % A.length]).join('').match(/.{5}/g).join('-');
}
const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').match(/.{1,5}/g)?.join('-') || '';

// Wachtwoordcontrole: lang genoeg, niet te voorspelbaar, en niet bekend uit datalekken.
// De lekcheck (Have I Been Pwned) stuurt alleen de eerste 5 tekens van een hash; het wachtwoord zelf verlaat de browser nooit.
const WEAK = ['wachtwoord','password','welkom','qwerty','azerty','iptv','ibstv','123456','letmein','geheim','voetbal','ajax','feyenoord','psv'];
async function checkPassword(pw, email){
  pw = String(pw || '');
  if(pw.length < 10) throw new Error('Kies een wachtwoord van minstens 10 tekens.');
  if(pw.length > 128) throw new Error('Kies een wachtwoord van hoogstens 128 tekens.');
  const low = pw.toLowerCase(), name = String(email || '').toLowerCase().split('@')[0];
  if(name.length >= 3 && low.includes(name)) throw new Error('Gebruik je e-mailadres niet in je wachtwoord.');
  if(/^(.)\1+$/.test(pw) || new Set(pw).size < 5) throw new Error('Dit wachtwoord is te voorspelbaar. Gebruik meer verschillende tekens.');
  if(WEAK.some(w => low.replace(/[^a-z0-9]/g, '').startsWith(w) && low.length < w.length + 6)) throw new Error('Dit wachtwoord is te makkelijk te raden. Kies iets persoonlijkers, bijvoorbeeld een paar losse woorden.');
  try{
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-1', enc.encode(pw)))].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch('https://api.pwnedpasswords.com/range/' + h.slice(0, 5), {headers: {'Add-Padding': 'true'}, signal: ctl.signal});
    clearTimeout(tm);
    if(r.ok){
      const hit = (await r.text()).split('\n').find(l => l.startsWith(h.slice(5) + ':'));
      if(hit && +hit.split(':')[1] > 0) throw new Error('Dit wachtwoord komt voor in bekende datalekken. Kies een ander wachtwoord.');
    }
  }catch(e){ if(e && /datalekken/.test(e.message)) throw e; } // geen verbinding met de lekcheck: niet tegenhouden
}

// Datasleutel van deze sessie (zolang het tabblad open is)
async function keepKey(dk){ try{ SS.setItem('ibs.dk', b64(await crypto.subtle.exportKey('raw', dk))); }catch(e){} }
async function sessionKey(){
  try{ const s = SS.getItem('ibs.dk'); if(!s) return null;
    return crypto.subtle.importKey('raw', unb64(s), {name: 'AES-GCM'}, true, ['encrypt', 'decrypt']); }catch(e){ return null; }
}

// ---------- 2. Achterkant (voorbeeld in deze browser) ----------
const DB_KEY = 'ibs.demo.db';
function db(){ try{ return JSON.parse(localStorage.getItem(DB_KEY)) || {users: {}, pairs: {}}; }catch(e){ return {users: {}, pairs: {}}; } }
function save(d){ try{ localStorage.setItem(DB_KEY, JSON.stringify(d)); }catch(e){} }
const sha = async s => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));
function me(){ try{ return localStorage.getItem('ibs.demo.me'); }catch(e){ return null; } }
function setMe(id){ try{ id ? localStorage.setItem('ibs.demo.me', id) : localStorage.removeItem('ibs.demo.me'); }catch(e){} }
const DAY = 864e5;
const fail = msg => { throw new Error(msg); };
const thisDevice = () => /Mac/.test(navigator.userAgent) ? 'Mac (website)' : /Android/.test(navigator.userAgent) ? 'Android (website)' : /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone (website)' : 'Computer (website)';

const API = {
  demo: true,

  async signUp(email, password){
    email = email.trim().toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Vul een geldig e-mailadres in.');
    if(!this._skipPw) await checkPassword(password, email);
    const d = db();
    if(Object.values(d.users).some(u => u.email === email)) fail('Er is al een account met dit e-mailadres. Log in of kies "Wachtwoord vergeten".');
    const dk = await newDataKey(), code = newRecoveryCode(), id = 'u' + Date.now().toString(36);
    d.users[id] = {id, email, pw: await sha(email + ':' + password), created: Date.now(),
      keyPw: await wrap(dk, password), keyRc: await wrap(dk, normCode(code)),
      sub: {status: 'trial', until: Date.now() + 7 * DAY, plan: null},
      playlists: [], devices: [{id: 'd' + Date.now(), name: thisDevice(), seen: Date.now(), here: true}],
      resume: [{title: 'Two and a Half Men', ep: 'S01 · A02', where: 'Samsung-tv', at: Date.now() - DAY + 3600e3, pct: 38}],
      invoices: []};
    save(d); setMe(id); await keepKey(dk);
    return {recoveryCode: code};
  },

  async signIn(email, password){
    email = email.trim().toLowerCase();
    const d = db(), u = Object.values(d.users).find(x => x.email === email);
    if(!u || u.pw !== await sha(email + ':' + password)) fail('E-mailadres of wachtwoord klopt niet.');
    if(u.blocked) fail('Dit account is geblokkeerd. Neem contact op met IBStv.');
    const dk = await unwrap(u.keyPw, password);
    setMe(u.id); await keepKey(dk);
    const dev = u.devices.find(x => x.here); if(dev) dev.seen = Date.now(); save(d);
    return true;
  },

  signOut(){ setMe(null); try{ SS.removeItem('ibs.dk'); }catch(e){} },

  user(){ const id = me(); const u = id && db().users[id]; return u || null; },
  async unlocked(){ return !!(await sessionKey()); },

  // Wachtwoord vergeten: echt mailt Supabase een link. In het voorbeeld tonen we de link meteen.
  async requestReset(email){
    email = email.trim().toLowerCase();
    const u = Object.values(db().users).find(x => x.email === email);
    return {demoLink: u ? 'account.html#nieuw' : null, email};
  },
  async resetPassword(email, newPassword, recovery){
    await checkPassword(newPassword, email);
    email = email.trim().toLowerCase();
    const d = db(), u = Object.values(d.users).find(x => x.email === email);
    if(!u) fail('Dit e-mailadres is niet bekend.');
    let dk = null, kept = false;
    if(recovery){ try{ dk = await unwrap(u.keyRc, normCode(recovery)); kept = true; }catch(e){ fail('Deze herstelcode klopt niet. Controleer hem, of laat het veld leeg.'); } }
    if(!dk){ dk = await newDataKey(); u.playlists = []; u.keyRc = await wrap(dk, normCode(newRecoveryCode())); }
    u.pw = await sha(email + ':' + newPassword); u.keyPw = await wrap(dk, newPassword);
    save(d); setMe(u.id); await keepKey(dk);
    return {playlistsKept: kept};
  },

  async changePassword(oldPw, newPw){
    const d = db(), u = d.users[me()];
    if(u.pw !== await sha(u.email + ':' + oldPw)) fail('Je huidige wachtwoord klopt niet.');
    await checkPassword(newPw, u.email);
    const dk = await unwrap(u.keyPw, oldPw);
    u.pw = await sha(u.email + ':' + newPw); u.keyPw = await wrap(dk, newPw); save(d);
  },
  async newRecovery(password){
    const d = db(), u = d.users[me()];
    if(u.pw !== await sha(u.email + ':' + password)) fail('Je wachtwoord klopt niet.');
    const dk = await unwrap(u.keyPw, password), code = newRecoveryCode();
    u.keyRc = await wrap(dk, normCode(code)); save(d);
    return code;
  },
  async unlock(password){
    const u = db().users[me()];
    if(u.pw !== await sha(u.email + ':' + password)) fail('Je wachtwoord klopt niet.');
    await keepKey(await unwrap(u.keyPw, password));
  },

  // Afspeellijsten: alleen de naam is leesbaar, de rest is versleuteld
  async playlists(){ return (this.user()?.playlists || []).map(p => ({id: p.id, name: p.name, added: p.added})); },
  async addPlaylist({name, server, user, pass}){
    const dk = await sessionKey(); if(!dk) fail('Vul eerst je wachtwoord in om afspeellijsten te beheren.');
    if(!/^https?:\/\/\S+/i.test(server)) fail('De server-URL begint met http:// of https://.');
    const d = db(), u = d.users[me()];
    u.playlists.push({id: 'p' + Date.now().toString(36), name: name || server.replace(/^https?:\/\//i, '').replace(/[:/].*$/, ''), added: Date.now(), box: await seal(dk, {server, user, pass})});
    save(d);
  },
  async readPlaylist(id){
    const dk = await sessionKey(); if(!dk) fail('Vul eerst je wachtwoord in.');
    const p = this.user().playlists.find(x => x.id === id); return open(dk, p.box);
  },
  async renamePlaylist(id, name){ const d = db(); const p = d.users[me()].playlists.find(x => x.id === id); if(p && name.trim()){ p.name = name.trim(); save(d); } },
  async removePlaylist(id){ const d = db(), u = d.users[me()]; u.playlists = u.playlists.filter(x => x.id !== id); save(d); },
  async rawPlaylist(id){ return this.user().playlists.find(x => x.id === id)?.box; },

  // Apparaten
  async devices(){ return this.user()?.devices || []; },
  async signOutDevice(id){ const d = db(), u = d.users[me()]; u.devices = u.devices.filter(x => x.id !== id || x.here); save(d); },

  // Tv koppelen: de tv vraagt een code, de gebruiker bevestigt hem hier
  async simulateTv(){
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = rnd(6);
    const code = [...r].map(x => A[x % A.length]).join('').replace(/^(.{3})/, '$1-');
    const d = db(); d.pairs[code] = {device: 'Samsung-tv', created: Date.now()}; save(d); return code;
  },
  async lookupPair(code){
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{3})/, '$1-');
    const p = db().pairs[code];
    if(!p || Date.now() - p.created > 15 * 60e3) fail('Deze code is niet (meer) geldig. Vraag op de tv een nieuwe code.');
    return {code, device: p.device};
  },
  async confirmPair(code){
    const d = db(), p = d.pairs[code]; if(!p) fail('Deze code is niet meer geldig.');
    d.users[me()].devices.unshift({id: 'd' + Date.now(), name: p.device, seen: Date.now()}); delete d.pairs[code]; save(d);
  },

  // Abonnement: straks Stripe/Mollie. In het voorbeeld slaagt de betaling meteen.
  async subscription(){ const s = this.user()?.sub; if(s && s.status === 'trial' && s.until < Date.now()) s.status = 'expired'; return s; },
  async checkout(plan){
    const d = db(), u = d.users[me()], now = Date.now(), start = Math.max(now, u.sub.status === 'trial' ? u.sub.until : now);
    const price = plan === 'year' ? 49.99 : 4.99;
    u.sub = {status: 'active', plan, since: now, renews: start + (plan === 'year' ? 365 : 30) * DAY, price, firstCharge: start};
    u.invoices.unshift({nr: 'IBS-' + String(u.invoices.length + 1).padStart(4, '0'), date: start, amount: price, plan});
    save(d);
  },
  async cancel(){ const d = db(), u = d.users[me()]; if(u.sub.status === 'active'){ u.sub.status = 'canceled'; save(d); } },
  async resume(){ const d = db(), u = d.users[me()]; if(u.sub.status === 'canceled'){ u.sub.status = 'active'; save(d); } },
  async invoices(){ return this.user()?.invoices || []; },
  async resumeItems(){ return this.user()?.resume || []; },

  async changeEmail(email){
    email = email.trim().toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('Vul een geldig e-mailadres in.');
    fail('Een nieuw e-mailadres werkt straks via een bevestigingsmail. In dit voorbeeld kan het nog niet.');
  },
  async deleteAccount(password){
    const d = db(), u = d.users[me()];
    if(u.pw !== await sha(u.email + ':' + password)) fail('Je wachtwoord klopt niet.');
    delete d.users[me()]; save(d); this.signOut();
  },
  // Voorbeeldklant: demo@ibstv.nl / demo1234, met een afspeellijst en een paar apparaten
  async demoCustomer(){
    const email = 'demo@ibstv.nl', pw = 'demo1234';
    if(!Object.values(db().users).some(u => u.email === email)){
      this._skipPw = true; try{ await this.signUp(email, pw); }finally{ this._skipPw = false; }
      await this.addPlaylist({name: 'Thuis', server: 'http://line.provider.example:8080', user: 'voorbeeld', pass: 'geheim'});
      const d = db(), u = d.users[me()];
      u.devices.push({id: 'dtv', name: 'Samsung-tv', seen: Date.now() - 864e5 + 3600e3}, {id: 'dph', name: 'Android-telefoon', seen: Date.now() - 5 * 3600e3});
      save(d);
    } else await this.signIn(email, pw);
  },

  // ---------- Beheer (voorbeeld) ----------
  // Straks: alleen accounts met de rol "beheerder" in Supabase mogen dit. Afspeellijsten blijven ook voor beheer onleesbaar.
  _adm: false,
  adminSignedIn(){ if(this._adm) return true; try{ return SS.getItem('ibs.admin') === '1'; }catch(e){ return false; } },
  adminSignIn(email, password){ if(email.trim().toLowerCase() !== 'beheer@ibstv.nl' || password !== 'beheer123') fail('Onjuiste beheerdersgegevens. Gebruik beheer@ibstv.nl en beheer123, of klik op Bekijk als beheerder.'); this._adm = true; try{ SS.setItem('ibs.admin', '1'); }catch(e){} },
  adminDemo(){ this._adm = true; try{ SS.setItem('ibs.admin', '1'); }catch(e){} },
  adminSignOut(){ this._adm = false; try{ SS.removeItem('ibs.admin'); }catch(e){} },
  _seed(d){
    if(d.seeded) return;
    const names = ['sanne','tim','fatima','jeroen','lisa','mohamed','eva','bram','noor','daan','iris','kevin','yara','sem','lotte','ahmed','julia','thomas','emma','ruben','sophie','milan','anouk','lars','mila','jesse','zoë','finn','sara','luuk','fleur','niels','amira','koen','roos','stijn','hanna','mats','ilse','omar'];
    const doms = ['gmail.com','hotmail.com','outlook.com','ziggo.nl','kpnmail.nl','live.nl'];
    const devs = ['Samsung-tv','Android-telefoon','Google TV','iPhone','Mac (website)','Windows-pc'];
    let r = 7; const R = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    names.forEach((n, i) => {
      const created = Date.now() - Math.floor(R() * 60) * DAY - Math.floor(R() * DAY), roll = R();
      let sub;
      if(roll < .2) sub = {status: 'trial', until: created + 7 * DAY, plan: null};
      else if(roll < .62) { const y = R() < .35, since = created + 7 * DAY; sub = {status: 'active', plan: y ? 'year' : 'month', since, price: y ? 49.99 : 4.99, renews: since + (y ? 365 : 30) * DAY}; }
      else if(roll < .74) { const since = created + 7 * DAY; sub = {status: 'canceled', plan: 'month', since, price: 4.99, renews: since + 30 * DAY}; }
      else sub = {status: 'trial', until: created + 7 * DAY, plan: null};
      if(sub.status === 'trial' && sub.until < Date.now()) sub.status = 'expired';
      const inv = [];
      if(sub.since && sub.since < Date.now()){ let t = sub.since, k = 1; const step = sub.plan === 'year' ? 365 : 30;
        while(t < Date.now()){ inv.unshift({nr: 'IBS-' + String(1000 + i * 10 + k).padStart(4, '0'), date: t, amount: sub.price, plan: sub.plan}); t += step * DAY; k++; } }
      const nd = 1 + Math.floor(R() * 3), dv = [];
      for(let k = 0; k < nd; k++) dv.push({id: 'd' + i + k, name: devs[Math.floor(R() * devs.length)], seen: Date.now() - Math.floor(R() * 9 * DAY)});
      const id = 'v' + i;
      d.users[id] = {id, email: n.normalize('NFD').replace(/[\u0300-\u036f]/g, '') + (R() < .5 ? Math.floor(R() * 90 + 10) : '') + '@' + doms[Math.floor(R() * doms.length)], sample: true, created,
        sub, playlists: Array.from({length: Math.floor(R() * 3)}, (_, k) => ({id: 'p' + k, name: ['Thuis', 'Vakantiehuis', 'Sport'][k], added: created})),
        devices: dv, invoices: inv, resume: []};
    });
    d.seeded = true;
  },
  async adminUsers(){ const d = db(); this._seed(d); save(d);
    return Object.values(d.users).map(u => { if(u.sub && u.sub.status === 'trial' && u.sub.until < Date.now()) u.sub.status = 'expired'; return u; })
      .sort((a, b) => b.created - a.created); },
  async adminUser(id){ return db().users[id]; },
  _log(d, target, action, detail){ (d.log = d.log || []).unshift({at: Date.now(), admin: 'beheer@ibstv.nl', target, action, detail}); d.log.length = Math.min(d.log.length, 200); },
  async adminLog(){ return db().log || []; },
  async adminAction(id, act){
    const d = db(), u = d.users[id]; if(!u) fail('Klant niet gevonden.');
    if(act !== 'refund') this._log(d, u.email, act === 'block' && u.blocked ? 'unblock' : act, null);
    if(act === 'trial7'){ u.sub = {status: 'trial', plan: null, until: Math.max(Date.now(), u.sub?.until || 0) + 7 * DAY}; }
    else if(act === 'month'){ if(u.sub?.status === 'active' || u.sub?.status === 'canceled') u.sub.renews += 30 * DAY; else u.sub = {status: 'trial', plan: null, until: Math.max(Date.now(), u.sub?.until || 0) + 30 * DAY}; }
    else if(act === 'block'){ u.blocked = !u.blocked; }
    else if(act === 'cancel'){ if(u.sub?.status === 'active') u.sub.status = 'canceled'; }
    else if(act === 'refund'){ const i = u.invoices?.[0]; if(!i || i.refunded) fail('Geen factuur om terug te betalen.'); i.refunded = true; }
    else if(act === 'delete'){ delete d.users[id]; if(me() === id) setMe(null); }
    save(d);
  },
  async adminSetSub(id, {status, plan, until}){
    const d = db(), u = d.users[id]; if(!u) fail('Klant niet gevonden.');
    const s = d.settings || {month: 4.99, year: 49.99}, t = until ? +new Date(until + 'T23:59:00') : 0;
    if(['trial', 'active', 'canceled'].includes(status) && !t) fail('Kies een datum.');
    this._log(d, u.email, 'abonnement', {status, plan, tot: t});
    if(status === 'trial') u.sub = {status, plan: null, until: t};
    else if(status === 'expired') u.sub = {status, plan: null, until: Math.min(u.sub?.until || Date.now(), Date.now())};
    else { if(!['month', 'year'].includes(plan)) fail('Kies per maand of per jaar.');
      u.sub = {status, plan, since: u.sub?.since || Date.now(), renews: t, price: plan === 'year' ? s.year : s.month}; }
    save(d);
  },
  adminSettings(){ const d = db(); return d.settings || {month: 4.99, year: 49.99, trial: 7}; },
  async saveAdminSettings(v){ const d = db(); d.settings = {month: +v.month, year: +v.year, trial: Math.round(+v.trial)}; if(!(d.settings.month > 0 && d.settings.year > 0 && d.settings.trial >= 0)) fail('Vul geldige bedragen en dagen in.'); this._log(d, null, 'instellingen', {maand: d.settings.month, jaar: d.settings.year, proefdagen: d.settings.trial}); save(d); },

  resetDemo(){ try{ localStorage.removeItem(DB_KEY); localStorage.removeItem('ibs.demo.me'); SS.clear(); }catch(e){} }
};
API.ready = Promise.resolve();
window.IBS = API;
// Gedeeld met de echte achterkant (api-supabase.js)
window.IBS_crypto = {checkPassword, wrap, unwrap, newDataKey, seal, open, newRecoveryCode, normCode, keepKey, sessionKey, b64, unb64, thisDevice};
window.IBS_fmt = {
  date: t => new Date(t).toLocaleDateString('nl-NL', {day: 'numeric', month: 'long', year: 'numeric'}),
  when: t => { const d = new Date(t), now = new Date(), y = new Date(now - DAY);
    const tm = d.toLocaleTimeString('nl-NL', {hour: '2-digit', minute: '2-digit'});
    if(d.toDateString() === now.toDateString()) return 'vandaag om ' + tm;
    if(d.toDateString() === y.toDateString()) return 'gisteren om ' + tm;
    return d.toLocaleDateString('nl-NL', {day: 'numeric', month: 'long'}) + ' om ' + tm; },
  euro: n => '€' + n.toFixed(2).replace('.', ',')
};
})();
