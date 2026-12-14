import json

from django.test import TestCase

from machines.models import Machine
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

    def create(self, **extra):
        data = {'name': 'Welle', 'machine_id': self.machine.id, 'profile_id': self.profile.id,
                'stock': {'shape': 'cylinder', 'd': 40, 'l': 100}}
        data.update(extra)
        return self.call('post', '/programs/', data)

    def test_create_uses_template_and_numbers(self):
        p = self.create()
        self.assertEqual(p['number'], '1000')
        self.assertEqual(p['code'], 'O1000 (WELLE)\n(VON MM)\nM30')
        self.assertEqual(self.create()['number'], '1001')
        self.assertEqual(Revision.objects.count(), 2)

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

    def test_list_search_and_archive(self):
        self.create(name='Flansch', part_number='Z-123')
        archived = self.create(name='Alt', status='archived')
        self.assertEqual([p['name'] for p in self.call('get', '/programs/?q=z-123')], ['Flansch'])
        self.assertNotIn(archived['id'], [p['id'] for p in self.call('get', '/programs/')])
        self.assertEqual(len(self.call('get', '/programs/?status=archived')), 1)
        self.assertEqual(len(self.call('get', '/programs/?q=O1000')), 1)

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
