"""NC-Bausteine: Standardliste (standard_snippets.json) und Hilfsfunktionen.

Platzhalter im Code: {Bezeichnung} oder {Bezeichnung:Vorgabe} – werden beim Einfügen abgefragt.
{@wirkung} bzw. {@wirkung:Ersatz} wird aus der Code-Tabelle der Maschine gefüllt (z. B. {@live_tool_cw:M13}).
"""
import json
import re
from pathlib import Path

GROUPS = {
    'start': 'Werkzeugwechsel & Programmanfang',
    'turning': 'Drehen',
    'grooving': 'Stechen & Abstechen',
    'drilling': 'Bohren',
    'thread': 'Gewinde',
    'milling': 'Fräsen',
    'live': 'Angetriebene Werkzeuge & C-Achse',
    'end': 'Programmende',
    'other': 'Sonstiges',
}
KINDS = {'': 'Drehen und Fräsen', 'lathe': 'Drehen', 'mill': 'Fräsen'}

STANDARD_FILE = Path(__file__).with_name('standard_snippets.json')
PLACEHOLDER = re.compile(r'\{([@=*]?)([^{}:]*)(?::([^{}]*))?\}')


def standard() -> list[dict]:
    return json.loads(STANDARD_FILE.read_text(encoding='utf-8'))


def check_code(code: str) -> str | None:
    """Fehlermeldung bei kaputten Platzhaltern, sonst None."""
    rest = PLACEHOLDER.sub('', code)
    if '{' in rest or '}' in rest:
        return 'Geschweifte Klammer ohne Gegenstück – Platzhalter schreiben als {Bezeichnung} oder {Bezeichnung:Vorgabe}.'
    for m in PLACEHOLDER.finditer(code):
        if not m.group(2).strip():
            return 'Platzhalter ohne Bezeichnung: ' + m.group(0)
    return None


def seed(Snippet, only_missing=True) -> int:
    """Standardbausteine anlegen (nur fehlende Schlüssel). Auch von der Migration benutzt."""
    have = set(Snippet.objects.exclude(key='').values_list('key', flat=True)) if only_missing else set()
    new = [Snippet(**s) for s in standard() if s['key'] not in have]
    Snippet.objects.bulk_create(new)
    return len(new)
