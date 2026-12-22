from django.db import models


class Sicherung(models.Model):
    """Platzhalter ohne Tabelle: sorgt nur für den Eintrag „Datensicherung“ im Django-Admin.

    Die Sicherungen selbst liegen auf dem NAS; gelesen und angestoßen werden sie über den
    Backup-Dienst (siehe service.py und backup/backup.sh).
    """

    class Meta:
        managed = False
        default_permissions = ()
        verbose_name = 'Datensicherung'
        verbose_name_plural = 'Datensicherung'
