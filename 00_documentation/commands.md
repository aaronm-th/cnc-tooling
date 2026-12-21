# Befehle

## Produktion (Server)

Dieselben Befehle gelten auf jedem Server (Homeserver, Server der Stempeluhr, …) – was sich
unterscheidet, steht nur in der `.env.prod` des Servers, siehe [Mehrere Server](#mehrere-server).
Ist der Benutzer nicht in der Gruppe `docker` (z. B. auf dem Server der Stempeluhr), jedem
`docker`-Befehl ein `sudo` voranstellen.

```bash
# Erstmalig: Umgebungsdatei anlegen und Werte anpassen
cp .env.example .env.prod

# Starten / Aktualisieren
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# Logs ansehen
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml logs -f backend

# Admin-Benutzer anlegen (für /admin/)
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml exec backend python manage.py createsuperuser

# Stoppen
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml down
```

Die CNC-Werkstatt läuft auf Port **8140** (`APP_PORT` in `.env.prod`), siehe [PORTS.md](PORTS.md).

```bash
# Tunnel vom eigenen Rechner
ssh -L 8140:localhost:8140 <benutzer>@<tailscale-ip>
# -> http://localhost:8140
```

## Beispielauftrag

```bash
# Legt Maschine, Werkzeuge, Auftrag „Flanschwelle“ mit Zeichnung/3D-Modell und Programm O1001 an (nur einmal; ändert nichts Vorhandenes)
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml exec backend python manage.py beispiel_anlegen
# Beispielauftrag löschen und neu anlegen (setzt auch die Beispielwerkzeuge zurück, Maschine bleibt)
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml exec backend python manage.py beispiel_anlegen --neu
```

Dateien und Beschreibung: [backend/beispiel/flanschwelle/](../backend/beispiel/flanschwelle/ANLEITUNG.md)

## Mehrere Server

Ein Repo, mehrere Server: Der Code ist überall gleich, jeder Server hat nur seine eigene `.env.prod`
(nie einchecken – steht in `.gitignore`). Darin unterscheiden sich `SECRET_KEY`, `POSTGRES_PASSWORD`,
`ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`/`CSRF_ALLOWED_ORIGINS` und ggf. `APP_PORT` und das Backup.

```bash
# Update auf einem Server (nach dem Push vom Entwicklungsrechner)
cd cnc-tooling
git pull
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Jeder Server hat seine eigene Datenbank und eigene Anhänge – die Instanzen tauschen keine Daten aus.
Einmalig Daten von einem Server auf einen anderen bringen: siehe [Backup](#backup) (Datenbank
und Anhänge auf dem alten Server sichern, Dateien kopieren, auf dem neuen wiederherstellen).

| Server | Tailscale-Name | Backup aufs NAS |
| --- | --- | --- |
| Homeserver | `wyse5070` | nein |
| Server der Stempeluhr | `stempelsystem` | ja (`COMPOSE_PROFILES=backup`, siehe [backup/README.md](../backup/README.md)) |

## HTTPS (Tailscale)

```bash
sudo tailscale serve --bg --https=8143 http://localhost:8140   # einmalig, siehe HTTPS_TAILSCALE.md
tailscale serve status
```

## Backup

Automatisch jede Nacht aufs NAS: optionaler Dienst `backup`, nur auf Servern, wo er eingeschaltet ist –
siehe [backup/README.md](../backup/README.md). Von Hand:

```bash
# Datenbank sichern
docker exec cnc_postgres pg_dump -U cnc cnc > backup_$(date +%F).sql

# Datenbank wiederherstellen
cat backup_2026-01-01.sql | docker exec -i cnc_postgres psql -U cnc cnc

# Anhänge (Zeichnungen usw.) sichern – liegen im Volume cnc_media_data
docker run --rm -v cnc_media_data:/media:ro -v "$PWD":/backup alpine tar czf /backup/anhaenge_$(date +%F).tar.gz -C /media .

# Anhänge wiederherstellen
docker run --rm -v cnc_media_data:/media -v "$PWD":/backup alpine tar xzf /backup/anhaenge_2026-01-01.tar.gz -C /media
```

Datenbank und Anhänge gehören zusammen: immer beide sichern.

## Entwicklung

```bash
docker compose up --build      # Frontend: http://localhost:8141, API: http://localhost:8142/api/docs
docker compose exec backend python manage.py test
cd frontend && npm test        # Tests für G-Code-Interpreter & Textwerkzeuge (Node >= 22)
```
