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
        self.assertEqual(m['features']['channels'], 1)
        self.assertFalse(m['features']['sub_spindle'])
        self.assertTrue(m['features']['sub_z_mirror'])

    def test_axes_and_codes_are_normalized_and_saved(self):
        m = self.call('post', '/machines/', self.base(
            axes=[{'letter': 'x', 'name': 'Quer', 'role': 'x', 'min': -2, 'max': 400},
                  {'letter': 'C', 'name': 'Hauptspindel', 'role': 'c_main'}],
            codes=[{'code': 'm03', 'text': 'Spindel rechts', 'effect': 'spindle_cw'},
                   {'code': 'G12.10', 'text': 'Polar ein', 'effect': 'polar_on'}],
            features={'c_axis': True, 'live_tools': True, 'channels': 2},
        ))
        self.assertEqual([a['letter'] for a in m['axes']], ['X', 'C'])
        self.assertEqual([c['code'] for c in m['codes']], ['M3', 'G12.1'])
        self.assertTrue(m['features']['live_tools'])
        self.assertEqual(m['features']['channels'], 2)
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
