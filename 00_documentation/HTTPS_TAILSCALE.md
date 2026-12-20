# HTTPS über Tailscale

Damit die CNC-Werkstatt vom Büro-PC, Laptop oder Tablet in der Halle verschlüsselt erreichbar ist,
sollte sie über **https://** laufen. Das übernimmt `tailscale serve` – genau wie beim Rezeptebuch.
Es ist nur im eigenen Tailnet erreichbar, nicht öffentlich im Internet.

> `<server>` steht im Folgenden für den Tailscale-Namen des Servers (z. B. `wyse5070` beim Homeserver),
> `<tailscale-ip>` für seine Tailscale-IP (`tailscale ip -4`) und `<tailnet>` für den Teil vor `.ts.net`.
>
> Jedes Gerät, das zugreifen soll, braucht die **Tailscale-App** und muss im Tailnet sein
> (Tailscale-Admin-Panel → *Users* → *Invite*, oder nur den Server teilen: *Machines* → `<server>` → *Share*).

## 1. Einmalig im Tailscale-Admin-Panel

<https://login.tailscale.com/admin/dns> – **MagicDNS** und **HTTPS Certificates** aktivieren
(gilt fürs ganze Tailnet – im Tailnet des Homeservers vom Rezeptebuch her schon erledigt).

## 2. Auf dem Server

```bash
# HTTPS-Port 8143 (Schema 81X3, siehe PORTS.md) -> CNC-Werkstatt auf 8140
sudo tailscale serve --bg --https=8143 http://localhost:8140

# Prüfen – zeigt auch den Hostnamen, z. B. https://<server>.<tailnet>.ts.net:8143
# Läuft auf dem Server schon etwas über tailscale serve (z. B. die Stempeluhr), steht es hier mit dabei –
# 8143 darf dort noch nicht vergeben sein.
tailscale serve status
```

Abschalten: `sudo tailscale serve --https=8143 off`

## 3. `.env.prod` ergänzen und neu starten

```env
ALLOWED_HOSTS=localhost,127.0.0.1,<tailscale-ip>,<server>,<server>.<tailnet>.ts.net
CORS_ALLOWED_ORIGINS=http://localhost:8140,http://<tailscale-ip>:8140,https://<server>.<tailnet>.ts.net:8143
CSRF_ALLOWED_ORIGINS=http://localhost:8140,http://<tailscale-ip>:8140,https://<server>.<tailnet>.ts.net:8143
```

```bash
docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

## 4. Aufrufen

`https://<server>.<tailnet>.ts.net:8143` im Browser öffnen (am besten als Lesezeichen auf dem Büro-PC).
