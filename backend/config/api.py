from ninja import NinjaAPI

from machines.api import catalog_router
from machines.api import router as machines_router
from orders.api import router as orders_router
from profiles.api import router as profiles_router
from programs.api import router as programs_router

api = NinjaAPI(title="CNC-Werkstatt API")

api.add_router("/profiles", profiles_router)
api.add_router("/machines", machines_router)
api.add_router("/tools", catalog_router)
api.add_router("/orders", orders_router)
api.add_router("/programs", programs_router)


@api.get("/health/", tags=["System"])
def health(request):
    return {"ok": True}
