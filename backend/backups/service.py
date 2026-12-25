"""Austausch mit dem Backup-Dienst (backup/backup.sh) über kleine Textdateien im Volume /backup-ctl.

Das Backend sichert und spielt nichts selbst zurück: es legt nur einen Auftrag ab und liest,
was der Dienst meldet. So braucht das Backend weder Zugriff aufs NAS noch Datenbank-Werkzeuge,
und läuft kein Backup-Dienst (z. B. auf einem Server ohne NAS), passiert schlicht nichts.
"""
import os
import re
import tempfile
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from django.conf import settings

# So lange darf das letzte Lebenszeichen her sein, bis der Dienst als „läuft nicht“ gilt
# (er meldet sich alle 3 s, während eines Auftrags aber erst danach wieder)
HEARTBEAT_MAX_AGE = 30
# Obergrenze für einen einzelnen Auftrag (große Anhänge auf einem langsamen NAS)
JOB_MAX_AGE = 6 * 3600

STAMP_RE = re.compile(r'^\d{4}-\d{2}-\d{2}_\d{4}(\d{2})?$')


class BackupError(Exception):
    pass


@dataclass
class Backup:
    stamp: str
    db_file: str
    db_size: int | None
    media_file: str
    media_size: int | None

    @property
    def complete(self):
        return bool(self.db_file and self.media_file)

    @property
    def created(self):
        fmt = '%Y-%m-%d_%H%M%S' if len(self.stamp) == 17 else '%Y-%m-%d_%H%M'
        return datetime.strptime(self.stamp, fmt)


@dataclass
class State:
    available: bool = False          # Backup-Dienst läuft
    target_ok: bool | None = None    # NAS eingebunden (.backup-ziel vorhanden)
    schedule: str = ''
    keep_days: str = ''
    backups: list[Backup] = field(default_factory=list)
    queued: str = ''                 # abgelegt, noch nicht übernommen
    running: str = ''                # wird gerade bearbeitet
    result: dict = field(default_factory=dict)
    log: str = ''

    @property
    def busy(self):
        return bool(self.queued or self.running)


def ctl_dir() -> Path:
    return Path(getattr(settings, 'BACKUP_CTL_DIR', '/backup-ctl'))


def _read(name: str) -> str:
    try:
        return (ctl_dir() / name).read_text(encoding='utf-8', errors='replace')
    except OSError:
        return ''


def _key_values(text: str) -> dict:
    out = {}
    for line in text.splitlines():
        key, sep, value = line.partition('=')
        if sep:
            out[key.strip()] = value.strip()
    return out


def _size(value: str) -> int | None:
    return int(value) if value.isdigit() else None


def parse_list(text: str) -> list[Backup]:
    backups = []
    for line in text.splitlines():
        parts = line.strip().split('|')
        if len(parts) != 5 or not STAMP_RE.match(parts[0]):
            continue
        stamp, db_file, db_size, media_file, media_size = parts
        backups.append(Backup(stamp, db_file, _size(db_size), media_file, _size(media_size)))
    return backups


def get_state() -> State:
    state = State()
    try:
        beat = float(_read('lebenszeichen').strip() or 0)
    except ValueError:
        beat = 0
    running = _read('laeuft').strip()
    # Während eines langen Auftrags kommt kein Lebenszeichen: dann zählt die Datei "laeuft"
    age = time.time() - beat
    state.available = age < HEARTBEAT_MAX_AGE or bool(running and age < JOB_MAX_AGE)
    if not state.available:
        return state

    info = _key_values(_read('info'))
    state.target_ok = {'ja': True, 'nein': False}.get(info.get('ziel'))
    state.schedule = info.get('zeit', '')
    state.keep_days = info.get('aufbewahrung', '')
    state.backups = parse_list(_read('liste'))
    state.queued = _read('auftrag').strip()
    state.running = running
    state.result = _key_values(_read('ergebnis'))
    state.log = _read('protokoll')
    return state


def find_backup(state: State, stamp: str) -> Backup | None:
    return next((b for b in state.backups if b.stamp == stamp), None)


def submit(job: str) -> None:
    """Legt einen Auftrag für den Backup-Dienst ab ("sichern" oder "wiederherstellen STEMPEL")."""
    state = get_state()
    if not state.available:
        raise BackupError('Der Backup-Dienst läuft nicht.')
    if state.target_ok is False:
        raise BackupError('Das Sicherungsziel (NAS) ist nicht eingebunden.')
    if state.busy:
        raise BackupError('Es läuft bereits ein Auftrag. Bitte warten, bis er fertig ist.')
    if job.startswith('wiederherstellen '):
        stamp = job.split(' ', 1)[1]
        backup = find_backup(state, stamp) if STAMP_RE.match(stamp) else None
        if not backup or not backup.complete:
            raise BackupError('Diese Sicherung gibt es nicht (vollständig) auf dem NAS.')
    elif job != 'sichern':
        raise BackupError(f'Unbekannter Auftrag: {job}')

    # erst vollständig schreiben, dann umbenennen: der Dienst liest nie eine halbe Datei
    try:
        fd, tmp = tempfile.mkstemp(prefix='.auftrag-', suffix='.tmp', dir=ctl_dir())
        with os.fdopen(fd, 'w', encoding='utf-8') as fh:
            fh.write(job + '\n')
        os.replace(tmp, ctl_dir() / 'auftrag')
    except OSError as exc:
        raise BackupError(f'Auftrag konnte nicht abgelegt werden: {exc}') from exc
