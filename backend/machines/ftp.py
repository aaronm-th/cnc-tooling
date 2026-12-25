"""FTP-Austausch mit der Steuerung: Ordner anzeigen, Programme senden und holen.

Fehler kommen als FtpError mit einer Meldung, die man an der Maschine versteht – nicht als Python-Ausnahme.
"""
import ftplib
import io
import posixpath
import socket
from contextlib import contextmanager
from datetime import datetime, timezone

# größer ist kein NC-Programm – schützt davor, versehentlich eine riesige Datei in den Editor zu holen
MAX_FETCH = 8 * 1024 * 1024


class FtpError(Exception):
    pass


def _message(e: Exception, cfg) -> str:
    where = f'{cfg.host}:{cfg.port}'
    if isinstance(e, socket.timeout | TimeoutError):
        return (f'Die Maschine antwortet nicht ({where}, nach {cfg.timeout} s). Ist sie eingeschaltet, im Netzwerk '
                f'und der FTP-Server an der Steuerung aktiv?')
    if isinstance(e, ConnectionRefusedError):
        return f'Verbindung abgelehnt ({where}). Läuft an der Steuerung ein FTP-Server auf Port {cfg.port}?'
    if isinstance(e, socket.gaierror):
        return f'Adresse „{cfg.host}“ nicht gefunden.'
    if isinstance(e, OSError) and not isinstance(e, ftplib.Error):
        return f'Netzwerkfehler bei {where}: {e.strerror or e}'
    text = str(e).strip()
    code = text[:3]
    if code == '530':
        return 'Anmeldung abgelehnt – Benutzer und Kennwort prüfen.'
    if code in ('550', '553'):
        return f'Die Steuerung lehnt ab: Datei/Ordner nicht vorhanden oder keine Berechtigung ({text}).'
    if code == '552':
        return f'Kein Platz mehr im Speicher der Steuerung ({text}).'
    return f'FTP-Fehler: {text}'


@contextmanager
def connect(cfg):
    """Anmelden und in den Programmordner wechseln."""
    if not cfg.host:
        raise FtpError('Keine Adresse für die Steuerung eingetragen.')
    ftp = ftplib.FTP(timeout=cfg.timeout or 10, encoding='latin-1')
    try:
        try:
            ftp.connect(cfg.host, cfg.port or 21)
            ftp.login(cfg.username or 'anonymous', cfg.password or '')
            ftp.set_pasv(cfg.passive)
        except (ftplib.Error, OSError) as e:
            raise FtpError(_message(e, cfg)) from e
        yield ftp
    except (ftplib.Error, OSError) as e:
        raise FtpError(_message(e, cfg)) from e
    finally:
        try:
            ftp.quit()
        except Exception:
            ftp.close()


def resolve(cfg, path: str = '') -> str:
    """Pfad an der Steuerung: relativ zum Programmordner, absolute Pfade bleiben."""
    base = cfg.directory.strip() or ''
    path = (path or '').strip()
    if path.startswith('/'):
        return posixpath.normpath(path)
    if not base:
        return path or '.'
    return posixpath.normpath(posixpath.join(base, path)) if path else base


def _parse_mlsd_time(v: str) -> str | None:
    try:
        return datetime.strptime(v[:14], '%Y%m%d%H%M%S').replace(tzinfo=timezone.utc).isoformat()
    except ValueError:
        return None


def _parse_list_line(line: str) -> dict | None:
    """Unix-artige LIST-Zeile („-rw-r--r-- 1 u g 1234 Jan 1 12:00 O1001.NC“) oder DOS-Format („01-01-24 12:00PM <DIR> X“)."""
    parts = line.split(None, 8)
    if len(parts) >= 9 and parts[0][:1] in '-dl':
        size = int(parts[4]) if parts[4].isdigit() else 0
        return {'name': parts[8], 'is_dir': parts[0][0] == 'd', 'size': size, 'modified': None}
    parts = line.split(None, 3)
    if len(parts) == 4 and parts[0][:2].isdigit() and parts[0][2:3] == '-':
        is_dir = parts[2].upper() == '<DIR>'
        return {'name': parts[3], 'is_dir': is_dir, 'size': 0 if is_dir else int(parts[2]) if parts[2].isdigit() else 0,
                'modified': None}
    return None


def list_dir(cfg, path: str = '') -> dict:
    target = resolve(cfg, path)
    with connect(cfg) as ftp:
        if target and target != '.':
            ftp.cwd(target)
        cwd = ftp.pwd()
        entries = []
        try:
            for name, facts in ftp.mlsd():
                kind = facts.get('type', 'file')
                if kind in ('cdir', 'pdir') or name in ('.', '..'):
                    continue
                entries.append({'name': name, 'is_dir': kind == 'dir', 'size': int(facts.get('size', 0) or 0),
                                'modified': _parse_mlsd_time(facts['modify']) if 'modify' in facts else None})
        except ftplib.error_perm:
            # ältere Steuerungen kennen kein MLSD: LIST lesen, notfalls nur Namen
            lines: list[str] = []
            ftp.retrlines('LIST', lines.append)
            parsed = [_parse_list_line(l) for l in lines if l.strip()]
            if lines and all(parsed):
                entries = [e for e in parsed if e and e['name'] not in ('.', '..')]
            else:
                entries = [{'name': n, 'is_dir': False, 'size': 0, 'modified': None} for n in ftp.nlst() if n not in ('.', '..')]
    entries.sort(key=lambda e: (not e['is_dir'], e['name'].lower()))
    return {'path': cwd, 'entries': entries}


def _exists(ftp, name: str) -> dict | None:
    try:
        for n, facts in ftp.mlsd():
            if n == name:
                return {'size': int(facts.get('size', 0) or 0),
                        'modified': _parse_mlsd_time(facts['modify']) if 'modify' in facts else None}
        return None
    except ftplib.error_perm:
        try:
            names = [posixpath.basename(n) for n in ftp.nlst()]
        except ftplib.error_perm:  # leerer Ordner: manche Server melden 550
            return None
        if name not in names:
            return None
        try:
            return {'size': ftp.size(name) or 0, 'modified': None}
        except ftplib.Error:
            return {'size': 0, 'modified': None}


def check_name(name: str) -> str:
    name = (name or '').strip()
    if not name or '/' in name or '\\' in name or name in ('.', '..'):
        raise FtpError('Ungültiger Dateiname.')
    return name


def stat(cfg, directory: str, name: str) -> tuple[str, dict | None, bytes | None]:
    """Gibt es die Datei schon? Dann auch ihren Inhalt (zum Vergleichen)."""
    name = check_name(name)
    with connect(cfg) as ftp:
        target = resolve(cfg, directory)
        if target and target != '.':
            ftp.cwd(target)
        cwd = ftp.pwd()
        info = _exists(ftp, name)
        data = _retr(ftp, name) if info is not None and (info['size'] or 0) <= MAX_FETCH else None
    return posixpath.join(cwd, name), info, data


def _retr(ftp, name: str) -> bytes:
    buf = io.BytesIO()

    def chunk(b: bytes):
        buf.write(b)
        if buf.tell() > MAX_FETCH:
            raise FtpError(f'„{name}“ ist größer als {MAX_FETCH // (1024 * 1024)} MB – das ist kein NC-Programm.')
    ftp.retrbinary(f'RETR {name}', chunk)
    return buf.getvalue()


def upload(cfg, directory: str, name: str, data: bytes, overwrite: bool) -> tuple[str, bool]:
    """Datei an die Steuerung senden. Gibt (Pfad, überschrieben) zurück."""
    name = check_name(name)
    with connect(cfg) as ftp:
        target = resolve(cfg, directory)
        if target and target != '.':
            ftp.cwd(target)
        cwd = ftp.pwd()
        existed = _exists(ftp, name) is not None
        if existed and not overwrite:
            raise FtpError(f'„{name}“ gibt es an der Maschine schon.')
        ftp.storbinary(f'STOR {name}', io.BytesIO(data))
    return posixpath.join(cwd, name), existed


def download(cfg, path: str) -> tuple[str, bytes]:
    """Datei von der Steuerung holen; path relativ zum Programmordner oder absolut."""
    full = resolve(cfg, path)
    folder, name = posixpath.split(full)
    check_name(name)
    with connect(cfg) as ftp:
        if folder:
            ftp.cwd(folder)
        cwd = ftp.pwd()
        data = _retr(ftp, name)
    return posixpath.join(cwd, name), data


def decode(data: bytes) -> str:
    """NC-Dateien sind ASCII, ältere Steuerungen schreiben Latin-1 (Ø, Umlaute in Kommentaren)."""
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        text = data.decode('latin-1')
    return text.replace('\r\n', '\n').replace('\r', '\n')
