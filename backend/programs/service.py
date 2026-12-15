"""Hilfsfunktionen rund um Programme: Vorlagen füllen, Nummern vergeben, Dateiexport."""
import re

from django.utils import timezone

from machines.models import Machine
from profiles.models import Profile

from .models import Program

DEFAULT_START_NUMBER = 1000


def _fmt(value: float) -> str:
    """Zahl so formatieren, wie sie in NC-Programmen üblich ist (immer mit Punkt)."""
    text = f'{value:.3f}'.rstrip('0')
    return text if not text.endswith('.') else text


def render_template(template: str, program: Program, profile: Profile | None) -> str:
    stock = program.stock or {}
    order = program.order
    values = {
        'nummer': program.number or '0001',
        'name': (program.name or '').upper(),
        'auftrag': order.number if order else '',
        'teil': (order.title or '').upper() if order else '',
        'teilenummer': order.part_number if order else '',
        'kunde': order.customer if order else '',
        'material': order.material if order else '',
        'datum': timezone.localdate().strftime('%d.%m.%Y'),
        'bearbeiter': profile.name if profile else '',
        'kuerzel': profile.short if profile else '',
        # Anfahrpunkt knapp über dem Rohteil
        'rohdurchmesser': _fmt(float(stock.get('d', 50)) + 2),
        'rohlaenge': _fmt(float(stock.get('l', 80))),
    }
    # Bewusst kein str.format(): NC-Code darf geschweifte Klammern enthalten
    return re.sub(r'\{(\w+)\}', lambda m: str(values.get(m.group(1).lower(), m.group(0))), template)


def next_number(machine: Machine | None) -> str:
    qs = Program.objects.filter(machine=machine)
    numbers = [int(n) for n in qs.values_list('number', flat=True) if n and n.isdigit()]
    return str(max(numbers) + 1 if numbers else DEFAULT_START_NUMBER).zfill(4)


def export_text(program: Program) -> str:
    """NC-Code so aufbereiten, wie ihn die Steuerung erwartet (Zeilenenden, Abschluss-Zeilenumbruch)."""
    lines = program.code.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    while lines and not lines[-1].strip():
        lines.pop()
    newline = '\r\n' if (program.machine is None or program.machine.crlf) else '\n'
    return newline.join(lines) + newline
