from datetime import datetime
from typing import Annotated, List, Literal, Optional

from ninja import Field, Schema
from pydantic import BeforeValidator


def _blank_to_zero(v):
    # leeres Zahlenfeld im Formular kommt als "" an – wie 0 behandeln
    return 0 if v is None or (isinstance(v, str) and not v.strip()) else v


def _blank_to_none(v):
    return None if isinstance(v, str) and not v.strip() else v


# Maß ≥ 0, leer = 0 (Ø, Eckenradius, Schnittwerte)
Measure = Annotated[float, BeforeValidator(_blank_to_zero), Field(ge=0)]


class ToolIn(Schema):
    number: int = Field(..., ge=0, le=9999)
    name: str = Field(..., min_length=1, max_length=150)
    kind: str = 'turning'
    diameter: Measure = 0
    corner_radius: Measure = 0
    holder: str = ''
    cutting_speed: Measure = 0
    feed: Measure = 0
    notes: str = ''
    live: bool = False
    catalog_id: Optional[int] = None


class ToolOut(ToolIn):
    id: int
    machine_id: int


class CatalogToolIn(Schema):
    name: str = Field(..., min_length=1, max_length=150)
    kind: str = 'turning'
    diameter: Measure = 0
    corner_radius: Measure = 0
    holder: str = Field('', max_length=150)
    cutting_speed: Measure = 0
    feed: Measure = 0
    live: bool = False
    notes: str = Field('', max_length=255)


class CatalogToolOut(CatalogToolIn):
    id: int
    usage_count: int = 0


AXIS_ROLES = ('x', 'y', 'z', 'c_main', 'c_sub', 'sub_travel', 'b', 'rotary', 'linear')
CODE_EFFECTS = (
    'builtin', 'info', 'ignore', 'spindle_cw', 'spindle_ccw', 'spindle_stop', 'coolant_on', 'coolant_off',
    'tool_change', 'program_end', 'stop', 'subprogram', 'subprogram_end', 'c_axis_on', 'c_axis_off',
    'live_tool_cw', 'live_tool_ccw', 'live_tool_stop', 'select_main', 'select_sub', 'clamp', 'unclamp',
    'part_transfer', 'sync', 'polar_on', 'polar_off', 'cylinder_on', 'cylinder_off', 'tilt_on', 'tilt_off',
    'tcp_on', 'tcp_off',
)


class AxisDef(Schema):
    letter: str = Field(..., pattern=r'^[A-Za-z]$')
    name: str = Field('', max_length=100)
    role: Literal[AXIS_ROLES] = 'linear'  # type: ignore[valid-type]
    min: Optional[float] = None
    max: Optional[float] = None


class CodeDef(Schema):
    code: str = Field(..., pattern=r'^\s*[GMgm]\s*\d{1,4}(\.\d{1,2})?\s*$')
    text: str = Field('', max_length=300)
    effect: Literal[CODE_EFFECTS] = 'info'  # type: ignore[valid-type]
    spindle: Optional[Literal['main', 'sub']] = None  # Code wählt Haupt-/Gegenspindel (Simulation)


class Features(Schema):
    y_axis: bool = False
    c_axis: bool = False
    live_tools: bool = False
    sub_spindle: bool = False
    c_axis_sub: bool = False
    b_axis: bool = False
    sub_z_mirror: bool = True
    channels: int = Field(1, ge=1, le=4)
    tool_change_on_t: bool = False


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
    max_live_rpm: int = Field(0, ge=0)
    file_extension: str = Field('.nc', max_length=10)
    crlf: bool = True
    template: str = ''
    notes: str = ''
    color: str = '#0ea5e9'
    axes: List[AxisDef] = Field(default_factory=list, max_length=20)
    codes: List[CodeDef] = Field(default_factory=list, max_length=500)
    features: Features = Field(default_factory=Features)


class MachineOut(MachineIn):
    id: int
    tools: list[ToolOut]
    program_count: int = 0
    # FTP eingerichtet und eingeschaltet (die Zugangsdaten selbst gibt es nur über /ftp/)
    ftp_enabled: bool = False

    @staticmethod
    def resolve_ftp_enabled(obj):
        try:
            ftp = obj.ftp
        except Exception:  # noch kein FTP-Zugang angelegt
            return False
        return bool(ftp.enabled and ftp.host)
    updated_at: datetime


class FtpIn(Schema):
    enabled: bool = False
    host: str = Field('', max_length=200)
    port: int = Field(21, ge=1, le=65535)
    username: str = Field('', max_length=100)
    # None = gespeichertes Kennwort behalten
    password: Optional[str] = Field(None, max_length=200)
    directory: str = Field('', max_length=300)
    passive: bool = True
    timeout: int = Field(10, ge=1, le=30)


class FtpOut(Schema):
    enabled: bool
    host: str
    port: int
    username: str
    has_password: bool
    directory: str
    passive: bool
    timeout: int


class FtpEntry(Schema):
    name: str
    is_dir: bool
    size: int = 0
    modified: Optional[str] = None


class FtpListing(Schema):
    path: str
    entries: List[FtpEntry]


class FtpTestOut(Schema):
    ok: bool
    message: str
    path: str = ''
    entries: int = 0


class FtpFileOut(Schema):
    path: str
    name: str
    size: int
    code: str
