"""Angaben aus Messprogrammen lesen, ohne sie zu öffnen.

DeMeet (*.amp) ist ein ZIP mit __manifest__.xml (lesbar, UTF-16) und program.xml (vom Hersteller
verschlüsselt). Gelesen wird nur das Manifest: Softwarestand, Zeitstempel und Speicherpfad.
"""
import re
import zipfile
from datetime import datetime, timezone

MAX_MANIFEST = 2 * 1024 * 1024  # entpackt – gegen übergroße/präparierte Archive


def _decode(raw: bytes) -> str:
    if raw[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return raw.decode('utf-16')
    if raw[:3] == b'\xef\xbb\xbf':
        return raw[3:].decode('utf-8', errors='replace')
    head = raw[:200]
    if b'\x00' in head:
        return raw.decode('utf-16-le', errors='replace')
    return raw.decode('utf-8', errors='replace')


def _field(xml: str, name: str) -> str | None:
    m = re.search(r'<id>' + re.escape(name) + r'</id>\s*<(\w+)>([^<]*)</\1>', xml)
    return m.group(2).strip() if m else None


def _time(value: str | None) -> str | None:
    if not value or not value.isdigit():
        return None
    try:
        return datetime.fromtimestamp(int(value), tz=timezone.utc).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def read_info(fileobj, filename: str) -> dict:
    """Angaben zur Datei; leeres dict, wenn das Format unbekannt ist. Wirft nie."""
    try:
        fileobj.seek(0)
        if not zipfile.is_zipfile(fileobj):
            return {}
        fileobj.seek(0)
        with zipfile.ZipFile(fileobj) as z:
            names = z.namelist()
            manifest = next((i for i in z.infolist() if i.filename == '__manifest__.xml'), None)
            info: dict = {'files': len(names)}
            info['encrypted'] = any(i.flag_bits & 0x1 for i in z.infolist())
            if manifest is None or manifest.file_size > MAX_MANIFEST or manifest.flag_bits & 0x1:
                return info
            xml = _decode(z.read(manifest))
    except (zipfile.BadZipFile, OSError, RuntimeError, ValueError, EOFError, NotImplementedError):
        return {}
    finally:
        try:
            fileobj.seek(0)
        except (OSError, ValueError):
            pass
    soft = re.search(r'<!--\s*([A-Za-z][\w .-]*?),\s*([\d.\-]+)\s*-->', xml)
    if soft:
        info['format'] = 'DeMeet' if soft.group(1).strip() == 'AfDM' else soft.group(1).strip()
        info['software'] = f'{soft.group(1).strip()} {soft.group(2)}'
    elif filename.lower().endswith('.amp'):
        info['format'] = 'DeMeet'
    for key, field in (('created', 'creationTime'), ('modified', 'modificationTime')):
        t = _time(_field(xml, field))
        if t:
            info[key] = t
    path = _field(xml, 'savePath')
    if path:
        info['save_path'] = path[:300]
    state = _field(xml, 'releaseState')
    if state:
        info['release'] = state[:40]
    info['modules'] = len(re.findall(r'<id>moduleId</id>', xml))
    return info
