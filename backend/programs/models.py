from django.db import models

from machines.models import Machine
from orders.models import Order
from profiles.models import Profile

from .snippets import GROUPS as SNIPPET_GROUPS
from .snippets import KINDS as SNIPPET_KINDS


def default_sheet():
    return {'units': []}


def default_stock():
    return {'shape': 'cylinder', 'd': 50.0, 'l': 80.0, 'w': 100.0, 'h': 60.0, 't': 30.0, 'f': 0.0, 'x0': 0.0, 'y0': 0.0}


class Program(models.Model):
    DRAFT = 'draft'
    REVIEW = 'review'
    RELEASED = 'released'
    ARCHIVED = 'archived'
    STATUS_CHOICES = [
        (DRAFT, 'Entwurf'),
        (REVIEW, 'Zur Prüfung'),
        (RELEASED, 'Freigegeben'),
        (ARCHIVED, 'Archiviert'),
    ]

    NC = 'nc'
    MAZATROL = 'mazatrol'
    KIND_CHOICES = [
        (NC, 'NC-Programm (ISO/G-Code)'),
        (MAZATROL, 'Mazatrol-Einrichteblatt'),
    ]

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='programs')
    # Reihenfolge der Arbeitsgänge innerhalb des Auftrags (OP10, OP20 …)
    position = models.PositiveIntegerField(default=10)
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, default=NC)
    number = models.CharField('Programmnummer', max_length=20, blank=True, help_text='z. B. 1001 für O1001')
    name = models.CharField('Bezeichnung / Arbeitsgang', max_length=150)
    machine = models.ForeignKey(Machine, on_delete=models.SET_NULL, null=True, blank=True, related_name='programs')
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=DRAFT)
    # Rohteil für die Simulation: shape = cylinder (d, l) oder box (w, h, t)
    stock = models.JSONField('Rohteil', default=default_stock)
    # Lage des 3D-Modells aus dem Auftrag in der Simulation (siehe frontend/src/lib/step/placement.ts); {} = automatisch
    part = models.JSONField('3D-Modell in der Simulation', default=dict, blank=True, db_default={})
    code = models.TextField('NC-Code', blank=True)
    # Mazatrol-Einrichteblatt: {'units': [...]} – siehe frontend/src/lib/mazatrol.ts
    sheet = models.JSONField('Einrichteblatt', default=default_sheet, blank=True)
    notes = models.TextField('Notizen / Aufspannung', blank=True)
    # Rüstplan: [{number, offset, catalog_id, name, kind, diameter, corner_radius, holder, live, notes}]
    # Die Werkzeugdaten sind eine Kopie aus dem Bestand, damit alte Programme stabil bleiben.
    tooling = models.JSONField('Rüstplan', default=list, blank=True)
    # Wird bei jedem Speichern erhöht – schützt vor gegenseitigem Überschreiben
    version = models.PositiveIntegerField(default=1)
    created_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'id']
        verbose_name = 'Programm'
        verbose_name_plural = 'Programme'
        indexes = [models.Index(fields=['machine', 'number'])]

    def __str__(self):
        return f'O{self.number} {self.name}' if self.number else self.name

    @property
    def line_count(self) -> int:
        return self.code.count('\n') + 1 if self.code else 0

    @property
    def unit_count(self) -> int:
        return len((self.sheet or {}).get('units') or [])

    def filename(self) -> str:
        ext = self.machine.file_extension if self.machine else '.nc'
        base = f'O{self.number}' if self.number else (self.name or f'programm_{self.id}')
        safe = ''.join(c if c.isalnum() or c in '-_.' else '_' for c in base)
        return f'{safe}{ext}'


class Revision(models.Model):
    """Stand des NC-Codes bei jedem Speichern mit Änderung – zum Vergleichen und Zurückholen."""

    program = models.ForeignKey(Program, on_delete=models.CASCADE, related_name='revisions')
    version = models.PositiveIntegerField()
    code = models.TextField()
    sheet = models.JSONField(null=True, blank=True)
    comment = models.CharField(max_length=255, blank=True)
    author = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-version']
        verbose_name = 'Revision'
        verbose_name_plural = 'Revisionen'

    def __str__(self):
        return f'{self.program} v{self.version}'

    @property
    def line_count(self) -> int:
        if self.sheet is not None:
            return len(self.sheet.get('units') or [])
        return self.code.count('\n') + 1 if self.code else 0


class Snippet(models.Model):
    """NC-Baustein zum Einfügen im Editor – Standardbausteine (key gesetzt) plus eigene der Werkstatt."""
    GROUP_CHOICES = list(SNIPPET_GROUPS.items())
    KIND_CHOICES = list(SNIPPET_KINDS.items())

    key = models.CharField('Standard-Schlüssel', max_length=40, blank=True, db_index=True)
    group = models.CharField('Gruppe', max_length=20, choices=GROUP_CHOICES, default='other')
    kind = models.CharField('Maschinenart', max_length=10, choices=KIND_CHOICES, blank=True, default='')
    # leer = alle Maschinen (der passenden Art)
    machines = models.ManyToManyField(Machine, blank=True, related_name='snippets', verbose_name='Nur für Maschinen')
    needs_live = models.BooleanField('Nur mit angetriebenen Werkzeugen / C-Achse', default=False)
    name = models.CharField('Bezeichnung', max_length=100)
    description = models.CharField('Beschreibung', max_length=300, blank=True)
    code = models.TextField('Code')
    position = models.IntegerField('Reihenfolge', default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'name']
        verbose_name = 'Baustein'
        verbose_name_plural = 'Bausteine'

    def __str__(self):
        return self.name

    @property
    def builtin(self) -> bool:
        return bool(self.key)


class Transfer(models.Model):
    """Protokoll der FTP-Übertragungen: welche Version wann als welche Datei an die Maschine ging bzw. von ihr kam."""
    SEND = 'send'
    FETCH = 'fetch'
    DIRECTION_CHOICES = [(SEND, 'An Maschine gesendet'), (FETCH, 'Von Maschine geholt')]

    program = models.ForeignKey(Program, on_delete=models.CASCADE, related_name='transfers')
    machine = models.ForeignKey(Machine, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    machine_name = models.CharField(max_length=100, blank=True)
    direction = models.CharField(max_length=10, choices=DIRECTION_CHOICES, default=SEND)
    path = models.CharField('Datei an der Maschine', max_length=400)
    version = models.PositiveIntegerField(null=True, blank=True)
    size = models.PositiveIntegerField(default=0)
    by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-at', '-id']
        verbose_name = 'Übertragung'
        verbose_name_plural = 'Übertragungen'
