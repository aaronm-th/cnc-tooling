from datetime import date, datetime
from typing import Any, List, Optional

from ninja import Field, Schema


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


class Sheet(Schema):
    """Mazatrol-Einrichteblatt. Der Aufbau der Einheiten wird im Frontend festgelegt (lib/mazatrol.ts)."""
    units: List[dict[str, Any]] = []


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
    quantity: Optional[int]
    due_date: Optional[date]
    status: str
    attachments: List[AttachmentOut]


class ProgramMeta(Schema):
    number: str = Field('', max_length=20)
    name: str = Field(..., min_length=1, max_length=150)
    machine_id: Optional[int] = None
    status: str = 'draft'
    position: Optional[int] = None
    stock: Stock = Stock()
    notes: str = ''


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
    updated_by: Optional[ProfileRef]
    updated_at: datetime
    created_at: datetime


class ProgramOut(ProgramSummaryOut):
    stock: Stock
    code: str
    sheet: Sheet
    notes: str
    created_by: Optional[ProfileRef]
    order: OrderRef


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
