# Port-Schema für den Mini-PC

> Das Schema gilt für den Homeserver (`wyse5070`). Auf anderen Servern behält die CNC-Werkstatt dieselben
> Ports (8140/8143), sofern sie dort frei sind – vorher mit `sudo ss -tlnp | grep -E ':814[0-9]\b'` prüfen,
> sonst `APP_PORT` in der `.env.prod` des Servers ändern. Auf dem Server der Stempeluhr belegt diese Port 80.

Jede selbst gehostete App bekommt einen eigenen **Zehnerblock im Bereich 8100–8199**.
In diesem Bereich liegen kaum bekannte Standardports (anders als z. B. 8000, 8080, 8443, 3000, 5000).

| Port | Verwendung |
| --- | --- |
| `81X0` | **Produktion** – nginx-Frontend, über diesen Port wird die App aufgerufen |
| `81X1` | Entwicklung – Vite-Dev-Server (Frontend) |
| `81X2` | Entwicklung – Django-Dev-Server (Backend/API) |
| `81X3` | **HTTPS** über `tailscale serve` → leitet auf `81X0` weiter (siehe [HTTPS_TAILSCALE.md](HTTPS_TAILSCALE.md)) |
| `81X4`–`81X9` | Reserve (z. B. Datenbank-Zugriff von außen, weitere Dienste) |

Postgres & Co. bekommen **keinen** Host-Port – sie sind nur im Docker-Netzwerk der jeweiligen App erreichbar.

## Belegung

| Block | App | Prod | Dev Frontend | Dev Backend | HTTPS | Bemerkung |
| --- | --- | --- | --- | --- | --- | --- |
| 8100 | home-site (Startseite) | 8100 | – | – | 8103 | statische Seite ohne Backend (443 belegt der Nginx Proxy Manager) |
| 8110 | lern-app | 8110 | 8111 | 8112 | 8113 | vorher 80 / 3000 / 8000, Umzug siehe lern-app/00_documentation/UMZUG_PORT_8110.md |
| 8120 | rezeptebuch | 8120 | 8121 | 8122 | 8123 | |
| 8130 | **scrabble** (Wortgeflüster) | 8130 | 8131 | 8132 | 8133 | |
| 8140 | **cnc-tooling** (CNC-Werkstatt) | 8140 | 8141 | 8142 | 8143 | |
| 8150 | *nächste App* | 8150 | 8151 | 8152 | 8153 | |

## Neue App hinzufügen

1. Nächsten freien Block in der Tabelle oben eintragen (und diese Datei in den anderen Repos aktuell halten).
   Die App außerdem in `home-site-wyse5070/site/apps.json` eintragen, damit sie auf der Startseite erscheint.
2. Vorher auf dem Mini-PC prüfen, ob die Ports wirklich frei sind:
   ```bash
   sudo ss -tlnp | grep -E ':81[0-9]{2}\b'
   ```
3. In der neuen App setzen: `APP_PORT` (Prod), Ports in `docker-compose.override.yml`, Vite-Port in `package.json`,
   Proxy-Ziel in `vite.config.ts` und `CORS_ALLOWED_ORIGINS` in `config/settings/dev.py`.
4. Compose-Projektname (`name:`) und `container_name`s eindeutig wählen (`<app>_postgres`, `<app>_backend`, …).
