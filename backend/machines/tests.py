from programs.tests import ApiTestCase


class MachineConfigTests(ApiTestCase):
    def base(self, **extra):
        data = {'name': 'Integrex', 'kind': 'lathe'}
        data.update(extra)
        return data

    def test_defaults_are_empty(self):
        m = self.call('post', '/machines/', self.base())
        self.assertEqual(m['axes'], [])
        self.assertEqual(m['codes'], [])
        self.assertNotIn('channels', m['features'])
        self.assertNotIn('y_axis', m['features'])
        self.assertFalse(m['features']['sub_spindle'])
        self.assertTrue(m['features']['sub_z_mirror'])

    def test_axes_and_codes_are_normalized_and_saved(self):
        m = self.call('post', '/machines/', self.base(
            axes=[{'letter': 'x', 'name': 'Quer', 'role': 'x', 'min': -2, 'max': 400},
                  {'letter': 'C', 'name': 'Hauptspindel', 'role': 'c_main'}],
            codes=[{'code': 'm03', 'text': 'Spindel rechts', 'effect': 'spindle_cw'},
                   {'code': 'G12.10', 'text': 'Polar ein', 'effect': 'polar_on'}],
            features={'c_axis': True, 'live_tools': True, 'channels': 2, 'y_axis': True, 'b_axis': True},  # alte Angaben werden ignoriert
        ))
        self.assertEqual([a['letter'] for a in m['axes']], ['X', 'C'])
        self.assertEqual([c['code'] for c in m['codes']], ['M3', 'G12.1'])
        self.assertTrue(m['features']['live_tools'])
        self.assertNotIn('channels', m['features'])
        self.assertNotIn('c_axis', m['features'])
        m2 = self.call('put', f"/machines/{m['id']}/", self.base(axes=m['axes'], codes=m['codes'][:1]))
        self.assertEqual(len(m2['codes']), 1)
        self.assertEqual(m2['axes'][0]['max'], 400)

    def test_invalid_config_is_rejected(self):
        self.call('post', '/machines/', self.base(axes=[{'letter': 'X', 'role': 'x'}, {'letter': 'x', 'role': 'z'}]), status=400)
        self.call('post', '/machines/', self.base(axes=[{'letter': 'X', 'role': 'x', 'min': 5, 'max': 1}]), status=400)
        self.call('post', '/machines/', self.base(codes=[{'code': 'M3', 'effect': 'spindle_cw'},
                                                         {'code': 'M03', 'effect': 'info'}]), status=400)
        self.call('post', '/machines/', self.base(codes=[{'code': 'M3', 'effect': 'explode'}]), status=422)
        self.call('post', '/machines/', self.base(codes=[{'code': 'X3', 'effect': 'info'}]), status=422)
        self.call('post', '/machines/', self.base(axes=[{'letter': 'X', 'role': 'warp'}]), status=422)

    def test_code_can_select_spindle(self):
        m = self.call('post', '/machines/', self.base(codes=[
            {'code': 'G55', 'text': 'Gegenspindel', 'effect': 'builtin', 'spindle': 'sub'},
            {'code': 'M3', 'effect': 'spindle_cw'},
        ]))
        self.assertEqual([c.get('spindle') for c in m['codes']], ['sub', None])
        self.call('post', '/machines/', self.base(codes=[{'code': 'G55', 'effect': 'builtin', 'spindle': 'links'}]), status=422)

    def test_example_machine_file_is_valid(self):
        import json
        from pathlib import Path
        from django.conf import settings
        f = json.loads((Path(settings.BASE_DIR) / 'beispiel' / 'maschinen' / 'tsugami-tma8fe.maschine.json').read_text(encoding='utf-8'))
        data = {'name': f['name'], 'kind': f['kind'], 'control': f['control'], **f['machine'],
                'axes': f['axes'], 'codes': f['codes'], 'features': f['features']}
        m = self.call('post', '/machines/', data)
        self.assertEqual(len(m['codes']), len(f['codes']))
        self.assertEqual(next(c for c in m['codes'] if c['code'] == 'G55')['spindle'], 'sub')
        self.assertEqual((m['max_rpm'], m['max_live_rpm']), (5000, 10000))
