from django.db import models

DEFAULT_TEMPLATE_LATHE = """%
O{nummer} ({name})
(ERSTELLT {datum} {kuerzel})
G18 G21 G40 G80 G99
G28 U0. W0.

T0101 (SCHRUPPEN)
G50 S2500
G96 S180 M03
G00 X{rohdurchmesser} Z2. M08

(---- HIER PROGRAMMIEREN ----)

G00 X200. Z200. M09
M05
M30
%
"""

DEFAULT_TEMPLATE_MILL = """%
O{nummer} ({name})
(ERSTELLT {datum} {kuerzel})
G17 G21 G40 G49 G80 G90
G54

T1 M06 (PLANFRAESER)
S3000 M03
G00 X0. Y0.
G43 H1 Z50. M08

(---- HIER PROGRAMMIEREN ----)

G00 Z50. M09
M05
G28 G91 Z0.
M30
%
"""


class Machine(models.Model):
    LATHE = 'lathe'
    MILL = 'mill'
    KIND_CHOICES = [(LATHE, 'Drehmaschine'), (MILL, 'Fräsmaschine')]

    name = models.CharField(max_length=100)
    kind = models.CharField('Art', max_length=10, choices=KIND_CHOICES, default=LATHE)
    control = models.CharField('Steuerung', max_length=100, blank=True, help_text='z. B. Fanuc 0i-TF')
    location = models.CharField('Standort / Inventarnr.', max_length=100, blank=True)
    # Drehmaschinen werden in X fast immer im Durchmesser programmiert
    diameter_mode = models.BooleanField('X als Durchmesser', default=True)
    # Fanuc-Drehmaschinen: System A (G90 = Längsdrehzyklus, U/W inkremental) oder B (G90/G91 = absolut/inkremental)
    lathe_system = models.CharField('G-Code-System (Drehen)', max_length=1, default='A',
                                    choices=[('A', 'System A'), ('B', 'System B')])
    # Fanuc ohne "Taschenrechner-Eingabe" liest X10 als 0,010 mm -> Warnung im Editor
    decimal_point_check = models.BooleanField('Warnung bei fehlendem Dezimalpunkt', default=True)
    rapid_rate = models.PositiveIntegerField('Eilgang (mm/min)', default=10000)
    max_rpm = models.PositiveIntegerField('Max. Drehzahl (1/min)', default=4000)
    # Angetriebene Werkzeuge (Drehmaschine): eigene Grenze; 0 = wie die Spindel
    max_live_rpm = models.PositiveIntegerField('Max. Drehzahl angetriebene Werkzeuge (1/min)', default=0, db_default=0)
    file_extension = models.CharField('Dateiendung', max_length=10, default='.nc')
    crlf = models.BooleanField('Windows-Zeilenenden (CRLF)', default=True)
    template = models.TextField('Programmvorlage', blank=True)
    notes = models.TextField('Notizen', blank=True)
    color = models.CharField(max_length=20, default='#0ea5e9')
    # Erweiterte Konfiguration (leer = eingebaute Fanuc/ISO-Standards, keine maschinenspezifische Prüfung)
    # axes:     [{letter, name, role, min, max}]
    # codes:    [{code, text, effect, spindle}]  (spindle: main/sub/None)
    # features: {c_axis, live_tools, sub_spindle, c_axis_sub, b_axis, sub_z_mirror, tool_change_on_t}
    axes = models.JSONField('Achsen', default=list, blank=True)
    codes = models.JSONField('G-/M-Codes', default=list, blank=True)
    features = models.JSONField('Ausstattung', default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        verbose_name = 'Maschine'
        verbose_name_plural = 'Maschinen'

    def __str__(self):
        return self.name

    def default_template(self) -> str:
        return DEFAULT_TEMPLATE_LATHE if self.kind == self.LATHE else DEFAULT_TEMPLATE_MILL


TOOL_KIND_CHOICES = [
    ('turning', 'Drehmeißel außen'),
    ('boring', 'Bohrstange innen'),
    ('grooving', 'Stechmeißel'),
    ('threading', 'Gewindemeißel'),
    ('drill', 'Bohrer'),
    ('mill', 'Fräser'),
    ('tap', 'Gewindebohrer'),
    ('other', 'Sonstiges'),
]


class CatalogTool(models.Model):
    """Werkzeugbestand der Werkstatt – unabhängig von Maschinen. Rüstpläne und Grundbelegungen greifen darauf zu."""
    name = models.CharField('Bezeichnung', max_length=150)
    kind = models.CharField('Art', max_length=20, choices=TOOL_KIND_CHOICES, default='turning')
    diameter = models.FloatField('Durchmesser (mm)', default=0)
    corner_radius = models.FloatField('Schneidenradius (mm)', default=0)
    holder = models.CharField('Halter / Platte', max_length=150, blank=True)
    cutting_speed = models.FloatField('Schnittgeschw. vc (m/min)', default=0)
    feed = models.FloatField('Vorschub', default=0)
    live = models.BooleanField('Angetrieben', default=False)
    notes = models.CharField('Notiz', max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['kind', 'diameter', 'name']
        verbose_name = 'Werkzeug (Bestand)'
        verbose_name_plural = 'Werkzeugbestand'

    def __str__(self):
        return self.name


class Tool(models.Model):
    """Grundbelegung einer Maschine (Werkzeuge, die meist im Revolver/Magazin bleiben). Füllt neue Rüstpläne vor."""
    TURNING = 'turning'
    BORING = 'boring'
    GROOVING = 'grooving'
    THREADING = 'threading'
    DRILL = 'drill'
    MILL = 'mill'
    TAP = 'tap'
    OTHER = 'other'
    KIND_CHOICES = TOOL_KIND_CHOICES

    machine = models.ForeignKey(Machine, on_delete=models.CASCADE, related_name='tools')
    number = models.PositiveIntegerField('Platz / T-Nummer')
    name = models.CharField('Bezeichnung', max_length=150)
    kind = models.CharField('Art', max_length=20, choices=KIND_CHOICES, default=TURNING)
    diameter = models.FloatField('Durchmesser (mm)', default=0, help_text='Bohrer/Fräser; 0 bei Drehmeißeln')
    corner_radius = models.FloatField('Schneidenradius (mm)', default=0)
    holder = models.CharField('Halter / Platte', max_length=150, blank=True)
    cutting_speed = models.FloatField('Schnittgeschw. vc (m/min)', default=0)
    feed = models.FloatField('Vorschub', default=0, help_text='mm/U (Drehen) bzw. mm/Zahn (Fräsen)')
    notes = models.CharField('Notiz', max_length=255, blank=True)
    live = models.BooleanField('Angetrieben', default=False)
    catalog = models.ForeignKey(CatalogTool, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')

    class Meta:
        ordering = ['machine', 'number']
        verbose_name = 'Werkzeug'
        verbose_name_plural = 'Werkzeuge'
        constraints = [models.UniqueConstraint(fields=['machine', 'number'], name='unique_tool_number_per_machine')]

    def __str__(self):
        return f'T{self.number:02d} {self.name}'


class MachineFtp(models.Model):
    """FTP-Zugang zur Steuerung – bewusst getrennt von der Maschine, damit das Kennwort nie in einer Maschinen-Datei landet."""

    machine = models.OneToOneField(Machine, on_delete=models.CASCADE, primary_key=True, related_name='ftp')
    enabled = models.BooleanField('FTP aktiv', default=False)
    host = models.CharField('Adresse', max_length=200, blank=True, help_text='IP-Adresse oder Name der Steuerung')
    port = models.PositiveIntegerField(default=21)
    username = models.CharField('Benutzer', max_length=100, blank=True)
    # FTP überträgt das Kennwort ohnehin im Klartext; gespeichert wird es, damit die App sich anmelden kann
    password = models.CharField('Kennwort', max_length=200, blank=True)
    directory = models.CharField('Programmordner', max_length=300, blank=True, help_text='leer = Ordner nach der Anmeldung')
    passive = models.BooleanField('Passiver Modus', default=True)
    timeout = models.PositiveIntegerField('Zeitlimit (s)', default=10)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'FTP-Zugang'
        verbose_name_plural = 'FTP-Zugänge'

    def __str__(self):
        return f'{self.machine.name}: {self.username}@{self.host}'
