from typing import List

from django.db import IntegrityError, transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from ninja import Router
from ninja.errors import HttpError

from .models import CatalogTool, Machine, Tool
from .schemas import CatalogToolIn, CatalogToolOut, MachineIn, MachineOut, ToolIn, ToolOut

router = Router(tags=["Maschinen"])
catalog_router = Router(tags=["Werkzeugbestand"])

KINDS = {k for k, _ in Machine.KIND_CHOICES}
TOOL_KINDS = {k for k, _ in Tool.KIND_CHOICES}


def _machines():
    return Machine.objects.prefetch_related('tools').annotate(program_count=Count('programs'))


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
