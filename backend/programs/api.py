from typing import List, Optional

from django.db import transaction
from django.db.models import Prefetch, Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from ninja import Router
from ninja.errors import HttpError

from machines import ftp as ftp_service
from machines.api import ftp_call, usable_ftp
from machines.models import Machine, Tool
from orders.models import Attachment, Order
from profiles.models import Profile

from . import service
from .models import Program, Revision, Transfer
from .schemas import (DuplicateIn, FetchLogIn, SendCheckOut, SendIn, TransferOut, ProgramCreateIn, ProgramOut, ProgramUpdateIn, RevisionOut,
                      RevisionSummaryOut, ToolingSourceOut)

router = Router(tags=["Programme"])

STATUSES = {k for k, _ in Program.STATUS_CHOICES}
KINDS = {k for k, _ in Program.KIND_CHOICES}
TOOL_KINDS = {k for k, _ in Tool.KIND_CHOICES}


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
    if data.part is not None:
        program.part = data.part.dict()
    program.notes = data.notes
    if data.tooling is not None:
        program.tooling = _tooling(data.tooling)


def _tooling(slots) -> list:
    out, seen = [], set()
    for slot in slots:
        if slot.kind not in TOOL_KINDS:
            slot.kind = 'other'
        if slot.number in seen:
            raise HttpError(400, f'Platz T{slot.number:02d} ist im Rüstplan doppelt belegt.')
        seen.add(slot.number)
        d = slot.dict()
        d['name'] = d['name'].strip()
        out.append(d)
    return sorted(out, key=lambda d: d['number'])


def base_tooling(machine: Optional[Machine]) -> list:
    """Grundbelegung der Maschine als Startpunkt für einen neuen Rüstplan."""
    if not machine:
        return []
    return [{'number': t.number, 'offset': t.number if machine.kind == Machine.LATHE else None,
             'catalog_id': t.catalog_id, 'name': t.name, 'kind': t.kind, 'diameter': t.diameter,
             'corner_radius': t.corner_radius, 'holder': t.holder, 'live': t.live, 'notes': t.notes}
            for t in machine.tools.all()]


def _touch_order(order_id: int, profile: Optional[Profile]) -> None:
    """Auftrag nach oben in der Liste holen, wenn an einem seiner Programme gearbeitet wurde."""
    Order.objects.filter(id=order_id).update(updated_at=timezone.now(), updated_by=profile)


def _detail_qs():
    return Program.objects.select_related('machine', 'created_by', 'updated_by', 'order', 'order__material_ref').prefetch_related(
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
    if not program.tooling and program.kind == Program.NC:
        program.tooling = base_tooling(program.machine)
    if program.kind == Program.MAZATROL:
        program.sheet = data.sheet.dict(exclude_none=True)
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


@router.get("/tooling-sources/", response=List[ToolingSourceOut])
def tooling_sources(request, q: str = '', machine_id: Optional[int] = None, exclude: Optional[int] = None,
                    limit: int = 40):
    """Programme mit Rüstplan, z. B. um den Plan eines ähnlichen Teils zu übernehmen."""
    qs = (Program.objects.select_related('machine', 'order').filter(kind=Program.NC).exclude(tooling=[])
          .only('id', 'number', 'name', 'order_id', 'order__number', 'order__title', 'order__part_number',
                'machine__id', 'machine__name', 'machine__kind', 'machine__color', 'updated_at', 'tooling')
          .order_by('-updated_at'))
    if exclude:
        qs = qs.exclude(id=exclude)
    if machine_id:
        qs = qs.filter(machine_id=machine_id)
    for term in q.split():
        qs = qs.filter(Q(number__icontains=term.lstrip('oO')) | Q(name__icontains=term)
                       | Q(order__number__icontains=term) | Q(order__title__icontains=term)
                       | Q(order__part_number__icontains=term))
    return [{'id': p.id, 'number': p.number, 'name': p.name, 'order_id': p.order_id,
             'order_number': p.order.number, 'order_title': p.order.title, 'part_number': p.order.part_number,
             'machine': p.machine, 'updated_at': p.updated_at, 'tooling': p.tooling}
            for p in qs[:max(1, min(limit, 200))]]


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
        sheet = data.sheet.dict(exclude_none=True)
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
        stock=source.stock, code=source.code, sheet=source.sheet, notes=source.notes, tooling=source.tooling,
        # anderer Auftrag (Wiederholauftrag): eigene Anhänge -> Modell wieder automatisch wählen
        part=source.part if order.id == source.order_id else {**source.part, 'attachment_id': None},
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


# --- An die Maschine senden / von ihr holen (FTP) ---

def _normalized(text: str) -> str:
    """Zum Vergleichen: Zeilenenden, Leerzeichen am Zeilenende und Leerzeilen am Ende spielen keine Rolle."""
    lines = [l.rstrip() for l in text.replace('\r\n', '\n').replace('\r', '\n').split('\n')]
    while lines and not lines[-1]:
        lines.pop()
    return '\n'.join(lines)


def _send_target(program_id: int, data: SendIn):
    program = get_object_or_404(Program.objects.select_related('machine'), id=program_id)
    if program.kind == Program.MAZATROL:
        raise HttpError(400, 'Ein Mazatrol-Einrichteblatt wird gedruckt, nicht übertragen.')
    machine_id = data.machine_id or program.machine_id
    if not machine_id:
        raise HttpError(400, 'Das Programm ist keiner Maschine zugeordnet.')
    return program, usable_ftp(machine_id)


@router.post("/{int:program_id}/send/check/", response=SendCheckOut)
def check_send(request, program_id: int, data: SendIn):
    """Vor dem Senden: Gibt es die Datei an der Maschine schon, und ist sie gleich dem aktuellen Stand?"""
    program, cfg = _send_target(program_id, data)
    found = ftp_call(ftp_service.scan, cfg, data.directory, data.filename, program.number)
    mine = _normalized(program.code)
    revisions = [(r.version, _normalized(r.code)) for r in program.revisions.only('version', 'code')]

    def compare(raw: Optional[bytes]) -> dict:
        if raw is None:
            return {}
        there = _normalized(ftp_service.decode(raw))
        if there == mine:
            return {'identical': True}
        return {'identical': False, 'version_match': next((v for v, c in revisions if c == there), None), 'code': there}

    out = {'path': found['path'], 'exists': found['exact'] is not None, 'scan_complete': found['scan_complete'], 'similar': []}
    for s in found['similar']:
        c = compare(s['data'])
        out['similar'].append({'name': s['name'], 'path': s['path'], 'size': s['size'] or (len(s['data']) if s['data'] else 0),
                               'modified': s['modified'], 'reason': s['reason'], 'identical': c.get('identical', False),
                               'version_match': c.get('version_match')})
    exact = found['exact']
    if exact is None:
        return out
    out.update(size=exact.get('size') or (len(exact['data']) if exact.get('data') else 0), modified=exact.get('modified'))
    c = compare(exact.get('data'))
    out['identical'] = c.get('identical', False)
    out['version_match'] = c.get('version_match')
    out['machine_code'] = c.get('code')
    return out


@router.post("/{int:program_id}/send/", response=TransferOut)
def send_program(request, program_id: int, data: SendIn):
    if not data.confirmed:
        raise HttpError(400, 'Senden an die Maschine muss im Bestätigungsfenster bestätigt werden.')
    program, cfg = _send_target(program_id, data)
    payload = service.export_text(program).encode('ascii', errors='replace')
    path, _ = ftp_call(ftp_service.upload, cfg, data.directory, data.filename, payload, data.overwrite)
    return Transfer.objects.create(program=program, machine=cfg.machine, machine_name=cfg.machine.name, direction=Transfer.SEND,
                                   path=path[:400], version=program.version, size=len(payload), by=_profile(data.profile_id))


@router.post("/{int:program_id}/fetch-log/", response=TransferOut)
def log_fetch(request, program_id: int, data: FetchLogIn):
    """Vermerken, dass Code von der Maschine in dieses Programm übernommen wurde (Version = die danach gespeicherte)."""
    program = get_object_or_404(Program, id=program_id)
    machine = get_object_or_404(Machine, id=data.machine_id)
    return Transfer.objects.create(program=program, machine=machine, machine_name=machine.name, direction=Transfer.FETCH,
                                   path=data.path, version=program.version, by=_profile(data.profile_id))


@router.get("/{int:program_id}/transfers/", response=List[TransferOut])
def list_transfers(request, program_id: int):
    get_object_or_404(Program, id=program_id)
    return Transfer.objects.filter(program_id=program_id).select_related('by')[:50]


@router.get("/{int:program_id}/revisions/", response=List[RevisionSummaryOut])
def list_revisions(request, program_id: int):
    get_object_or_404(Program, id=program_id)
    return Revision.objects.filter(program_id=program_id).select_related('author')


@router.get("/revisions/{int:revision_id}/", response=RevisionOut)
def get_revision(request, revision_id: int):
    return get_object_or_404(Revision.objects.select_related('author'), id=revision_id)
