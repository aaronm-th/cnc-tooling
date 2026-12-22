#!/bin/sh
# Sichert die Datenbank (pg_dump) und die Anhänge (Zeichnungen, 3D-Modelle …)
# nach /backups. Dort ist auf dem Server das NAS eingebunden (BACKUP_DIR in .env.prod).
# Übernommen aus jv_stempeluhr/backup/backup.sh.
#
#   backup.sh                      einmalige Sicherung (z. B. zum Testen)
#   backup.sh --restore STEMPEL    Sicherung STEMPEL (z. B. 2027-01-15_023000) zurückspielen
#   backup.sh --list               vorhandene Sicherungen auflisten
#   backup.sh --daemon             läuft dauerhaft: sichert täglich um BACKUP_TIME und
#                                  erledigt Aufträge aus dem Django-Admin (Seite „Datensicherung“)
#
# Der Dienst ist optional (Compose-Profil "backup", siehe backup/README.md).
# Schlägt eine Sicherung fehl, wird das nur ins Log geschrieben: der Dienst
# läuft weiter, die App selbst hängt in keiner Weise von ihm ab.
#
# Sicherheitsnetz: Gesichert wird nur, wenn im Zielordner die Datei
# ".backup-ziel" liegt. Ist das NAS nicht eingebunden, fehlt sie, und die
# Sicherung landet nicht unbemerkt auf der Platte des Servers.
#
# Austausch mit dem Backend über das Volume /backup-ctl (nur kleine Textdateien):
#   lebenszeichen  Unix-Zeit, alle paar Sekunden erneuert (zeigt: Dienst läuft)
#   info           Zeitplan, Aufbewahrung, ob das NAS eingebunden ist
#   liste          eine Zeile je Sicherung: STEMPEL|DB-Datei|Bytes|Anhänge-Datei|Bytes
#   auftrag        vom Backend geschrieben: "sichern" oder "wiederherstellen STEMPEL"
#   laeuft         der Auftrag, der gerade bearbeitet wird
#   ergebnis       Ergebnis des letzten Auftrags (status=, auftrag=, beginn=, ende=)
#   protokoll      Ausgabe des letzten Auftrags
set -u

TARGET="${BACKUP_TARGET:-/backups}"
MEDIA="${BACKUP_MEDIA:-/media}"
CTL="${BACKUP_CTL:-/backup-ctl}"
DB_HOST="${POSTGRES_HOST:-db}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
BACKUP_TIME="${BACKUP_TIME:-02:00}"
DB_PREFIX=cnc
MEDIA_PREFIX=anhaenge
MEDIA_LABEL="Anhänge"
RESTORE_TMP="$MEDIA/.wiederherstellung"

log() { echo "[BACKUP] $(date '+%Y-%m-%d %H:%M:%S') $*"; }

check_target() {
    if [ ! -f "$TARGET/.backup-ziel" ]; then
        log "FEHLER: $TARGET/.backup-ziel fehlt. Ist das NAS eingebunden?"
        return 1
    fi
}

run_backup() {
    check_target || { log "Keine Sicherung erstellt."; return 1; }

    stamp=$(date '+%Y-%m-%d_%H%M%S')
    if ! mkdir -p "$TARGET/db" "$TARGET/media"; then
        log "FEHLER: Zielordner in $TARGET nicht beschreibbar."
        return 1
    fi

    # Erst unter temporärem Namen schreiben, damit keine halben Dateien liegen bleiben
    db_file="$TARGET/db/${DB_PREFIX}_$stamp.dump"
    if ! pg_dump -h "$DB_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$db_file.tmp"; then
        rm -f "$db_file.tmp"
        log "FEHLER: Datenbank-Sicherung fehlgeschlagen."
        return 1
    fi
    mv "$db_file.tmp" "$db_file"
    log "Datenbank gesichert: $db_file ($(du -h "$db_file" | cut -f1))"

    media_file="$TARGET/media/${MEDIA_PREFIX}_$stamp.tar.gz"
    if ! tar -czf "$media_file.tmp" -C "$MEDIA" .; then
        rm -f "$media_file.tmp"
        log "FEHLER: Sicherung der $MEDIA_LABEL fehlgeschlagen."
        return 1
    fi
    mv "$media_file.tmp" "$media_file"
    log "$MEDIA_LABEL gesichert: $media_file ($(du -h "$media_file" | cut -f1))"

    find "$TARGET/db" "$TARGET/media" -type f -mtime +"$KEEP_DAYS" -print -exec rm -f {} \; \
        | sed 's/^/[BACKUP] gelöscht (älter als '"$KEEP_DAYS"' Tage): /'
    log "Fertig: Sicherung $stamp."
}

valid_stamp() {
    case "$1" in
        [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9][0-9][0-9][0-9]) return 0 ;;
        [0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]_[0-9][0-9][0-9][0-9][0-9][0-9]) return 0 ;;
    esac
    return 1
}

# Spielt Datenbank und Anhänge der Sicherung $1 zurück. Reihenfolge so gewählt, dass bei
# einem Fehler möglichst nichts halb zurückgespielt ist:
#   1. Sicherungsdateien vollständig lesen (beschädigt? → abbrechen, nichts verändert)
#   2. aktuellen Stand sichern – schlägt das fehl, wird abgebrochen
#   3. Anhänge in einen Nebenordner entpacken (der aktuelle Stand bleibt noch unberührt)
#   4. Datenbank in einer einzigen Transaktion zurückspielen (alles oder nichts)
#   5. Anhänge austauschen
run_restore() {
    # eigene Variablennamen: run_backup (Sicherheitskopie) setzt stamp, db_file, media_file
    r_stamp="$1"
    valid_stamp "$r_stamp" || { log "FEHLER: ungültige Sicherung „$r_stamp“."; return 1; }
    check_target || return 1

    r_db="$TARGET/db/${DB_PREFIX}_$r_stamp.dump"
    r_media="$TARGET/media/${MEDIA_PREFIX}_$r_stamp.tar.gz"
    for f in "$r_db" "$r_media"; do
        [ -f "$f" ] || { log "FEHLER: $f fehlt."; return 1; }
    done
    log "Wiederherstellung der Sicherung $r_stamp beginnt."

    if ! pg_restore --list "$r_db" > /dev/null; then
        log "FEHLER: $r_db ist beschädigt. Nichts verändert."
        return 1
    fi
    if ! tar -tzf "$r_media" > /dev/null; then
        log "FEHLER: $r_media ist beschädigt. Nichts verändert."
        return 1
    fi
    log "Sicherungsdateien geprüft."

    log "Sichere zuerst den aktuellen Stand …"
    if ! run_backup; then
        log "FEHLER: Der aktuelle Stand ließ sich nicht sichern. Wiederherstellung abgebrochen, nichts verändert."
        return 1
    fi

    rm -rf "$RESTORE_TMP"
    if ! mkdir -p "$RESTORE_TMP" || ! tar -xzf "$r_media" -C "$RESTORE_TMP"; then
        rm -rf "$RESTORE_TMP"
        log "FEHLER: $r_media ließ sich nicht entpacken (Platte voll?). Nichts verändert."
        return 1
    fi

    # Offene Verbindungen der App trennen, damit pg_restore die Tabellen ersetzen kann.
    # Django baut beim nächsten Aufruf selbst eine neue Verbindung auf.
    psql -h "$DB_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -c \
        "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity
         WHERE datname = current_database() AND pid <> pg_backend_pid()" > /dev/null \
        || log "WARNUNG: offene Verbindungen konnten nicht getrennt werden."

    if ! pg_restore -h "$DB_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
            --clean --if-exists --no-owner --single-transaction "$r_db"; then
        rm -rf "$RESTORE_TMP"
        log "FEHLER: Datenbank konnte nicht zurückgespielt werden. Sie ist unverändert."
        return 1
    fi
    log "Datenbank zurückgespielt."

    # Anhänge austauschen; Besitzer wie der Ordner selbst (der App-Benutzer des Backends)
    owner=$(stat -c '%u:%g' "$MEDIA")
    if find "$MEDIA" -mindepth 1 -maxdepth 1 ! -name .wiederherstellung -exec rm -rf {} \; \
        && find "$RESTORE_TMP" -mindepth 1 -maxdepth 1 -exec mv {} "$MEDIA"/ \; \
        && rmdir "$RESTORE_TMP"; then
        chown -R "$owner" "$MEDIA" || log "WARNUNG: Besitzer der $MEDIA_LABEL nicht gesetzt (Backend neu starten behebt das)."
        log "$MEDIA_LABEL zurückgespielt."
    else
        log "FEHLER: $MEDIA_LABEL nur teilweise zurückgespielt. Die Datenbank ist schon auf dem Stand $r_stamp."
        log "        Sicherung $r_stamp bitte erneut wiederherstellen."
        return 1
    fi
    log "Fertig: Wiederherstellung der Sicherung $r_stamp abgeschlossen."
}

# Eine Zeile je Sicherung, neueste zuerst: STEMPEL|DB-Datei|Bytes|Anhänge-Datei|Bytes
list_backups() {
    [ -d "$TARGET/db" ] || [ -d "$TARGET/media" ] || return 0
    for f in "$TARGET"/db/"$DB_PREFIX"_*.dump "$TARGET"/media/"$MEDIA_PREFIX"_*.tar.gz; do
        [ -f "$f" ] || continue
        s=${f##*/}
        s=${s#"$DB_PREFIX"_}
        s=${s#"$MEDIA_PREFIX"_}
        s=${s%.dump}
        s=${s%.tar.gz}
        valid_stamp "$s" && echo "$s"
    done | sort -ru | while read -r s; do
        d="$TARGET/db/${DB_PREFIX}_$s.dump"
        m="$TARGET/media/${MEDIA_PREFIX}_$s.tar.gz"
        ds=""; ms=""
        [ -f "$d" ] && ds=$(stat -c %s "$d")
        [ -f "$m" ] && ms=$(stat -c %s "$m")
        echo "$s|${ds:+${d##*/}}|$ds|${ms:+${m##*/}}|$ms"
    done
}

# --- Austausch mit dem Backend ---------------------------------------------------------

# Schreibt Datei $1 über eine temporäre Datei, damit das Backend nie eine halbe liest
ctl_write() {
    cat > "$CTL/.$1.tmp" && mv "$CTL/.$1.tmp" "$CTL/$1"
}

ctl_refresh() {
    if [ -f "$TARGET/.backup-ziel" ]; then ziel=ja; else ziel=nein; fi
    printf 'zeit=%s\naufbewahrung=%s\nziel=%s\n' "$BACKUP_TIME" "$KEEP_DAYS" "$ziel" | ctl_write info
    list_backups | ctl_write liste
}

run_job() {
    job="$1"
    begin=$(date '+%Y-%m-%d %H:%M:%S')
    echo "$job" | ctl_write laeuft
    # Ausgabe ins Docker-Log und gleichzeitig in die Datei "protokoll" für die Admin-Seite
    rc_file="$CTL/.rc"
    {
        case "$job" in
            sichern) run_backup ;;
            "wiederherstellen "*) run_restore "${job#wiederherstellen }" ;;
            *) log "FEHLER: unbekannter Auftrag „$job“."; false ;;
        esac
        echo $? > "$rc_file"
    } 2>&1 | tee "$CTL/.protokoll.tmp"
    mv "$CTL/.protokoll.tmp" "$CTL/protokoll"
    if [ "$(cat "$rc_file" 2>/dev/null)" = "0" ]; then status=ok; else status=fehler; fi
    rm -f "$rc_file"
    printf 'status=%s\nauftrag=%s\nbeginn=%s\nende=%s\n' \
        "$status" "$job" "$begin" "$(date '+%Y-%m-%d %H:%M:%S')" | ctl_write ergebnis
    rm -f "$CTL/laeuft"
    ctl_refresh
}

case "${1:-}" in
    --daemon) ;;
    --restore) run_restore "${2:-}"; exit $? ;;
    --list) list_backups; exit 0 ;;
    *) run_backup; exit $? ;;
esac

log "Backup-Dienst gestartet: täglich um $BACKUP_TIME, Aufbewahrung $KEEP_DAYS Tage."
check_target || log "WARNUNG: solange das so bleibt, wird nichts gesichert."

# Das Backend (läuft nicht als root) muss hier seine Aufträge ablegen können
mkdir -p "$CTL" && chmod 1777 "$CTL"
rm -f "$CTL/laeuft" "$CTL/.rc" "$CTL"/.*.tmp
rm -rf "$RESTORE_TMP"
ctl_refresh

# Uhrzeit als Zahl (02:30 → 230), damit sich "schon vorbei?" einfach vergleichen lässt
hhmm() { echo "$1" | tr -d ':' | sed 's/^0*//; s/^$/0/'; }
due=$(hhmm "$BACKUP_TIME")

# Ist die Uhrzeit heute schon vorbei, erst morgen sichern (nicht bei jedem Neustart)
if [ "$(hhmm "$(date '+%H:%M')")" -gt "$due" ]; then last_run=$(date '+%Y-%m-%d'); else last_run=""; fi
ticks=0
while true; do
    date '+%s' | ctl_write lebenszeichen

    if [ -f "$CTL/auftrag" ]; then
        job=$(head -n 1 "$CTL/auftrag" | tr -d '\r')
        rm -f "$CTL/auftrag"
        log "Auftrag aus dem Admin-Bereich: $job"
        run_job "$job"
    fi

    today=$(date '+%Y-%m-%d')
    # ">=" statt "=": auch wenn gerade ein langer Auftrag lief, wird die Sicherung nachgeholt
    if [ "$last_run" != "$today" ] && [ "$(hhmm "$(date '+%H:%M')")" -ge "$due" ]; then
        last_run="$today"
        run_job sichern
        [ "$(sed -n 's/^status=//p' "$CTL/ergebnis")" = ok ] \
            || log "Sicherung fehlgeschlagen, nächster Versuch morgen um $BACKUP_TIME."
    fi

    # Liste ab und zu neu einlesen (z. B. wenn das NAS erst später eingebunden wurde)
    ticks=$((ticks + 1))
    if [ "$ticks" -ge 60 ]; then
        ticks=0
        ctl_refresh
    fi
    sleep 3
done
