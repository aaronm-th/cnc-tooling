"""Auftragsnummern und Hilfen für Anhänge."""
import mimetypes
import os
import re

from django.utils import timezone

from .models import Attachment, Order

DRAWING_EXT = {'.pdf', '.dxf', '.dwg', '.tif', '.tiff'}
PHOTO_EXT = {'.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.bmp'}
MODEL_EXT = {'.step', '.stp', '.igs', '.iges', '.stl', '.x_t', '.sldprt', '.ipt', '.3mf', '.obj'}
# Programmdateien, die die App selbst nicht bearbeitet (Mazatrol-Sicherungen, Siemens, Heidenhain …)
PROGRAM_EXT = {'.pbg', '.pbd', '.mzt', '.eia', '.nc', '.mpf', '.spf', '.h', '.min', '.iso', '.tap', '.anc'}


def next_order_number() -> str:
    """Fortlaufend pro Jahr: 2026-001, 2026-002 …"""
    prefix = f'{timezone.localdate().year}-'
    highest = 0
    for number in Order.objects.filter(number__startswith=prefix).values_list('number', flat=True):
        tail = number[len(prefix):]
        if tail.isdigit():
            highest = max(highest, int(tail))
    return f'{prefix}{highest + 1:03d}'


def guess_kind(filename: str) -> str:
    ext = os.path.splitext(filename)[1].lower()
    if ext in DRAWING_EXT:
        return Attachment.DRAWING
    if ext in PHOTO_EXT:
        # Gescannte/fotografierte Zeichnungen am Namen erkennen
        if re.search(r'zeichn|zchn|drawing|dwg|skizze', filename, re.IGNORECASE):
            return Attachment.DRAWING
        return Attachment.PHOTO
    if ext in MODEL_EXT:
        return Attachment.MODEL
    if ext in PROGRAM_EXT:
        return Attachment.PROGRAM
    return Attachment.OTHER


def safe_filename(filename: str) -> str:
    """Dateiname für die Ablage: Pfadbestandteile entfernen, Umlaute/Leerzeichen behalten wir nicht."""
    base = os.path.basename(filename.replace('\\', '/')) or 'datei'
    base = (base.replace('ä', 'ae').replace('ö', 'oe').replace('ü', 'ue').replace('Ä', 'Ae')
            .replace('Ö', 'Oe').replace('Ü', 'Ue').replace('ß', 'ss'))
    base = re.sub(r'[^A-Za-z0-9._-]+', '_', base).strip('._') or 'datei'
    stem, ext = os.path.splitext(base)
    return f'{stem[:80]}{ext[:12]}'


def content_type_for(filename: str, given: str | None) -> str:
    guessed, _ = mimetypes.guess_type(filename)
    if guessed:
        return guessed
    return given or 'application/octet-stream'
