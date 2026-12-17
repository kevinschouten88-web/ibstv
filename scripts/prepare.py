"""Vult het door 'flutter create' gemaakte project aan: rechten, naam en iPhone-instellingen."""
import plistlib
from pathlib import Path

NAME = "TV Remote"

manifest = Path("android/app/src/main/AndroidManifest.xml")
m = manifest.read_text()
if "android.permission.INTERNET" not in m:
    m = m.replace("<application", '<uses-permission android:name="android.permission.INTERNET"/>\n    <application', 1)
import re
m = re.sub(r'android:label="[^"]*"', f'android:label="{NAME}"', m, count=1)
manifest.write_text(m)

plist_path = Path("ios/Runner/Info.plist")
if plist_path.exists():
    with plist_path.open("rb") as f:
        p = plistlib.load(f)
    p["CFBundleDisplayName"] = NAME
    p["CFBundleName"] = NAME
    p["NSLocalNetworkUsageDescription"] = "Nodig om je Google TV Streamer in je thuisnetwerk te vinden en te bedienen."
    p["ITSAppUsesNonExemptEncryption"] = False
    with plist_path.open("wb") as f:
        plistlib.dump(p, f)
print("Project klaargezet")
