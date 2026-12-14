from typing import List, Optional

from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from ninja import Router
from ninja.errors import HttpError

from machines.models import Machine
from profiles.models import Profile

from . import service
from .models import Program, Revision
from .schemas import (DuplicateIn, ProgramCreateIn, ProgramOut, ProgramSummaryOut, ProgramUpdateIn,
                      RevisionOut, RevisionSummaryOut)

router = Router(tags=["Programme"])

STATUSES = {k for k, _ in Program.STATUS_CHOICES}
SUMMARY_FIELDS = ('id', 'number', 'name', 'part_number', 'customer', 'material', 'machine', 'status',
                  'version', 'updated_by', 'updated_at', 'created_at', 'code')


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
    program.part_number = data.part_number.strip()
    program.customer = data.customer.strip()
    program.material = data.material.strip()
    program.machine = _machine(data.machine_id)
    program.status = data.status
    program.stock = data.stock.dict()
    program.notes = data.notes


def _detail_qs():
    return Program.objects.select_related('machine', 'created_by', 'updated_by')


@router.get("/", response=List[ProgramSummaryOut])
def list_programs(request, q: str = '', machine_id: Optional[int] = None, status: str = ''):
    qs = Program.objects.select_related('machine', 'updated_by').only(*SUMMARY_FIELDS)
    if q:
        term = q.strip().lstrip('oO') if q.strip()[:1] in 'oO' and q.strip()[1:].isdigit() else q.strip()
        qs = qs.filter(Q(number__icontains=term) | Q(name__icontains=term) | Q(part_number__icontains=term)
                       | Q(customer__icontains=term) | Q(material__icontains=term))
    if machine_id:
        qs = qs.filter(machine_id=machine_id)
    if status:
        qs = qs.filter(status=status)
    elif not q:
        qs = qs.exclude(status=Program.ARCHIVED)
    return qs


@router.get("/next-number/")
def next_number(request, machine_id: Optional[int] = None):
    return {"number": service.next_number(_machine(machine_id))}


@router.post("/", response=ProgramOut)
@transaction.atomic
def create_program(request, data: ProgramCreateIn):
    profile = _profile(data.profile_id)
    program = Program(created_by=profile, updated_by=profile)
    _apply_meta(program, data)
    if not program.number:
        program.number = service.next_number(program.machine)
    code = data.code
    if not code.strip() and data.use_template and program.machine:
        template = program.machine.template or program.machine.default_template()
        code = service.render_template(template, program, profile)
    program.code = code
    program.save()
    Revision.objects.create(program=program, version=program.version, code=program.code,
                            comment='Angelegt', author=profile)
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
    code_changed = program.code != data.code
    _apply_meta(program, data)
    program.code = data.code
    program.version += 1
    program.updated_by = profile
    program.save()
    if code_changed or data.comment:
        Revision.objects.create(program=program, version=program.version, code=program.code,
                                comment=data.comment.strip()[:255], author=profile)
    return _detail_qs().get(id=program.id)


@router.post("/{int:program_id}/duplicate/", response=ProgramOut)
@transaction.atomic
def duplicate_program(request, program_id: int, data: DuplicateIn):
    source = get_object_or_404(Program, id=program_id)
    profile = _profile(data.profile_id)
    copy = Program.objects.create(
        number=service.next_number(source.machine), name=f'{source.name} (Kopie)'[:150],
        part_number=source.part_number, customer=source.customer, material=source.material,
        machine=source.machine, status=Program.DRAFT, stock=source.stock, code=source.code, notes=source.notes,
        created_by=profile, updated_by=profile,
    )
    Revision.objects.create(program=copy, version=1, code=copy.code, author=profile,
                            comment=f'Kopie von {source}'[:255])
    return _detail_qs().get(id=copy.id)


@router.delete("/{int:program_id}/")
def delete_program(request, program_id: int):
    get_object_or_404(Program, id=program_id).delete()
    return {"success": True}


@router.get("/{int:program_id}/download/")
def download_program(request, program_id: int):
    program = get_object_or_404(Program.objects.select_related('machine'), id=program_id)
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
