# Beispielauftrag „Flanschwelle“

Welle Ø25 mit Bund Ø40, Länge 70, aus C45.
- **OP10 Hauptspindel:** Plandrehen, Kontur schruppen und schlichten (G71/G70), 4 Bohrungen Ø5 auf der Stirnseite mit angetriebenem Bohrer und C-Achse (G83), Teileübergabe und Abstechen
- **OP20 Gegenspindel:** Rückseite planen, Fase anbringen, Zentrumsbohrung Ø8

| Datei | Wofür |
| --- | --- |
| `Demo-Drehzentrum.maschine.json` | Maschinen → Konfiguration → **Import** (Achsen, Ausstattung und G-/M-Code-Tabelle) |
| `DEMO-1001_Flanschwelle.pdf` | Zeichnung → als Anhang an den Auftrag |
| `DEMO-1001_Flanschwelle.step` | 3D-Modell → als Anhang an den Auftrag |
| `O1001_FLANSCHWELLE.nc` | NC-Programm → im Auftrag importieren oder in den Editor einfügen |

## Automatisch anlegen (empfohlen)

Ein Befehl legt alles an, was unten beschrieben ist: Maschine, Werkzeuge, Auftrag mit Zeichnung und 3D-Modell, Programm und Rüstplan.

```bash
sudo docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml exec backend python manage.py beispiel_anlegen
```

Der Befehl legt nur Neues an. Gibt es schon einen Auftrag mit der Zeichnungsnr. DEMO-1001, passiert nichts. Eine vorhandene Maschine „Demo-Drehzentrum“ oder vorhandene Werkzeuge gleichen Namens werden verwendet und nicht geändert. Zum Entfernen den Auftrag in der App löschen, danach Maschine und Werkzeuge.

Neu anlegen, z. B. nach einem Update des Beispiels: mit `--neu` wird der Beispielauftrag gelöscht und frisch angelegt, die vier Beispielwerkzeuge im Werkzeugbestand werden auf den Stand des Beispiels gebracht. Die Maschine bleibt, wie sie ist. Eigene Änderungen am Beispielauftrag gehen dabei verloren.

```bash
sudo docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml exec backend python manage.py beispiel_anlegen --neu
```

## Von Hand eingeben

Am besten in dieser Reihenfolge: 1. Maschine, 2. Werkzeuge, 3. Auftrag, 4. Programm.

## 1. Maschine (Menü „Maschinen“ → Neu)

| Feld | Wert |
| --- | --- |
| Name | Demo-Drehzentrum |
| Art | Drehmaschine |
| Steuerung | Fanuc 0i-TF |
| Standort | Halle 1 (beliebig) |
| X als Durchmesser | ja |
| G-Code-System | A |
| Warnung bei fehlendem Dezimalpunkt | ja |
| Eilgang | 20000 mm/min |
| Max. Drehzahl | 4500 1/min |
| Dateiendung | .nc |
| Windows-Zeilenenden | ja |

Danach unter Konfiguration **Import** wählen und `Demo-Drehzentrum.maschine.json` laden. Die Datei enthält:
- **Achsen:**
  - X, Z: Werkzeug
  - C: Hauptspindel als Rundachse
  - B: Gegenspindel längs
  - A: Gegenspindel als Rundachse
- **Ausstattung:** C-Achse, angetriebene Werkzeuge, Gegenspindel
- **Code-Tabelle:** Fanuc Drehen plus die Bausteine „C-Achse & angetriebene Werkzeuge“ und „Gegenspindel“

Wichtige Codes daraus:

| Code | Bedeutung |
| --- | --- |
| M13 / M15 | angetriebenes Werkzeug ein / aus |
| M18 / M45 | C-Achse ein / aus |
| M110 / M111 | Futter der Gegenspindel spannen / lösen |
| M901 / M902 | Hauptspindel / Gegenspindel wählen |
| M203 / M205 | Gegenspindel Rechtslauf / Halt |

Falls der Import nicht klappt, kannst du dasselbe auch von Hand einstellen:
- Achsen-Vorlage „Drehen mit Gegenspindel“
- Code-Vorlage „Fanuc Drehen“ mit System A
- Bausteine „C-Achse & angetriebene Werkzeuge“ und „Gegenspindel“ hinzufügen

## 2. Werkzeuge (Menü „Werkzeuge“ = Werkzeugbestand)

| Bezeichnung | Art | Ø | Schneidenradius | Halter / Platte | vc | f | angetrieben |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Außen DNMG 150608 | Drehmeißel außen | 0 | 0,8 | PDJNR 2525 / DNMG 150608 | 200 | 0,25 | nein |
| Bohrer Ø5 VHM | Bohrer | 5 | 0 | Axial-Bohrkopf angetrieben | 50 | 0,08 | **ja** |
| Abstechmeißel 3 mm | Stechmeißel | 3 (Breite) | 0,2 | Abstechschwert 3 mm | 120 | 0,05 | nein |
| Bohrer Ø8 HSS | Bohrer | 8 | 0 | Bohrerhalter axial | 30 | 0,1 | nein |

## 3. Auftrag (Neuer Auftrag)

| Feld | Wert |
| --- | --- |
| Teil | Flanschwelle |
| Zeichnungsnr. / Index | DEMO-1001 / A |
| Kunde | Muster GmbH |
| Bestellnr. | 4500012345 |
| Werkstoff | 1.0503 C45 (aus der Werkstoffliste wählen) |
| Stückzahl | 25 |
| Liefertermin | z. B. in 3 Wochen |

Danach die PDF und die STEP-Datei als Anhänge hochladen. Die 3D-Ansicht rechnet dann Volumen und Gewicht aus: etwa 48,0 cm³, also rund 0,38 kg je Stück bei C45.

## 4. Programm (im Auftrag: Neues Programm)

| Feld | Wert |
| --- | --- |
| Arbeitsgang | OP10 |
| Nummer | O1001 |
| Maschine | Demo-Drehzentrum |
| Rohteil | Zylinder, Ø 42, Länge 80, Planzugabe 1 |
| Notizen | Stange Ø42 C45. Ausspannlänge 80. Gegenspindel spannt auf Ø25 (25 mm tief). |

Den Programmtext übernehmen, auf einem von zwei Wegen:
- `O1001_FLANSCHWELLE.nc` importieren
- den Inhalt der Datei in den Editor kopieren

Dann den **Rüstplan** anlegen. Der schnellste Weg ist „Aus Programm übernehmen“; danach die Werkzeuge zuordnen:

| Platz | Korrektur | Werkzeug | Notiz |
| --- | --- | --- | --- |
| 1 | 01 | Außen DNMG 150608 | Korrektur 11 für die Gegenspindel (T0111) |
| 5 | 05 | Bohrer Ø5 VHM | angetrieben, Ausspannlänge 25 |
| 7 | 07 | Abstechmeißel 3 mm | Bezugsecke rechts (teileseitig) |
| 9 | 09 | Bohrer Ø8 HSS | nur Gegenspindel |

## Was man damit in der App zeigen kann

- **Simulation:**
  - Drehansicht mit Materialabtrag und G71/G70
  - Bohrbild auf der Stirnseite (Ansicht Stirnseite und 3D)
  - Teileübergabe: Die Gegenspindel fährt an und spannt
  - Umschalter auf die Gegenspindel mit der Rückseitenbearbeitung
- **3D-Modell in der Simulation:**
  - Das Fertigteil erscheint als grüne Kontur.
  - An der Gegenspindel wird es automatisch gespiegelt.
- **Prüfung:** Das Programm läuft ohne Meldungen durch. Für eine Vorführung kannst du absichtlich einen Fehler einbauen, z. B. `X25` statt `X25.` oder `M13` weglassen.
- **Laufzeit:** etwa 2 min 10 s je Teil
- **Rüstblatt drucken, 3D-Messen** (Bohrungsabstand, Ø) und **Gewicht in der Auftragsliste**
