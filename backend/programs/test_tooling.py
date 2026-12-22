from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase

from machines.models import CatalogTool, Machine, Tool
from orders.models import Order

from .tests import ApiTestCase


class ToolingApiTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.machine = Machine.objects.create(name='Drehbank', kind='lathe', template='O{nummer}\nM30')
        self.order = Order.objects.create(number='2026-001', title='Welle')

    def create(self, **extra):
        data = {'order_id': self.order.id, 'name': 'Welle', 'machine_id': self.machine.id,
                'profile_id': self.profile.id}
        data.update(extra)
        return self.call('post', '/programs/', data)

    def test_catalog_crud_and_usage(self):
        t = self.call('post', '/tools/', {'name': ' Bohrer D5 ', 'kind': 'drill', 'diameter': 5, 'live': True})
        self.assertEqual(t['name'], 'Bohrer D5')
        self.assertTrue(t['live'])
        self.call('post', '/tools/', {'name': 'X', 'kind': 'quatsch'}, status=400)
        self.call('post', f'/machines/{self.machine.id}/tools/',
                  {'number': 5, 'name': 'Bohrer D5', 'kind': 'drill', 'diameter': 5, 'live': True,
                   'catalog_id': t['id']})
        tools = self.call('get', '/tools/')
        self.assertEqual(tools[0]['usage_count'], 1)
        self.call('put', f"/tools/{t['id']}/", {'name': 'Bohrer D5 VHM', 'kind': 'drill', 'diameter': 5})
        self.call('delete', f"/tools/{t['id']}/")
        self.assertIsNone(Tool.objects.get().catalog_id)

    def test_new_program_gets_base_tooling_and_copies_keep_it(self):
        Tool.objects.create(machine=self.machine, number=1, name='Schruppen', kind='turning', corner_radius=0.8)
        Tool.objects.create(machine=self.machine, number=5, name='Bohrer D5', kind='drill', diameter=5, live=True)
        p = self.create()
        self.assertEqual([s['number'] for s in p['tooling']], [1, 5])
        self.assertEqual(p['tooling'][0]['offset'], 1)
        self.assertTrue(p['tooling'][1]['live'])
        # eigener Rüstplan wird gespeichert (sortiert), doppelte Plätze abgelehnt
        slots = [{'number': 7, 'name': 'Stecher 3mm', 'kind': 'grooving', 'notes': 'Ausspannlänge 40'},
                 {'number': 2, 'offset': 12, 'name': 'Schlichten', 'kind': 'turning'}]
        upd = dict(name='Welle', machine_id=self.machine.id, code='T0212', base_version=p['version'], tooling=slots)
        p = self.call('put', f"/programs/{p['id']}/", upd)
        self.assertEqual([s['number'] for s in p['tooling']], [2, 7])
        self.assertEqual(p['tooling'][1]['notes'], 'Ausspannlänge 40')
        upd.update(base_version=p['version'], tooling=slots + [{'number': 7, 'name': 'doppelt'}])
        self.call('put', f"/programs/{p['id']}/", upd, status=400)
        copy = self.call('post', f"/programs/{p['id']}/duplicate/", {})
        self.assertEqual(copy['tooling'], p['tooling'])
        repeat = self.call('post', f'/orders/{self.order.id}/repeat/', {})
        self.assertEqual(repeat['programs'][0]['tooling'], p['tooling'])
        # Quellen zum Kopieren: nur Programme mit Rüstplan, Suche über Auftrag
        src = self.call('get', f"/programs/tooling-sources/?q=2026-001&exclude={p['id']}")
        self.assertNotIn(p['id'], [s['id'] for s in src])
        self.assertTrue(all(s['tooling'] for s in src))

    def test_program_without_machine_has_empty_tooling(self):
        p = self.create(machine_id=None)
        self.assertEqual(p['tooling'], [])


class ToolingMigrationTests(TransactionTestCase):
    before = [('machines', '0002_machine_config'), ('programs', '0004_program_order_required')]
    after = [('machines', '0003_tool_catalog'), ('programs', '0005_program_tooling')]

    def test_machine_tools_go_to_catalog_and_programs_get_tooling(self):
        executor = MigrationExecutor(connection)
        executor.migrate(self.before)
        apps = executor.loader.project_state(self.before).apps
        M = apps.get_model('machines', 'Machine')
        T = apps.get_model('machines', 'Tool')
        O = apps.get_model('orders', 'Order')
        P = apps.get_model('programs', 'Program')
        lathe = M.objects.create(name='Drehbank', kind='lathe')
        lathe2 = M.objects.create(name='Drehbank 2', kind='lathe')
        T.objects.create(machine=lathe, number=1, name='Schruppen', kind='turning')
        T.objects.create(machine=lathe, number=3, name='Bohrer D5 angetrieben', kind='drill', diameter=5)
        T.objects.create(machine=lathe2, number=4, name='Schruppen', kind='turning')
        order = O.objects.create(number='1', title='A')
        code = 'T0101 (SCHRUPPEN)\nG0 X10\n(T0909 IM KOMMENTAR)\nT0303\nT0707 (STECHER)\nT0101\nM30'
        p = P.objects.create(order=order, name='A', machine=lathe, code=code)

        executor = MigrationExecutor(connection)
        executor.migrate(self.after)
        self.assertEqual(CatalogTool.objects.count(), 2)  # „Schruppen“ nur einmal
        drill = Tool.objects.get(number=3)
        self.assertTrue(drill.live)
        self.assertEqual(drill.catalog.diameter, 5)
        # Modell im Stand nach der Migration (spätere Felder gibt es in dieser Datenbank noch nicht)
        Program = executor.loader.project_state(self.after).apps.get_model('programs', 'Program')
        tooling = Program.objects.get(id=p.id).tooling
        self.assertEqual([(s['number'], s['offset']) for s in tooling], [(1, 1), (3, 3), (7, 7)])
        self.assertEqual(tooling[1]['catalog_id'], drill.catalog_id)
        self.assertEqual(tooling[2]['name'], 'STECHER')
        self.assertEqual(Tool.objects.count(), 3)  # Grundbelegung bleibt


class SnippetMachinesMigrationTests(TransactionTestCase):
    before = [('programs', '0007_bausteine')]
    after = [('programs', '0008_bausteine_mehrere_maschinen')]

    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(executor.loader.graph.leaf_nodes())

    def test_single_machine_becomes_list(self):
        executor = MigrationExecutor(connection)
        executor.migrate(self.before)
        apps = executor.loader.project_state(self.before).apps
        M = apps.get_model('machines', 'Machine')
        S = apps.get_model('programs', 'Snippet')
        lathe = M.objects.create(name='Drehbank', kind='lathe')
        own = S.objects.create(name='Eigen', code='M30', machine=lathe)
        general = S.objects.create(name='Allgemein', code='M30')

        executor = MigrationExecutor(connection)
        executor.migrate(self.after)
        S = executor.loader.project_state(self.after).apps.get_model('programs', 'Snippet')
        self.assertEqual(list(S.objects.get(id=own.id).machines.values_list('id', flat=True)), [lathe.id])
        self.assertEqual(S.objects.get(id=general.id).machines.count(), 0)
        self.assertGreater(S.objects.exclude(key='').count(), 0)  # Standardbausteine aus 0007
