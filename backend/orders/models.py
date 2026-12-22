import os

from django.db import models

from profiles.models import Profile

from .materials import GROUPS, label


class Material(models.Model):
    """Werkstoff mit Dichte – Standardliste (builtin) plus eigene Einträge der Werkstatt."""

    GROUP_CHOICES = list(GROUPS.items())

    group = models.CharField('Gruppe', max_length=20, choices=GROUP_CHOICES, default='other')
    number = models.CharField('Werkstoffnummer', max_length=30, blank=True)
    name = models.CharField('Kurzname', max_length=60)
    aliases = models.CharField('Weitere Bezeichnungen', max_length=200, blank=True)
    density = models.FloatField('Dichte (g/cm³)')
    builtin = models.BooleanField('Standardwerkstoff', default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['group', 'number', 'name']
        verbose_name = 'Werkstoff'
        verbose_name_plural = 'Werkstoffe'

    def __str__(self):
        return self.label

    @property
    def label(self) -> str:
        return label(self.number, self.name)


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
    # Werkstoff als Text (Vorlagen, Einrichteblatt) und – wenn bekannt – der Eintrag aus der Werkstoffliste (Dichte)
    material = models.CharField('Werkstoff', max_length=100, blank=True)
    material_ref = models.ForeignKey(Material, on_delete=models.SET_NULL, null=True, blank=True,
                                     related_name='orders', verbose_name='Werkstoff (Liste)')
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
    # Das Gewicht ergibt sich aus der Dichte des Werkstoffs im Auftrag.
    volume = models.FloatField(null=True, blank=True)

    class Meta:
        ordering = ['kind', 'name']
        verbose_name = 'Anhang'
        verbose_name_plural = 'Anhänge'

    def __str__(self):
        return self.name

    @property
    def extension(self) -> str:
        return os.path.splitext(self.name)[1].lower()


class MeasureProgram(models.Model):
    """Programm für die Messmaschine (z. B. DeMeet *.amp) – die App liest es nicht, verwaltet aber die Versionen."""

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='measure_programs')
    name = models.CharField('Bezeichnung', max_length=200)
    description = models.CharField('Beschreibung', max_length=300, blank=True)
    created_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        verbose_name = 'Messprogramm'
        verbose_name_plural = 'Messprogramme'

    def __str__(self):
        return self.name


def measure_path(instance, filename):
    return f'auftraege/{instance.program.order_id}/messprogramme/{filename}'


class MeasureRevision(models.Model):
    """Eine Version eines Messprogramms: die Datei, wie sie an der Messmaschine geladen wird."""

    program = models.ForeignKey(MeasureProgram, on_delete=models.CASCADE, related_name='revisions')
    version = models.PositiveIntegerField()
    file = models.FileField(upload_to=measure_path, max_length=255)
    filename = models.CharField('Dateiname', max_length=200)
    size = models.PositiveBigIntegerField(default=0)
    comment = models.CharField('Änderung', max_length=300, blank=True)
    # aus der Datei gelesene Angaben (bei DeMeet aus __manifest__.xml): Software, Zeitstempel, Speicherpfad
    info = models.JSONField(default=dict, blank=True)
    uploaded_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-version']
        constraints = [models.UniqueConstraint(fields=['program', 'version'], name='measure_revision_unique_version')]
        verbose_name = 'Messprogramm-Version'
        verbose_name_plural = 'Messprogramm-Versionen'


def measure_document_path(instance, filename):
    return f'auftraege/{instance.program.order_id}/messprogramme/unterlagen/{filename}'


class MeasureDocument(models.Model):
    """Unterlage zu einem Messprogramm: Foto der Aufspannung, Prüfplan, Messprotokoll … – optional zu einer Version."""

    program = models.ForeignKey(MeasureProgram, on_delete=models.CASCADE, related_name='documents')
    # „gehört zu v2“ – wird die Version gelöscht, bleibt die Unterlage für das ganze Programm stehen
    revision = models.ForeignKey(MeasureRevision, on_delete=models.SET_NULL, null=True, blank=True, related_name='documents')
    file = models.FileField(upload_to=measure_document_path, max_length=255)
    filename = models.CharField('Dateiname', max_length=200)
    size = models.PositiveBigIntegerField(default=0)
    content_type = models.CharField(max_length=120, blank=True)
    comment = models.CharField('Beschreibung', max_length=300, blank=True)
    uploaded_by = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        verbose_name = 'Messprogramm-Unterlage'
        verbose_name_plural = 'Messprogramm-Unterlagen'

    def __str__(self):
        return self.filename
