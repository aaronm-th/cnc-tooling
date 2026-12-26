# Mazatrol-Maschinendatei (.MAD) – Stand der Entschlüsselung

Ermittelt durch Vergleich von `.MAD` und `.med` (Textliste) derselben Programme einer Mazak VCN 430A
SmoothG mit deutscher Oberfläche. Drei Paare stimmten Satz für Satz überein; ein viertes (909) war eine
andere Fassung des Programms und wurde nur für den Aufbau genutzt. Nichts davon ist von Mazak
dokumentiert – alles unten ist aus den Daten abgeleitet.

Sicherheit der Angaben: **sicher** = in allen Paaren bestätigt, **wahrscheinlich** = bestätigt, aber
wenige Fälle oder die Werte waren in den Beispielen gleich (z. B. TIEFE = AUF-Z), **offen** = noch unklar.

## Dateirahmen (sicher)

Textdatei, CRLF, jede Zeile 128 Zeichen Hex (Ausnahme: Kopfzeilen mit `:MSO…`-Anhang).

| Zeile | Inhalt |
|---|---|
| `31 49 …:MSO` | Dateikennung |
| `30 000000 NNNN 01 …` | Programmnummer (WNo.) als Hex, z. B. `0250` = 592, `5FB5` = 24501 |
| `32 …` | leer |
| `11 0001 RRRR 00000592 Name …:MSO-P-…` | `RRRR` = Anzahl der Datensätze (hex), danach WNo. und Programmname im Klartext |
| `10 AAAA 3C <120 Hex>` | Datenblock: laufende Nummer `AAAA`, Länge 0x3C = 60 Byte, 60 Datenbyte |
| `12 …`, `20 …` | Abschluss |

Die Datenblöcke ergeben aneinandergehängt einen Byte-Strom aus **Datensätzen zu je 100 Byte**
(Anzahl = `RRRR`). Prüfsummen wurden nicht gefunden.

Die Dateien `.Z01` … `.Z08` haben denselben Aufbau, aber andere Inhalte und Größen – vermutlich ältere
Stände desselben Programms.

## Datensatz (100 Byte)

| Byte | Inhalt |
|---|---|
| 0 | Typ (siehe unten) |
| 2–3 | laufende Nummer (uint16 LE): bei Einheiten die Einheitennummer, bei Zeilen die SNo./FIG-Nr. |
| 4–15 | Kennbytes (Belegung der Felder, Auswahlwerte) |
| 16–99 | Werte, meist int32 little-endian in **1/10000 mm** (`80 C7 FE FF` = −8,0) |

Byte 16 enthält in vielen Formzeilen `00 00 00 80` (= −2147483648); die Bedeutung ist offen.

### Typen (sicher)

Das Typbyte der Einheiten entspricht dem Kennzeichen am Zeilenende der `.med`, als Dezimalzahl gelesen.

| Typ | .med | Einheit / Zeile |
|---|---|---|
| 01 | 001 | MAT (Kopf) |
| 02 | 002 | AGP |
| 03 | 003 | KORREKT |
| 04 | 004 | END |
| 07 | 011 | M-CODE |
| 20 | 020 | BOHREN |
| 24 | 024 | GEW.- |
| 26 | 026 | KRS.FRAS |
| 40 / 42 / 43 / 44 | 034 / 036 / 037 / 038 | LINIE-MT / -L / -A / -IN |
| 51 / 52 / 53 | 041 / 042 / 043 | FASEN-L / -A / -IN |
| 63 | 047 | TASCHEN |
| 66 | 050 | NUTEN |
| a0 | 059 | Mehrfachspannung (Versatz je Werkstück) |
| a6 | 058 | END: Endposition (BELI.PKT) |
| b0 | 531–537 | Werkzeugzeile Bohreinheiten |
| b1 | 551–564 | Werkzeugzeile Kontur-/Faseinheiten |
| b2 | 574, 577 | Werkzeugzeile Tasche/Nut |
| c0 | 651 | Formzeile Bohrbild (PKT) |
| c1 | 661, 662 | Formzeile Figur (VIE, KRS) |
| c2 | 671–673 | Formzeile Element (LINIE, RECHTS, LINKS) |

In 909 kommen zusätzlich die Typen 06, 60 und a1 vor, die ohne passende Textliste nicht zugeordnet
werden konnten (a1 trägt dort kleine Ganzzahlen 5, 9, 35 – möglicherweise M-Codes).

### Werte (int32, 1/10000 mm)

| Typ | 36 | 40 | 44 | 48 | 52 | 56 | 60 | Weiteres | Sicherheit |
|---|---|---|---|---|---|---|---|---|---|
| 01 MAT | | AUSG.PK.Z | | | | | | Werkstoff als Text ab Byte 84 | sicher |
| 02 AGP | X | Y | th? | Z | | | | | sicher (th offen) |
| 03 KORREKT | U(X) | V(Y) | D(θ)? | | | | | | sicher (θ wahrscheinlich) |
| 20 BOHREN | Du | TIEFE | FASE | | | | | | sicher |
| 24 GEW.- | NOM.? | DURCHM. | ABST. | GEW-TIE | FASE | | | | wahrscheinlich |
| 26 KRS.FRAS | ø | TIEFE | | | TORNADO? | | | | wahrscheinlich |
| 4x LINIE | TIEFE | AUF-Z | AUF-R | | FIN-Z | FIN-R | | RT: Byte 17 | wahrscheinlich |
| 5x FASEN | INTER-AX/TIEFE | EINMIS-R | INTER-AX | FASE | | | | | offen |
| 63 TASCHEN | TIEFE | AUF-Z | EIN-R | | FIN-Z | FIN-RAD | | GRT/W: Byte 10 | wahrscheinlich |
| 66 NUTEN | TIEFE | AUF-Z | | | | FIN-RAD | NUTBREI | | wahrscheinlich |
| b0 Bohrwerkzeug | NOM.D | BOH.D | BOTIE | VORGE.D | VORGTIE | | SCH. (1/1000) | VOR. Byte 64 | wahrscheinlich |
| b1/b2 Fräswerkzeug | NOM.D | ANF-X | ANF-Y | ST-Z | SB-R (b2) | | SCHN (1/1000) | VORSC Byte 64, M ab Byte 24 (int16) | wahrscheinlich |
| c0 PKT | Z | X | Y | | | | | | sicher |
| c1 VIE | P1X | P1Y | P3X | P3Y | | | | Ecken offen | sicher |
| c1 KRS | CX | CY | R | | | | | | sicher |
| c2 Element | | X | Y | R/DU | I | J | Ecke | VOR Byte 76 | sicher |

TIEFE/AUF-Z und FIN-Z/FIN-R sind bei den LINIE-Einheiten nur dort sicher getrennt, wo sich die Werte
unterschieden (LINIE-L); für die anderen Einheiten ist dieselbe Lage angenommen.

### Kennbytes der Formzeilen (sicher)

- **Byte 4/5**: Belegung als Bitmaske – 0x02 X, 0x04 Y, 0x08 R/DU, 0x10 I, 0x20 J, 0x40 Ecke (CNR),
  Byte 5 0x80 = Vorschub-Override (VOR) gesetzt.
- **Byte 8**: Art – 0x20 LINIE, 0x21 RECHTS, 0x22 LINKS, 0x10 VIE, 0x11 KRS, 0x01 PKT.
- **Byte 12**: 1 = Startelement („LINIE B“).
- **Byte 13**: Bogen-/Schnittpunktwahl P (3 = LINKS beobachtet).

## Offen

- Werkzeug-ID (NR, z. B. A11, J2) und Werkzeugart (SFRA, BOHRER …): vermutlich in Byte 4–35 der
  Werkzeugzeilen, dort stehen auch Werte, die nicht in der Textliste vorkommen (möglicherweise von der
  Steuerung berechnet oder aus der Werkzeugdatei übernommen).
- Auswahlfelder: R/F, BAAR (LIN, REC, B-X), ZVS (G00/G01), ST/ED (OF), RT bei Bohrwerkzeugen (BOH, SPA, FES),
  Eckenart R/C.
- Bedeutung der Kennbytes 4–15 bei den Einheiten.

## Weiter vorgehen

Am schnellsten zu klären mit gezielten Paaren: ein kleines Programm an der Steuerung als `.MAD` und `.med`
sichern, **genau einen Wert ändern** (z. B. ZVS G00 → G01, Werkzeug A3 → A4, Ecke R5 → C5), erneut sichern –
der Unterschied zeigt dann eindeutig, welches Byte das Feld trägt.

Bevor eine Datei aus dem Programm heraus geschrieben wird, muss an der Maschine geprüft werden, ob die
Steuerung eine so erzeugte `.MAD` annimmt – und das Programm vor dem ersten Lauf vollständig im
Grafik-Check der Steuerung kontrolliert werden.
