from typing import List

from django.db.models import Max
from django.shortcuts import get_object_or_404
from ninja import Router
from ninja.errors import HttpError

from machines.models import Machine

from .models import Snippet
from .schemas import SnippetIn, SnippetOut
from .snippets import GROUPS, KINDS, check_code, seed, standard

router = Router(tags=["Bausteine"])


@router.get("/", response=List[SnippetOut])
def list_snippets(request):
    return Snippet.objects.prefetch_related('machines')


def _save(s: Snippet, data: SnippetIn) -> Snippet:
    if data.group not in GROUPS:
        raise HttpError(400, f'Unbekannte Gruppe: {data.group}')
    if data.kind not in KINDS:
        raise HttpError(400, f'Unbekannte Maschinenart: {data.kind}')
    machine_ids = sorted(set(data.machine_ids))
    machines = list(Machine.objects.filter(id__in=machine_ids))
    if len(machines) != len(machine_ids):
        raise HttpError(400, 'Eine der gewählten Maschinen gibt es nicht mehr – bitte neu laden.')
    if data.kind and any(m.kind != data.kind for m in machines):
        raise HttpError(400, 'Die gewählten Maschinen passen nicht zur Maschinenart des Bausteins.')
    code = data.code.replace('\r\n', '\n').strip('\n')
    if not code.strip():
        raise HttpError(400, 'Bitte Code eintragen.')
    problem = check_code(code)
    if problem:
        raise HttpError(400, problem)
    s.name, s.group, s.kind, s.needs_live = data.name.strip(), data.group, data.kind, data.needs_live
    s.description, s.code = data.description.strip(), code
    if data.position is not None:
        s.position = data.position
    elif s.pk is None:
        # neue Bausteine ans Ende
        s.position = (Snippet.objects.aggregate(m=Max('position'))['m'] or 0) + 10
    s.save()
    s.machines.set(machines)
    return s


@router.post("/", response=SnippetOut)
def create_snippet(request, data: SnippetIn):
    return _save(Snippet(), data)


@router.put("/{int:snippet_id}/", response=SnippetOut)
def update_snippet(request, snippet_id: int, data: SnippetIn):
    return _save(get_object_or_404(Snippet, id=snippet_id), data)


@router.delete("/{int:snippet_id}/")
def delete_snippet(request, snippet_id: int):
    get_object_or_404(Snippet, id=snippet_id).delete()
    return {"success": True}


@router.post("/restore/", response=List[SnippetOut])
def restore_snippets(request):
    """Gelöschte Standardbausteine wieder anlegen; eigene und geänderte bleiben."""
    seed(Snippet)
    return Snippet.objects.prefetch_related('machines')


@router.post("/{int:snippet_id}/reset/", response=SnippetOut)
def reset_snippet(request, snippet_id: int):
    """Geänderten Standardbaustein auf den Auslieferungszustand zurücksetzen."""
    s = get_object_or_404(Snippet, id=snippet_id)
    std = next((x for x in standard() if x['key'] == s.key), None) if s.key else None
    if std is None:
        raise HttpError(400, 'Das ist kein Standardbaustein.')
    for field, value in std.items():
        setattr(s, field, value)
    s.save()
    s.machines.clear()
    return s
