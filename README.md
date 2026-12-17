# TV Remote – afstandsbediening voor de Google TV Streamer 4K

Een app voor Android én iPhone met dezelfde knoppen als de originele afstandsbediening
(aan/uit, bron, stuurvlak + OK, terug, home, assistent, ster, volume, dempen, YouTube,
Netflix, afspelen/spoelen) plus een toetsenbord om direct op de tv te typen of tekst te plakken.

De app praat rechtstreeks met de Streamer via wifi. Er is geen computer of server nodig.

---

## 1. De apps laten bouwen (gratis, via GitHub)

Apps moeten "gebouwd" worden. Dat doet GitHub gratis voor je.

1. Maak een gratis account op **github.com**.
2. Klik rechtsboven op **+ → New repository**. Geef hem een naam (bijv. `tv-remote`),
   kies **Public** (dan is bouwen onbeperkt gratis) en klik **Create repository**.
3. Klik op **uploading an existing file** en sleep **de inhoud** van deze map erin
   (dus `lib`, `assets`, `scripts`, `.github`, `pubspec.yaml`, enz.). Klik **Commit changes**.
   - Zie je de map `.github` niet? Op een Mac: druk in Finder op `Cmd + Shift + .`
     om verborgen mappen te tonen.
4. Open het tabblad **Actions**. Het bouwen start vanzelf en duurt ongeveer 10–15 minuten.
   (Vraagt GitHub om Actions aan te zetten, klik dan op de groene knop.)
5. Als alles groen is: ga naar de hoofdpagina van je repository → **Releases** (rechts)
   → **TV Remote**. Daar staan:
   - `TV-Remote.apk` – voor Android
   - `TV-Remote.ipa` – voor iPhone

## 2. Installeren op Android

1. Open de Releases-pagina op je Android-telefoon en tik op **TV-Remote.apk**.
2. Open het gedownloade bestand. Android vraagt om toestemming om apps uit
   "onbekende bronnen" te installeren: sta dat toe voor je browser.
3. Tik **Installeren**. Klaar – de app staat bij je andere apps.

Bij een nieuwe versie moet je de oude app eerst verwijderen (elke bouw heeft een eigen handtekening).

## 3. Installeren op iPhone

Apple laat alleen apps uit de App Store toe, tenzij je ze zelf ondertekent. Dat kan gratis
met je eigen Apple ID, maar je hebt er één keer een computer (Windows of Mac) voor nodig.

1. Download **TV-Remote.ipa** op je computer.
2. Installeer **Sideloadly** (sideloadly.io). Op Windows heb je ook iTunes en iCloud
   nodig, de versies van de Apple-website (niet die uit de Microsoft Store).
3. Sluit je iPhone met een kabel aan, open Sideloadly, sleep het `.ipa`-bestand erin,
   vul je Apple ID in en klik **Start**.
4. Op de iPhone:
   - **Instellingen → Privacy en beveiliging → Ontwikkelaarsmodus** aanzetten (iPhone herstart).
   - **Instellingen → Algemeen → VPN en apparaatbeheer** → je Apple ID → **Vertrouw**.
5. Open de app en sta **Lokaal netwerk** toe als daarom gevraagd wordt.

Let op: met een gratis Apple ID werkt de app **7 dagen**. Daarna installeer je hem opnieuw
met Sideloadly (je koppeling blijft bewaard). Met een betaald Apple Developer-account
(€99 per jaar) werkt hij een jaar.

## 4. Eerste keer koppelen

1. Zet de tv aan en zorg dat je telefoon op dezelfde wifi zit als de Streamer.
2. Open de app. Hij zoekt de Streamer zelf; lukt dat niet, vul dan het IP-adres in
   (op de tv: **Instellingen → Systeem → Over → Status**).
3. Tik **Koppelen**. Op de tv verschijnt een code van 6 tekens; vul die in.

De eerste keer kan het een halve minuut duren, omdat de app dan een eigen beveiligingssleutel maakt.

## Knoppen

| Knop | Doet |
|---|---|
| ⏻ / ⎆ | Aan/uit en bron (via HDMI-CEC van je tv) |
| Stuurvlak / OK | Navigeren; OK lang indrukken = extra menu |
| ↶ / ⌂ | Terug / Home |
| 🎤 | Google-assistent |
| ☆ | Ster-knop: opent de instellingen |
| + / − / 🔇 | Volume (ingedrukt houden = snel) en dempen |
| YouTube / Netflix | Opent de app direct |
| ⏪ ⏯ ⏩ | Spoelen en afspelen/pauze |
| ⌨ Toetsenbord | Typ live op de tv, wissen, Enter, of plak tekst |

## Problemen?

- **Geen verbinding**: staat de Streamer aan en zit je telefoon op dezelfde wifi (niet op een gastnetwerk)?
- **Koppelen mislukt steeds**: op de tv: Instellingen → Apps → Alle apps → Systeem-apps tonen →
  *Android TV Remote Service* → Opslag → Gegevens wissen. Daarna opnieuw koppelen.
- **Bouwen mislukt op GitHub**: open de rode stap in het tabblad Actions en kopieer de foutmelding.
