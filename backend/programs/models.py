from django.db import models

from machines.models import Machine
from profiles.models import Profile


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

    number = models.CharField('Programmnummer', max_length=20, blank=True, help_text='z. B. 1001 für O1001')
    name = models.CharField('Bezeichnung', max_length=150)
    part_number = models.CharField('Teile-/Zeichnungsnr.', max_length=100, blank=True)
    customer = models.CharField('Kunde', max_length=100, blank=True)
    material = models.CharField('Werkstoff', max_length=100, blank=True)
    machine = models.ForeignKey(Machine, on_delete=models.SET_NULL, null=True, blank=True, related_name='programs')
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=DRAFT)
    # Rohteil für die Simulation: shape = cylinder (d, l) oder box (w, h, t)
    stock = models.JSONField('Rohteil', default=default_stock)
    code = models.TextField('NC-Code', blank=True)
    notes = models.TextField('Notizen / Aufspannung', blank=True)
    # Wird bei jedem Speichern erhöht – schützt vor gegenseitigem Überschreiben
    version = models.PositiveIntegerField(default=1)
    created_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']
        verbose_name = 'Programm'
        verbose_name_plural = 'Programme'
        indexes = [models.Index(fields=['machine', 'number'])]

    def __str__(self):
        return f'O{self.number} {self.name}' if self.number else self.name

    @property
    def line_count(self) -> int:
        return self.code.count('\n') + 1 if self.code else 0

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
        return self.code.count('\n') + 1 if self.code else 0
