import shutil
import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings

from machines.models import Machine
from programs.models import Program
from programs.tests import ApiTestCase

from .models import Attachment, MeasureRevision, Order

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
        """Das Volumen eines 3D-Modells wird gespeichert und in der Auftragsliste mitgeliefert."""
        order = self.create_order(material='1.4301')
        [model] = self.upload(order['id'], 'Welle.step', b'ISO-10303-21;')
        self.assertIsNone(model['volume'])
        self.assertEqual(self.call('get', '/orders/')[0]['models'], [])
        patched = self.call('patch', f'/orders/attachments/{model["id"]}/', {'volume': 145355.9})
        self.assertEqual(patched['volume'], 145355.9)
        self.assertEqual(self.call('get', f'/orders/attachments/{model["id"]}/')['volume'], 145355.9)
        [listed] = self.call('get', '/orders/')
        self.assertEqual(listed['models'], [{'id': model['id'], 'name': 'Welle.step', 'volume': 145355.9}])
        self.assertEqual(listed['material_ref']['density'], 7.9)
        # kein geschlossener Körper (Volumen 0) erscheint nicht in der Liste
        self.call('patch', f'/orders/attachments/{model["id"]}/', {'volume': 0})
        self.assertEqual(self.call('get', '/orders/')[0]['models'], [])
        # Wiederholauftrag übernimmt die Werte
        self.call('patch', f'/orders/attachments/{model["id"]}/', {'volume': 1000})
        repeated = self.call('post', f'/orders/{order["id"]}/repeat/', {})
        self.assertEqual(repeated['attachments'][0]['volume'], 1000)
        self.assertEqual(repeated['material_ref']['label'], '1.4301 X5CrNi18-10')

    def test_material_list(self):
        """Standard-Werkstoffliste, eigene Werkstoffe und Zuordnung im Auftrag"""
        listed = self.call('get', '/materials/')
        self.assertGreater(len(listed), 60)
        self.assertEqual({m['group'] for m in listed} - {'other'},
                         {'steel', 'tool_steel', 'stainless', 'cast', 'aluminium', 'copper', 'titanium', 'plastic'})
        self.assertTrue(all(m['builtin'] for m in listed))
        # Zuordnung über Werkstoffnummer, Kurzname oder alte Bezeichnung
        for text, label in [('C45', '1.0503 C45'), ('V2A', '1.4301 X5CrNi18-10'), ('AlMgSi1', '3.2315 EN AW-6082'),
                            ('GGG40', 'EN-JS1030 EN-GJS-400-15'), ('Ms58', '2.0401 CuZn39Pb3'),
                            ('POM-C schwarz', 'POM-C'), ('42CrMo4+QT', '1.7225 42CrMo4'), ('1.7225 vergütet', '1.7225 42CrMo4'),
                            ('Holz', None)]:
            order = self.create_order(material=text)
            self.assertEqual(order['material_ref'] and order['material_ref']['label'], label, text)
        # eigener Werkstoff
        own = self.call('post', '/materials/', {'group': 'plastic', 'name': ' PA12 ', 'aliases': 'Polyamid 12, ,',
                                                'density': 1.01})
        self.assertEqual((own['label'], own['aliases'], own['builtin']), ('PA12', 'Polyamid 12', False))
        self.call('post', '/materials/', {'group': 'plastic', 'name': 'pa12', 'density': 1}, status=400)
        self.call('post', '/materials/', {'group': 'quatsch', 'name': 'X', 'density': 1}, status=400)
        self.call('post', '/materials/', {'name': 'X', 'density': 0}, status=422)
        # ausgewählt per id – der Text wird aus der Liste übernommen, wenn leer
        order = self.create_order(material_id=own['id'])
        self.assertEqual((order['material'], order['material_ref']['density']), ('PA12', 1.01))
        self.assertEqual(self.call('get', '/materials/')[-1]['order_count'], 1)
        own = self.call('put', f"/materials/{own['id']}/", {'group': 'plastic', 'name': 'PA12', 'density': 1.02})
        self.assertEqual(self.call('get', f"/orders/{order['id']}/")['material_ref']['density'], 1.02)
        self.call('delete', f"/materials/{own['id']}/")
        order = self.call('get', f"/orders/{order['id']}/")
        self.assertEqual((order['material'], order['material_ref']), ('PA12', None))
        # gelöschte Standardwerkstoffe wiederherstellen
        c45 = next(m for m in listed if m['name'] == 'C45')
        self.call('delete', f"/materials/{c45['id']}/")
        self.assertEqual(len(self.call('post', '/materials/restore/', {})), len(listed))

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


@override_settings(MEDIA_ROOT=MEDIA, SERVE_MEDIA_VIA_NGINX=False)
class ExampleOrderCommandTests(ApiTestCase):
    def test_creates_example_once(self):
        from io import StringIO

        from django.core.management import call_command

        from machines.models import CatalogTool

        call_command('beispiel_anlegen', stdout=StringIO())
        order = Order.objects.get(part_number='DEMO-1001')
        self.assertEqual(order.material_ref.label, '1.0503 C45')
        self.assertEqual(sorted(a.kind for a in order.attachments.all()), ['drawing', 'model'])
        self.assertTrue(all(a.file.size > 1000 for a in order.attachments.all()))
        program = order.programs.get()
        self.assertEqual(program.number, '1001')
        self.assertIn('M902', program.code)
        self.assertEqual([t['number'] for t in program.tooling], [1, 5, 7, 9])
        self.assertTrue(program.tooling[1]['live'])
        machine = program.machine
        self.assertTrue(machine.features['sub_spindle'])
        self.assertIn('M3', [c['code'] for c in machine.codes])
        # über die API abrufbar (Schemas passen)
        self.call('get', f'/orders/{order.id}/')
        self.call('get', f'/programs/{program.id}/')
        self.call('get', f'/machines/{machine.id}/')

        # zweiter Aufruf ändert nichts
        out = StringIO()
        call_command('beispiel_anlegen', stdout=out)
        self.assertIn('nichts geändert', out.getvalue())
        self.assertEqual(Order.objects.filter(part_number='DEMO-1001').count(), 1)
        self.assertEqual(Machine.objects.filter(name='Demo-Drehzentrum').count(), 1)
        self.assertEqual(CatalogTool.objects.filter(name='Bohrer Ø5 VHM').count(), 1)


def _amp(modified='1731237580'):
    """Kleine Datei im Aufbau einer DeMeet-*.amp: lesbares Manifest (UTF-16) plus Programmteil."""
    import io
    import zipfile
    manifest = ('<?xml version="1.0" encoding="UTF-16"?>\n<!-- AfDM, 1.5.7-6 -->\n<data><arr>'
                '<elem idx="0"><id>creationTime</id><wstring>1731237580</wstring></elem>'
                f'<elem idx="1"><id>modificationTime</id><wstring>{modified}</wstring></elem>'
                '<elem idx="6"><id>savePath</id><wstring>Z:\\DeMeet\\Teil.amp</wstring></elem>'
                '</arr><arr><elem><id>moduleId</id><uint>2</uint></elem></arr></data>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('__manifest__.xml', '\ufeff'.encode('utf-16-le') + manifest.encode('utf-16-le'))
        z.writestr('program.xml', b'<geheim/>')
    return buf.getvalue()


@override_settings(MEDIA_ROOT=MEDIA, SERVE_MEDIA_VIA_NGINX=False)
class MeasureProgramTests(ApiTestCase):
    def upload(self, url, filename, content, **form):
        response = self.client.post(url, {'file': SimpleUploadedFile(filename, content), 'profile_id': self.profile.id, **form})
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_versions_info_download_repeat_delete(self):
        import os
        from django.conf import settings
        order = self.call('post', '/orders/', {'title': 'Gehäuse', 'profile_id': self.profile.id})
        mp = self.upload(f"/api/orders/{order['id']}/measure-programs/", 'Gehaeuse Rohteil Optisch.amp', _amp())
        self.assertEqual(mp['name'], 'Gehaeuse Rohteil Optisch')
        v1 = mp['revisions'][0]
        self.assertEqual(v1['version'], 1)
        self.assertEqual(v1['info']['software'], 'AfDM 1.5.7-6')
        self.assertEqual(v1['info']['format'], 'DeMeet')
        self.assertEqual(v1['info']['save_path'], 'Z:\\DeMeet\\Teil.amp')
        self.assertTrue(v1['info']['modified'].startswith('2024-11-10'))
        self.assertEqual(v1['uploaded_by']['short'], 'MM')

        mp = self.upload(f"/api/orders/measure-programs/{mp['id']}/revisions/", 'Gehaeuse Rohteil Optisch.amp', _amp('1731300000'),
                         comment='Bohrung D8 ergänzt')
        self.assertEqual([r['version'] for r in mp['revisions']], [2, 1])
        self.assertEqual(mp['revisions'][0]['comment'], 'Bohrung D8 ergänzt')
        # beliebige andere Datei: wird verwaltet, aber nicht gelesen
        other = self.upload(f"/api/orders/{order['id']}/measure-programs/", 'Messung.txt', b'hallo', name='Calypso Flansch')
        self.assertEqual(other['name'], 'Calypso Flansch')
        self.assertEqual(other['revisions'][0]['info'], {})

        r = self.client.get(f"/api/orders/measure-revisions/{v1['id']}/file/")
        self.assertEqual(r.status_code, 200)
        self.assertIn('Gehaeuse Rohteil Optisch.amp', r['Content-Disposition'])
        self.assertEqual(b''.join(r.streaming_content), _amp())

        detail = self.call('get', f"/orders/{order['id']}/")
        self.assertEqual(len(detail['measure_programs']), 2)
        # Wiederholauftrag nimmt alle Versionen mit, die Dateien werden mitbenutzt
        rep = self.call('post', f"/orders/{order['id']}/repeat/", {'profile_id': self.profile.id})
        copied = next(m for m in rep['measure_programs'] if m['name'] == 'Gehaeuse Rohteil Optisch')
        self.assertEqual([r['version'] for r in copied['revisions']], [2, 1])

        # einzige Version nicht löschbar, sonst Version löschen; Datei bleibt, solange der Wiederholauftrag sie nutzt
        self.call('delete', f"/orders/measure-revisions/{other['revisions'][0]['id']}/", status=400)
        path = os.path.join(settings.MEDIA_ROOT, MeasureRevision.objects.get(id=v1['id']).file.name)
        mp = self.call('delete', f"/orders/measure-revisions/{v1['id']}/")
        self.assertEqual([r['version'] for r in mp['revisions']], [2])
        self.assertTrue(os.path.exists(path))
        self.call('delete', f"/orders/{rep['id']}/")
        self.assertFalse(os.path.exists(path))
        self.call('patch', f"/orders/measure-programs/{mp['id']}/", {'name': 'Gehäuse optisch', 'description': 'Aufspannung B'})
        self.call('delete', f"/orders/measure-programs/{mp['id']}/")
        self.assertEqual(len(self.call('get', f"/orders/{order['id']}/")['measure_programs']), 1)

    def test_documents(self):
        import os
        from django.conf import settings
        from .models import MeasureDocument
        order = self.call('post', '/orders/', {'title': 'Gehäuse', 'profile_id': self.profile.id})
        mp = self.upload(f"/api/orders/{order['id']}/measure-programs/", 'Teil.amp', _amp())
        mp = self.upload(f"/api/orders/measure-programs/{mp['id']}/revisions/", 'Teil.amp', _amp('1731300000'))
        v2 = mp['revisions'][0]
        url = f"/api/orders/measure-programs/{mp['id']}/documents/"
        r = self.client.post(url, {'files': [SimpleUploadedFile('Aufspannung.jpg', b'\xff\xd8bild'),
                                             SimpleUploadedFile('Protokoll.pdf', b'%PDF-1.4')],
                                   'profile_id': self.profile.id, 'comment': 'Erstmuster', 'revision_id': v2['id']})
        self.assertEqual(r.status_code, 200, r.content)
        docs = r.json()['documents']
        self.assertEqual(sorted(d['filename'] for d in docs), ['Aufspannung.jpg', 'Protokoll.pdf'])
        self.assertTrue(all(d['revision_id'] == v2['id'] and d['comment'] == 'Erstmuster' for d in docs))
        jpg = next(d for d in docs if d['filename'] == 'Aufspannung.jpg')
        self.assertEqual(jpg['content_type'], 'image/jpeg')
        # Bilder/PDF im Browser, HTML nur als Download
        r = self.client.get(f"/api/orders/measure-documents/{jpg['id']}/file/")
        self.assertEqual(r['Content-Type'], 'image/jpeg')
        self.assertTrue(r['Content-Disposition'].startswith('inline'))
        r = self.client.post(url, {'files': [SimpleUploadedFile('notiz.html', b'<script>alert(1)</script>')]})
        html = next(d for d in r.json()['documents'] if d['filename'] == 'notiz.html')
        r = self.client.get(f"/api/orders/measure-documents/{html['id']}/file/")
        self.assertEqual(r['Content-Type'], 'application/octet-stream')
        self.assertTrue(r['Content-Disposition'].startswith('attachment'))
        # fremde Version wird abgelehnt
        other = self.upload(f"/api/orders/{order['id']}/measure-programs/", 'Anders.amp', _amp())
        self.call('patch', f"/orders/measure-documents/{jpg['id']}/", {'revision_id': other['revisions'][0]['id']}, status=400)
        prog = self.call('patch', f"/orders/measure-documents/{jpg['id']}/", {'revision_id': 0, 'comment': 'Spannmittel'})
        doc = next(d for d in prog['documents'] if d['id'] == jpg['id'])
        self.assertEqual((doc['revision_id'], doc['comment']), (None, 'Spannmittel'))
        # Version löschen: Unterlage bleibt, gilt dann für das Programm
        pdf = next(d for d in prog['documents'] if d['filename'] == 'Protokoll.pdf')
        prog = self.call('delete', f"/orders/measure-revisions/{v2['id']}/")
        self.assertIsNone(next(d for d in prog['documents'] if d['id'] == pdf['id'])['revision_id'])
        # Wiederholauftrag übernimmt Unterlagen mit, Datei wird geteilt
        rep = self.call('post', f"/orders/{order['id']}/repeat/", {'profile_id': self.profile.id})
        copied = next(m for m in rep['measure_programs'] if m['name'] == 'Teil')
        self.assertEqual(len(copied['documents']), 3)
        path = os.path.join(settings.MEDIA_ROOT, MeasureDocument.objects.get(id=jpg['id']).file.name)
        self.call('delete', f"/orders/measure-programs/{mp['id']}/")
        self.assertTrue(os.path.exists(path))
        self.call('delete', f"/orders/{rep['id']}/")
        self.assertFalse(os.path.exists(path))

    def test_broken_zip_has_no_info(self):
        from .measure import read_info
        import io
        self.assertEqual(read_info(io.BytesIO(b'PK\x03\x04kaputt'), 'x.amp'), {})
