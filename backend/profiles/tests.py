from django.contrib.auth import get_user_model
from django.test import TestCase

from .models import Profile


class ProfileAdminTests(TestCase):
    def setUp(self):
        self.client.force_login(get_user_model().objects.create_superuser('chef', password='pw'))

    def test_create_profile_in_admin_short_from_name(self):
        response = self.client.post('/admin/profiles/profile/add/', {'name': 'Max Mustermann', 'short': '', 'color': '#dc2626'})
        self.assertEqual(response.status_code, 302)
        p = Profile.objects.get()
        self.assertEqual((p.short, p.color), ('MM', '#dc2626'))

    def test_add_form_has_color_picker(self):
        self.assertContains(self.client.get('/admin/profiles/profile/add/'), 'type="color"')
