from datetime import datetime

from ninja import Field, Schema


class ToolIn(Schema):
    number: int = Field(..., ge=0, le=9999)
    name: str = Field(..., min_length=1, max_length=150)
    kind: str = 'turning'
    diameter: float = Field(0, ge=0)
    corner_radius: float = Field(0, ge=0)
    holder: str = ''
    cutting_speed: float = Field(0, ge=0)
    feed: float = Field(0, ge=0)
    notes: str = ''


class ToolOut(ToolIn):
    id: int
    machine_id: int


class MachineIn(Schema):
    name: str = Field(..., min_length=1, max_length=100)
    kind: str = 'lathe'
    control: str = ''
    location: str = ''
    diameter_mode: bool = True
    lathe_system: str = Field('A', pattern='^[AB]$')
    decimal_point_check: bool = True
    rapid_rate: int = Field(10000, ge=1)
    max_rpm: int = Field(4000, ge=1)
    file_extension: str = Field('.nc', max_length=10)
    crlf: bool = True
    template: str = ''
    notes: str = ''
    color: str = '#0ea5e9'


class MachineOut(MachineIn):
    id: int
    tools: list[ToolOut]
    program_count: int = 0
    updated_at: datetime
