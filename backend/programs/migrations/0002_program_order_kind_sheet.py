import django.db.models.deletion
import programs.models
from django.db import migrations, models


class Migration(migrations.Migration):
    """Schritt 1: neue Felder (Auftrag zunächst optional, damit bestehende Programme übernommen werden können)."""

    dependencies = [
        ("orders", "0001_initial"),
        ("programs", "0001_initial"),
    ]

    operations = [
        migrations.AlterModelOptions(
            name="program",
            options={"ordering": ["position", "id"], "verbose_name": "Programm", "verbose_name_plural": "Programme"},
        ),
        migrations.AddField(
            model_name="program",
            name="kind",
            field=models.CharField(
                choices=[("nc", "NC-Programm (ISO/G-Code)"), ("mazatrol", "Mazatrol-Einrichteblatt")],
                default="nc", max_length=10,
            ),
        ),
        migrations.AddField(
            model_name="program",
            name="order",
            field=models.ForeignKey(
                null=True, on_delete=django.db.models.deletion.CASCADE, related_name="programs", to="orders.order",
            ),
        ),
        migrations.AddField(
            model_name="program",
            name="position",
            field=models.PositiveIntegerField(default=10),
        ),
        migrations.AddField(
            model_name="program",
            name="sheet",
            field=models.JSONField(blank=True, default=programs.models.default_sheet, verbose_name="Einrichteblatt"),
        ),
        migrations.AddField(
            model_name="revision",
            name="sheet",
            field=models.JSONField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name="program",
            name="name",
            field=models.CharField(max_length=150, verbose_name="Bezeichnung / Arbeitsgang"),
        ),
    ]
