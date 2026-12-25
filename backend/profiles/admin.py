from django import forms
from django.contrib import admin

from .models import Profile


def short_from_name(name: str) -> str:
    """Kürzel wie in der App: „Max Mustermann“ → MM, „Max“ → MA"""
    parts = name.split()
    short = parts[0][0] + parts[-1][0] if len(parts) > 1 else (parts[0][:2] if parts else '')
    return short.upper()


class ProfileForm(forms.ModelForm):
    class Meta:
        model = Profile
        fields = ('name', 'short', 'color')
        widgets = {'color': forms.TextInput(attrs={'type': 'color'})}
        help_texts = {
            'name': 'Erscheint in der App als Ersteller/Bearbeiter von Aufträgen und Programmen.',
            'short': 'Leer lassen: wird aus dem Namen gebildet (z. B. MM).',
        }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields['short'].required = False

    def clean_short(self):
        short = (self.cleaned_data.get('short') or '').strip().upper()
        return short or short_from_name(self.cleaned_data.get('name', ''))


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    form = ProfileForm
    list_display = ('name', 'short', 'color', 'created_at')
    search_fields = ('name', 'short')
