from datetime import date, datetime
from typing import Annotated, Any, List, Literal, Optional

from ninja import Field, Schema
from pydantic import BeforeValidator

from machines.schemas import Measure, _blank_to_none


class Stock(Schema):
    shape: str = 'cylinder'  # cylinder | box
    d: float = 50.0          # Durchmesser (Drehen)
    l: float = 80.0          # Länge in Z (Drehen)
    w: float = 100.0         # Breite X (Fräsen)
    h: float = 60.0          # Tiefe Y (Fräsen)
    t: float = 30.0          # Dicke Z (Fräsen), Oberkante liegt auf Z0
    f: float = 0.0           # Planzugabe vor Z0 (Drehen)
    x0: float = 0.0          # Lage der Rohteilecke (Fräsen)
    y0: float = 0.0


class PartSetup(Schema):
    """Lage des 3D-Modells in der Simulation"""
    attachment_id: Optional[int] = None  # None = erstes 3D-Modell des Auftrags
    show: bool = True
    flip: bool = False                   # Drehen: Teil umgedreht
    up: Literal['+z', '-z', '+y', '-y', '+x', '-x'] = '+z'  # Fräsen: Modellachse nach oben
    turn: float = Field(0, ge=-360, le=360)  # Drehung um Z bzw. um die Drehachse
    ref_x: Literal['min', 'center', 'max'] = 'min'
    ref_y: Literal['min', 'center', 'max'] = 'min'
    ref_z: Literal['min', 'center', 'max'] = 'max'
    dx: float = Field(0, ge=-10000, le=10000)
    dy: float = Field(0, ge=-10000, le=10000)
    dz: float = Field(0, ge=-10000, le=10000)


class Sheet(Schema):
    """Mazatrol-Einrichteblatt. Der Aufbau der Einheiten wird im Frontend festgelegt (lib/mazatrol.ts)."""
    units: List[dict[str, Any]] = []
    # Begriffe wie an der Steuerung: "de" (deutsche Oberfläche) oder fehlt = englisch
    lang: Optional[Literal['en', 'de']] = None


class ProfileRef(Schema):
    id: int
    name: str
    short: str
    color: str


class MachineRef(Schema):
    id: int
    name: str
    kind: str
    color: str


class AttachmentOut(Schema):
    id: int
    order_id: int
    name: str
    kind: str
    description: str
    size: int
    content_type: str
    extension: str
    uploaded_by: Optional[ProfileRef]
    created_at: datetime
    volume: Optional[float]


class MaterialRef(Schema):
    """Werkstoff aus der Werkstoffliste – die Dichte braucht der 3D-Viewer fürs Gewicht"""
    id: int
    group: str
    number: str
    name: str
    label: str
    density: float


class OrderRef(Schema):
    """Auftragsdaten, die im Programm-Editor und auf dem Rüstblatt gebraucht werden."""
    id: int
    number: str
    title: str
    customer: str
    customer_order: str
    part_number: str
    drawing_index: str
    material: str
    material_ref: Optional[MaterialRef]
    quantity: Optional[int]
    due_date: Optional[date]
    status: str
    attachments: List[AttachmentOut]


class ToolSlot(Schema):
    """Eintrag im Rüstplan: Platz/T-Nummer mit Werkzeug aus dem Bestand oder Freitext."""
    number: int = Field(..., ge=0, le=9999)
    offset: Annotated[Optional[Annotated[int, Field(ge=0, le=9999)]], BeforeValidator(_blank_to_none)] = None
    catalog_id: Optional[int] = None
    name: str = Field('', max_length=150)
    kind: str = 'other'
    diameter: Measure = 0
    corner_radius: Measure = 0
    holder: str = Field('', max_length=150)
    live: bool = False
    notes: str = Field('', max_length=255)


class ProgramMeta(Schema):
    number: str = Field('', max_length=20)
    name: str = Field(..., min_length=1, max_length=150)
    machine_id: Optional[int] = None
    status: str = 'draft'
    position: Optional[int] = None
    stock: Stock = Stock()
    part: Optional[PartSetup] = None  # None = nicht ändern
    notes: str = ''
    tooling: Optional[List[ToolSlot]] = None  # None = Rüstplan nicht ändern


class ProgramCreateIn(ProgramMeta):
    order_id: int
    kind: str = 'nc'
    code: str = ''
    sheet: Sheet = Sheet()
    use_template: bool = True
    profile_id: Optional[int] = None


class ProgramUpdateIn(ProgramMeta):
    code: str = ''
    sheet: Sheet = Sheet()
    base_version: int
    profile_id: Optional[int] = None
    comment: str = ''


class ProgramSummaryOut(Schema):
    id: int
    order_id: int
    position: int
    kind: str
    number: str
    name: str
    machine: Optional[MachineRef]
    status: str
    version: int
    line_count: int
    unit_count: int
    tooling: List[ToolSlot]
    updated_by: Optional[ProfileRef]
    updated_at: datetime
    created_at: datetime


class ProgramOut(ProgramSummaryOut):
    stock: Stock
    part: PartSetup
    code: str
    sheet: Sheet
    notes: str
    created_by: Optional[ProfileRef]
    order: OrderRef


class ToolingSourceOut(Schema):
    """Programm, dessen Rüstplan kopiert werden kann."""
    id: int
    number: str
    name: str
    order_id: int
    order_number: str
    order_title: str
    part_number: str
    machine: Optional[MachineRef]
    updated_at: datetime
    tooling: List[ToolSlot]


class DuplicateIn(Schema):
    profile_id: Optional[int] = None


class RevisionSummaryOut(Schema):
    id: int
    version: int
    comment: str
    author: Optional[ProfileRef]
    created_at: datetime
    line_count: int


class RevisionOut(RevisionSummaryOut):
    code: str
    sheet: Optional[Sheet]


class SnippetIn(Schema):
    name: str = Field(..., min_length=1, max_length=100)
    group: str = 'other'
    kind: str = ''
    machine_ids: List[int] = []
    needs_live: bool = False
    description: str = Field('', max_length=300)
    code: str = Field(..., min_length=1)
    position: Optional[int] = None


class SnippetOut(Schema):
    id: int
    key: str
    builtin: bool
    name: str
    group: str
    kind: str
    machine_ids: List[int]
    needs_live: bool
    description: str
    code: str
    position: int
    updated_at: datetime

    @staticmethod
    def resolve_machine_ids(obj) -> List[int]:
        return sorted(m.id for m in obj.machines.all())


class SendIn(Schema):
    # leer = Maschine des Programms
    machine_id: Optional[int] = None
    directory: str = Field('', max_length=300)
    filename: str = Field(..., min_length=1, max_length=200)
    overwrite: bool = False
    # ausdrücklich im Bestätigungsfenster bestätigt – ohne wird nichts gesendet
    confirmed: bool = False
    profile_id: Optional[int] = None


class SimilarFile(Schema):
    name: str
    path: str
    size: int = 0
    modified: Optional[str] = None
    # 'name': gleicher Name ohne Endung/Nullen, 'number': gleiche O-Nummer im Programmkopf
    reason: str
    identical: bool = False
    version_match: Optional[int] = None


class SendCheckOut(Schema):
    path: str
    similar: List[SimilarFile] = []
    # False: zu viele Dateien – nicht alle Inhalte auf die O-Nummer geprüft
    scan_complete: bool = True
    exists: bool
    size: int = 0
    modified: Optional[str] = None
    # Datei an der Maschine entspricht dem aktuellen Stand / einer früheren Version
    identical: bool = False
    version_match: Optional[int] = None
    # Code an der Maschine, wenn er abweicht (zum Vergleichen / Übernehmen)
    machine_code: Optional[str] = None


class TransferOut(Schema):
    id: int
    direction: str
    machine_id: Optional[int]
    machine_name: str
    path: str
    version: Optional[int]
    size: int
    by: Optional[ProfileRef]
    at: datetime


class FetchLogIn(Schema):
    machine_id: int
    path: str = Field(..., max_length=400)
    profile_id: Optional[int] = None
