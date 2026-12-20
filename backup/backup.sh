#!/bin/sh
# Sichert die Datenbank (pg_dump) und die Anhänge (Zeichnungen, 3D-Modelle …)
# nach /backups. Dort ist auf dem Server das NAS eingebunden (BACKUP_DIR in .env.prod).
# Übernommen aus jv_stempeluhr/backup/backup.sh.
#
#   backup.sh          einmalige Sicherung (z. B. zum Testen)
#   backup.sh --daemon läuft dauerhaft und sichert täglich um BACKUP_TIME
#
# Der Dienst ist optional (Compose-Profil "backup", siehe backup/README.md).
# Schlägt eine Sicherung fehl, wird das nur ins Log geschrieben: der Dienst
# läuft weiter, die App selbst hängt in keiner Weise von ihm ab.
#
# Sicherheitsnetz: Gesichert wird nur, wenn im Zielordner die Datei
# ".backup-ziel" liegt. Ist das NAS nicht eingebunden, fehlt sie, und die
# Sicherung landet nicht unbemerkt auf der Platte des Servers.
set -u

TARGET=/backups
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
BACKUP_TIME="${BACKUP_TIME:-02:00}"

log() { echo "[BACKUP] $(date '+%Y-%m-%d %H:%M:%S') $*"; }

run_backup() {
    if [ ! -f "$TARGET/.backup-ziel" ]; then
        log "FEHLER: $TARGET/.backup-ziel fehlt. Ist das NAS eingebunden? Keine Sicherung erstellt."
        return 1
    fi

    stamp=$(date '+%Y-%m-%d_%H%M')
    if ! mkdir -p "$TARGET/db" "$TARGET/media"; then
        log "FEHLER: Zielordner in $TARGET nicht beschreibbar."
        return 1
    fi

    # Erst unter temporärem Namen schreiben, damit keine halben Dateien liegen bleiben
    db_file="$TARGET/db/cnc_$stamp.dump"
    if ! pg_dump -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$db_file.tmp"; then
        rm -f "$db_file.tmp"
        log "FEHLER: Datenbank-Sicherung fehlgeschlagen."
        return 1
    fi
    mv "$db_file.tmp" "$db_file"
    log "Datenbank gesichert: $db_file ($(du -h "$db_file" | cut -f1))"

    media_file="$TARGET/media/anhaenge_$stamp.tar.gz"
    if ! tar -czf "$media_file.tmp" -C /media .; then
        rm -f "$media_file.tmp"
        log "FEHLER: Sicherung der Anhänge fehlgeschlagen."
        return 1
    fi
    mv "$media_file.tmp" "$media_file"
    log "Anhänge gesichert: $media_file ($(du -h "$media_file" | cut -f1))"

    find "$TARGET/db" "$TARGET/media" -type f -mtime +"$KEEP_DAYS" -print -delete \
        | sed 's/^/[BACKUP] gelöscht (älter als '"$KEEP_DAYS"' Tage): /'
    log "Fertig."
}

if [ "${1:-}" != "--daemon" ]; then
    run_backup
    exit $?
fi

log "Backup-Dienst gestartet: täglich um $BACKUP_TIME, Aufbewahrung $KEEP_DAYS Tage."
if [ ! -f "$TARGET/.backup-ziel" ]; then
    log "WARNUNG: $TARGET/.backup-ziel fehlt – solange das so bleibt, wird nichts gesichert."
fi
last_run=""
while true; do
    today=$(date '+%Y-%m-%d')
    if [ "$(date '+%H:%M')" = "$BACKUP_TIME" ] && [ "$last_run" != "$today" ]; then
        last_run="$today"
        run_backup || log "Sicherung fehlgeschlagen, nächster Versuch morgen um $BACKUP_TIME."
    fi
    sleep 20
done
