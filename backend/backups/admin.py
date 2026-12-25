from django.contrib import admin, messages
from django.core.exceptions import PermissionDenied
from django.core.management import call_command
from django.db import DEFAULT_DB_ALIAS, connections
from django.db.migrations.executor import MigrationExecutor
from django.http import Http404
from django.shortcuts import redirect
from django.template.response import TemplateResponse
from django.urls import path, reverse

from . import service
from .models import Sicherung

CONFIRM_WORD = 'WIEDERHERSTELLEN'


def _apply_pending_migrations(request):
    """Nach dem Zurückspielen einer Sicherung von vor einem Update fehlen deren Migrationen."""
    connection = connections[DEFAULT_DB_ALIAS]
    executor = MigrationExecutor(connection)
    if executor.migration_plan(executor.loader.graph.leaf_nodes()):
        call_command('migrate', interactive=False, verbosity=0)
        messages.info(request, 'Die Datenbank wurde auf den Stand der aktuellen App-Version gebracht (Migrationen).')


@admin.register(Sicherung)
class SicherungAdmin(admin.ModelAdmin):
    """Seite „Datensicherung“: Sicherungen auf dem NAS ansehen, anlegen und zurückspielen.

    Nur für Superuser. Die Arbeit macht der Backup-Dienst; diese Seite legt nur Aufträge ab.
    """

    def has_module_permission(self, request):
        return request.user.is_active and request.user.is_superuser

    def has_view_permission(self, request, obj=None):
        return self.has_module_permission(request)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_urls(self):
        wrap = self.admin_site.admin_view
        return [
            path('', wrap(self.changelist_view), name='backups_sicherung_changelist'),
            path('sichern/', wrap(self.backup_view), name='backups_sicherung_sichern'),
            path('wiederherstellen/<str:stamp>/', wrap(self.restore_view), name='backups_sicherung_wiederherstellen'),
        ]

    def _check(self, request):
        if not self.has_module_permission(request):
            raise PermissionDenied

    def _context(self, request, **extra):
        return {
            **self.admin_site.each_context(request),
            'opts': self.model._meta,
            'title': 'Datensicherung',
            **extra,
        }

    def changelist_view(self, request, extra_context=None):
        self._check(request)
        state = service.get_state()
        if state.available and not state.busy and state.result.get('auftrag', '').startswith('wiederherstellen'):
            _apply_pending_migrations(request)
        return TemplateResponse(request, 'admin/backups/uebersicht.html', self._context(request, state=state))

    def backup_view(self, request):
        self._check(request)
        if request.method != 'POST':
            return redirect('admin:backups_sicherung_changelist')
        try:
            service.submit('sichern')
            messages.success(request, 'Sicherung gestartet. Diese Seite aktualisiert sich, bis sie fertig ist.')
        except service.BackupError as exc:
            messages.error(request, str(exc))
        return redirect('admin:backups_sicherung_changelist')

    def restore_view(self, request, stamp):
        self._check(request)
        state = service.get_state()
        backup = service.find_backup(state, stamp)
        if backup is None or not backup.complete:
            raise Http404('Sicherung nicht gefunden')

        error = ''
        if request.method == 'POST':
            if request.POST.get('bestaetigung', '').strip() != CONFIRM_WORD:
                error = f'Bitte zur Bestätigung „{CONFIRM_WORD}“ eintippen.'
            else:
                try:
                    service.submit(f'wiederherstellen {stamp}')
                except service.BackupError as exc:
                    messages.error(request, str(exc))
                else:
                    messages.warning(
                        request,
                        'Wiederherstellung gestartet. Danach gilt der Stand der Sicherung – '
                        'eventuell musst du dich neu anmelden.',
                    )
                return redirect('admin:backups_sicherung_changelist')

        return TemplateResponse(request, 'admin/backups/wiederherstellen.html', self._context(
            request,
            title='Sicherung wiederherstellen',
            backup=backup,
            state=state,
            error=error,
            confirm_word=CONFIRM_WORD,
            back_url=reverse('admin:backups_sicherung_changelist'),
        ))
