import os

from django.db import models

from profiles.models import Profile


class Order(models.Model):
    """Ein Fertigungsauftrag: Teil, Zeichnung(en) und alle Programme/Einrichteblätter dazu."""

    OPEN = 'open'
    ACTIVE = 'active'
    DONE = 'done'
    ARCHIVED = 'archived'
    STATUS_CHOICES = [
        (OPEN, 'Offen'),
        (ACTIVE, 'In Arbeit'),
        (DONE, 'Erledigt'),
        (ARCHIVED, 'Archiviert'),
    ]

    number = models.CharField('Auftragsnummer', max_length=30, blank=True)
    title = models.CharField('Bezeichnung / Teil', max_length=150)
    customer = models.CharField('Kunde', max_length=100, blank=True)
    customer_order = models.CharField('Bestellnr. Kunde', max_length=100, blank=True)
    part_number = models.CharField('Zeichnungsnr.', max_length=100, blank=True)
    drawing_index = models.CharField('Zeichnungsindex', max_length=20, blank=True)
    material = models.CharField('Werkstoff', max_length=100, blank=True)
    quantity = models.PositiveIntegerField('Stückzahl', null=True, blank=True)
    # Gewicht je Stück: aus dem 3D-Modell berechnet oder von Hand (z. B. aus der Zeichnung) eingetragen
    weight_from_model = models.BooleanField('Gewicht aus 3D-Modell', default=True, db_default=True)
    weight = models.FloatField('Gewicht je Stück (kg)', null=True, blank=True)
    due_date = models.DateField('Liefertermin', null=True, blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=OPEN)
    notes = models.TextField('Notizen', blank=True)
    created_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    updated_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']
        verbose_name = 'Auftrag'
        verbose_name_plural = 'Aufträge'
        indexes = [models.Index(fields=['status', 'updated_at'])]

    def __str__(self):
        return f'{self.number} {self.title}'.strip()


def attachment_path(instance, filename):
    return f'auftraege/{instance.order_id}/{filename}'


class Attachment(models.Model):
    """Datei zum Auftrag: technische Zeichnung, 3D-Modell, Foto der Aufspannung, Mazatrol-Sicherung …"""

    DRAWING = 'drawing'
    MODEL = 'model'
    PHOTO = 'photo'
    PROGRAM = 'program'
    OTHER = 'other'
    KIND_CHOICES = [
        (DRAWING, 'Zeichnung'),
        (MODEL, '3D-/CAD-Modell'),
        (PHOTO, 'Foto'),
        (PROGRAM, 'Programmdatei'),
        (OTHER, 'Sonstiges'),
    ]

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='attachments')
    file = models.FileField(upload_to=attachment_path, max_length=255)
    name = models.CharField('Dateiname', max_length=200)
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, default=OTHER)
    description = models.CharField('Beschreibung', max_length=200, blank=True)
    size = models.PositiveBigIntegerField(default=0)
    content_type = models.CharField(max_length=100, blank=True)
    uploaded_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    # 3D-Modelle: Volumen (mm³) rechnet der Browser beim ersten Öffnen aus (0 = kein geschlossener Körper).
    # material: im Viewer gewählter Werkstoff ('' = aus dem Werkstoff des Auftrags, 'custom' = eigene Dichte in g/cm³)
    volume = models.FloatField(null=True, blank=True)
    material = models.CharField(max_length=20, blank=True)
    density = models.FloatField(null=True, blank=True)

    class Meta:
        ordering = ['kind', 'name']
        verbose_name = 'Anhang'
        verbose_name_plural = 'Anhänge'

    def __str__(self):
        return self.name

    @property
    def extension(self) -> str:
        return os.path.splitext(self.name)[1].lower()
