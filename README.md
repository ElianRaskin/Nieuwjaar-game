# De Grote Jaarafrekening

Een terugblikquiz voor op de tv, met de gsm als controller. Werkt op iPhone en Android, zonder installatie voor de spelers.

## Starten

1. Installeer [Node.js](https://nodejs.org) (versie 18 of nieuwer).
2. Voer in deze map uit:

   ```
   npm install
   npm start
   ```

3. Open op de laptop `http://localhost:3000/tv` in Chrome, sleep het venster naar de tv en druk op F.
4. Iedereen scant de QR-code. Laptop en gsm's moeten op dezelfde wifi zitten.
5. Druk op spatie om te starten en telkens om verder te gaan.

Vraagt je laptop of Node verbindingen mag ontvangen? Kies toestaan, anders kunnen de gsm's niet verbinden.

## Eigen vragen

Zonder eigen vragen start het spel met `vragen.voorbeeld.json` en de voorbeeldbeelden in `media/`. Voor je eigen spel:

1. Kopieer `vragen.voorbeeld.json` naar `vragen.json` en pas het aan.
2. Zet je foto's en video's in `media/`.

`vragen.json` en je eigen beelden worden niet mee in git gezet. Na een aanpassing: herlaad de tv-pagina in de lobby. Fouten in je vragen verschijnen daar ook.

| Ronde | Velden |
| --- | --- |
| `foto` | `bestand`, `vraag`, `opties`, `antwoord`, `stijl` (`zoom` of `wazig`), `focus` ([x, y] in procent: waar de zoom begint) |
| `video` | `bestand`, `vraag`, `antwoord` (de echte afloop), `stopOp` (seconden), optioneel `eindeOp`, `afleiders` en `verboden` (woorden die te dicht bij de waarheid zitten) |
| `quote` | `quote`, `antwoord`, optioneel `opties` (standaard alle `vrienden`) |
| `titel` | `bestand` (foto of video), optioneel `vraag`. Iedereen schrijft een titel, de groep stemt |
| `volgorde` | `fotos`: minstens 3 keer `bestand` en `wanneer`, in de juiste volgorde |
| `biecht` | `vraag`, optioneel `aantal` (standaard 3). Iedereen antwoordt anoniem, de rest raadt wie het schreef |
| `gedacht` | `vraag`, `opties`, optioneel `bestand`. De populairste keuze scoort, wie alleen staat drinkt |
| `wie` | `vraag`, optioneel `bestand`. Iedereen stemt op een speler |

## Drinkregels

- **Tussenstand en eindstand:** de laatste drinkt een slok, de eerste deelt er een uit via zijn gsm.
- **Per vraag:** een fout antwoord kost geen slok. De snelste, de beste leugenaars, de winnende titel en een perfecte volgorde delen slokken uit.
- **Zelf drinken:** laatste in de tussenstand, alleen staan bij Zelfde gedacht, ontmaskerd worden in De biecht of gekozen worden door de jury.
- **Huisregel:** elke ronde heeft een `regel` die geldt tot de volgende tussenstand.
- **Medeplichtige:** elke speler kan één keer per spel iemand laten meedrinken met zijn straf.

## Goed om te weten

- `antwoord` moet bij foto's en quotes letterlijk tussen de opties staan.
- `weetje` is overal optioneel en verschijnt bij de uitslag.
- Je kunt rondes toevoegen, herhalen of van volgorde wisselen.
- Zet `drinken` op `false` om zonder slokken te spelen.
- Extra beelden voor de aftermovie zet je in `media/aftermovie/`.

## Beelden van een iPhone

HEIC-foto's en sommige MOV-video's werken niet in Chrome. Op een Mac:

```
sips -s format jpeg foto.HEIC --out foto.jpg
```

Video's omzetten kan met ffmpeg:

```
ffmpeg -i video.MOV -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart video.mp4
```

## Als het niet werkt

- **Geen geluid op de tv:** klik in Windows op het luidsprekertje rechtsonder en kies de tv als uitvoer. Controleer met "Test geluid" in de lobby.
- **De gsm laadt de pagina niet:** controleer wifi, VPN en firewall. Gastnetwerken blokkeren vaak verkeer tussen toestellen. Gebruik dan de hotspot van een gsm en start opnieuw.
- **Verkeerd adres bij de QR-code:** geef het zelf op, bv. `IP=192.168.1.20 npm start` (Mac/Linux) of `$env:IP="192.168.1.20"; npm start` (PowerShell).
- **Poort bezet:** `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`).
- **Iemand valt weg:** pagina herladen, de punten blijven staan. Sluit de server niet, want dan ben je de punten kwijt.
