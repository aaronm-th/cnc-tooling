from typing import List, Optional
from urllib.parse import quote

from django.conf import settings
from django.db import transaction
from django.db.models import Count, Prefetch, Q
from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils.http import content_disposition_header
from ninja import File, Form, Router
from ninja.errors import HttpError
from ninja.files import UploadedFile

from profiles.models import Profile
from programs.api import copy_program
from programs.models import Program
from programs.schemas import AttachmentOut

from . import measure, service
from .materials import GROUPS, STANDARD, find_material
from .models import Attachment, Material, MeasureDocument, MeasureProgram, MeasureRevision, Order
from .schemas import (AttachmentPatch, MaterialIn, MaterialOut, MeasureDocumentPatch, MeasureProgramOut, MeasureProgramPatch, OrderIn,
                      OrderOut, OrderSummaryOut, ReorderIn, RepeatIn)

router = Router(tags=["Aufträge"])
materials_router = Router(tags=["Werkstoffe"])

STATUSES = {k for k, _ in Order.STATUS_CHOICES}
ATTACHMENT_KINDS = {k for k, _ in Attachment.KIND_CHOICES}


def _profile(profile_id: Optional[int]) -> Optional[Profile]:
    return Profile.objects.filter(id=profile_id).first() if profile_id else None


def _apply(order: Order, data: OrderIn) -> None:
    if data.status not in STATUSES:
        raise HttpError(400, f'Unbekannter Status: {data.status}')
    order.number = data.number.strip()
    order.title = data.title.strip()
    order.customer = data.customer.strip()
    order.customer_order = data.customer_order.strip()
    order.part_number = data.part_number.strip()
    order.drawing_index = data.drawing_index.strip()
    order.material = data.material.strip()
    # Gewählter Eintrag aus der Werkstoffliste – sonst über den Text zuordnen („C45“, „1.4301“, „V2A“ …)
    ref = Material.objects.filter(id=data.material_id).first() if data.material_id else None
    if ref is None:
        ref = find_material(order.material, Material.objects.all())
    elif not order.material:
        order.material = ref.label
    order.material_ref = ref
    order.quantity = data.quantity
    order.weight_from_model = data.weight_from_model
    order.weight = data.weight
    order.due_date = data.due_date
    order.status = data.status
    order.notes = data.notes


def _detail_qs():
    return Order.objects.select_related('created_by', 'updated_by', 'material_ref').prefetch_related(
        Prefetch('programs', queryset=Program.objects.select_related('machine', 'updated_by').defer('sheet')),
        Prefetch('attachments', queryset=Attachment.objects.select_related('uploaded_by')),
        Prefetch('measure_programs', queryset=_measure_qs()),
    )


def _measure_qs():
    return MeasureProgram.objects.prefetch_related(
        Prefetch('revisions', queryset=MeasureRevision.objects.select_related('uploaded_by')),
        Prefetch('documents', queryset=MeasureDocument.objects.select_related('uploaded_by')))


@router.get("/", response=List[OrderSummaryOut])
def list_orders(request, q: str = '', status: str = '', machine_id: Optional[int] = None, limit: int = 300):
    programs = Program.objects.select_related('machine').only(
        'id', 'order_id', 'kind', 'number', 'name', 'status', 'position',
        'machine__id', 'machine__name', 'machine__kind', 'machine__color')
    qs = (Order.objects.select_related('updated_by', 'material_ref')
          .prefetch_related(Prefetch('programs', queryset=programs),
                            Prefetch('attachments', queryset=Attachment.objects.filter(volume__gt=0).only(
                                'id', 'order_id', 'name', 'volume'), to_attr='measured_models'))
          .annotate(attachment_count=Count('attachments', distinct=True),
                    drawing_count=Count('attachments', filter=Q(attachments__kind=Attachment.DRAWING), distinct=True)))
    term = q.strip()
    if term:
        prog_term = term[1:] if term[:1] in 'oO' and term[1:].isdigit() else term
        ids = Order.objects.filter(
            Q(number__icontains=term) | Q(title__icontains=term) | Q(customer__icontains=term)
            | Q(customer_order__icontains=term) | Q(part_number__icontains=term) | Q(material__icontains=term)
            | Q(programs__number__icontains=prog_term) | Q(programs__name__icontains=term)
        ).values('id')
        qs = qs.filter(id__in=ids)
    if machine_id:
        qs = qs.filter(id__in=Program.objects.filter(machine_id=machine_id).values('order_id'))
    if status:
        qs = qs.filter(status=status)
    elif not term:
        qs = qs.exclude(status=Order.ARCHIVED)
    return qs[:max(1, min(limit, 1000))]


@router.get("/next-number/")
def next_number(request):
    return {"number": service.next_order_number()}


@router.post("/", response=OrderOut)
@transaction.atomic
def create_order(request, data: OrderIn):
    profile = _profile(data.profile_id)
    order = Order(created_by=profile, updated_by=profile)
    _apply(order, data)
    if not order.number:
        order.number = service.next_order_number()
    order.save()
    return _detail_qs().get(id=order.id)


@router.get("/{int:order_id}/", response=OrderOut)
def get_order(request, order_id: int):
    return get_object_or_404(_detail_qs(), id=order_id)


@router.put("/{int:order_id}/", response=OrderOut)
@transaction.atomic
def update_order(request, order_id: int, data: OrderIn):
    order = get_object_or_404(Order, id=order_id)
    _apply(order, data)
    if not order.number:
        order.number = service.next_order_number()
    order.updated_by = _profile(data.profile_id)
    order.save()
    return _detail_qs().get(id=order.id)


@router.delete("/{int:order_id}/")
@transaction.atomic
def delete_order(request, order_id: int):
    order = get_object_or_404(Order, id=order_id)
    # Einzeln löschen, damit die Dateien der Anhänge mit entfernt werden (Signal)
    for attachment in order.attachments.all():
        attachment.delete()
    order.delete()
    return {"success": True}


@router.post("/{int:order_id}/reorder/", response=OrderOut)
@transaction.atomic
def reorder_programs(request, order_id: int, data: ReorderIn):
    """Reihenfolge der Arbeitsgänge festlegen (OP10, OP20 …)."""
    order = get_object_or_404(Order, id=order_id)
    ids = list(order.programs.values_list('id', flat=True))
    if sorted(ids) != sorted(data.program_ids):
        raise HttpError(400, 'Die Programmliste ist nicht mehr aktuell – bitte neu laden.')
    for i, program_id in enumerate(data.program_ids):
        Program.objects.filter(id=program_id).update(position=(i + 1) * 10)
    return _detail_qs().get(id=order.id)


@router.post("/{int:order_id}/repeat/", response=OrderOut)
@transaction.atomic
def repeat_order(request, order_id: int, data: RepeatIn):
    """Wiederholauftrag: gleiche Teiledaten, Programme als Kopie (gleiche Nummern), Anhänge werden mitgenutzt."""
    source = get_object_or_404(Order, id=order_id)
    profile = _profile(data.profile_id)
    order = Order.objects.create(
        number=service.next_order_number(), title=source.title, customer=source.customer,
        part_number=source.part_number, drawing_index=source.drawing_index, material=source.material,
        material_ref=source.material_ref,
        weight_from_model=source.weight_from_model, weight=source.weight, notes=source.notes, status=Order.OPEN, created_by=profile, updated_by=profile,
    )
    for program in source.programs.select_related('machine'):
        copy_program(program, order, profile, name=program.name, number=program.number,
                     status=program.status if program.status != Program.ARCHIVED else Program.DRAFT,
                     comment=f'Übernommen aus Auftrag {source.number}')
    for a in source.attachments.all():
        # gleiche Datei, kein zweites Mal speichern – gelöscht wird sie erst, wenn kein Anhang sie mehr nutzt
        Attachment.objects.create(order=order, file=a.file.name, name=a.name, kind=a.kind,
                                  description=a.description, size=a.size, content_type=a.content_type,
                                  uploaded_by=a.uploaded_by, volume=a.volume)
    for mp in source.measure_programs.prefetch_related('revisions', 'documents'):
        copy = MeasureProgram.objects.create(order=order, name=mp.name, description=mp.description, created_by=mp.created_by)
        revisions = {}
        for r in mp.revisions.all():
            revisions[r.id] = MeasureRevision.objects.create(
                program=copy, version=r.version, file=r.file.name, filename=r.filename, size=r.size,
                comment=r.comment, info=r.info, uploaded_by=r.uploaded_by)
        for d in mp.documents.all():
            MeasureDocument.objects.create(program=copy, revision=revisions.get(d.revision_id), file=d.file.name,
                                           filename=d.filename, size=d.size, content_type=d.content_type,
                                           comment=d.comment, uploaded_by=d.uploaded_by)
    return _detail_qs().get(id=order.id)


# --- Anhänge -----------------------------------------------------------------

@router.post("/{int:order_id}/attachments/", response=List[AttachmentOut])
@transaction.atomic
def upload_attachments(request, order_id: int, files: File[List[UploadedFile]],
                       profile_id: Form[Optional[int]] = None, kind: Form[str] = ''):
    order = get_object_or_404(Order, id=order_id)
    if kind and kind not in ATTACHMENT_KINDS:
        raise HttpError(400, f'Unbekannte Art: {kind}')
    profile = _profile(profile_id)
    created = []
    for f in files:
        if f.size > settings.MAX_ATTACHMENT_SIZE:
            raise HttpError(400, f'„{f.name}“ ist zu groß (max. {settings.MAX_ATTACHMENT_SIZE // (1024 * 1024)} MB).')
        original = (f.name or 'datei').replace('\\', '/').split('/')[-1][:200]
        attachment = Attachment(order=order, name=original, kind=kind or service.guess_kind(original),
                                size=f.size, content_type=service.content_type_for(original, f.content_type),
                                uploaded_by=profile)
        attachment.file.save(service.safe_filename(original), f, save=False)
        attachment.save()
        created.append(attachment)
    Order.objects.filter(id=order.id).update(updated_by=profile)
    order.save(update_fields=['updated_at'])
    return created


@router.patch("/attachments/{int:attachment_id}/", response=AttachmentOut)
def update_attachment(request, attachment_id: int, data: AttachmentPatch):
    attachment = get_object_or_404(Attachment.objects.select_related('uploaded_by'), id=attachment_id)
    if data.kind is not None:
        if data.kind not in ATTACHMENT_KINDS:
            raise HttpError(400, f'Unbekannte Art: {data.kind}')
        attachment.kind = data.kind
    if data.description is not None:
        attachment.description = data.description.strip()
    if data.name is not None:
        attachment.name = data.name.strip()
    if data.volume is not None:
        attachment.volume = data.volume
    attachment.save()
    return attachment


@router.get("/attachments/{int:attachment_id}/", response=AttachmentOut)
def get_attachment(request, attachment_id: int):
    return get_object_or_404(Attachment.objects.select_related('uploaded_by'), id=attachment_id)


@router.delete("/attachments/{int:attachment_id}/")
def delete_attachment(request, attachment_id: int):
    get_object_or_404(Attachment, id=attachment_id).delete()
    return {"success": True}


@router.get("/attachments/{int:attachment_id}/file/")
def attachment_file(request, attachment_id: int, download: bool = False):
    attachment = get_object_or_404(Attachment, id=attachment_id)
    disposition = content_disposition_header(download, attachment.name)
    if settings.SERVE_MEDIA_VIA_NGINX:
        # nginx liefert die Datei direkt vom Volume aus – blockiert keinen Gunicorn-Worker
        response = HttpResponse(content_type=attachment.content_type or 'application/octet-stream')
        response['X-Accel-Redirect'] = '/protected-media/' + quote(attachment.file.name)
    else:
        if not attachment.file.storage.exists(attachment.file.name):
            raise HttpError(404, 'Die Datei fehlt im Speicher.')
        response = FileResponse(attachment.file.open('rb'), content_type=attachment.content_type or None)
    response['Content-Disposition'] = disposition
    # Zeichnungen sollen in der App (iframe) angezeigt werden dürfen
    response['X-Frame-Options'] = 'SAMEORIGIN'
    response['Cache-Control'] = 'private, max-age=3600'
    return response


# --- Messprogramme (z. B. DeMeet *.amp): Dateien mit Versionen ----------------

def _measure_upload(program: MeasureProgram, f: UploadedFile, profile: Optional[Profile], comment: str) -> MeasureRevision:
    if f.size > settings.MAX_ATTACHMENT_SIZE:
        raise HttpError(400, f'„{f.name}“ ist zu groß (max. {settings.MAX_ATTACHMENT_SIZE // (1024 * 1024)} MB).')
    original = (f.name or 'messprogramm').replace('\\', '/').split('/')[-1][:200]
    last = program.revisions.order_by('-version').first()
    rev = MeasureRevision(program=program, version=(last.version + 1) if last else 1, filename=original, size=f.size,
                          comment=comment.strip()[:300], info=measure.read_info(f.file, original), uploaded_by=profile)
    rev.file.save(f'v{rev.version}_{service.safe_filename(original)}', f, save=False)
    rev.save()
    program.save(update_fields=['updated_at'])
    return rev


def _touch(order: Order, profile: Optional[Profile]):
    Order.objects.filter(id=order.id).update(updated_by=profile)
    order.save(update_fields=['updated_at'])


@router.post("/{int:order_id}/measure-programs/", response=MeasureProgramOut)
@transaction.atomic
def create_measure_program(request, order_id: int, file: File[UploadedFile], profile_id: Form[Optional[int]] = None,
                           name: Form[str] = '', comment: Form[str] = ''):
    order = get_object_or_404(Order, id=order_id)
    profile = _profile(profile_id)
    original = (file.name or 'Messprogramm').replace('\\', '/').split('/')[-1]
    title = (name.strip() or original.rsplit('.', 1)[0].strip() or 'Messprogramm')[:200]
    program = MeasureProgram.objects.create(order=order, name=title, created_by=profile)
    _measure_upload(program, file, profile, comment)
    _touch(order, profile)
    return _measure_qs().get(id=program.id)


@router.post("/measure-programs/{int:program_id}/revisions/", response=MeasureProgramOut)
@transaction.atomic
def add_measure_revision(request, program_id: int, file: File[UploadedFile], profile_id: Form[Optional[int]] = None,
                         comment: Form[str] = ''):
    program = get_object_or_404(MeasureProgram.objects.select_for_update().select_related('order'), id=program_id)
    profile = _profile(profile_id)
    _measure_upload(program, file, profile, comment)
    _touch(program.order, profile)
    return _measure_qs().get(id=program.id)


@router.patch("/measure-programs/{int:program_id}/", response=MeasureProgramOut)
def update_measure_program(request, program_id: int, data: MeasureProgramPatch):
    program = get_object_or_404(MeasureProgram, id=program_id)
    if data.name is not None:
        program.name = data.name.strip()
    if data.description is not None:
        program.description = data.description.strip()
    program.save()
    return _measure_qs().get(id=program.id)


@router.delete("/measure-programs/{int:program_id}/")
@transaction.atomic
def delete_measure_program(request, program_id: int):
    program = get_object_or_404(MeasureProgram, id=program_id)
    for doc in program.documents.all():
        doc.delete()  # einzeln, damit die Dateien mit entfernt werden (Signal)
    for rev in program.revisions.all():
        rev.delete()
    program.delete()
    return {"success": True}


@router.delete("/measure-revisions/{int:revision_id}/", response=MeasureProgramOut)
@transaction.atomic
def delete_measure_revision(request, revision_id: int):
    rev = get_object_or_404(MeasureRevision.objects.select_related('program'), id=revision_id)
    if rev.program.revisions.count() <= 1:
        raise HttpError(400, 'Das ist die einzige Version – stattdessen das ganze Messprogramm löschen.')
    program = rev.program
    rev.delete()
    return _measure_qs().get(id=program.id)


@router.get("/measure-revisions/{int:revision_id}/file/")
def measure_file(request, revision_id: int):
    rev = get_object_or_404(MeasureRevision, id=revision_id)
    # immer als Download unter dem ursprünglichen Namen – so lädt die Messmaschine die Datei wie gewohnt
    disposition = content_disposition_header(True, rev.filename)
    if settings.SERVE_MEDIA_VIA_NGINX:
        response = HttpResponse(content_type='application/octet-stream')
        response['X-Accel-Redirect'] = '/protected-media/' + quote(rev.file.name)
    else:
        if not rev.file.storage.exists(rev.file.name):
            raise HttpError(404, 'Die Datei fehlt im Speicher.')
        response = FileResponse(rev.file.open('rb'), content_type='application/octet-stream')
    response['Content-Disposition'] = disposition
    response['Cache-Control'] = 'private, no-cache'
    return response


# --- Unterlagen zu Messprogrammen: Fotos, Prüfpläne, Messprotokolle -----------

# im Browser anzeigen dürfen nur Bilder und PDFs – alles andere (z. B. HTML) nur als Download
INLINE_TYPES = {'application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'}


def _program_revision(program: MeasureProgram, revision_id: Optional[int]) -> Optional[MeasureRevision]:
    if not revision_id:
        return None
    rev = program.revisions.filter(id=revision_id).first()
    if not rev:
        raise HttpError(400, 'Diese Version gehört nicht zum Messprogramm.')
    return rev


@router.post("/measure-programs/{int:program_id}/documents/", response=MeasureProgramOut)
@transaction.atomic
def add_measure_documents(request, program_id: int, files: File[List[UploadedFile]], profile_id: Form[Optional[int]] = None,
                          comment: Form[str] = '', revision_id: Form[Optional[int]] = None):
    program = get_object_or_404(MeasureProgram.objects.select_related('order'), id=program_id)
    profile = _profile(profile_id)
    revision = _program_revision(program, revision_id)
    for f in files:
        if f.size > settings.MAX_ATTACHMENT_SIZE:
            raise HttpError(400, f'„{f.name}“ ist zu groß (max. {settings.MAX_ATTACHMENT_SIZE // (1024 * 1024)} MB).')
        original = (f.name or 'unterlage').replace('\\', '/').split('/')[-1][:200]
        doc = MeasureDocument(program=program, revision=revision, filename=original, size=f.size,
                              content_type=service.content_type_for(original, f.content_type)[:120],
                              comment=comment.strip()[:300], uploaded_by=profile)
        doc.file.save(service.safe_filename(original), f, save=False)
        doc.save()
    program.save(update_fields=['updated_at'])
    _touch(program.order, profile)
    return _measure_qs().get(id=program.id)


@router.patch("/measure-documents/{int:document_id}/", response=MeasureProgramOut)
def update_measure_document(request, document_id: int, data: MeasureDocumentPatch):
    doc = get_object_or_404(MeasureDocument.objects.select_related('program'), id=document_id)
    if data.comment is not None:
        doc.comment = data.comment.strip()[:300]
    if data.revision_id is not None:
        doc.revision = _program_revision(doc.program, data.revision_id)
    doc.save()
    return _measure_qs().get(id=doc.program_id)


@router.delete("/measure-documents/{int:document_id}/", response=MeasureProgramOut)
def delete_measure_document(request, document_id: int):
    doc = get_object_or_404(MeasureDocument, id=document_id)
    program_id = doc.program_id
    doc.delete()
    return _measure_qs().get(id=program_id)


@router.get("/measure-documents/{int:document_id}/file/")
def measure_document_file(request, document_id: int, download: bool = False):
    doc = get_object_or_404(MeasureDocument, id=document_id)
    inline = not download and doc.content_type in INLINE_TYPES
    content_type = doc.content_type if inline else 'application/octet-stream'
    if settings.SERVE_MEDIA_VIA_NGINX:
        response = HttpResponse(content_type=content_type)
        response['X-Accel-Redirect'] = '/protected-media/' + quote(doc.file.name)
    else:
        if not doc.file.storage.exists(doc.file.name):
            raise HttpError(404, 'Die Datei fehlt im Speicher.')
        response = FileResponse(doc.file.open('rb'), content_type=content_type)
    response['Content-Disposition'] = content_disposition_header(not inline, doc.filename)
    response['X-Content-Type-Options'] = 'nosniff'
    response['X-Frame-Options'] = 'SAMEORIGIN'
    response['Cache-Control'] = 'private, max-age=3600'
    return response


# --- Werkstoffe --------------------------------------------------------------

def _material_out(m: Material) -> Material:
    m.order_count = m.orders.count()
    return m


@materials_router.get("/", response=List[MaterialOut])
def list_materials(request):
    return Material.objects.annotate(order_count=Count('orders'))


def _save_material(m: Material, data: MaterialIn) -> Material:
    if data.group not in GROUPS:
        raise HttpError(400, f'Unbekannte Werkstoffgruppe: {data.group}')
    number, name = data.number.strip(), data.name.strip()
    if Material.objects.exclude(id=m.id).filter(number__iexact=number, name__iexact=name).exists():
        raise HttpError(400, f'„{f"{number} {name}".strip()}“ steht schon in der Werkstoffliste.')
    m.group, m.number, m.name, m.density = data.group, number, name, data.density
    m.aliases = ', '.join(a.strip() for a in data.aliases.split(',') if a.strip())
    m.save()
    return _material_out(m)


@materials_router.post("/", response=MaterialOut)
def create_material(request, data: MaterialIn):
    return _save_material(Material(), data)


@materials_router.put("/{int:material_id}/", response=MaterialOut)
def update_material(request, material_id: int, data: MaterialIn):
    return _save_material(get_object_or_404(Material, id=material_id), data)


@materials_router.delete("/{int:material_id}/")
def delete_material(request, material_id: int):
    # Aufträge behalten den Werkstoff als Text, verlieren aber die Dichte
    get_object_or_404(Material, id=material_id).delete()
    return {"success": True}


@materials_router.post("/restore/", response=List[MaterialOut])
def restore_materials(request):
    """Gelöschte Standardwerkstoffe wieder anlegen (geänderte bleiben, wie sie sind)."""
    have = {(m.number.lower(), m.name.lower()) for m in Material.objects.all()}
    Material.objects.bulk_create([
        Material(group=g, number=n, name=name, aliases=aliases, density=d, builtin=True)
        for g, n, name, aliases, d in STANDARD if (n.lower(), name.lower()) not in have])
    return list_materials(request)
