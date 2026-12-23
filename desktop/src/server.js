'use strict';
/*
 * Ingebouwde server van de IPTV-speler.
 * Draait alleen op deze computer (127.0.0.1) en:
 *  - toont de speler,
 *  - stuurt verzoeken door naar de IPTV-server (/proxy), zodat er geen
 *    CORS- of http/https-problemen zijn,
 *  - zet zenders die de speler niet zelf kan tonen (H.265/HEVC, Dolby-geluid)
 *    om met ffmpeg (/convert).
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const UA = 'VLC/3.0.20 LibVLC/3.0.20';
const MAX_CONVERSIONS = 4;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml'
};

let conversions = 0;

function proxied(u) { return '/proxy?url=' + encodeURIComponent(u); }

function rewritePlaylist(text, base) {
  return text.split(/\r\n|\n|\r/).map(line => {
    const s = line.trim();
    if (!s) return '';
    if (s.startsWith('#')) return s.replace(/URI="([^"]+)"/g, (m, u) => `URI="${proxied(new URL(u, base).href)}"`);
    return proxied(new URL(s, base).href);
  }).join('\n') + '\n';
}

/** Vraagt een url op en volgt doorverwijzingen. holder.req/res worden bijgehouden om te kunnen afbreken. */
function upstream(url, headers, holder, cb, hops = 0) {
  let u;
  try { u = new URL(url); } catch (e) { return cb(e); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return cb(new Error('Ongeldig adres'));
  const mod = u.protocol === 'https:' ? https : http;
  const req = mod.request(u, { method: 'GET', headers, rejectUnauthorized: false }, res => {
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 6) {
      res.resume();
      return upstream(new URL(res.headers.location, u).href, headers, holder, cb, hops + 1);
    }
    holder.res = res;
    cb(null, res, u.href);
  });
  req.setTimeout(25000, () => req.destroy(new Error('Time-out')));
  req.on('error', err => { if (!holder.res) cb(err); });
  holder.req = req;
  req.end();
}

function sendText(res, code, text, type = 'text/plain; charset=utf-8') {
  if (res.headersSent) { res.end(); return; }
  const body = Buffer.from(text);
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}

function handleProxy(req, res, url) {
  const headers = { 'User-Agent': UA, 'Accept': '*/*' };
  if (req.headers.range) headers.Range = req.headers.range;
  const holder = {};
  res.on('close', () => { try { holder.req && holder.req.destroy(); } catch (e) {} });
  upstream(url, headers, holder, (err, up, finalUrl) => {
    if (err) return sendText(res, 502, 'IPTV-server niet bereikbaar: ' + err.message);
    const ctype = up.headers['content-type'] || '';
    const p = new URL(finalUrl).pathname.toLowerCase();
    if (/mpegurl/i.test(ctype) || /\.m3u8?$/.test(p)) {
      const chunks = []; let size = 0;
      up.on('data', c => { size += c.length; if (size > 8 * 1024 * 1024) up.destroy(); else chunks.push(c); });
      up.on('end', () => {
        let body = Buffer.concat(chunks);
        let type = ctype || 'application/octet-stream';
        const text = body.toString('utf8');
        if (text.trimStart().startsWith('#EXTM3U')) {
          body = Buffer.from(rewritePlaylist(text, finalUrl));
          type = 'application/vnd.apple.mpegurl';
        }
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store' });
        res.end(body);
      });
      up.on('error', () => sendText(res, 502, 'Verbinding verbroken'));
      return;
    }
    const out = { 'Cache-Control': 'no-store' };
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified']) {
      if (up.headers[h]) out[h] = up.headers[h];
    }
    res.writeHead(up.statusCode || 200, out);
    up.pipe(res);
    up.on('error', () => res.destroy());
  });
}

const NET = ['-protocol_whitelist', 'http,https,tcp,tls,crypto,httpproxy', '-user_agent', UA];

/**
 * Zet een stream om naar H.264 + AAC in MPEG-TS, zodat de speler hem kan tonen.
 * Live: zo snel mogelijk, met herverbinden.
 * Film/aflevering (vod=1): begint op `ss` seconden, kiest geluidsspoor `ai`
 * en leest in een rustig tempo, zodat niet de hele film in het geheugen komt.
 */
function handleConvert(res, url, q, ffmpeg) {
  if (!/^https?:\/\//i.test(url)) return sendText(res, 400, 'Ongeldig adres');
  if (!ffmpeg || !fs.existsSync(ffmpeg)) return sendText(res, 501, 'ffmpeg niet gevonden');
  if (conversions >= MAX_CONVERSIONS) return sendText(res, 503, 'Te veel tegelijk omgezet');
  const v = q.get('v'), a = q.get('a'), vod = q.get('vod') === '1';
  const ss = Math.max(0, Number(q.get('ss')) || 0);
  const ai = Math.max(0, Math.floor(Number(q.get('ai')) || 0));
  conversions++;
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', ...NET];
  if (vod) {
    if (ss > 0) args.push('-ss', ss.toFixed(2));
    args.push('-readrate', '1.6');
  } else {
    args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
  }
  args.push('-fflags', '+genpts+discardcorrupt', '-i', url,
    '-map', '0:v:0?', '-map', vod ? `0:a:${ai}?` : '0:a:0?', '-sn', '-dn');
  if (v === 'copy') args.push('-c:v', 'copy');
  else {
    args.push('-vf', 'yadif=deint=interlaced', '-c:v', 'libx264', '-preset', 'veryfast');
    if (!vod) args.push('-tune', 'zerolatency');
    args.push('-crf', vod ? '20' : '21', '-g', '50', '-pix_fmt', 'yuv420p');
  }
  if (a === 'copy') args.push('-c:a', 'copy');
  else args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2');
  args.push('-f', 'mpegts', '-muxdelay', '0', '-muxpreload', '0', 'pipe:1');

  let done = false;
  const finish = () => { if (!done) { done = true; conversions--; } };
  const proc = spawn(ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  proc.on('error', () => { finish(); sendText(res, 500, 'ffmpeg kon niet starten'); });
  proc.on('exit', () => { finish(); res.end(); });
  res.on('close', () => { try { proc.kill('SIGKILL'); } catch (e) {} });
  res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' });
  proc.stdout.pipe(res);
}

/** Leest welke beeld-, geluids- en ondertitelsporen een bestand heeft, en hoe lang het duurt. */
function parseProbe(text) {
  const out = { duration: 0, container: '', video: null, audio: [], subs: [] };
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (d) out.duration = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
  const c = /Input #0,\s*([^,]+)/.exec(text);
  if (c) out.container = c[1].trim();
  let last = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\(([A-Za-z]{2,3})\))?:\s*(Video|Audio|Subtitle):\s*([A-Za-z0-9_]+)(.*)$/.exec(line);
    if (m) {
      const [, lang, kind, codec, rest] = m;
      last = null;
      if (kind === 'Video') {
        if (/attached pic/i.test(rest) || out.video) continue;
        out.video = { codec: codec.toLowerCase(), tenbit: /p10|p12/.test(rest) };
      } else if (kind === 'Audio') {
        last = { codec: codec.toLowerCase(), lang: (lang || '').toLowerCase(), title: '', def: /\(default\)/.test(rest), ch: (/(\d\.\d|stereo|mono)/.exec(rest) || [])[1] || '' };
        out.audio.push(last);
      } else {
        last = { codec: codec.toLowerCase(), lang: (lang || '').toLowerCase(), title: '' };
        out.subs.push(last);
      }
      continue;
    }
    const t = /^\s{4,}title\s*:\s*(.+)$/.exec(line);
    if (t && last && !last.title) last.title = t[1].trim();
  }
  return out;
}

function handleProbe(res, url, ffmpeg) {
  if (!/^https?:\/\//i.test(url)) return sendText(res, 400, 'Ongeldig adres');
  if (!ffmpeg || !fs.existsSync(ffmpeg)) return sendText(res, 501, 'ffmpeg niet gevonden');
  const proc = spawn(ffmpeg, ['-hide_banner', '-nostdin', ...NET, '-i', url], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '', sent = false;
  const reply = () => {
    if (sent) return; sent = true;
    clearTimeout(timer);
    try { proc.kill('SIGKILL'); } catch (e) {}
    const info = parseProbe(err);
    if (!info.video && !info.audio.length) return sendText(res, 502, 'Bestand niet leesbaar');
    sendText(res, 200, JSON.stringify(info), 'application/json');
  };
  const timer = setTimeout(reply, 20000);
  proc.stderr.on('data', c => {
    err += c.toString('utf8');
    if (err.length > 200000 || /At least one output file must be specified|Output #0/.test(err)) reply();
  });
  proc.on('exit', reply);
  proc.on('error', () => { if (!sent) { sent = true; clearTimeout(timer); sendText(res, 500, 'ffmpeg kon niet starten'); } });
  res.on('close', () => { if (!sent) { sent = true; clearTimeout(timer); try { proc.kill('SIGKILL'); } catch (e) {} } });
}

function serveStatic(res, root, rel) {
  const file = path.normalize(path.join(root, rel));
  const allowed = ['index.html', 'vendor' + path.sep, 'fonts' + path.sep, 'icon.png'];
  const relNorm = path.relative(root, file);
  if (relNorm.startsWith('..') || !allowed.some(a => relNorm === a || relNorm.startsWith(a))) return sendText(res, 404, 'Niet gevonden');
  fs.readFile(file, (err, data) => {
    if (err) return sendText(res, 404, 'Niet gevonden');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'no-store' });
    res.end(data);
  });
}

// Bijwerken (alleen de Mac-app). Elk verzoek moet de sleutel van deze sessie meesturen, zodat geen andere website
// op deze computer een update kan starten.
function handleUpdate(req, res, u, update) {
  const json = (code, o) => sendText(res, code, JSON.stringify(o), 'application/json');
  if (!update || req.headers['x-ibs-key'] !== update.key) return json(403, { error: 'Niet toegestaan' });
  const act = u.searchParams.get('a');
  if (act === 'check') return update.check().then(r => json(200, r), e => json(502, { error: 'Controleren op updates lukte niet. Controleer je internet.' }));
  if (act === 'download') { update.download(); return json(200, { ok: true }); }
  if (act === 'status') return json(200, update.status());
  if (act === 'cancel') { update.cancel(); return json(200, { ok: true }); }
  if (act === 'apply') { try { update.apply(); return json(200, { ok: true }); } catch (e) { return json(409, { error: e.message }); } }
  return json(400, { error: 'Onbekend' });
}

function startServer({ root, ffmpeg, ports, update }) {
  const server = http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch (e) { return sendText(res, 400, 'Ongeldig verzoek'); }
    const url = u.searchParams.get('url') || '';
    switch (u.pathname) {
      case '/': return serveStatic(res, root, 'index.html');
      case '/status':
        return sendText(res, 200, JSON.stringify({ ffmpeg: !!(ffmpeg && fs.existsSync(ffmpeg)), conversions, max: MAX_CONVERSIONS }), 'application/json');
      case '/proxy':
        if (!/^https?:\/\//i.test(url)) return sendText(res, 400, 'Ongeldig adres');
        return handleProxy(req, res, url);
      case '/convert':
        return handleConvert(res, url, u.searchParams, ffmpeg);
      case '/probe':
        return handleProbe(res, url, ffmpeg);
      case '/__update':
        return handleUpdate(req, res, u, update);
      default:
        return serveStatic(res, root, decodeURIComponent(u.pathname.slice(1)));
    }
  });
  server.keepAliveTimeout = 5000;
  const list = (ports && ports.length) ? ports.slice() : [47863];
  return new Promise((resolve, reject) => {
    const tryNext = () => {
      const port = list.shift();
      if (port === undefined) return reject(new Error('Geen vrije poort gevonden'));
      server.once('error', err => { if (err.code === 'EADDRINUSE') tryNext(); else reject(err); });
      server.listen(port, '127.0.0.1', () => resolve(port));
    };
    tryNext();
  });
}

module.exports = { startServer, parseProbe };

// Los starten om te testen: node server.js
if (require.main === module) {
  const ff = process.env.FFMPEG || 'ffmpeg';
  const which = ff.includes(path.sep) ? ff : (process.env.PATH || '').split(path.delimiter).map(d => path.join(d, ff)).find(p => fs.existsSync(p));
  startServer({ root: __dirname, ffmpeg: which, ports: [Number(process.env.PORT || 8765)] })
    .then(p => console.log('IPTV-speler test-server op http://127.0.0.1:' + p));
}
