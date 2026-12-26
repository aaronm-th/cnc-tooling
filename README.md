# ⚙️ CNC-Werkstatt

Aufträge mit Zeichnungen verwalten und NC-Programme für Dreh- und Fräsmaschinen **im Büro schreiben, prüfen und verwalten**
statt an der Maschine – als G-Code (ISO/EIA) oder als Mazatrol-Einrichteblatt.
Für kleine Fertigungsbetriebe, selbst gehostet auf dem Mini-PC, aufgebaut wie Wortgeflüster und Rezeptebuch
(Django + Vue + Docker).

## Funktionen

- **Aufträge**: Auftragsnummer (fortlaufend je Jahr, z. B. 2026-001), Teil, Zeichnungsnr. + Index, Kunde, Bestellnr., Werkstoff,
  Stückzahl, Liefertermin (überfällige rot), Status *Offen → In Arbeit → Erledigt → Archiviert*, Suche (auch nach Programmnummer)
  und Filter nach Maschine/Status, **Wiederholauftrag** mit einem Klick (Programme und Zeichnungen werden übernommen).
  Die Auftragsseite ist eine Übersicht aus Kacheln (Auftragsdaten, Zeichnung, 3D-Modell, CNC-Programme, Rüstpläne,
  Messprogramme, Fotos & Dokumente) mit dem Wichtigsten je Bereich; ein Klick öffnet nur diesen Bereich
- **Zeichnungen & Anhänge** je Auftrag: PDF-Zeichnungen, 3D-Modelle, Fotos der Aufspannung, Mazatrol-Sicherungen … per Drag & Drop
  (bis 100 MB je Datei). Die Zeichnung wird neben dem Auftrag, im G-Code-Editor (statt der Simulation) und neben dem
  Mazatrol-Blatt angezeigt; „In eigenem Fenster öffnen“ für den zweiten Bildschirm
- **3D-Ansicht für STEP/IGES** mit Mess-Werkzeugleiste: Ø/Radius (Bohrung, Welle, Kegelwinkel, Rundungsradius, Kreiskante,
  Kantenlänge), Abstand Fläche–Fläche, Kante–Kante, Achsabstand, Kreismitte–Kante, Achse–Fläche, Bohrungstiefe, Winkel und
  Punkt–Punkt (ΔX/ΔY/ΔZ); Flächen, Kanten und Ecken anklickbar; Schnitt, Durchsicht, Standardansichten. Gemessen wird an den
  erkannten CAD-Flächen (Ebene, Zylinder, Kegel, Torus, Kugel) und -Kanten (Gerade, Kreis, Bogen), nicht am Dreiecksnetz
- **Volumen, Oberfläche und Gewicht** des Modells mit der Dichte des Werkstoffs aus dem Auftrag; das Gewicht steht auch am Anhang und in der Auftragsliste (je Stück
  und × Stückzahl). Das Volumen rechnet der Browser beim ersten Öffnen des Auftrags aus und speichert es am Anhang; alternativ
  Gewicht je Stück von Hand (z. B. aus der Zeichnung) – Haken „Gewicht aus 3D-Modell übernehmen“ in den Auftragsdaten
- **Werkstoffliste** mit Dichte: rund 80 gängige Stähle, Werkzeug- und Edelstähle, Guss, Aluminium, Kupfer/Messing/Bronze,
  Titan und Kunststoffe sind vorbelegt, eigene lassen sich ergänzen. Im Auftrag wird der Werkstoff mit Suche (Nummer, Kurzname,
  alte Bezeichnung wie V2A, GG25, Ms58) gewählt; vorhandene Aufträge werden beim Update über ihren Werkstoff-Text zugeordnet
- **Programme als Arbeitsgänge** im Auftrag (OP10, OP20 … sortierbar): Nummer (O…), Maschine, Rohteil, Notizen für den Werker,
  Status *Entwurf → Zur Prüfung → Freigegeben → Archiviert*
- **Mazatrol-Einrichteblatt**: Einheiten wie an der Steuerung (Drehen: MATERIAL, BAR, CPY, CORNER, FACING, THREAD, T.GROOVE,
  DRILL, TAP, M-CODE, MANUAL PRO, END · Fräsen: COMMON, WPC, FACE MILL, LINE …, POCKET, DRILLING, TAPPING …) mit
  Werkzeug- (SNo.) und Formsequenz (FIG). Im Büro ausfüllen, im Querformat drucken, an der Maschine abtippen. Versionen mit Vergleich.
  Eine Mazatrol-Datei erzeugt die App bewusst nicht (Binärformat von Mazak, je Generation verschieden)
- **Editor** (CodeMirror 6): G-Code-Hervorhebung, Suchen/Ersetzen, Erklärung der G-/M-Codes beim Überfahren,
  Bausteine (Planen, G71/G70, Einstich, Gewinde G76, Bohrzyklen, Taschen …), Satznummern neu vergeben oder entfernen
- **Bausteine** (eigene Seite): Code-Stücke der Werkstatt je Drehen/Fräsen, freigegeben für alle oder ausgewählte Maschinen; „??“ markiert Eingabefelder, die man nach dem Einfügen mit Tab ausfüllt
  `{Anfahren Ø:52.}`, die beim Einfügen abgefragt werden, und `{@live_tool_cw:M13}` für M-Codes aus der Code-Tabelle der Maschine;
  im Editor markierte Zeilen lassen sich direkt als Baustein speichern
- **Prüfung beim Tippen**: Syntaxfehler, unbekannte Codes, unpassende Kreisbögen, fehlender Vorschub/Spindel,
  G96 ohne Drehzahlbegrenzung, Koordinaten ohne Dezimalpunkt (Fanuc!), F mm/U vs. mm/min verwechselt, Werkzeuge, die im Rüstplan
  nicht belegt sind, Bohrer/Fräser ohne angetriebenen Halter, fehlendes Programmende …
- **Simulation der Verfahrwege**: Eilgang/Vorschub je Werkzeug farbig, Abspielen mit Geschwindigkeit, Satz für Satz, „bis Cursorzeile“,
  Klick auf eine Bahn springt in den Code. Drehen als X/Z-Schnitt mit Materialabtrag, Fräsen von oben (Tiefe als Grauwert),
  von vorne/seitlich und in 3D – auch dort mit Abtrag als Volumen (Drehkontur rotiert, Fräsen von oben bzw. von der Stirnseite
  als Höhenfeld, mitlaufend beim Abspielen). Fanuc-Drehzyklen G70–G76, G90/G92/G94 (System A) bzw. G77/G78/G79 (System B),
  Bohrzyklen G81–G89
- **Fertigteil aus dem 3D-Modell in der Simulation**: Das STEP-Modell des Auftrags erscheint als grüne Kontur – beim Drehen
  als Schnitt durch die Drehachse (Achse wird aus den Zylinderflächen erkannt, Z0 an der rechten Planfläche, „Teil umgedreht“
  für die zweite Seite, Gegenspindel automatisch gespiegelt), sonst als CAD-Kanten. Beim Fräsen wählbar: welche Modellachse
  oben ist, Drehung um Z und Nullpunkt (Ecke/Mitte, oben/unten) plus Versatz. Die Einstellung wird am Programm gespeichert
- **Laufzeit-Schätzung** (gesamt, je Werkzeug), Verfahrwege, Bearbeitungsbereich
- **Versionen**: jede Speicherung mit Codeänderung wird aufgehoben, Vergleich (Diff) mit dem aktuellen Stand, zurückholen;
  Schutz vor gegenseitigem Überschreiben, wenn zwei Leute gleichzeitig dasselbe Programm bearbeiten
- **Messprogramme** (z. B. DeMeet `*.amp`): eigene Kachel im Auftrag. Programme hochladen (oder auf den Auftrag ziehen), jede
  Änderung als neue Version mit Änderungsnotiz, Download für die Messmaschine unter dem ursprünglichen Dateinamen, ältere Versionen
  bleiben abrufbar. Der Programminhalt von DeMeet ist vom Hersteller verschlüsselt und wird nicht geöffnet; angezeigt wird, was die
  Datei offen mitbringt (Softwarestand, Speicherzeit, Speicherpfad). Je Messprogramm lassen sich **Unterlagen** ablegen
  (Fotos der Aufspannung, Prüfpläne, Messprotokolle …), für alle Versionen oder eine bestimmte; Bilder mit Vorschau, PDFs öffnen
  im Browser. Wiederholaufträge übernehmen die Messprogramme samt Versionen und Unterlagen.
- **Werkzeugbestand & Rüstplan**: alle Werkzeuge der Werkstatt in einem maschinenunabhängigen Bestand. Jedes Programm hat seinen
  eigenen Rüstplan (Platz, Korrektur, Werkzeug, Notiz wie Ausspannlänge) – „Aus Programm übernehmen“ legt die Plätze aus den T-Wörtern an
  und schlägt aus den Kommentaren (`T0505 (BOHRER D5 ANGETRIEBEN)`) passende Werkzeuge vor; „Kopieren von …“ übernimmt den Plan eines
  ähnlichen Teils, Wiederholaufträge nehmen ihn mit. Der Auftrag zeigt alle Rüstpläne (je mit dem NC-Programm, für das sie gelten) und eine Werkzeugliste gesamt –
  beides lässt sich dort direkt drucken (ein Rüstblatt je Programm bzw. die Werkzeugliste mit Abhakkästchen).
- **Maschinen**: Steuerung, Eilgang, Drehzahlgrenze, Dateiendung, CR/LF, Programmvorlage mit Platzhaltern, Grundbelegung
  (Werkzeuge, die meist eingerüstet bleiben – füllt neue Rüstpläne vor)
- **Maschinenkonfiguration**: Achsen mit Bezeichnung, Art und Verfahrbereich (z. B. C-Achse, Gegenspindel, B-Schwenkkopf) und eine
  **G-/M-Code-Tabelle je Maschine** (Bedeutung + Wirkung, vorbelegt für Fanuc Drehen/Fräsen und Mazak EIA). Der Editor erklärt die Codes
  beim Überfahren so, wie sie an der Maschine gemeint sind, und warnt bei fremden Codes, Achsen oder Werten außerhalb des Bereichs.
  Konfiguration von einer anderen Maschine kopieren. **Ganze Maschine als Datei** (`*.maschine.json`: Grunddaten, Achsen, Codes,
  Programmvorlage, Werkzeuge) exportieren und unter „Maschine importieren“ wieder anlegen – Beispiel: `backend/beispiel/maschinen/`
- **Angetriebene Werkzeuge & C-Achse**: C-/Y-Positionierung, Bohrbilder stirnseitig und radial (G83/G87), Polarkoordinaten- (G12.1)
  und Zylinderinterpolation (G7.1) werden simuliert – mit den Ansichten Stirnseite, Mantel (abgewickelt) und 3D
- **Gegenspindel**: Umschalten per Code aus der Code-Tabelle (Spalte „Spindel“, z. B. G54/G55, oder M-Code „Gegenspindel wählen“), Teileübergabe mit verfahrender Gegenspindel (in der Drehansicht
  sichtbar), Rückseitenbearbeitung in eigener Ansicht – Achsbuchstaben und Codes kommen aus der Maschinendefinition
- **Austausch mit der Maschine**: NC-Dateien importieren (auch per Drag & Drop, Latin-1 wird erkannt) und für USB-Stick/Netzlaufwerk
  herunterladen (richtige Endung und Zeilenenden)
- **FTP zur Steuerung**: je Maschine Adresse, Anmeldung und Programmordner hinterlegen (Maschinen → „FTP zur Steuerung“, mit
  Verbindungstest und Ordnerwahl). Im Editor „An Maschine“ sendet den gespeicherten Stand; vorher prüft die App, ob dort schon
  eine Datei liegt und ob sie einer Version entspricht – wurde sie an der Steuerung geändert, warnt sie, zeigt die Unterschiede
  und holt den Maschinenstand auf Wunsch in den Editor. Ähnliche Dateien (O1001 = O1001.nc = o01001.NC, oder gleiche O-Nummer im
  Programmkopf) werden gemeldet; gesendet wird erst nach einem Bestätigungsfenster mit Prüfliste und Häkchen (auch serverseitig
  erzwungen), mit deutlichen Warnungen bei nicht freigegebenen Programmen, Prüffehlern oder unpassendem Dateinamen. „Von Maschine holen“ (Editor: „Mehr“, Auftrag: „Von Maschine“) lädt
  Programme von der Steuerung. Jede Übertragung wird mit Version, Datei und Zeit protokolliert. Die Verbindung baut der
  Backend-Container auf (passiver Modus); die Zugangsdaten stehen in der Datenbank, nicht in der Maschinen-Datei.
- **Rüstblatt drucken** (Programm mit Version, Auftrag, Rüstplan mit Abhakkästchen, Rohteil, Laufzeit, Notizen, optional mit Programmlisting) – im Editor oder für alle Programme auf einmal aus der Kachel „Rüstpläne“ im Auftrag
- **Quick Model Viewer**: 3D-Modell ohne Auftrag öffnen, messen und wiegen (Kachel auf der Startseite, die Datei bleibt im Browser)
- Nutzer (Profile) ohne Passwort: werden im Django-Admin unter „Profile“ angelegt und beim Anlegen/Importieren als **Ersteller**,
  beim Speichern von Programmen als **Bearbeiter** ausgewählt – sonst braucht die App kein Profil. Django-Admin unter `/admin/`, API-Doku unter `/api/docs`

### Auf Tempo ausgelegt

- Der G-Code wird in einem **Web Worker** ausgewertet – der Editor bleibt auch bei CAM-Programmen mit 100.000 Zeilen flüssig.
- Die Anzeige zeichnet mit **Canvas 2D** statt WebGL-Voxeln: Bahnen werden einmal aufgebaut und als Bild zwischengespeichert,
  Verschieben/Zoomen/Abspielen laufen dadurch mit 60 fps.
- Editor und Maschinenverwaltung werden erst bei Bedarf geladen; die Startseite ist klein.
- Die 3D-Ansicht (three.js + OpenCascade als WebAssembly, ca. 3 MB gzip) wird erst beim Öffnen eines Modells geladen;
  das Einlesen und die Flächenerkennung laufen in einem Web Worker, gezeichnet wird nur bei Bewegung.
- Zeichnungen schickt in Produktion nginx direkt vom Volume (`X-Accel-Redirect`) – große PDFs blockieren keinen Django-Worker.

## Architektur

| Teil | Technik |
| --- | --- |
| Backend | Django 5 + Django Ninja (REST-API), Apps `profiles`, `machines` (Maschinen, Grundbelegung & Werkzeugbestand), `orders` (Aufträge & Anhänge), `programs` (Programme, Mazatrol-Blätter & Versionen) |
| Datenbank | PostgreSQL 15 (Prod), SQLite (Dev) |
| Frontend | Vue 3 + TypeScript, vue-router, Tailwind CSS 4, CodeMirror 6, lucide-vue-next, axios |
| G-Code | `frontend/src/lib/gcode/` – Tokenizer, Interpreter (Fanuc/ISO), Worker, Kurzreferenz, Textwerkzeuge (mit Tests) |
| Mazatrol | `frontend/src/lib/mazatrol.ts` – Einheiten-Katalog Drehen/Fräsen, Textform für den Versionsvergleich (mit Tests) |
| Auslieferung | nginx (Vue-Build + Proxy für `/api`, `/admin`; liefert `/static` und Anhänge aus, gzip) |
| Dateien | Anhänge im Volume `cnc_media_data` (Dev: `backend/data/media`) |
| Betrieb | Docker Compose: `docker-compose.yml` + `override` (Dev) bzw. `prod` |

```
cnc-tooling/
├── backend/            Django-Projekt (config/settings/{base,dev,prod}.py)
│   ├── profiles/       Profile
│   ├── machines/       Maschinen, Werkzeugbestand, Grundbelegung, Programmvorlagen
│   ├── orders/         Aufträge, Anhänge (Zeichnungen), Wiederholauftrag
│   └── programs/       Programme/Mazatrol-Blätter, Revisionen, Download
├── frontend/           Vue-App (src/views, src/components, src/lib/gcode)
├── 00_documentation/   Befehle, Ports, HTTPS, mehrere Server
├── backup/             optionales nächtliches Backup aufs NAS (Compose-Profil „backup“)
├── legacy/             alter Prototyp (Rust/WASM-Voxel-Simulation, Monaco) – wird nicht mehr gebaut
└── docker-compose*.yml
```

## Parallel zu anderen Apps auf demselben Server (Wortgeflüster, Stempeluhr …)

- Compose-Projektname `cnc` → eigene Netzwerke & Volumes (`cnc_postgres_data`, `cnc_media_data`, …)
- Containernamen `cnc_postgres`, `cnc_backend`, `cnc_frontend`
- Ports nach festem Schema ([`00_documentation/PORTS.md`](00_documentation/PORTS.md)): Prod **8140** (über `APP_PORT` änderbar),
  Dev **8141** (Frontend) / **8142** (Backend), HTTPS **8143**

## Installation auf einem Server

```bash
sudo ss -tlnp | grep -E ':814[0-9]\b'   # Ports frei?
git clone <repo-url> cnc-tooling && cd cnc-tooling
cp .env.example .env.prod               # SECRET_KEY, Passwort und Hosts anpassen
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Danach ist die App unter `http://<server>:8140` erreichbar. Einen zufälligen `SECRET_KEY` erzeugt z. B.
`python3 -c "import secrets; print(secrets.token_urlsafe(50))"`.

Erste Schritte: im Django-Admin unter „Profile“ die Nutzer anlegen → unter **Werkzeuge** den Werkzeugbestand pflegen (kann auch nach und nach aus den Rüstplänen
wachsen) → unter **Maschinen** die Maschinen mit Steuerung und Dateiendung eintragen (bei Fanuc-Drehmaschinen das G-Code-System A/B prüfen) → **Neuer Auftrag** (oder die Zeichnung einfach auf die
Auftragsliste ziehen) → im Auftrag NC-Programme bzw. Mazatrol-Blätter anlegen oder vorhandene NC-Dateien hineinziehen.

Zum Ausprobieren oder Vorführen legt `python manage.py beispiel_anlegen` (im Backend-Container) einen fertigen Beispielauftrag an:
Flanschwelle mit Zeichnung, STEP-Modell, Maschine mit Gegenspindel und NC-Programm, siehe
[`backend/beispiel/flanschwelle/`](backend/beispiel/flanschwelle/ANLEITUNG.md).
Gibt es ihn schon, ändert der Befehl nichts; `python manage.py beispiel_anlegen --neu` löscht den Beispielauftrag
und legt ihn neu an (eigene Änderungen daran gehen verloren, die Beispielwerkzeuge im Bestand werden zurückgesetzt).

Beim Update von einer Version ohne Aufträge legt die Migration für jedes bestehende Programm automatisch einen Auftrag an
(mit Zeichnungsnr., Kunde und Werkstoff des Programms).

### Mehrere Server

Die App läuft aus demselben Repo auf mehreren Servern (Homeserver und Server der Stempeluhr). Alles, was sich je Server
unterscheidet – Hosts, Passwörter, Port, Backup an/aus –, steht nur in dessen `.env.prod`, die nie eingecheckt wird.
Update auf einem Server: `git pull` und derselbe `up -d --build`-Befehl. Jeder Server hat seine eigenen Daten.
Das nächtliche NAS-Backup ist optional und läuft nur, wo `COMPOSE_PROFILES=backup` gesetzt ist
([`backup/README.md`](backup/README.md)); die App läuft auch weiter, wenn eine Sicherung fehlschlägt.

Weitere Befehle (Logs, Admin-User, Backup): [`00_documentation/commands.md`](00_documentation/commands.md) ·
HTTPS über Tailscale: [`00_documentation/HTTPS_TAILSCALE.md`](00_documentation/HTTPS_TAILSCALE.md)

## Entwicklung

```bash
docker compose up --build
# Frontend: http://localhost:8141  ·  API-Doku: http://localhost:8142/api/docs
docker compose exec backend python manage.py test   # FTP-Tests brauchen pyftpdlib (requirements-dev.txt), sonst übersprungen
cd frontend && npm test     # G-Code-Interpreter, Textwerkzeuge, Diff, Mazatrol (Node >= 22)
```

## Grenzen der Simulation

Simuliert wird die programmierte Bahn der Werkzeugspitze. Werkzeug-/Schneidenradiuskorrekturen, Nullpunktverschiebungen,
Unterprogramme (M98), Sprünge/Schleifen (GOTO, WHILE) und herstellerspezifische Zyklen (z. B. Siemens `CYCLE…`) werden nicht nachgerechnet,
sondern im Reiter „Prüfung“ gemeldet. Einfache Makrovariablen (`#100=40.`) und Ausdrücke (`Z[-410.+#555]`) werden ausgerechnet. Das Einfahren an der Maschine ersetzt die App nicht.
