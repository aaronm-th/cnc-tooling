from django.db import migrations


def remove_all(apps, schema_editor):
    """Bisherige Bausteine (Standardliste mit {…}-Platzhaltern) entfernen – ab jetzt nur noch eigene mit „??“-Feldern."""
    apps.get_model('programs', 'Snippet').objects.all().delete()


class Migration(migrations.Migration):
    # Nur löschen – das Feld fällt erst in 0012 weg: PostgreSQL erlaubt kein ALTER TABLE
    # in derselben Transaktion wie das Löschen („pending trigger events“).

    dependencies = [
        ("programs", "0010_uebertragungen"),
    ]

    operations = [
        migrations.RunPython(remove_all, migrations.RunPython.noop),
    ]
