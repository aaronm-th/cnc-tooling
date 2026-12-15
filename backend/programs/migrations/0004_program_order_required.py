import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    """Schritt 3: Teiledaten liegen jetzt am Auftrag, jedes Programm gehört zu einem Auftrag."""

    dependencies = [
        ("orders", "0001_initial"),
        ("programs", "0003_programs_to_orders"),
    ]

    operations = [
        migrations.RemoveField(model_name="program", name="customer"),
        migrations.RemoveField(model_name="program", name="material"),
        migrations.RemoveField(model_name="program", name="part_number"),
        migrations.AlterField(
            model_name="program",
            name="order",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE, related_name="programs", to="orders.order",
            ),
        ),
    ]
