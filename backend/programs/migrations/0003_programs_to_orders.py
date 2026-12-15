from django.db import migrations

# Programmstatus -> Auftragsstatus für die Übernahme bestehender Daten
STATUS_MAP = {'draft': 'open', 'review': 'open', 'released': 'active', 'archived': 'archived'}


def forwards(apps, schema_editor):
    """Jedes bestehende Programm bekommt einen eigenen Auftrag mit seinen bisherigen Teiledaten."""
    Program = apps.get_model('programs', 'Program')
    Order = apps.get_model('orders', 'Order')
    counters = {}
    for program in Program.objects.filter(order__isnull=True).order_by('created_at', 'id'):
        year = program.created_at.year
        counters[year] = counters.get(year, 0) + 1
        order = Order.objects.create(
            number=f'{year}-{counters[year]:03d}',
            title=program.name,
            customer=program.customer,
            part_number=program.part_number,
            material=program.material,
            status=STATUS_MAP.get(program.status, 'open'),
            created_by_id=program.created_by_id,
            updated_by_id=program.updated_by_id,
        )
        # created_at ist auto_now_add -> nachträglich auf das Programmdatum setzen
        Order.objects.filter(id=order.id).update(created_at=program.created_at, updated_at=program.updated_at)
        Program.objects.filter(id=program.id).update(order=order)


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0001_initial"),
        ("programs", "0002_program_order_kind_sheet"),
    ]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
