from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("programs", "0011_bausteine_nur_eigene"),
    ]

    operations = [
        migrations.RemoveField(model_name="snippet", name="key"),
    ]
