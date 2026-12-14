from typing import List

from django.db import IntegrityError, transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from ninja import Router
from ninja.errors import HttpError

from .models import Machine, Tool
from .schemas import MachineIn, MachineOut, ToolIn, ToolOut

router = Router(tags=["Maschinen"])

KINDS = {k for k, _ in Machine.KIND_CHOICES}
TOOL_KINDS = {k for k, _ in Tool.KIND_CHOICES}


def _machines():
    return Machine.objects.prefetch_related('tools').annotate(program_count=Count('programs'))


def _check_machine(data: MachineIn):
    if data.kind not in KINDS:
        raise HttpError(400, f'Unbekannte Maschinenart: {data.kind}')
    if data.file_extension and not data.file_extension.startswith('.'):
        data.file_extension = '.' + data.file_extension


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
