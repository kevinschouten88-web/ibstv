'use strict';
// IBStv voor Mac: zelf bijwerken vanaf GitHub.
// 1. version.json ophalen (versie, wat is nieuw, per processor een zip met controlegetal)
// 2. de zip downloaden en het controlegetal (SHA-256) nakijken
// 3. uitpakken, IBStv afsluiten, de oude app vervangen door de nieuwe en weer openen
// Alleen adressen van de eigen GitHub-releases worden geaccepteerd.
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const BASE = 'https://github.com/kevinschouten88-web/ibstv/releases/download/mac-latest/';
const ALLOWED = 'https://github.com/kevinschouten88-web/ibstv/releases/download/';
const DIR = path.join(os.tmpdir(), 'ibstv-update');

let state = { phase: 'idle' };
let req = null;

function get(url, onData, depth = 0) {
  return new Promise((resolve, reject) => {
    if (depth > 6) return reject(new Error('Te veel doorverwijzingen'));
    req = https.get(url, { headers: { 'User-Agent': 'IBStv-Mac' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).toString(), onData, depth + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      if (!onData) {
        const chunks = []; let n = 0;
        res.on('data', c => { n += c.length; if (n < 256 * 1024) chunks.push(c); });
        res.on('end', () => resolve(Buffer.concat(chunks)));
      } else {
        const total = Number(res.headers['content-length']) || 0;
        res.on('data', c => onData(c, total));
        res.on('end', () => resolve());
      }
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('Geen antwoord van de server')));
  });
}

const arch = () => (process.arch === 'arm64' ? 'arm64' : 'x64');
function appBundle() {
  // .../IBStv.app/Contents/MacOS/IBStv  ->  .../IBStv.app
  const p = path.resolve(process.execPath, '..', '..', '..');
  return p.endsWith('.app') ? p : null;
}
function canReplace() {
  const app = appBundle();
  if (process.platform !== 'darwin' || !app) return 'Bijwerken kan alleen in de Mac-app.';
  if (app.includes('/AppTranslocation/') || app.startsWith('/Volumes/'))
    return 'Sleep IBStv eerst naar de map Programma\'s en open hem daar. Daarna kan IBStv zichzelf bijwerken.';
  try { fs.accessSync(path.dirname(app), fs.constants.W_OK); } catch (e) { return 'IBStv mag de map Programma\'s niet aanpassen. Werk bij met de nieuwe DMG van de website.'; }
  return null;
}

async function check(current) {
  if (process.platform !== 'darwin') return { supported: false };
  const raw = await get(BASE + 'version.json?t=' + Date.now());
  const info = JSON.parse(raw.toString('utf8'));
  const a = (info.assets || {})[arch()];
  return { supported: true, current, version: info.version, notes: info.notes || [], size: a ? a.size : 0, ok: !!a, blocked: canReplace() };
}

async function download() {
  if (state.phase === 'downloading') return;
  const raw = await get(BASE + 'version.json?t=' + Date.now());
  const info = JSON.parse(raw.toString('utf8'));
  const a = (info.assets || {})[arch()];
  if (!a || !a.url || !a.url.startsWith(ALLOWED) || !/^[0-9a-f]{64}$/i.test(a.sha256 || '')) throw new Error('Geen geldige update gevonden.');
  fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true });
  const zip = path.join(DIR, 'IBStv.zip');
  const out = fs.createWriteStream(zip), hash = crypto.createHash('sha256');
  state = { phase: 'downloading', done: 0, total: a.size || 0, version: info.version };
  try {
    await get(a.url, (c, total) => { out.write(c); hash.update(c); state.done += c.length; if (total) state.total = total; });
    await new Promise(r => out.end(r));
    if (state.phase !== 'downloading') throw new Error('Geannuleerd.');
    if (hash.digest('hex') !== a.sha256.toLowerCase()) throw new Error('Het gedownloade bestand klopt niet. Probeer het opnieuw.');
    state.phase = 'unpacking';
    await new Promise((res, rej) => execFile('/usr/bin/ditto', ['-x', '-k', zip, path.join(DIR, 'new')], e => e ? rej(e) : res()));
    const app = path.join(DIR, 'new', 'IBStv.app');
    if (!fs.existsSync(path.join(app, 'Contents', 'MacOS'))) throw new Error('De update is onvolledig.');
    state = { phase: 'ready', version: info.version, app };
  } catch (e) {
    try { out.destroy(); } catch (x) {}
    state = { phase: 'error', error: e.message === 'aborted' ? 'Geannuleerd.' : e.message };
  }
}

function cancel() { if (state.phase === 'downloading') { state = { phase: 'idle' }; try { req && req.destroy(new Error('aborted')); } catch (e) {} } }

// Oude app vervangen zodra IBStv is afgesloten, en de nieuwe openen
function apply(quit) {
  if (state.phase !== 'ready') throw new Error('Er staat nog geen update klaar.');
  const why = canReplace(); if (why) throw new Error(why);
  const app = appBundle(), q = s => "'" + String(s).replace(/'/g, "'\\''") + "'";
  const script = path.join(DIR, 'bijwerken.sh');
  fs.writeFileSync(script, [
    '#!/bin/sh',
    `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done`,
    `rm -rf ${q(app + '.oud')}`,
    `mv ${q(app)} ${q(app + '.oud')} && mv ${q(state.app)} ${q(app)} && rm -rf ${q(app + '.oud')} || { [ -d ${q(app + '.oud')} ] && [ ! -d ${q(app)} ] && mv ${q(app + '.oud')} ${q(app)}; }`,
    `xattr -dr com.apple.quarantine ${q(app)} 2>/dev/null`,
    `open ${q(app)}`,
    ''
  ].join('\n'), { mode: 0o755 });
  spawn('/bin/sh', [script], { detached: true, stdio: 'ignore' }).unref();
  state = { phase: 'applying' };
  setTimeout(quit, 300);
}

module.exports = { check, download: () => { download().catch(e => { state = { phase: 'error', error: e.message }; }); }, status: () => state, cancel, apply };
