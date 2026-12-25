from django.db import migrations

OLD = {
    'name': 'Bohrbild stirnseitig G83 (4 × 90°)',
    'code': 'G00 X{Lochkreis Ø:50.} Z{Anfahren Z:5.} C0.\n'
            'G83 X{Lochkreis Ø:50.} C0. Z{Bohrtiefe Z:-15.} R{R-Ebene (inkr.):-2.} Q{Zustellung (µm):3000} F{Vorschub (mm/min):120.}\n'
            'C90.\nC180.\nC270.\nG80',
    'description': '',
}
NEW = {
    'name': 'Bohrbild stirnseitig G83 (Lochkreis, n Bohrungen)',
    'code': '({Anzahl Bohrungen:4} BOHRUNGEN AUF LK D{Lochkreis Ø:50.})\n'
            'G00 X{Lochkreis Ø:50.} Z{Anfahren Z:5.} C{Startwinkel C:0.}\n'
            'G83 X{Lochkreis Ø:50.} C{Startwinkel C:0.} Z{Bohrtiefe Z:-15.} R{R-Ebene (inkr.):-2.} Q{Zustellung (µm):3000} F{Vorschub (mm/min):120.}\n'
            '{*Anzahl Bohrungen - 1}C{=Startwinkel C + i * 360 / Anzahl Bohrungen}\n'
            'G80',
    'description': 'Gleichmäßig verteilte Bohrungen auf dem Lochkreis. G83 ist modal: Jeder folgende C-Satz bohrt mit '
                   'denselben Z, R, Q und F, bis G80 den Zyklus aufhebt.',
}


def swap(src, dst):
    def run(apps, schema_editor):
        # nur den unveränderten Standardbaustein ersetzen – selbst angepasste bleiben, wie sie sind
        apps.get_model('programs', 'Snippet').objects.filter(key='live_g83', code=src['code']).update(**dst)
    return run


class Migration(migrations.Migration):

    dependencies = [("programs", "0008_bausteine_mehrere_maschinen")]

    operations = [migrations.RunPython(swap(OLD, NEW), swap(NEW, OLD))]
