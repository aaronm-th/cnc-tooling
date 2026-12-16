import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from machines.models import Machine
from programs.models import Program
from programs.tests import ApiTestCase

from .models import Attachment, Order

MEDIA = tempfile.mkdtemp(prefix='cnc-test-media-')


@override_settings(MEDIA_ROOT=MEDIA, SERVE_MEDIA_VIA_NGINX=False)
class OrderApiTests(ApiTestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def create_order(self, **extra):
        data = {'title': 'Welle', 'customer': 'Müller GmbH', 'part_number': 'Z-4711', 'profile_id': self.profile.id}
        data.update(extra)
        return self.call('post', '/orders/', data)

    def upload(self, order_id, name='Zeichnung Welle.pdf', content=b'%PDF-1.4 test'):
        response = self.client.post(f'/api/orders/{order_id}/attachments/',
                                    {'files': [SimpleUploadedFile(name, content)], 'profile_id': self.profile.id})
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_numbers_and_search(self):
        a = self.create_order()
        b = self.create_order(title='Flansch', customer='Schmidt', part_number='Z-9')
        year = a['number'][:4]
        self.assertEqual(a['number'], f'{year}-001')
        self.assertEqual(b['number'], f'{year}-002')
        machine = Machine.objects.create(name='Mazak', kind='lathe')
        Program.objects.create(order_id=b['id'], number='4711', name='OP10', machine=machine)
        self.assertEqual([o['title'] for o in self.call('get', '/orders/?q=z-4711')], ['Welle'])
        self.assertEqual([o['title'] for o in self.call('get', '/orders/?q=O4711')], ['Flansch'])
        self.assertEqual([o['title'] for o in self.call('get', f'/orders/?machine_id={machine.id}')], ['Flansch'])
        listed = self.call('get', '/orders/')
        self.assertEqual(len(listed), 2)
        flansch = next(o for o in listed if o['title'] == 'Flansch')
        self.assertEqual(flansch['programs'][0]['machine']['name'], 'Mazak')
        self.call('put', f"/orders/{a['id']}/", {**a, 'status': 'archived'})
        self.assertEqual(len(self.call('get', '/orders/')), 1)
        self.assertEqual(len(self.call('get', '/orders/?status=archived')), 1)

    def test_attachments_upload_view_delete(self):
        order = self.create_order()
        [att] = self.upload(order['id'])
        self.assertEqual(att['kind'], 'drawing')
        self.assertEqual(att['name'], 'Zeichnung Welle.pdf')
        self.assertEqual(att['content_type'], 'application/pdf')
        response = self.client.get(f"/api/orders/attachments/{att['id']}/file/")
        self.assertEqual(b''.join(response.streaming_content), b'%PDF-1.4 test')
        self.assertTrue(response['Content-Disposition'].startswith('inline'))
        self.assertEqual(response['X-Frame-Options'], 'SAMEORIGIN')
        response = self.client.get(f"/api/orders/attachments/{att['id']}/file/?download=1")
        self.assertTrue(response['Content-Disposition'].startswith('attachment'))
        listed = self.call('get', '/orders/')[0]
        self.assertEqual((listed['attachment_count'], listed['drawing_count']), (1, 1))
        patched = self.call('patch', f"/orders/attachments/{att['id']}/", {'kind': 'other', 'description': 'Rev B'})
        self.assertEqual((patched['kind'], patched['description']), ('other', 'Rev B'))
        stored = Attachment.objects.get(id=att['id']).file
        self.assertTrue(stored.storage.exists(stored.name))
        self.call('delete', f"/orders/attachments/{att['id']}/")
        self.assertFalse(stored.storage.exists(stored.name))

    def test_model_volume_and_weight_data(self):
        """Volumen und Werkstoffwahl eines 3D-Modells werden gespeichert und in der Auftragsliste mitgeliefert."""
        order = self.create_order(material='1.4301')
        [model] = self.upload(order['id'], 'Welle.step', b'ISO-10303-21;')
        self.assertIsNone(model['volume'])
        self.assertEqual(self.call('get', '/orders/')[0]['models'], [])
        patched = self.call('patch', f'/orders/attachments/{model["id"]}/', {'volume': 145355.9})
        self.assertEqual(patched['volume'], 145355.9)
        self.assertEqual(patched['material'], '')
        patched = self.call('patch', f'/orders/attachments/{model["id"]}/', {'material': 'custom', 'density': 7.2})
        self.assertEqual((patched['material'], patched['density'], patched['volume']), ('custom', 7.2, 145355.9))
        self.assertEqual(self.call('get', f'/orders/attachments/{model["id"]}/')['density'], 7.2)
        [listed] = self.call('get', '/orders/')
        self.assertEqual(listed['models'], [{'id': model['id'], 'name': 'Welle.step', 'volume': 145355.9, 'material': 'custom', 'density': 7.2}])
        # kein geschlossener Körper (Volumen 0) erscheint nicht in der Liste
        self.call('patch', f'/orders/attachments/{model["id"]}/', {'volume': 0})
        self.assertEqual(self.call('get', '/orders/')[0]['models'], [])
        # Wiederholauftrag übernimmt die Werte
        self.call('patch', f'/orders/attachments/{model["id"]}/', {'volume': 1000})
        repeated = self.call('post', f'/orders/{order["id"]}/repeat/', {})
        self.assertEqual(repeated['attachments'][0]['volume'], 1000)
        self.assertEqual(repeated['attachments'][0]['material'], 'custom')

    def test_manual_weight(self):
        """Gewicht von Hand (aus der Zeichnung) statt aus dem 3D-Modell"""
        order = self.create_order()
        self.assertEqual((order['weight_from_model'], order['weight']), (True, None))
        data = {k: order[k] for k in ('number', 'title', 'customer', 'customer_order', 'part_number', 'drawing_index',
                                      'material', 'quantity', 'due_date', 'status', 'notes')}
        updated = self.call('put', f'/orders/{order["id"]}/', {**data, 'weight_from_model': False, 'weight': 1.25})
        self.assertEqual((updated['weight_from_model'], updated['weight']), (False, 1.25))
        listed = self.call('get', '/orders/')[0]
        self.assertEqual((listed['weight_from_model'], listed['weight']), (False, 1.25))
        repeated = self.call('post', f'/orders/{order["id"]}/repeat/', {})
        self.assertEqual((repeated['weight_from_model'], repeated['weight']), (False, 1.25))
        self.call('put', f'/orders/{order["id"]}/', {**data, 'weight': -1}, status=422)

    def test_upload_error_is_explained(self):
        """Kann die Datei nicht gespeichert werden, soll der Browser den Grund sehen statt nur „Serverfehler“."""
        order = self.create_order()
        with override_settings(MEDIA_ROOT='/dev/null/media'), self.assertLogs('cnc.api', 'ERROR'):
            response = self.client.post(f'/api/orders/{order["id"]}/attachments/',
                                        {'files': [SimpleUploadedFile('teil.step', b'ISO-10303-21;')]})
        self.assertEqual(response.status_code, 500)
        self.assertIn('Datei konnte nicht gespeichert werden', response.json()['detail'])
        self.assertFalse(Attachment.objects.exists())

    @override_settings(SERVE_MEDIA_VIA_NGINX=True)
    def test_file_via_nginx(self):
        order = self.create_order()
        [att] = self.upload(order['id'], name='foto.JPG', content=b'jpg')
        self.assertEqual(att['kind'], 'photo')
        [scan] = self.upload(order['id'], name='Zeichnung Deckel.jpg', content=b'jpg')
        self.assertEqual(scan['kind'], 'drawing')
        response = self.client.get(f"/api/orders/attachments/{att['id']}/file/")
        self.assertTrue(response['X-Accel-Redirect'].startswith(f"/protected-media/auftraege/{order['id']}/foto"))
        self.assertEqual(response.content, b'')

    def test_reorder_programs(self):
        order = self.create_order()
        a = Program.objects.create(order_id=order['id'], name='A', position=10)
        b = Program.objects.create(order_id=order['id'], name='B', position=20)
        result = self.call('post', f"/orders/{order['id']}/reorder/", {'program_ids': [b.id, a.id]})
        self.assertEqual([p['name'] for p in result['programs']], ['B', 'A'])
        self.call('post', f"/orders/{order['id']}/reorder/", {'program_ids': [b.id]}, status=400)

    def test_repeat_order_shares_files_and_copies_programs(self):
        order = self.create_order(quantity=50)
        machine = Machine.objects.create(name='Mazak', kind='lathe')
        Program.objects.create(order_id=order['id'], number='1234', name='OP10', machine=machine, code='G0 X1',
                               status='released')
        [att] = self.upload(order['id'])
        repeat = self.call('post', f"/orders/{order['id']}/repeat/", {'profile_id': self.profile.id})
        self.assertNotEqual(repeat['number'], order['number'])
        self.assertIsNone(repeat['quantity'])
        self.assertEqual([(p['number'], p['status']) for p in repeat['programs']], [('1234', 'released')])
        self.assertEqual(len(repeat['attachments']), 1)
        # Ursprungsauftrag löschen: die gemeinsame Datei muss bleiben
        self.call('delete', f"/orders/{order['id']}/")
        shared = Attachment.objects.get(order_id=repeat['id']).file
        self.assertTrue(shared.storage.exists(shared.name))
        self.call('delete', f"/orders/{repeat['id']}/")
        self.assertFalse(shared.storage.exists(shared.name))
        self.assertEqual(Order.objects.count(), 0)
        self.assertEqual(Program.objects.count(), 0)
