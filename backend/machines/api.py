from typing import List

from django.db import IntegrityError, transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from ninja import Router
from ninja.errors import HttpError

from . import ftp as ftp_service
from .models import CatalogTool, Machine, MachineFtp, Tool
from .schemas import (CatalogToolIn, CatalogToolOut, FtpFileOut, FtpIn, FtpListing, FtpOut, FtpTestOut, MachineIn,
                      MachineOut, ToolIn, ToolOut)

router = Router(tags=["Maschinen"])
catalog_router = Router(tags=["Werkzeugbestand"])

KINDS = {k for k, _ in Machine.KIND_CHOICES}
TOOL_KINDS = {k for k, _ in Tool.KIND_CHOICES}


def _machines():
    return Machine.objects.prefetch_related('tools').select_related('ftp').annotate(program_count=Count('programs'))


def _check_machine(data: MachineIn):
    if data.kind not in KINDS:
        raise HttpError(400, f'Unbekannte Maschinenart: {data.kind}')
    if data.file_extension and not data.file_extension.startswith('.'):
        data.file_extension = '.' + data.file_extension
    letters = [a.letter.upper() for a in data.axes]
    dup = {l for l in letters if letters.count(l) > 1}
    if dup:
        raise HttpError(400, f'Achse {sorted(dup)[0]} ist doppelt angelegt.')
    for a in data.axes:
        a.letter = a.letter.upper()
        if a.min is not None and a.max is not None and a.min > a.max:
            raise HttpError(400, f'Achse {a.letter}: Minimum ist größer als Maximum.')
    seen = set()
    for c in data.codes:
        c.code = _code_key(c.code)
        if c.code in seen:
            raise HttpError(400, f'{c.code} ist doppelt in der Code-Tabelle.')
        seen.add(c.code)


def _code_key(code: str) -> str:
    # „m03“ -> „M3“, „G12.10“ -> „G12.1“ (gleich wie im Frontend)
    s = code.replace(' ', '').upper()
    num = float(s[1:])
    num = round(num, 1)
    return f"{s[0]}{int(num) if num == int(num) else num}"


@router.get("/", response=List[MachineOut])
def list_machines(request):
    return _machines()


@router.get("/{int:machine_id}/", response=MachineOut)
def get_machine(request, machine_id: int):
    return get_object_or_404(_machines(), id=machine_id)


@router.get("/{int:machine_id}/default-template/")
def default_template(request, machine_id: int):
    return {"template": get_object_or_404(Machine, id=machine_id).default_template()}


@router.post("/", response=MachineOut)
def create_machine(request, data: MachineIn):
    _check_machine(data)
    machine = Machine(**data.dict())
    if not machine.template.strip():
        machine.template = machine.default_template()
    machine.save()
    return _machines().get(id=machine.id)


@router.put("/{int:machine_id}/", response=MachineOut)
def update_machine(request, machine_id: int, data: MachineIn):
    _check_machine(data)
    machine = get_object_or_404(Machine, id=machine_id)
    for attr, value in data.dict().items():
        setattr(machine, attr, value)
    machine.save()
    return _machines().get(id=machine.id)


@router.delete("/{int:machine_id}/")
def delete_machine(request, machine_id: int):
    # Programme bleiben erhalten, sie verlieren nur die Maschinenzuordnung
    get_object_or_404(Machine, id=machine_id).delete()
    return {"success": True}


# --- FTP zur Steuerung ---

def ftp_config(machine_id: int) -> MachineFtp:
    machine = get_object_or_404(Machine, id=machine_id)
    return MachineFtp.objects.filter(machine=machine).first() or MachineFtp(machine=machine)


def _ftp_out(cfg: MachineFtp) -> dict:
    return {'enabled': cfg.enabled, 'host': cfg.host, 'port': cfg.port, 'username': cfg.username,
            'has_password': bool(cfg.password), 'directory': cfg.directory, 'passive': cfg.passive, 'timeout': cfg.timeout}


def _apply_ftp(cfg: MachineFtp, data: FtpIn) -> MachineFtp:
    for attr in ('enabled', 'port', 'passive', 'timeout'):
        setattr(cfg, attr, getattr(data, attr))
    cfg.host = data.host.strip()
    cfg.username = data.username.strip()
    cfg.directory = data.directory.strip()
    if data.password is not None:
        cfg.password = data.password
    return cfg


def usable_ftp(machine_id: int) -> MachineFtp:
    cfg = ftp_config(machine_id)
    if not cfg.pk or not cfg.enabled or not cfg.host:
        raise HttpError(400, 'Für diese Maschine ist kein FTP-Zugang eingerichtet (Maschinen → FTP).')
    return cfg


def ftp_call(fn, *args):
    try:
        return fn(*args)
    except ftp_service.FtpError as e:
        raise HttpError(502, str(e))


@router.get("/{int:machine_id}/ftp/", response=FtpOut)
def get_ftp(request, machine_id: int):
    return _ftp_out(ftp_config(machine_id))


@router.put("/{int:machine_id}/ftp/", response=FtpOut)
def update_ftp(request, machine_id: int, data: FtpIn):
    cfg = _apply_ftp(ftp_config(machine_id), data)
    if cfg.enabled and not cfg.host:
        raise HttpError(400, 'Für FTP bitte die Adresse der Steuerung eintragen.')
    cfg.save()
    return _ftp_out(cfg)


@router.post("/{int:machine_id}/ftp/test/", response=FtpTestOut)
def test_ftp(request, machine_id: int, data: FtpIn):
    """Verbindung mit den Angaben aus dem Formular prüfen (noch nicht gespeichert; Kennwort leer = gespeichertes)."""
    cfg = _apply_ftp(ftp_config(machine_id), data)
    try:
        listing = ftp_service.list_dir(cfg)
    except ftp_service.FtpError as e:
        return {'ok': False, 'message': str(e)}
    n = len(listing['entries'])
    return {'ok': True, 'path': listing['path'], 'entries': n,
            'message': f'Verbunden. Ordner {listing["path"]}: {n} {"Eintrag" if n == 1 else "Einträge"}.'}


@router.get("/{int:machine_id}/ftp/list/", response=FtpListing)
def list_ftp(request, machine_id: int, path: str = ''):
    """Ordner an der Steuerung anzeigen (gespeicherter Zugang)."""
    return ftp_call(ftp_service.list_dir, usable_ftp(machine_id), path)


@router.post("/{int:machine_id}/ftp/browse/", response=FtpListing)
def browse_ftp(request, machine_id: int, data: FtpIn, path: str = ''):
    """Wie list, aber mit den Angaben aus dem Formular – für die Ordnerwahl beim Einrichten."""
    return ftp_call(ftp_service.list_dir, _apply_ftp(ftp_config(machine_id), data), path)


@router.get("/{int:machine_id}/ftp/file/", response=FtpFileOut)
def fetch_ftp_file(request, machine_id: int, path: str):
    cfg = usable_ftp(machine_id)
    full, data = ftp_call(ftp_service.download, cfg, path)
    return {'path': full, 'name': full.rsplit('/', 1)[-1], 'size': len(data), 'code': ftp_service.decode(data)}


# --- Werkzeuge ---

def _save_tool(tool: Tool, data: ToolIn) -> Tool:
    if data.kind not in TOOL_KINDS:
        raise HttpError(400, f'Unbekannte Werkzeugart: {data.kind}')
    if data.catalog_id is not None and not CatalogTool.objects.filter(id=data.catalog_id).exists():
        data.catalog_id = None
    for attr, value in data.dict().items():
        setattr(tool, attr, value)
    try:
        with transaction.atomic():
            tool.save()
    except IntegrityError:
        raise HttpError(400, f'Platz T{data.number:02d} ist an dieser Maschine schon belegt.')
    return tool


@router.post("/{int:machine_id}/tools/", response=ToolOut)
def create_tool(request, machine_id: int, data: ToolIn):
    machine = get_object_or_404(Machine, id=machine_id)
    return _save_tool(Tool(machine=machine), data)


@router.put("/tools/{int:tool_id}/", response=ToolOut)
def update_tool(request, tool_id: int, data: ToolIn):
    return _save_tool(get_object_or_404(Tool, id=tool_id), data)


@router.delete("/tools/{int:tool_id}/")
def delete_tool(request, tool_id: int):
    get_object_or_404(Tool, id=tool_id).delete()
    return {"success": True}


# --- Werkzeugbestand (maschinenunabhängig) ---

def _catalog_out(tool: CatalogTool) -> CatalogTool:
    tool.usage_count = Tool.objects.filter(catalog=tool).count()
    return tool


@catalog_router.get("/", response=List[CatalogToolOut])
def list_catalog(request):
    usage = {}
    for cid in Tool.objects.exclude(catalog=None).values_list('catalog_id', flat=True):
        usage[cid] = usage.get(cid, 0) + 1
    tools = list(CatalogTool.objects.all())
    for t in tools:
        t.usage_count = usage.get(t.id, 0)
    return tools


def _save_catalog(tool: CatalogTool, data: CatalogToolIn) -> CatalogTool:
    if data.kind not in TOOL_KINDS:
        raise HttpError(400, f'Unbekannte Werkzeugart: {data.kind}')
    for attr, value in data.dict().items():
        setattr(tool, attr, value.strip() if isinstance(value, str) else value)
    tool.save()
    return _catalog_out(tool)


@catalog_router.post("/", response=CatalogToolOut)
def create_catalog_tool(request, data: CatalogToolIn):
    return _save_catalog(CatalogTool(), data)


@catalog_router.put("/{int:tool_id}/", response=CatalogToolOut)
def update_catalog_tool(request, tool_id: int, data: CatalogToolIn):
    return _save_catalog(get_object_or_404(CatalogTool, id=tool_id), data)


@catalog_router.delete("/{int:tool_id}/")
def delete_catalog_tool(request, tool_id: int):
    # Rüstpläne behalten ihre Kopie der Werkzeugdaten, Grundbelegungen verlieren nur die Verknüpfung
    get_object_or_404(CatalogTool, id=tool_id).delete()
    return {"success": True}
