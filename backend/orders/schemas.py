from datetime import date, datetime
from typing import Any, Dict, List, Optional

from ninja import Field, Schema

from programs.schemas import AttachmentOut, MachineRef, MaterialRef, ProfileRef, ProgramSummaryOut


class OrderIn(Schema):
    number: str = Field('', max_length=30)
    title: str = Field(..., min_length=1, max_length=150)
    customer: str = Field('', max_length=100)
    customer_order: str = Field('', max_length=100)
    part_number: str = Field('', max_length=100)
    drawing_index: str = Field('', max_length=20)
    material: str = Field('', max_length=100)
    material_id: Optional[int] = None
    quantity: Optional[int] = Field(None, ge=0)
    weight_from_model: bool = True
    weight: Optional[float] = Field(None, ge=0, le=1e6)
    due_date: Optional[date] = None
    status: str = 'open'
    notes: str = ''
    profile_id: Optional[int] = None


class ProgramMini(Schema):
    id: int
    kind: str
    number: str
    name: str
    status: str
    machine: Optional[MachineRef]


class ModelVolume(Schema):
    """3D-Modell mit bekanntem Volumen – fürs Gewicht in der Auftragsliste"""
    id: int
    name: str
    volume: float


class MaterialIn(Schema):
    group: str = 'other'
    number: str = Field('', max_length=30)
    name: str = Field(..., min_length=1, max_length=60)
    aliases: str = Field('', max_length=200)
    density: float = Field(..., gt=0, le=25)


class MaterialOut(Schema):
    id: int
    group: str
    number: str
    name: str
    label: str
    aliases: str
    density: float
    builtin: bool
    order_count: int = 0


class OrderSummaryOut(Schema):
    id: int
    number: str
    title: str
    customer: str
    part_number: str
    drawing_index: str
    material: str
    material_ref: Optional[MaterialRef]
    quantity: Optional[int]
    weight_from_model: bool
    weight: Optional[float]
    due_date: Optional[date]
    status: str
    attachment_count: int
    drawing_count: int
    programs: List[ProgramMini]
    models: List[ModelVolume] = Field(..., alias='measured_models')
    updated_by: Optional[ProfileRef]
    updated_at: datetime
    created_at: datetime


class MeasureRevisionOut(Schema):
    id: int
    version: int
    filename: str
    size: int
    comment: str
    info: Dict[str, Any]
    uploaded_by: Optional[ProfileRef]
    created_at: datetime


class MeasureDocumentOut(Schema):
    id: int
    revision_id: Optional[int]
    filename: str
    size: int
    content_type: str
    comment: str
    uploaded_by: Optional[ProfileRef]
    created_at: datetime


class MeasureDocumentPatch(Schema):
    comment: Optional[str] = None
    # 0 = für das ganze Programm
    revision_id: Optional[int] = None


class MeasureProgramOut(Schema):
    id: int
    name: str
    description: str
    revisions: List[MeasureRevisionOut]
    documents: List[MeasureDocumentOut]
    created_at: datetime
    updated_at: datetime


class MeasureProgramPatch(Schema):
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    description: Optional[str] = Field(None, max_length=300)


class OrderOut(Schema):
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
    weight_from_model: bool
    weight: Optional[float]
    due_date: Optional[date]
    status: str
    notes: str
    programs: List[ProgramSummaryOut]
    attachments: List[AttachmentOut]
    measure_programs: List[MeasureProgramOut]
    created_by: Optional[ProfileRef]
    updated_by: Optional[ProfileRef]
    updated_at: datetime
    created_at: datetime


class ReorderIn(Schema):
    program_ids: List[int]


class RepeatIn(Schema):
    profile_id: Optional[int] = None


class AttachmentPatch(Schema):
    kind: Optional[str] = None
    description: Optional[str] = Field(None, max_length=200)
    name: Optional[str] = Field(None, min_length=1, max_length=200)
    volume: Optional[float] = Field(None, ge=0)
