import json

from django.test import TestCase

from machines.models import Machine
from orders.models import Order
from profiles.models import Profile

from .models import Program, Revision


class ApiTestCase(TestCase):
    def call(self, method, url, data=None, status=200):
        kwargs = {'content_type': 'application/json'}
        if data is not None:
            kwargs['data'] = json.dumps(data)
        response = getattr(self.client, method)(f'/api{url}', **kwargs)
        self.assertEqual(response.status_code, status, response.content)
        return response.json() if response['Content-Type'].startswith('application/json') else response

    def setUp(self):
        self.profile = Profile.objects.create(name='Max Muster', short='MM')


class MachineApiTests(ApiTestCase):
    def test_create_machine_fills_default_template(self):
        m = self.call('post', '/machines/', {'name': 'Spinner TC', 'kind': 'lathe', 'file_extension': 'NC'})
        self.assertEqual(m['file_extension'], '.NC')
        self.assertIn('O{nummer}', m['template'])
        self.assertEqual(m['tools'], [])

    def test_tool_numbers_unique_per_machine(self):
        m = self.call('post', '/machines/', {'name': 'DMG', 'kind': 'mill'})
        self.call('post', f"/machines/{m['id']}/tools/", {'number': 1, 'name': 'Planfräser D50', 'kind': 'mill', 'diameter': 50})
        self.call('post', f"/machines/{m['id']}/tools/", {'number': 1, 'name': 'Doppelt', 'kind': 'mill'}, status=400)
        m = self.call('get', f"/machines/{m['id']}/")
        self.assertEqual(len(m['tools']), 1)


class ProgramApiTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.machine = Machine.objects.create(name='Drehbank', kind='lathe', template='O{nummer} ({name})\n(VON {kuerzel})\nM30')
        self.order = Order.objects.create(number='2026-001', title='Welle', part_number='Z-123', material='C45')

    def create(self, **extra):
        data = {'order_id': self.order.id, 'name': 'Welle', 'machine_id': self.machine.id, 'profile_id': self.profile.id,
                'stock': {'shape': 'cylinder', 'd': 40, 'l': 100}}
        data.update(extra)
        return self.call('post', '/programs/', data)

    def test_create_uses_template_and_numbers(self):
        p = self.create()
        self.assertEqual(p['number'], '1000')
        self.assertEqual(p['code'], 'O1000 (WELLE)\n(VON MM)\nM30')
        self.assertEqual(self.create()['number'], '1001')
        self.assertEqual(Revision.objects.count(), 2)

    def test_tooling_accepts_empty_number_fields(self):
        # leere Zahlenfelder im Rüstplan-Formular kommen als "" an
        slot = {'number': 3, 'offset': '', 'name': 'Bohrstange', 'kind': 'boring', 'diameter': '', 'corner_radius': ''}
        p = self.create(tooling=[slot])
        self.assertEqual(p['tooling'][0]['diameter'], 0)
        self.assertEqual(p['tooling'][0]['corner_radius'], 0)
        self.assertIsNone(p['tooling'][0]['offset'])
        self.call('post', '/programs/', {'order_id': self.order.id, 'name': 'X', 'tooling': [{**slot, 'diameter': 'abc'}]}, status=422)

    def test_create_with_own_code_and_o_prefix(self):
        p = self.create(number='o4711', code='G0 X10')
        self.assertEqual(p['number'], '4711')
        self.assertEqual(p['code'], 'G0 X10')

    def test_update_conflict_and_revisions(self):
        p = self.create()
        payload = {**p, 'machine_id': self.machine.id, 'code': 'G0 X1', 'base_version': 1, 'profile_id': self.profile.id}
        updated = self.call('put', f"/programs/{p['id']}/", payload)
        self.assertEqual(updated['version'], 2)
        # Zweiter Speicherversuch auf Basis der alten Version -> Konflikt
        self.call('put', f"/programs/{p['id']}/", payload, status=409)
        # Nur Metadaten geändert -> keine neue Revision
        self.call('put', f"/programs/{p['id']}/", {**payload, 'base_version': 2, 'name': 'Welle 2'})
        revisions = self.call('get', f"/programs/{p['id']}/revisions/")
        self.assertEqual([r['version'] for r in revisions], [2, 1])
        rev = self.call('get', f"/programs/revisions/{revisions[-1]['id']}/")
        self.assertIn('O1000', rev['code'])

    def test_download_uses_crlf_and_extension(self):
        self.machine.file_extension = '.MPF'
        self.machine.save()
        p = self.create(code='G0 X1\nM30\n\n')
        response = self.call('get', f"/programs/{p['id']}/download/")
        self.assertEqual(response.content, b'G0 X1\r\nM30\r\n')
        self.assertIn('O1000.MPF', response['Content-Disposition'])

    def test_duplicate_and_machine_delete_keeps_program(self):
        p = self.create()
        copy = self.call('post', f"/programs/{p['id']}/duplicate/", {'profile_id': self.profile.id})
        self.assertEqual(copy['number'], '1001')
        self.assertEqual(copy['status'], 'draft')
        self.machine.delete()
        self.assertEqual(Program.objects.filter(machine__isnull=True).count(), 2)

    def test_part_setup_saved_and_copied(self):
        """Lage des 3D-Modells in der Simulation: gespeichert, beim Kopieren übernommen, im Wiederholauftrag automatisch"""
        p = self.create()
        self.assertEqual((p['part']['attachment_id'], p['part']['show'], p['part']['ref_z']), (None, True, 'max'))
        part = {**p['part'], 'attachment_id': 5, 'flip': True, 'turn': 90, 'dz': -1.5}
        payload = {**p, 'machine_id': self.machine.id, 'base_version': 1, 'profile_id': self.profile.id, 'part': part}
        updated = self.call('put', f"/programs/{p['id']}/", payload)
        self.assertEqual((updated['part']['flip'], updated['part']['turn'], updated['part']['dz']), (True, 90, -1.5))
        # ohne part (z. B. ältere Oberfläche) bleibt die Einstellung
        payload = {**payload, 'base_version': updated['version'], 'name': 'Welle 2'}
        del payload['part']
        self.assertTrue(self.call('put', f"/programs/{p['id']}/", payload)['part']['flip'])
        self.call('put', f"/programs/{p['id']}/", {**payload, 'part': {**part, 'up': 'quer'}}, status=422)
        copy = self.call('post', f"/programs/{p['id']}/duplicate/", {'profile_id': self.profile.id})
        self.assertEqual(copy['part']['attachment_id'], 5)
        repeated = self.call('post', f'/orders/{self.order.id}/repeat/', {})
        program = self.call('get', f"/programs/{repeated['programs'][0]['id']}/")
        self.assertEqual((program['part']['attachment_id'], program['part']['flip']), (None, True))

    def test_template_uses_order_data(self):
        self.machine.template = 'O{nummer} ({teil})\n({auftrag} {teilenummer} {material})'
        self.machine.save()
        p = self.create()
        self.assertEqual(p['code'], 'O1000 (WELLE)\n(2026-001 Z-123 C45)')
        self.assertEqual(p['order']['number'], '2026-001')
        self.assertEqual(p['position'], 10)
        self.assertEqual(self.create()['position'], 20)

    def test_mazatrol_sheet_revisions(self):
        sheet = {'units': [{'type': 'MATERIAL', 'params': {'MAT': 'C45'}}]}
        p = self.create(kind='mazatrol', sheet=sheet)
        self.assertEqual(p['kind'], 'mazatrol')
        self.assertEqual(p['code'], '')
        self.assertEqual(p['unit_count'], 1)
        payload = {**p, 'machine_id': self.machine.id, 'base_version': 1, 'profile_id': self.profile.id,
                   'sheet': {'units': sheet['units'] + [{'type': 'BAR', 'params': {}}]}}
        self.call('put', f"/programs/{p['id']}/", payload)
        # unverändert speichern -> keine neue Revision
        self.call('put', f"/programs/{p['id']}/", {**payload, 'base_version': 2})
        revisions = self.call('get', f"/programs/{p['id']}/revisions/")
        self.assertEqual([r['line_count'] for r in revisions], [2, 1])
        rev = self.call('get', f"/programs/revisions/{revisions[0]['id']}/")
        self.assertEqual(rev['sheet']['units'][1]['type'], 'BAR')
        self.call('get', f"/programs/{p['id']}/download/", status=400)


class SnippetApiTests(ApiTestCase):
    def test_standard_snippets_seeded_and_restorable(self):
        from .snippets import standard
        items = self.call('get', '/snippets/')
        self.assertEqual(len(items), len(standard()))
        self.assertTrue(all(s['builtin'] for s in items))
        face = next(s for s in items if s['key'] == 'lathe_face')
        self.call('delete', f"/snippets/{face['id']}/")
        changed = next(s for s in items if s['key'] == 'lathe_end')
        self.call('put', f"/snippets/{changed['id']}/", {**changed, 'name': 'Ende eigen', 'code': 'M30'})
        items = self.call('post', '/snippets/restore/')
        self.assertEqual(len(items), len(standard()))
        self.assertEqual(next(s for s in items if s['key'] == 'lathe_end')['name'], 'Ende eigen')  # bleibt geändert
        reset = self.call('post', f"/snippets/{changed['id']}/reset/")
        self.assertEqual(reset['name'], 'Programmende')

    def test_own_snippet_validation(self):
        m1 = Machine.objects.create(name='Spinner 1', kind='lathe')
        m2 = Machine.objects.create(name='Spinner 2', kind='lathe')
        mill = Machine.objects.create(name='DMG', kind='mill')
        s = self.call('post', '/snippets/', {'name': 'Rückzug', 'group': 'other', 'kind': 'lathe', 'machine_ids': [m2.id, m1.id, m1.id],
                                             'code': 'G00 X{X:200.} Z{Z:200.}\r\n'})
        self.assertFalse(s['builtin'])
        self.assertEqual(s['code'], 'G00 X{X:200.} Z{Z:200.}')
        self.assertEqual(s['machine_ids'], [m1.id, m2.id])
        self.assertGreater(s['position'], 0)
        # Fräsmaschine passt nicht zu einem Dreh-Baustein, unbekannte Maschine
        self.call('put', f"/snippets/{s['id']}/", {**s, 'machine_ids': [m1.id, mill.id]}, status=400)
        self.call('put', f"/snippets/{s['id']}/", {**s, 'machine_ids': [9999]}, status=400)
        s = self.call('put', f"/snippets/{s['id']}/", {**s, 'machine_ids': [m1.id]})
        self.assertEqual(s['machine_ids'], [m1.id])
        self.call('post', '/snippets/', {'name': 'kaputt', 'code': 'G00 X{X:200.'}, status=400)
        self.call('post', '/snippets/', {'name': 'leer', 'code': 'G00 X{:1}'}, status=400)
        self.call('post', '/snippets/', {'name': 'x', 'group': 'gibtsnicht', 'code': 'M30'}, status=400)
        self.assertEqual(self.call('post', '/snippets/', {'name': 'x', 'code': 'M30'})['machine_ids'], [])
        m1.delete()  # Maschine weg -> Baustein gilt wieder für alle
        own = [x for x in self.call('get', '/snippets/') if x['name'] == 'Rückzug'][0]
        self.assertEqual(own['machine_ids'], [])

    def test_standard_placeholders_are_valid(self):
        from .snippets import check_code, standard
        for s in standard():
            self.assertIsNone(check_code(s['code']), s['key'])

    def test_bohrbild_migration_matches_standard(self):
        """Die Migration setzt genau den Standardbaustein aus der JSON-Datei ein."""
        import importlib
        from .snippets import standard
        mig = importlib.import_module('programs.migrations.0009_bohrbild_anzahl')
        s = next(x for x in standard() if x['key'] == 'live_g83')
        self.assertEqual({k: s[k] for k in mig.NEW}, mig.NEW)
