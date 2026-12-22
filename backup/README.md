# Backup auf das NAS (optional)

Der Dienst `backup` aus `docker-compose.prod.yml` sichert jede Nacht:

- die **Datenbank** als `db/cnc_JJJJ-MM-TT_HHMMSS.dump` (pg_dump, komprimiert)
- die **Anhänge** (Zeichnungen, 3D-Modelle, Fotos …) als `media/anhaenge_JJJJ-MM-TT_HHMMSS.tar.gz`

Sicherungen, die älter als 30 Tage sind, werden automatisch gelöscht.
Aufbau und Skript sind von der Stempeluhr (`jv_stempeluhr/backup/`) übernommen.

## Nur auf Servern, die es brauchen

Der Dienst gehört zum Compose-Profil `backup` und läuft **nur**, wenn in der `.env.prod`
des Servers `COMPOSE_PROFILES=backup` steht. Fehlt die Zeile (z. B. auf dem Homeserver),
wird der Container gar nicht erst angelegt – es ändert sich nichts.

Auch wenn er läuft, ist die App von ihm unabhängig: kein anderer Dienst wartet auf ihn,
und eine fehlgeschlagene Sicherung (NAS weg, Platte voll, Datenbank gerade nicht erreichbar)
landet nur als `FEHLER` im Log. Der Dienst probiert es in der nächsten Nacht wieder.

Gesichert wird nur, wenn im Zielordner die Datei `.backup-ziel` liegt. Ist das NAS
nicht eingebunden, fehlt sie: Dann wird nichts gesichert und ein Fehler ins Log
geschrieben, statt die Sicherung unbemerkt auf der Platte des Servers abzulegen.

## Einmalige Einrichtung

### 1. NAS einbinden

Läuft auf dem Server schon die Stempeluhr mit Backup, ist das NAS bereits unter
`/mnt/nas-backup` eingebunden (siehe `jv_stempeluhr/backup/README.md`) – dann weiter mit Schritt 2.

Sonst: Freigabe und Benutzer auf dem NAS anlegen und auf dem Server einbinden:

```bash
sudo apt install cifs-utils
sudo mkdir -p /mnt/nas-backup
sudo nano /root/.nas-credentials      # username=…  password=…
sudo chmod 600 /root/.nas-credentials
```

Zeile in `/etc/fstab` (`NAS-IP` und Freigabe anpassen):

```
//NAS-IP/Backups  /mnt/nas-backup  cifs  credentials=/root/.nas-credentials,vers=3.0,uid=0,gid=0,file_mode=0600,dir_mode=0700,_netdev,nofail  0  0
```

```bash
sudo mount -a
```

### 2. Zielordner mit Markierung anlegen

```bash
sudo mkdir -p /mnt/nas-backup/cnc-tooling
sudo touch /mnt/nas-backup/cnc-tooling/.backup-ziel
```

### 3. In der `.env.prod` einschalten

```env
COMPOSE_PROFILES=backup
BACKUP_DIR=/mnt/nas-backup/cnc-tooling
# Optional – eine halbe Stunde nach der Stempeluhr (02:00), damit sich beide nicht ins Gehege kommen
BACKUP_TIME=02:30
BACKUP_KEEP_DAYS=30
```

### 4. Starten und einmal testen

```bash
sudo docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml up -d
sudo docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml exec backup sh /backup.sh
```

Die Ausgabe sollte zwei Zeilen „gesichert“ zeigen. Danach liegen auf dem NAS
unter `cnc-tooling/db` und `cnc-tooling/media` die ersten Dateien.

## Im Admin-Bereich: sichern und wiederherstellen

Im Django-Admin (`/admin/`) gibt es für Superuser den Punkt **Datensicherung**:

- Status des Dienstes, Zeitplan und ob das NAS eingebunden ist
- **Jetzt sichern**: legt sofort eine zusätzliche Sicherung an
- Liste aller Sicherungen auf dem NAS mit **Wiederherstellen …** (Bestätigung durch Eintippen von `WIEDERHERSTELLEN`)
- Protokoll des letzten Auftrags (auch der nächtlichen Sicherung)

Die Seite legt nur einen Auftrag ab (Volume `backup_ctl`), die Arbeit macht der Backup-Dienst.
Läuft er nicht (z. B. auf dem Homeserver ohne Backup), zeigt die Seite das nur an.

Eine Wiederherstellung läuft so ab, dass bei einem Fehler möglichst nichts halb zurückgespielt ist:

1. Sicherungsdateien vollständig lesen – beschädigt → Abbruch, nichts verändert
2. **aktuellen Stand sichern** – klappt das nicht → Abbruch, nichts verändert
   (diese Sicherung erscheint in der Liste; damit lässt sich die Wiederherstellung rückgängig machen)
3. Datenbank in einer einzigen Transaktion zurückspielen (alles oder nichts)
4. Anhänge austauschen

Stammt die Sicherung von vor einem Update, bringt die Seite die Datenbank danach selbst auf den
aktuellen Stand (Migrationen). Nach der Wiederherstellung musst du dich eventuell neu anmelden.

## Überwachen

```bash
sudo docker logs cnc_backup | tail -20
```

Steht dort `FEHLER: ... .backup-ziel fehlt`, ist das NAS nicht eingebunden
(`sudo mount -a`, dann prüfen mit `ls -a /mnt/nas-backup/cnc-tooling`).

## Wieder abschalten

`COMPOSE_PROFILES=backup` aus der `.env.prod` nehmen und den Container entfernen:

```bash
sudo docker rm -f cnc_backup
```

## Wiederherstellen über die Kommandozeile

Gleicher Ablauf wie im Admin-Bereich (inkl. Sicherung des aktuellen Stands vorher):

```bash
DC="sudo docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml"
$DC exec backup sh /backup.sh --list                      # vorhandene Sicherungen
$DC exec backup sh /backup.sh --restore 2027-01-15_023000  # Stempel aus der Liste
```

Datenbank und Anhänge gehören zusammen: es werden immer beide vom selben Zeitpunkt zurückgespielt.
