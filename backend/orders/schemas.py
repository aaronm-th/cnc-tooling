from datetime import date, datetime
from typing import List, Optional

from ninja import Field, Schema

from programs.schemas import AttachmentOut, MachineRef, ProfileRef, ProgramSummaryOut


class OrderIn(Schema):
    number: str = Field('', max_length=30)
    title: str = Field(..., min_length=1, max_length=150)
    customer: str = Field('', max_length=100)
    customer_order: str = Field('', max_length=100)
    part_number: str = Field('', max_length=100)
    drawing_index: str = Field('', max_length=20)
    material: str = Field('', max_length=100)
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
    material: str
    density: Optional[float]


class OrderSummaryOut(Schema):
    id: int
    number: str
    title: str
    customer: str
    part_number: str
    drawing_index: str
    material: str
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


class OrderOut(Schema):
    id: int
    number: str
    title: str
    customer: str
    customer_order: str
    part_number: str
    drawing_index: str
    material: str
    quantity: Optional[int]
    weight_from_model: bool
    weight: Optional[float]
    due_date: Optional[date]
    status: str
    notes: str
    programs: List[ProgramSummaryOut]
    attachments: List[AttachmentOut]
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
    material: Optional[str] = Field(None, max_length=20)
    density: Optional[float] = Field(None, gt=0, le=30)
