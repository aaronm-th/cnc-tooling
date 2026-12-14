from datetime import datetime
from typing import Optional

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


class ProgramMeta(Schema):
    number: str = Field('', max_length=20)
    name: str = Field(..., min_length=1, max_length=150)
    part_number: str = ''
    customer: str = ''
    material: str = ''
    machine_id: Optional[int] = None
    status: str = 'draft'
    stock: Stock = Stock()
    notes: str = ''


class ProgramCreateIn(ProgramMeta):
    code: str = ''
    use_template: bool = True
    profile_id: Optional[int] = None


class ProgramUpdateIn(ProgramMeta):
    code: str
    base_version: int
    profile_id: Optional[int] = None
    comment: str = ''


class ProgramSummaryOut(Schema):
    id: int
    number: str
    name: str
    part_number: str
    customer: str
    material: str
    machine: Optional[MachineRef]
    status: str
    version: int
    line_count: int
    updated_by: Optional[ProfileRef]
    updated_at: datetime
    created_at: datetime


class ProgramOut(ProgramSummaryOut):
    stock: Stock
    code: str
    notes: str
    created_by: Optional[ProfileRef]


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
