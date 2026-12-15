from django.apps import AppConfig


class OrdersConfig(AppConfig):
    verbose_name = 'Aufträge'
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'orders'

    def ready(self):
        from . import signals  # noqa: F401
