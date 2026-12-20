"""Voegt bij het publiceren van de website beveiligingsinstellingen toe aan elke pagina.
GitHub Pages kan geen eigen headers sturen, daarom gaat dit via <meta>-tags.
- Content-Security-Policy: alleen scripts van de site zelf (en de exacte inline scripts, via hun hash),
  verbindingen alleen naar Supabase, de wachtwoordlekcheck en Cloudflare Turnstile.
- Referrer: geen adressen doorgeven aan andere sites.
Gebruik: python3 tools/site_csp.py <map>   (past de bestanden in die map aan)
"""
import base64, hashlib, pathlib, re, sys

SUPA = 'https://amhemszydmerwqspvomc.supabase.co'
root = pathlib.Path(sys.argv[1])
for f in sorted(root.glob('*.html')):
    s = f.read_text(encoding='utf-8')
    if 'Content-Security-Policy' in s:
        continue
    hashes = ["'sha256-%s'" % base64.b64encode(hashlib.sha256(m.encode('utf-8')).digest()).decode()
              for m in re.findall(r'<script>(.*?)</script>', s, re.S)]
    csp = '; '.join([
        "default-src 'self'",
        "script-src 'self' https://challenges.cloudflare.com " + ' '.join(hashes),
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        f"connect-src 'self' {SUPA} wss://{SUPA[8:]} https://api.pwnedpasswords.com https://challenges.cloudflare.com",
        "frame-src https://challenges.cloudflare.com",
        "worker-src 'none'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "upgrade-insecure-requests",
    ])
    tags = (f'<meta http-equiv="Content-Security-Policy" content="{csp}">\n'
            '<meta name="referrer" content="strict-origin-when-cross-origin">\n')
    s2 = re.sub(r'(<meta charset="utf-8">\n?)', lambda m: m.group(1) + tags, s, count=1)
    assert s2 != s, f'geen <meta charset> gevonden in {f.name}'
    f.write_text(s2, encoding='utf-8')
    print(f'{f.name}: {len(hashes)} inline script(s)')
