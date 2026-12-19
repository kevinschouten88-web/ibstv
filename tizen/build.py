#!/usr/bin/env python3
"""Stelt de Samsung-tv-versie samen in tizen/out en maakt een (nog niet ondertekend) IBStv-Tizen.wgt.
   Gebruik: python3 tizen/build.py   (vanuit de hoofdmap; vraagt npx/esbuild)"""
import os, re, shutil, subprocess, sys, zipfile, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tizen', 'out')
shutil.rmtree(OUT, ignore_errors=True)
os.makedirs(OUT)
for n in ['fonts', 'vendor']:
    shutil.copytree(os.path.join(ROOT, 'app', n), os.path.join(OUT, n))
shutil.copy(os.path.join(ROOT, 'app', 'icon.png'), OUT)
for n in ['config.xml', 'tizen.js']:
    shutil.copy(os.path.join(ROOT, 'tizen', n), OUT)
html = open(os.path.join(ROOT, 'app', 'index.html'), encoding='utf-8').read()

# Oudere Samsung-tv's hebben een oudere browser: de JavaScript omzetten naar een oudere vorm
def lower(js):
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as f:
        f.write(js); src = f.name
    r = subprocess.run(['npx', '--yes', 'esbuild@0.24.0', src, '--target=chrome69', '--log-level=warning'],
                       capture_output=True, text=True)
    os.unlink(src)
    if r.returncode: sys.exit('esbuild faalde:\n' + r.stderr)
    return r.stdout
def sub(m):
    attrs, body = m.group(1), m.group(2)
    if 'src=' in attrs or not body.strip(): return m.group(0)
    return '<script' + attrs + '>' + lower(body) + '</script>'
html = re.sub(r'<script([^>]*)>(.*?)</script>', sub, html, flags=re.S)

# Speler van de tv en de tv-laag vóór de app laden
inject = '<script src="$WEBAPIS/webapis/webapis.js"></script>\n<script src="tizen.js"></script>\n'
assert '<meta charset="utf-8">' in html
html = html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + inject, 1)
html = re.sub(r'(<body[^>]*>)', r'\1\n<object id="avplayer" type="application/avplayer" style="position:fixed;left:0;top:0;width:100%;height:100%;z-index:-1"></object>', html, count=1)
open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8').write(html)

wgt = os.path.join(ROOT, 'tizen', 'IBStv-Tizen.wgt')
with zipfile.ZipFile(wgt, 'w', zipfile.ZIP_DEFLATED) as z:
    for d, _, files in os.walk(OUT):
        for f in files:
            p = os.path.join(d, f); z.write(p, os.path.relpath(p, OUT))
print('klaar:', wgt, os.path.getsize(wgt), 'bytes')
