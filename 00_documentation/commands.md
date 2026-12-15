# Befehle

## Produktion (Linux-Mini-PC)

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
sudo ssh -L 8140:localhost:8140 aaron@100.119.251.100
# -> http://localhost:8140
```

## HTTPS (Tailscale)

```bash
sudo tailscale serve --bg --https=8143 http://localhost:8140   # einmalig, siehe HTTPS_TAILSCALE.md
tailscale serve status
```

## Backup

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
