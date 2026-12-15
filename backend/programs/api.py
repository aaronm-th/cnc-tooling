from typing import List, Optional

from django.db import transaction
from django.db.models import Prefetch
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from ninja import Router
from ninja.errors import HttpError

from machines.models import Machine
from orders.models import Attachment, Order
from profiles.models import Profile

from . import service
from .models import Program, Revision
from .schemas import (DuplicateIn, ProgramCreateIn, ProgramOut, ProgramUpdateIn, RevisionOut,
                      RevisionSummaryOut)

router = Router(tags=["Programme"])

STATUSES = {k for k, _ in Program.STATUS_CHOICES}
KINDS = {k for k, _ in Program.KIND_CHOICES}


def _profile(profile_id: Optional[int]) -> Optional[Profile]:
    return Profile.objects.filter(id=profile_id).first() if profile_id else None


def _machine(machine_id: Optional[int]) -> Optional[Machine]:
    if machine_id is None:
        return None
    return get_object_or_404(Machine, id=machine_id)


def _apply_meta(program: Program, data) -> None:
    if data.status not in STATUSES:
        raise HttpError(400, f'Unbekannter Status: {data.status}')
    if data.stock.shape not in ('cylinder', 'box'):
        raise HttpError(400, f'Unbekannte Rohteilform: {data.stock.shape}')
    program.number = data.number.strip().upper().lstrip('O')
    program.name = data.name.strip()
    program.machine = _machine(data.machine_id)
    program.status = data.status
    if data.position is not None:
        program.position = data.position
    program.stock = data.stock.dict()
    program.notes = data.notes


def _touch_order(order_id: int, profile: Optional[Profile]) -> None:
    """Auftrag nach oben in der Liste holen, wenn an einem seiner Programme gearbeitet wurde."""
    Order.objects.filter(id=order_id).update(updated_at=timezone.now(), updated_by=profile)


def _detail_qs():
    return Program.objects.select_related('machine', 'created_by', 'updated_by', 'order').prefetch_related(
        Prefetch('order__attachments', queryset=Attachment.objects.select_related('uploaded_by')))


def next_position(order: Order) -> int:
    last = order.programs.order_by('-position').values_list('position', flat=True).first()
    return (last or 0) + 10


@router.get("/next-number/")
def next_number(request, machine_id: Optional[int] = None):
    return {"number": service.next_number(_machine(machine_id))}


@router.post("/", response=ProgramOut)
@transaction.atomic
def create_program(request, data: ProgramCreateIn):
    if data.kind not in KINDS:
        raise HttpError(400, f'Unbekannte Programmart: {data.kind}')
    order = get_object_or_404(Order, id=data.order_id)
    profile = _profile(data.profile_id)
    program = Program(order=order, kind=data.kind, created_by=profile, updated_by=profile)
    _apply_meta(program, data)
    if data.position is None:
        program.position = next_position(order)
    if not program.number:
        program.number = service.next_number(program.machine)
    if program.kind == Program.MAZATROL:
        program.sheet = data.sheet.dict()
    else:
        code = data.code
        if not code.strip() and data.use_template and program.machine:
            template = program.machine.template or program.machine.default_template()
            code = service.render_template(template, program, profile)
        program.code = code
    program.save()
    Revision.objects.create(program=program, version=program.version, code=program.code,
                            sheet=program.sheet if program.kind == Program.MAZATROL else None,
                            comment='Angelegt', author=profile)
    _touch_order(order.id, profile)
    return _detail_qs().get(id=program.id)


@router.get("/{int:program_id}/", response=ProgramOut)
def get_program(request, program_id: int):
    return get_object_or_404(_detail_qs(), id=program_id)


@router.put("/{int:program_id}/", response=ProgramOut)
@transaction.atomic
def update_program(request, program_id: int, data: ProgramUpdateIn):
    program = get_object_or_404(Program.objects.select_for_update(), id=program_id)
    if program.version != data.base_version:
        who = program.updated_by.name if program.updated_by else 'jemand anderes'
        raise HttpError(409, f'Das Programm wurde inzwischen von {who} geändert (Version {program.version}). '
                             'Bitte neu laden oder als Kopie speichern.')
    profile = _profile(data.profile_id)
    mazatrol = program.kind == Program.MAZATROL
    if mazatrol:
        sheet = data.sheet.dict()
        content_changed = program.sheet != sheet
        program.sheet = sheet
    else:
        content_changed = program.code != data.code
        program.code = data.code
    _apply_meta(program, data)
    program.version += 1
    program.updated_by = profile
    program.save()
    if content_changed or data.comment:
        Revision.objects.create(program=program, version=program.version, code=program.code,
                                sheet=program.sheet if mazatrol else None,
                                comment=data.comment.strip()[:255], author=profile)
    _touch_order(program.order_id, profile)
    return _detail_qs().get(id=program.id)


def copy_program(source: Program, order: Order, profile: Optional[Profile], *, name: str, number: str,
                 status: str, comment: str) -> Program:
    copy = Program.objects.create(
        order=order, position=source.position if order.id != source.order_id else next_position(order),
        kind=source.kind, number=number, name=name[:150], machine=source.machine, status=status,
        stock=source.stock, code=source.code, sheet=source.sheet, notes=source.notes,
        created_by=profile, updated_by=profile,
    )
    Revision.objects.create(program=copy, version=1, code=copy.code,
                            sheet=copy.sheet if copy.kind == Program.MAZATROL else None,
                            author=profile, comment=comment[:255])
    return copy


@router.post("/{int:program_id}/duplicate/", response=ProgramOut)
@transaction.atomic
def duplicate_program(request, program_id: int, data: DuplicateIn):
    source = get_object_or_404(Program.objects.select_related('machine', 'order'), id=program_id)
    profile = _profile(data.profile_id)
    copy = copy_program(source, source.order, profile, name=f'{source.name} (Kopie)',
                        number=service.next_number(source.machine), status=Program.DRAFT,
                        comment=f'Kopie von {source}')
    _touch_order(source.order_id, profile)
    return _detail_qs().get(id=copy.id)


@router.delete("/{int:program_id}/")
def delete_program(request, program_id: int):
    get_object_or_404(Program, id=program_id).delete()
    return {"success": True}


@router.get("/{int:program_id}/download/")
def download_program(request, program_id: int):
    program = get_object_or_404(Program.objects.select_related('machine'), id=program_id)
    if program.kind == Program.MAZATROL:
        raise HttpError(400, 'Ein Mazatrol-Einrichteblatt wird gedruckt, nicht als Datei übertragen.')
    response = HttpResponse(service.export_text(program).encode('ascii', errors='replace'),
                            content_type='application/octet-stream')
    response['Content-Disposition'] = f'attachment; filename="{program.filename()}"'
    return response


@router.get("/{int:program_id}/revisions/", response=List[RevisionSummaryOut])
def list_revisions(request, program_id: int):
    get_object_or_404(Program, id=program_id)
    return Revision.objects.filter(program_id=program_id).select_related('author')


@router.get("/revisions/{int:revision_id}/", response=RevisionOut)
def get_revision(request, revision_id: int):
    return get_object_or_404(Revision.objects.select_related('author'), id=revision_id)
