from django.db import models


class Profile(models.Model):
    """Mitarbeiter-Profil ohne Passwort ("Wer arbeitet gerade?").

    Dient nur dazu, Programme und Revisionen einem Bearbeiter zuzuordnen.
    """

    name = models.CharField(max_length=100)
    short = models.CharField('Kürzel', max_length=4)
    color = models.CharField(max_length=20, default='#2563eb')  # Hex-Farbe für das Kürzel
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']
        verbose_name = 'Profil'
        verbose_name_plural = 'Profile'

    def __str__(self):
        return f'{self.name} ({self.short})'
