"""FTP-Übertragung gegen einen echten kleinen FTP-Server (pyftpdlib, nur zum Testen installiert)."""
import os
import tempfile
import threading
import unittest

from machines.models import Machine, MachineFtp

from .models import Program, Revision
from .tests import ApiTestCase
from orders.models import Order

try:
    from pyftpdlib.authorizers import DummyAuthorizer
    from pyftpdlib.handlers import FTPHandler
    from pyftpdlib.servers import ThreadedFTPServer
except ImportError:  # im Produktiv-Container nicht installiert
    ThreadedFTPServer = None


@unittest.skipIf(ThreadedFTPServer is None, 'pyftpdlib nicht installiert')
class FtpTransferTests(ApiTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        import logging
        logging.getLogger('pyftpdlib').setLevel(logging.WARNING)
        cls.root = tempfile.mkdtemp()
        os.makedirs(os.path.join(cls.root, 'NC_PROG', 'ALT'))
        auth = DummyAuthorizer()
        auth.add_user('dtsrv', 'geheim', cls.root, perm='elradfmw')
        handler = type('H', (FTPHandler,), {'authorizer': auth, 'passive_ports': range(60000, 60100)})
        cls.server = ThreadedFTPServer(('127.0.0.1', 0), handler)
        cls.port = cls.server.address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, kwargs={'timeout': 0.2}, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.close_all()
        super().tearDownClass()

    def setUp(self):
        super().setUp()
        folder = os.path.join(self.root, 'NC_PROG')
        for n in os.listdir(folder):
            if os.path.isfile(os.path.join(folder, n)):
                os.remove(os.path.join(folder, n))
        self.machine = Machine.objects.create(name='Test-Drehmaschine', file_extension='.NC')
        order = Order.objects.create(number='2026-099', title='FTP')
        self.program = Program.objects.create(order=order, number='1001', name='OP10', machine=self.machine,
                                              code='%\nO1001 (TEST)\nG0 X10.\nM30\n%')
        Revision.objects.create(program=self.program, version=1, code=self.program.code)

    def ftp(self, **kw):
        data = {'enabled': True, 'host': '127.0.0.1', 'port': self.port, 'username': 'dtsrv', 'password': 'geheim',
                'directory': 'NC_PROG', 'passive': True, 'timeout': 5, **kw}
        return self.call('put', f'/machines/{self.machine.id}/ftp/', data)

    def test_settings_password_write_only_and_not_in_machine(self):
        out = self.ftp()
        self.assertTrue(out['has_password'])
        self.assertNotIn('password', out)
        # Kennwort weglassen = behalten
        out = self.call('put', f'/machines/{self.machine.id}/ftp/', {**out, 'password': None})
        self.assertEqual(MachineFtp.objects.get(machine=self.machine).password, 'geheim')
        machine = self.call('get', f'/machines/{self.machine.id}/')
        self.assertTrue(machine['ftp_enabled'])
        self.assertNotIn('geheim', str(machine))

    def test_connection_test_messages(self):
        self.ftp()
        ok = self.call('post', f'/machines/{self.machine.id}/ftp/test/', {'host': '127.0.0.1', 'port': self.port,
                       'username': 'dtsrv', 'directory': 'NC_PROG', 'timeout': 5})
        self.assertTrue(ok['ok'], ok)
        self.assertEqual(ok['path'], '/NC_PROG')
        bad = self.call('post', f'/machines/{self.machine.id}/ftp/test/', {'host': '127.0.0.1', 'port': self.port,
                        'username': 'dtsrv', 'password': 'falsch', 'timeout': 5})
        self.assertFalse(bad['ok'])
        self.assertIn('Anmeldung abgelehnt', bad['message'])
        refused = self.call('post', f'/machines/{self.machine.id}/ftp/test/', {'host': '127.0.0.1', 'port': 1, 'timeout': 2})
        self.assertIn('abgelehnt', refused['message'])

    def test_send_check_overwrite_fetch(self):
        self.ftp()
        url = f'/programs/{self.program.id}'
        check = self.call('post', f'{url}/send/check/', {'filename': 'O1001.NC'})
        self.assertEqual(check['path'], '/NC_PROG/O1001.NC')
        self.assertFalse(check['exists'])
        # ohne Bestätigung im Fenster wird nichts gesendet
        self.call('post', f'{url}/send/', {'filename': 'O1001.NC'}, status=400)
        sent = self.call('post', f'{url}/send/', {'filename': 'O1001.NC', 'profile_id': self.profile.id, 'confirmed': True})
        self.assertEqual((sent['version'], sent['direction'], sent['by']['short']), (1, 'send', 'MM'))
        with open(os.path.join(self.root, 'NC_PROG', 'O1001.NC'), 'rb') as f:
            self.assertEqual(f.read(), b'%\r\nO1001 (TEST)\r\nG0 X10.\r\nM30\r\n%\r\n')
        # gleicher Stand -> identisch; ohne overwrite kein Überschreiben
        check = self.call('post', f'{url}/send/check/', {'filename': 'O1001.NC'})
        self.assertTrue(check['exists'] and check['identical'])
        self.call('post', f'{url}/send/', {'filename': 'O1001.NC', 'confirmed': True}, status=502)
        # an der Steuerung geändert -> weicht ab, Code kommt zum Vergleichen mit
        with open(os.path.join(self.root, 'NC_PROG', 'O1001.NC'), 'wb') as f:
            f.write(b'%\r\nO1001 (TEST)\r\nG0 X12.\r\nM30\r\n%\r\n')
        check = self.call('post', f'{url}/send/check/', {'filename': 'O1001.NC'})
        self.assertFalse(check['identical'])
        self.assertIsNone(check['version_match'])
        self.assertIn('X12.', check['machine_code'])
        self.call('post', f'{url}/send/', {'filename': 'O1001.NC', 'overwrite': True, 'confirmed': True})
        self.assertEqual(len(self.call('get', f'{url}/transfers/')), 2)

        listing = self.call('get', f'/machines/{self.machine.id}/ftp/list/')
        self.assertEqual(listing['path'], '/NC_PROG')
        self.assertEqual([(e['name'], e['is_dir']) for e in listing['entries']], [('ALT', True), ('O1001.NC', False)])
        self.assertEqual(self.call('get', f'/machines/{self.machine.id}/ftp/list/?path=ALT')['path'], '/NC_PROG/ALT')
        got = self.call('get', f'/machines/{self.machine.id}/ftp/file/?path=O1001.NC')
        self.assertEqual(got['code'], '%\nO1001 (TEST)\nG0 X10.\nM30\n%\n')
        self.call('get', f'/machines/{self.machine.id}/ftp/file/?path=FEHLT.NC', status=502)
        self.call('post', f'{url}/send/', {'filename': '../x.NC', 'confirmed': True}, status=502)
        browse = self.call('post', f'/machines/{self.machine.id}/ftp/browse/?path=/', {'host': '127.0.0.1', 'port': self.port,
                           'username': 'dtsrv', 'timeout': 5})
        self.assertEqual([e['name'] for e in browse['entries']], ['NC_PROG'])
        log = self.call('post', f'{url}/fetch-log/', {'machine_id': self.machine.id, 'path': '/NC_PROG/O1001.NC'})
        self.assertEqual(log['direction'], 'fetch')

    def test_similar_files(self):
        self.ftp()
        folder = os.path.join(self.root, 'NC_PROG')
        files = {'O1001': b'%\nO1001 (TEST)\nG0 X10.\nM30\n%\n',      # gleicher Name ohne Endung, gleicher Inhalt
                 'o01001.txt': b'%\nO1001\nG0 X99.\nM30\n%\n',       # Nullen/Groß-klein/Endung egal
                 'WELLE.NC': b'%\nO1001 (UMBENANNT)\nG0 X5.\nM30\n%\n',  # anderer Name, gleiche O-Nummer
                 'O2002.NC': b'%\nO2002\nM30\n%\n'}                     # hat nichts damit zu tun
        for n, c in files.items():
            with open(os.path.join(folder, n), 'wb') as f:
                f.write(c)
        try:
            check = self.call('post', f'/programs/{self.program.id}/send/check/', {'filename': 'O1001.NC'})
            self.assertFalse(check['exists'])
            sim = {s['name']: (s['reason'], s['identical']) for s in check['similar']}
            self.assertEqual(sim, {'O1001': ('name', True), 'o01001.txt': ('name', False), 'WELLE.NC': ('number', False)})
            self.assertTrue(check['scan_complete'])
        finally:
            for n in files:
                os.remove(os.path.join(folder, n))

    def test_without_ftp_config(self):
        self.call('post', f'/programs/{self.program.id}/send/check/', {'filename': 'O1001.NC'}, status=400)
        self.ftp(enabled=False)
        self.call('get', f'/machines/{self.machine.id}/ftp/file/?path=x', status=400)
