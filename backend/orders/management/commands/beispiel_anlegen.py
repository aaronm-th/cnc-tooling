"""Beispielauftrag „Flanschwelle“ anlegen – zum Vorführen der App.

    python manage.py beispiel_anlegen

Legt an (nur, was es noch nicht gibt – vorhandene Daten werden nie geändert):
  - Maschine „Demo-Drehzentrum“ (Fanuc, C-Achse, angetriebene Werkzeuge, Gegenspindel)
  - 4 Werkzeuge im Werkzeugbestand
  - Auftrag „Flanschwelle“ (DEMO-1001) mit Zeichnung (PDF) und 3D-Modell (STEP)
  - Programm O1001 mit Rohteil und Rüstplan

Die Dateien liegen in backend/beispiel/flanschwelle/ (siehe ANLEITUNG.md dort).
Gibt es schon einen Auftrag mit der Zeichnungsnr. DEMO-1001, passiert nichts.
"""
import json
import os
import shutil
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.core.files import File
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from machines.api import _check_machine
from machines.models import CatalogTool, Machine
from machines.schemas import MachineIn
from orders import service
from orders.materials import find_material
from orders.models import Attachment, Material, Order
from programs.api import _tooling
from programs.models import Program, Revision
from programs.schemas import ToolSlot

DATA = Path(settings.BASE_DIR) / 'beispiel' / 'flanschwelle'
PART_NUMBER = 'DEMO-1001'
MACHINE_FILE = 'Demo-Drehzentrum.maschine.json'
PROGRAM_FILE = 'O1001_FLANSCHWELLE.nc'
FILES = [('DEMO-1001_Flanschwelle.pdf', 'Zeichnung Index A'), ('DEMO-1001_Flanschwelle.step', '3D-Modell')]
# Volumen des Modells in mm³ (aus dem CAD) – sonst rechnet es der Browser beim ersten Öffnen aus
MODEL_VOLUME = 48046.5

MACHINE = {
    'control': 'Fanuc 0i-TF', 'location': 'Demo', 'diameter_mode': True, 'lathe_system': 'A',
    'decimal_point_check': True, 'rapid_rate': 20000, 'max_rpm': 4500, 'file_extension': '.nc', 'crlf': True,
    'color': '#f59e0b', 'notes': 'Beispielmaschine für den Demo-Auftrag Flanschwelle.',
}

# (Platz, Korrektur, Werkzeug, Notiz im Rüstplan)
TOOLS = [
    (1, 1, {'name': 'Außen DNMG 150608', 'kind': 'turning', 'corner_radius': 0.8, 'holder': 'PDJNR 2525 / DNMG 150608',
            'cutting_speed': 200, 'feed': 0.25}, 'Korrektur 11 für die Gegenspindel (T0111)'),
    (5, 5, {'name': 'Bohrer Ø5 VHM', 'kind': 'drill', 'diameter': 5, 'holder': 'Axial-Bohrkopf angetrieben',
            'cutting_speed': 50, 'feed': 0.08, 'live': True}, 'angetrieben, Ausspannlänge 25'),
    (7, 7, {'name': 'Abstechmeißel 3 mm', 'kind': 'grooving', 'diameter': 3, 'corner_radius': 0.2, 'holder': 'Abstechschwert 3 mm',
            'cutting_speed': 120, 'feed': 0.05}, 'Bezugsecke rechts (teileseitig)'),
    (9, 9, {'name': 'Bohrer Ø8 HSS', 'kind': 'drill', 'diameter': 8, 'holder': 'Bohrerhalter axial',
            'cutting_speed': 30, 'feed': 0.1}, 'nur Gegenspindel'),
]


class Command(BaseCommand):
    help = 'Legt den Beispielauftrag „Flanschwelle“ mit Maschine, Werkzeugen, Zeichnung, 3D-Modell und Programm an.'

    def add_arguments(self, parser):
        parser.add_argument('--neu', action='store_true',
                            help='Vorhandenen Beispielauftrag löschen und neu anlegen; Beispielwerkzeuge im Bestand '
                                 'auf den Stand des Beispiels bringen (die Maschine bleibt, wie sie ist).')

    def handle(self, *args, **options):
        self.renew = options['neu']
        existing = Order.objects.filter(part_number=PART_NUMBER).first()
        if existing and not self.renew:
            self.stdout.write(f'Beispielauftrag gibt es schon ({existing.number} {existing.title}) – nichts geändert. '
                              'Mit --neu wird er gelöscht und neu angelegt.')
            return
        missing = [n for n in [MACHINE_FILE, PROGRAM_FILE, *[f for f, _ in FILES]] if not (DATA / n).is_file()]
        if missing:
            raise CommandError(f'Dateien fehlen in {DATA}: {", ".join(missing)}')
        with transaction.atomic():
            if self.renew:
                for old in Order.objects.filter(part_number=PART_NUMBER):
                    for attachment in old.attachments.all():
                        attachment.delete()  # einzeln, damit die Dateien mit entfernt werden (Signal)
                    old.delete()
                    self.stdout.write(f'Alter Beispielauftrag {old.number} gelöscht.')
            machine = self.machine()
            catalog = self.catalog()
            order = self.order()
            self.program(order, machine, catalog)
        self.fix_owner(order)
        self.stdout.write(self.style.SUCCESS(
            f'Beispielauftrag {order.number} „{order.title}“ angelegt (Maschine „{machine.name}“, Programm O1001).'))

    def machine(self) -> Machine:
        config = json.loads((DATA / MACHINE_FILE).read_text(encoding='utf-8'))
        name = config['name']
        machine = Machine.objects.filter(name=name).first()
        if machine:
            self.stdout.write(f'Maschine „{name}“ gibt es schon – wird verwendet.')
            return machine
        data = MachineIn(name=name, kind=config['kind'], axes=config['axes'], codes=config['codes'],
                         features=config['features'], **MACHINE)
        _check_machine(data)  # gleiche Prüfung/Normalisierung wie beim Anlegen in der App
        machine = Machine(**data.dict())
        machine.template = machine.default_template()
        machine.save()
        self.stdout.write(f'Maschine „{name}“ angelegt.')
        return machine

    def catalog(self) -> dict[int, CatalogTool]:
        out = {}
        for number, _, fields, _ in TOOLS:
            tool = CatalogTool.objects.filter(name=fields['name']).first()
            if tool is None:
                tool = CatalogTool.objects.create(**fields)
                self.stdout.write(f'Werkzeug „{tool.name}“ angelegt.')
            elif self.renew:
                for key, value in fields.items():
                    setattr(tool, key, value)
                tool.save()
                self.stdout.write(f'Werkzeug „{tool.name}“ aktualisiert.')
            out[number] = tool
        return out

    def order(self) -> Order:
        material = find_material('C45', Material.objects.all())
        order = Order.objects.create(
            number=service.next_order_number(), title='Flanschwelle', customer='Muster GmbH',
            customer_order='4500012345', part_number=PART_NUMBER, drawing_index='A',
            material=material.label if material else 'C45', material_ref=material, quantity=25,
            due_date=timezone.localdate() + timedelta(days=21), status=Order.OPEN,
            notes='Beispielauftrag zum Vorführen der App: Drehen mit C-Achse, angetriebenem Werkzeug und Gegenspindel.',
        )
        for filename, description in FILES:
            attachment = Attachment(order=order, name=filename, kind=service.guess_kind(filename),
                                    description=description, size=(DATA / filename).stat().st_size,
                                    content_type=service.content_type_for(filename, None))
            if attachment.kind == Attachment.MODEL:
                attachment.volume = MODEL_VOLUME
            with open(DATA / filename, 'rb') as fh:
                attachment.file.save(service.safe_filename(filename), File(fh), save=False)
            attachment.save()
        self.stdout.write(f'Auftrag {order.number} mit Zeichnung und 3D-Modell angelegt.')
        return order

    def fix_owner(self, order: Order):
        """„docker compose exec“ läuft als root – die Anhänge müssen aber dem App-Benutzer gehören,
        sonst kann die App sie nicht löschen und im Ordner des Auftrags nichts mehr ablegen."""
        if not hasattr(os, 'geteuid') or os.geteuid() != 0:
            return
        folder = Path(settings.MEDIA_ROOT) / 'auftraege'
        try:
            for path in [folder, *folder.rglob('*')]:
                shutil.chown(path, 'appuser', 'appgroup')
        except (LookupError, OSError) as e:  # kein appuser (z. B. außerhalb von Docker)
            self.stdout.write(self.style.WARNING(f'Besitzer der Anhänge nicht angepasst: {e}'))

    def program(self, order: Order, machine: Machine, catalog: dict[int, CatalogTool]) -> Program:
        slots = []
        for number, offset, fields, note in TOOLS:
            tool = catalog[number]
            slots.append(ToolSlot(number=number, offset=offset, catalog_id=tool.id, name=tool.name, kind=tool.kind,
                                  diameter=tool.diameter, corner_radius=tool.corner_radius, holder=tool.holder,
                                  live=tool.live, notes=note))
        program = Program.objects.create(
            order=order, position=10, kind=Program.NC, number='1001', name='Drehen komplett (Haupt- und Gegenspindel)',
            machine=machine, status=Program.RELEASED,
            stock={'shape': 'cylinder', 'd': 42.0, 'l': 80.0, 'w': 100.0, 'h': 60.0, 't': 30.0, 'f': 1.0, 'x0': 0.0, 'y0': 0.0},
            code=(DATA / PROGRAM_FILE).read_text(encoding='utf-8').strip() + '\n',
            notes='Stange Ø42 C45, Ausspannlänge 80.\nOP10 Hauptspindel, Übergabe, OP20 Gegenspindel spannt auf Ø25 (25 mm tief).',
            tooling=_tooling(slots),
        )
        Revision.objects.create(program=program, version=program.version, code=program.code, comment='Angelegt')
        return program
