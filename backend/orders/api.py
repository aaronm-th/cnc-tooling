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

from . import service
from .models import Attachment, Order
from .schemas import AttachmentPatch, OrderIn, OrderOut, OrderSummaryOut, ReorderIn, RepeatIn

router = Router(tags=["Aufträge"])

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
    order.quantity = data.quantity
    order.weight_from_model = data.weight_from_model
    order.weight = data.weight
    order.due_date = data.due_date
    order.status = data.status
    order.notes = data.notes


def _detail_qs():
    return Order.objects.select_related('created_by', 'updated_by').prefetch_related(
        Prefetch('programs', queryset=Program.objects.select_related('machine', 'updated_by').defer('sheet')),
        Prefetch('attachments', queryset=Attachment.objects.select_related('uploaded_by')),
    )


@router.get("/", response=List[OrderSummaryOut])
def list_orders(request, q: str = '', status: str = '', machine_id: Optional[int] = None, limit: int = 300):
    programs = Program.objects.select_related('machine').only(
        'id', 'order_id', 'kind', 'number', 'name', 'status', 'position',
        'machine__id', 'machine__name', 'machine__kind', 'machine__color')
    qs = (Order.objects.select_related('updated_by')
          .prefetch_related(Prefetch('programs', queryset=programs),
                            Prefetch('attachments', queryset=Attachment.objects.filter(volume__gt=0).only(
                                'id', 'order_id', 'name', 'volume', 'material', 'density'), to_attr='measured_models'))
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
                                  uploaded_by=a.uploaded_by, volume=a.volume, material=a.material, density=a.density)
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
    if data.material is not None:
        attachment.material = data.material.strip()
    if data.density is not None:
        attachment.density = data.density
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
