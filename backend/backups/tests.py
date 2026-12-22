import shutil
import tempfile
import time
from pathlib import Path

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings

from . import service

URL = '/admin/backups/sicherung/'
STAMP = '2027-01-15_023000'
LISTE = (
    f'{STAMP}|x_{STAMP}.dump|2048|y_{STAMP}.tar.gz|4096\n'
    '2027-01-14_0230|x_2027-01-14_0230.dump|1024||\n'
    'kaputt\n'
)


class BackupAdminTests(TestCase):
    def setUp(self):
        self.ctl = Path(tempfile.mkdtemp(prefix='backup-ctl-'))
        self.addCleanup(shutil.rmtree, self.ctl, ignore_errors=True)
        override = override_settings(BACKUP_CTL_DIR=self.ctl)
        override.enable()
        self.addCleanup(override.disable)
        User = get_user_model()
        self.admin = User.objects.create_superuser('chef', password='pw')
        self.client.force_login(self.admin)

    def service_running(self, target='ja'):
        (self.ctl / 'lebenszeichen').write_text(f'{int(time.time())}\n')
        (self.ctl / 'info').write_text(f'zeit=02:30\naufbewahrung=30\nziel={target}\n')
        (self.ctl / 'liste').write_text(LISTE)

    def job(self):
        path = self.ctl / 'auftrag'
        return path.read_text().strip() if path.exists() else None

    def test_without_service_page_explains_and_nothing_happens(self):
        response = self.client.get(URL)
        self.assertContains(response, 'Backup-Dienst läuft auf diesem Server nicht')
        response = self.client.post(URL + 'sichern/', follow=True)
        self.assertContains(response, 'Der Backup-Dienst läuft nicht')
        self.assertIsNone(self.job())

    def test_missing_ctl_dir_is_no_error(self):
        with override_settings(BACKUP_CTL_DIR=self.ctl / 'gibt-es-nicht'):
            self.assertEqual(self.client.get(URL).status_code, 200)

    def test_stale_heartbeat_counts_as_not_running(self):
        self.service_running()
        (self.ctl / 'lebenszeichen').write_text(f'{int(time.time()) - 600}\n')
        self.assertFalse(service.get_state().available)

    def test_overview_lists_backups(self):
        self.service_running()
        response = self.client.get(URL)
        self.assertContains(response, 'täglich um <strong>02:30 Uhr</strong>')
        self.assertContains(response, f'{URL}wiederherstellen/{STAMP}/')
        self.assertContains(response, 'unvollständig')
        self.assertEqual(len(response.context['state'].backups), 2)

    def test_listed_on_admin_index(self):
        self.assertContains(self.client.get('/admin/'), URL)

    def test_backup_job(self):
        self.service_running()
        self.client.post(URL + 'sichern/')
        self.assertEqual(self.job(), 'sichern')
        # zweiter Auftrag, während der erste noch wartet: abgelehnt
        response = self.client.post(URL + 'sichern/', follow=True)
        self.assertContains(response, 'Es läuft bereits ein Auftrag')
        self.assertContains(response, 'http-equiv="refresh"')

    def test_no_job_without_nas(self):
        self.service_running(target='nein')
        response = self.client.post(URL + 'sichern/', follow=True)
        self.assertContains(response, 'nicht eingebunden')
        self.assertIsNone(self.job())

    def test_restore_needs_confirmation(self):
        self.service_running()
        url = f'{URL}wiederherstellen/{STAMP}/'
        self.assertContains(self.client.get(url), 'WIEDERHERSTELLEN')
        response = self.client.post(url, {'bestaetigung': 'ja'})
        self.assertContains(response, 'zur Bestätigung')
        self.assertIsNone(self.job())
        self.client.post(url, {'bestaetigung': 'WIEDERHERSTELLEN'})
        self.assertEqual(self.job(), f'wiederherstellen {STAMP}')

    def test_restore_only_complete_listed_backups(self):
        self.service_running()
        for stamp in ('2027-01-14_0230', '2027-01-01_0000', 'x;rm'):
            response = self.client.post(f'{URL}wiederherstellen/{stamp}/', {'bestaetigung': 'WIEDERHERSTELLEN'})
            self.assertEqual(response.status_code, 404, stamp)
        self.assertIsNone(self.job())
        with self.assertRaises(service.BackupError):
            service.submit('wiederherstellen 2027-01-14_0230')
        with self.assertRaises(service.BackupError):
            service.submit('rm -rf /')

    def test_shows_result_and_log(self):
        self.service_running()
        (self.ctl / 'ergebnis').write_text(
            'status=fehler\nauftrag=sichern\nbeginn=2027-01-15 10:00:00\nende=2027-01-15 10:00:05\n')
        (self.ctl / 'protokoll').write_text('[BACKUP] FEHLER: Datenbank-Sicherung fehlgeschlagen.\n')
        response = self.client.get(URL)
        self.assertContains(response, 'fehlgeschlagen</strong>')
        self.assertContains(response, 'Datenbank-Sicherung fehlgeschlagen')

    def test_after_restore_page_still_works(self):
        self.service_running()
        (self.ctl / 'ergebnis').write_text(f'status=ok\nauftrag=wiederherstellen {STAMP}\n')
        self.assertEqual(self.client.get(URL).status_code, 200)

    def test_only_superusers(self):
        User = get_user_model()
        staff = User.objects.create_user('meister', password='pw', is_staff=True)
        self.client.force_login(staff)
        self.service_running()
        self.assertEqual(self.client.get(URL).status_code, 403)
        self.assertEqual(self.client.post(URL + 'sichern/').status_code, 403)
        self.assertIsNone(self.job())
        self.assertNotContains(self.client.get('/admin/'), URL)
