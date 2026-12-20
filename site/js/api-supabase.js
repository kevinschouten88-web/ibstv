/* IBStv-account, echte achterkant: Supabase (accounts, database met beveiligingsregels).
 * Zelfde functies als het voorbeeld in api.js, zodat de pagina's niet hoeven te veranderen.
 * Versleuteling gebeurt nog steeds hier in de browser: Supabase ziet alleen ingepakte sleutels en versleutelde tekst.
 * Betalen (Stripe of Mollie) volgt later.
 */
(function(){
'use strict';
const C = window.IBS_CONFIG;
if(!C || C.backend !== 'supabase') return;
if(!window.supabase || !window.IBS_crypto){ console.error('IBStv: Supabase-bibliotheek niet geladen'); return; }
const {checkPassword, wrap, unwrap, newDataKey, seal, open, newRecoveryCode, normCode, keepKey, sessionKey, b64, thisDevice} = IBS_crypto;

const REF = new URL(C.supabaseUrl).hostname.split('.')[0], TOKEN_KEY = `sb-${REF}-auth-token`;
const sb = supabase.createClient(C.supabaseUrl, C.supabaseKey, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit'}});
const fail = msg => { throw new Error(msg); };
const ms = t => t ? Date.parse(t) : 0;
const base = () => location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
const okMail = e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

// Foutmeldingen van Supabase in gewone taal
function nl(e){
  const m = (e && (e.message || e.error_description || String(e))) || '';
  if(/invalid login credentials/i.test(m)) return 'E-mailadres of wachtwoord klopt niet.';
  if(/email not confirmed/i.test(m)) return 'Bevestig eerst je e-mailadres via de mail die we je stuurden.';
  if(/banned/i.test(m)) return 'Dit account is geblokkeerd. Neem contact op met IBStv.';
  if(/already registered|already been registered|user already exists/i.test(m)) return 'Er is al een account met dit e-mailadres. Log in of kies "Wachtwoord vergeten".';
  if(/rate limit|too many|security purposes/i.test(m)) return 'Even te veel pogingen. Probeer het over een paar minuten opnieuw.';
  if(/password should be at least|weak password/i.test(m)) return 'Kies een sterker wachtwoord van minstens 10 tekens.';
  if(/not authorized|email address .* invalid/i.test(m)) return 'Naar dit e-mailadres kunnen we nu nog geen mail sturen.';
  if(/same password|different from the old/i.test(m)) return 'Kies een ander wachtwoord dan je huidige.';
  if(/captcha/i.test(m)) return 'De controle "ik ben geen robot" is mislukt. Probeer het opnieuw.';
  if(/failed to fetch|network/i.test(m)) return 'Geen verbinding met IBStv. Controleer je internet en probeer het opnieuw.';
  return m || 'Er ging iets mis. Probeer het opnieuw.';
}
const chk = r => { if(r.error) fail(nl(r.error)); return r.data; };

// Ingelogde gebruiker, direct leesbaar (pagina's vragen dit zonder te wachten)
function stored(){ try{ const s = JSON.parse(localStorage.getItem(TOKEN_KEY)); return s && s.user ? s : null; }catch(e){ return null; } }
function uid(){ const s = stored(); return s && s.user.id; }
async function needUser(){ const {data} = await sb.auth.getSession(); if(!data.session) fail('Je bent niet meer ingelogd. Log opnieuw in.'); return data.session.user; }

// Dit apparaat (de browser) in de lijst met apparaten
function devId(){ try{ let d = localStorage.getItem('ibs.dev'); if(!d){ d = crypto.randomUUID(); localStorage.setItem('ibs.dev', d); } return d; }catch(e){ return null; } }
async function touchDevice(){
  const id = devId(), u = uid(); if(!id || !u) return;
  await sb.from('devices').upsert({id, user_id: u, name: thisDevice(), kind: 'web', last_seen: new Date().toISOString()});
}

async function profile(){ return chk(await sb.from('profiles').select('id,email,created_at,key_pw,key_rc,blocked').eq('id', await needUser().then(u => u.id)).single()); }
// Wachtwoord controleren zonder opnieuw in te loggen: alleen het juiste wachtwoord opent de ingepakte sleutel
async function verifyPassword(pw){
  const u = await needUser(), p = await profile();
  await dkFromPassword(p, pw);
  return u;
}

// "Ik ben geen robot" (Cloudflare Turnstile), alleen als er een sitekey is ingesteld
const CAP = {};
if(C.captchaSiteKey){
  window.ibsCaptchaReady = () => document.querySelectorAll('[data-captcha]').forEach((el, i) => {
    CAP[i] = turnstile.render(el, {sitekey: C.captchaSiteKey, theme: 'dark', language: 'nl'}); el.dataset.cid = i; });
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=ibsCaptchaReady'; s.async = true;
  document.head.appendChild(s);
}
function captcha(){
  if(!C.captchaSiteKey) return undefined;
  const el = [...document.querySelectorAll('[data-captcha]')].find(x => x.offsetParent !== null);
  if(!el || !window.turnstile || el.dataset.cid == null) fail('De controle "ik ben geen robot" laadt nog. Probeer het zo opnieuw.');
  const t = turnstile.getResponse(CAP[el.dataset.cid]);
  if(!t) fail('Bevestig eerst dat je geen robot bent.');
  setTimeout(() => { try{ turnstile.reset(CAP[el.dataset.cid]); }catch(e){} }, 0);
  return t;
}
async function dkFromPassword(p, pw){
  try{ return await unwrap(p.key_pw, pw); }catch(e){ fail('Je wachtwoord klopt niet.'); }
}

// Na de link uit een mail (wachtwoord vergeten of e-mail bevestigen) komt de sessie via het adres binnen
let recovery = /type=recovery/.test(location.hash);
sb.auth.onAuthStateChange(ev => { if(ev === 'PASSWORD_RECOVERY') recovery = true; });
const ready = sb.auth.getSession().then(({data}) => { if(data.session) touchDevice().catch(() => {}); }).catch(() => {});

const API = {
  demo: false,
  live: true,
  testTv: true,
  ready,
  fromMail(){ return recovery ? 'recovery' : /access_token=/.test(location.hash) ? 'signin' : null; },

  async signUp(email, password){
    email = email.trim().toLowerCase();
    if(!okMail(email)) fail('Vul een geldig e-mailadres in.');
    await checkPassword(password, email);
    const dk = await newDataKey(), code = newRecoveryCode();
    const key_pw = await wrap(dk, password), key_rc = await wrap(dk, normCode(code));
    const d = chk(await sb.auth.signUp({email, password, options: {emailRedirectTo: base() + 'account.html', data: {key_pw, key_rc}, captchaToken: captcha()}}));
    // Supabase zegt bij een bestaand adres soms niets (om adressen niet te verraden): dan is er geen nieuwe identiteit
    if(d.user && Array.isArray(d.user.identities) && d.user.identities.length === 0) fail('Er is al een account met dit e-mailadres. Log in of kies "Wachtwoord vergeten".');
    await keepKey(dk);
    if(d.session) await touchDevice();
    return {recoveryCode: code, confirm: !d.session, email};
  },

  async signIn(email, password){
    email = email.trim().toLowerCase();
    chk(await sb.auth.signInWithPassword({email, password, options: {captchaToken: captcha()}}));
    const p = await profile();
    if(p.blocked){ await sb.auth.signOut({scope: 'local'}); fail('Dit account is geblokkeerd. Neem contact op met IBStv.'); }
    if(p.key_pw){ try{ await keepKey(await unwrap(p.key_pw, password)); }catch(e){} }
    else { // oud account zonder sleutels: maak ze nu
      const dk = await newDataKey();
      await sb.from('profiles').update({key_pw: await wrap(dk, password), key_rc: await wrap(dk, normCode(newRecoveryCode()))}).eq('id', p.id);
      await keepKey(dk);
    }
    await touchDevice();
    return true;
  },

  signOut(){
    try{ localStorage.removeItem(TOKEN_KEY); SS.removeItem('ibs.dk'); SS.removeItem('ibs.admin'); }catch(e){}
    sb.auth.signOut({scope: 'local'}).catch(() => {});
  },

  user(){ const s = stored(); return s ? {id: s.user.id, email: s.user.email, created: ms(s.user.created_at)} : null; },
  async unlocked(){ return !!(await sessionKey()); },

  async requestReset(email){
    email = email.trim().toLowerCase();
    if(!okMail(email)) fail('Vul een geldig e-mailadres in.');
    chk(await sb.auth.resetPasswordForEmail(email, {redirectTo: base() + 'account.html', captchaToken: captcha()}));
    return {demoLink: null, email};
  },
  // Na de link uit de mail: nieuw wachtwoord, en met de herstelcode blijven de afspeellijsten bewaard
  async resetPassword(email, newPassword, rec){
    const {data} = await sb.auth.getSession();
    if(!data.session) fail('Open eerst de link uit de mail. Die is een uur geldig.');
    await checkPassword(newPassword, data.session.user.email);
    const p = await profile();
    let dk = null, kept = false, code = null, key_rc = p.key_rc;
    if(rec){ try{ dk = await unwrap(p.key_rc, normCode(rec)); kept = true; }catch(e){ fail('Deze herstelcode klopt niet. Controleer hem, of laat het veld leeg.'); } }
    if(!dk){ dk = await newDataKey(); code = newRecoveryCode(); key_rc = await wrap(dk, normCode(code)); }
    chk(await sb.auth.updateUser({password: newPassword}));
    if(!kept) chk(await sb.from('playlists').delete().eq('user_id', p.id));
    chk(await sb.from('profiles').update({key_pw: await wrap(dk, newPassword), key_rc}).eq('id', p.id));
    await keepKey(dk); recovery = false; await touchDevice();
    return {playlistsKept: kept, recoveryCode: code};
  },

  async changePassword(oldPw, newPw){
    const me0 = await verifyPassword(oldPw);
    await checkPassword(newPw, me0.email);
    const p = await profile(), dk = await dkFromPassword(p, oldPw);
    chk(await sb.auth.updateUser({password: newPw}));
    chk(await sb.from('profiles').update({key_pw: await wrap(dk, newPw)}).eq('id', p.id));
  },
  async newRecovery(password){
    await verifyPassword(password);
    const p = await profile(), dk = await dkFromPassword(p, password), code = newRecoveryCode();
    chk(await sb.from('profiles').update({key_rc: await wrap(dk, normCode(code))}).eq('id', p.id));
    return code;
  },
  async unlock(password){ const p = await profile(); await keepKey(await dkFromPassword(p, password)); },

  // Afspeellijsten: alleen de naam is leesbaar, de rest is versleuteld
  async playlists(){
    if(!uid()) return [];
    return chk(await sb.from('playlists').select('id,name,created_at').order('created_at')).map(p => ({id: p.id, name: p.name, added: ms(p.created_at)}));
  },
  async addPlaylist({name, server, user, pass}){
    const dk = await sessionKey(); if(!dk) fail('Vul eerst je wachtwoord in om afspeellijsten te beheren.');
    server = String(server || '').trim();
    if(!/^https?:\/\/\S+/i.test(server)) fail('De server-URL begint met http:// of https://.');
    const nm = (name || '').trim() || server.replace(/^https?:\/\//i, '').replace(/[:/].*$/, '');
    chk(await sb.from('playlists').insert({user_id: (await needUser()).id, name: nm.slice(0, 80), box: await seal(dk, {server, user, pass})}));
  },
  async readPlaylist(id){
    const dk = await sessionKey(); if(!dk) fail('Vul eerst je wachtwoord in.');
    const p = chk(await sb.from('playlists').select('box').eq('id', id).single());
    try{ return await open(dk, p.box); }catch(e){ fail('Deze afspeellijst kan niet worden geopend. Log opnieuw in.'); }
  },
  async renamePlaylist(id, name){ name = String(name || '').trim(); if(name) chk(await sb.from('playlists').update({name: name.slice(0, 80), updated_at: new Date().toISOString()}).eq('id', id)); },
  async removePlaylist(id){ chk(await sb.from('playlists').delete().eq('id', id)); },
  async rawPlaylist(id){ return chk(await sb.from('playlists').select('box').eq('id', id).single()).box; },

  // Apparaten
  async devices(){
    if(!uid()) return [];
    const here = devId();
    return chk(await sb.from('devices').select('id,name,kind,last_seen').order('last_seen', {ascending: false}))
      .map(d => ({id: d.id, name: d.name, kind: d.kind, seen: ms(d.last_seen), here: d.id === here}));
  },
  async signOutDevice(id){ if(id !== devId()) chk(await sb.from('devices').delete().eq('id', id)); },

  // Tv koppelen. De tv maakt een sleutelpaar en een code; hier wordt de datasleutel ingepakt voor die tv.
  async simulateTv(){
    const kp = await crypto.subtle.generateKey({name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['wrapKey', 'unwrapKey']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
    const secret = b64(crypto.getRandomValues(new Uint8Array(24)));
    return chk(await sb.rpc('create_tv_pairing', {p_device_name: 'Testtv (website)', p_tv_public_key: jwk, p_poll_secret: secret}));
  },
  async lookupPair(code){
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{3})/, '$1-');
    const r = chk(await sb.rpc('get_tv_pairing', {p_code: code}));
    if(!r || !r.length) fail('Deze code is niet (meer) geldig. Vraag op de tv een nieuwe code.');
    return {code: r[0].code, device: r[0].device_name, key: r[0].tv_public_key};
  },
  async confirmPair(code){
    const dk = await sessionKey(); if(!dk) fail('Vul eerst je wachtwoord in.');
    const p = await this.lookupPair(code);
    let wrapped = null;
    if(p.key){
      const pub = await crypto.subtle.importKey('jwk', p.key, {name: 'RSA-OAEP', hash: 'SHA-256'}, false, ['wrapKey']);
      wrapped = {alg: 'RSA-OAEP-256', key: b64(await crypto.subtle.wrapKey('raw', dk, pub, {name: 'RSA-OAEP'}))};
    }
    chk(await sb.rpc('confirm_tv_pairing', {p_code: p.code, p_wrapped_key: wrapped}));
    chk(await sb.from('devices').insert({user_id: (await needUser()).id, name: p.device, kind: 'tv'}));
  },

  // Abonnement. Betalen via Stripe of Mollie volgt; tot die tijd loopt alleen de proefperiode.
  async subscription(){
    if(!uid()) return null;
    const s = chk(await sb.from('my_subscription').select('*').maybeSingle());
    return s ? {status: s.status, plan: s.plan, until: ms(s.trial_until), renews: ms(s.renews_at), price: s.price == null ? null : +s.price} : null;
  },
  async checkout(){ fail('Betalen kan binnenkort. Tot die tijd kun je gewoon kijken met je proefperiode.'); },
  async cancel(){ fail('Opzeggen kan zodra betalen werkt. Neem tot die tijd contact op met IBStv.'); },
  async resume(){ fail('Dit kan zodra betalen werkt.'); },
  async invoices(){
    if(!uid()) return [];
    return chk(await sb.from('invoices').select('*').order('paid_at', {ascending: false}))
      .map(i => ({nr: i.number, date: ms(i.paid_at), amount: +i.amount, plan: i.plan, refunded: i.refunded}));
  },
  async resumeItems(){
    if(!uid()) return [];
    return chk(await sb.from('progress').select('data,updated_at').order('updated_at', {ascending: false}).limit(5))
      .map(r => ({title: r.data.title || '', ep: r.data.ep || '', where: r.data.where || 'een apparaat', pct: Math.round(r.data.pct || 0), at: ms(r.updated_at)}));
  },

  async changeEmail(email){
    email = String(email || '').trim().toLowerCase();
    if(!okMail(email)) fail('Vul een geldig e-mailadres in.');
    chk(await sb.auth.updateUser({email}, {emailRedirectTo: base() + 'account.html'}));
  },
  async deleteAccount(password){
    await verifyPassword(password);
    chk(await sb.rpc('delete_my_account'));
    this.signOut();
  },
  async demoCustomer(){ fail('De voorbeeldklant bestaat alleen in de voorbeeldweergave.'); },

  // ---------- Beheer: alleen accounts die in de tabel "admins" staan ----------
  adminSignedIn(){ try{ return !!uid() && SS.getItem('ibs.admin') === '1'; }catch(e){ return false; } },
  // Inloggen in twee stappen: wachtwoord, daarna een code uit een app (verplicht; de database controleert dit ook)
  async adminSignIn(email, password){
    email = String(email || '').trim().toLowerCase();
    chk(await sb.auth.signInWithPassword({email, password, options: {captchaToken: captcha()}}));
    return this.adminNextStep();
  },
  async adminNextStep(onLoad){
    const st = chk(await sb.rpc('admin_status'));
    if(!st.admin){ if(onLoad) return {step: 'none'}; await sb.auth.signOut({scope: 'local'}); fail('Dit account is geen beheerder.'); }
    // Tweestaps-inloggen staat aan of uit via app_settings.admin_mfa (nu uit)
    if(st.aal === 'aal2' || !st.mfa){ try{ SS.setItem('ibs.admin', '1'); }catch(e){} return {step: 'ok'}; }
    const f = chk(await sb.auth.mfa.listFactors());
    const totp = (f.all || []).filter(x => x.factor_type === 'totp');
    const ready = totp.find(x => x.status === 'verified');
    if(ready) return {step: 'verify', factorId: ready.id};
    for(const x of totp) await sb.auth.mfa.unenroll({factorId: x.id}); // half ingestelde pogingen opruimen
    const e = chk(await sb.auth.mfa.enroll({factorType: 'totp', friendlyName: 'IBStv beheer ' + new Date().toISOString().slice(0, 10)}));
    return {step: 'enroll', factorId: e.id, qr: e.totp.qr_code, secret: e.totp.secret};
  },
  async adminVerifyCode(factorId, code){
    code = String(code || '').replace(/\D/g, '');
    if(code.length !== 6) fail('Vul de 6 cijfers uit je app in.');
    const r = await sb.auth.mfa.challengeAndVerify({factorId, code});
    if(r.error) fail(/invalid|expired/i.test(r.error.message) ? 'Deze code klopt niet of is verlopen. Probeer de nieuwste code.' : nl(r.error));
    await sb.auth.refreshSession();
    return this.adminNextStep();
  },
  async adminCheck(){
    if(!uid()) return false;
    const r = await sb.rpc('admin_status'); const ok = !r.error && r.data && r.data.admin && (r.data.aal === 'aal2' || !r.data.mfa);
    try{ ok ? SS.setItem('ibs.admin', '1') : SS.removeItem('ibs.admin'); }catch(e){}
    return ok;
  },
  async adminLog(){
    return chk(await sb.from('admin_log').select('*').order('at', {ascending: false}).limit(200))
      .map(l => ({at: ms(l.at), admin: l.admin_email, target: l.target_email, action: l.action, detail: l.detail}));
  },
  adminDemo(){ fail('Alleen in de voorbeeldweergave.'); },
  adminSignOut(){ this.signOut(); },
  async adminUsers(){
    const [users, devs, pls, inv] = await Promise.all([
      sb.rpc('admin_users'), sb.from('devices').select('id,user_id,name,last_seen'),
      sb.from('playlists').select('id,user_id,name,created_at'), sb.from('invoices').select('*').order('paid_at', {ascending: false})]);
    const by = (r, f) => { const m = {}; (chk(r) || []).forEach(x => (m[x.user_id] = m[x.user_id] || []).push(f(x))); return m; };
    const D = by(devs, d => ({id: d.id, name: d.name, seen: ms(d.last_seen)}));
    const P = by(pls, p => ({id: p.id, name: p.name, added: ms(p.created_at)}));
    const I = by(inv, i => ({nr: i.number, date: ms(i.paid_at), amount: +i.amount, plan: i.plan, refunded: i.refunded}));
    return chk(users).map(u => ({id: u.id, email: u.email, created: ms(u.created_at), blocked: u.blocked,
      sub: {status: u.status, plan: u.plan, until: ms(u.trial_until), renews: ms(u.renews_at), price: u.price == null ? 0 : +u.price},
      devices: D[u.id] || [], playlists: P[u.id] || [], invoices: I[u.id] || []}));
  },
  async adminAction(id, act){
    if(act === 'refund') fail('Terugbetalen kan zodra Stripe of Mollie gekoppeld is.');
    if(act === 'block'){ const p = chk(await sb.from('profiles').select('blocked').eq('id', id).single()); act = p.blocked ? 'unblock' : 'block'; }
    chk(await sb.rpc('admin_action', {p_user: id, p_action: act}));
  },
  async adminSetSub(id, {status, plan, until}){
    chk(await sb.rpc('admin_set_subscription', {p_user: id, p_status: status, p_plan: plan || null, p_until: until ? new Date(until + 'T23:59:00').toISOString() : null}));
  },
  async adminResetMail(email){
    if(C.captchaSiteKey) fail('Met de robotcontrole aan kan dit niet vanuit beheer. Laat de klant zelf "Wachtwoord vergeten" kiezen.');
    chk(await sb.auth.resetPasswordForEmail(email, {redirectTo: base() + 'account.html'}));
  },
  async adminSettings(){
    const s = chk(await sb.from('app_settings').select('*').eq('id', 1).single());
    return {month: +s.price_month, year: +s.price_year, trial: s.trial_days};
  },
  async saveAdminSettings(v){
    const s = {price_month: +v.month, price_year: +v.year, trial_days: Math.round(+v.trial)};
    if(!(s.price_month > 0 && s.price_year > 0 && s.trial_days >= 0)) fail('Vul geldige bedragen en dagen in.');
    chk(await sb.from('app_settings').update(s).eq('id', 1));
  },
  resetDemo(){}
};
window.IBS = API;
window.IBS_sb = sb;
})();
