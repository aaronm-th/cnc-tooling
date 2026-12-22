import logging

from django.conf import settings
from django.db import DatabaseError
from ninja import NinjaAPI

from machines.api import catalog_router
from machines.api import router as machines_router
from orders.api import materials_router
from orders.api import router as orders_router
from profiles.api import router as profiles_router
from programs.api import router as programs_router
from programs.snippets_api import router as snippets_router

api = NinjaAPI(title="CNC-Werkstatt API")
logger = logging.getLogger('cnc.api')


@api.exception_handler(Exception)
def unexpected_error(request, exc):
    """Unerwartete Fehler mit Traceback ins Container-Log (docker logs cnc_backend) schreiben und dem
    Browser kurz sagen, was los ist – sonst steht dort nur „Serverfehler“ und niemand weiß, warum."""
    if settings.DEBUG:
        raise exc
    logger.exception('%s %s fehlgeschlagen', request.method, request.path)
    if isinstance(exc, OSError):
        reason = f'Datei konnte nicht gespeichert werden: {exc.strerror or exc} – Speicherplatz und Rechte des Anhang-Volumes prüfen.'
    elif isinstance(exc, DatabaseError):
        reason = f'Datenbankfehler: {str(exc).strip().splitlines()[0][:200]}'
    else:
        reason = f'{type(exc).__name__}: {str(exc)[:200]}'
    return api.create_response(request, {'detail': f'Serverfehler – {reason}'}, status=500)

api.add_router("/profiles", profiles_router)
api.add_router("/machines", machines_router)
api.add_router("/tools", catalog_router)
api.add_router("/orders", orders_router)
api.add_router("/materials", materials_router)
api.add_router("/programs", programs_router)
api.add_router("/snippets", snippets_router)


@api.get("/health/", tags=["System"])
def health(request):
    return {"ok": True}
