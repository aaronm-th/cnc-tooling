"""NC-Bausteine: Gruppen und Maschinenarten.

Ein Baustein ist Code zum Einfügen im Editor. „??“ markiert Eingabefelder, die man nach dem Einfügen
mit Tab der Reihe nach ausfüllt – sonst wird der Code unverändert übernommen.
"""

GROUPS = {
    'start': 'Werkzeugwechsel & Programmanfang',
    'turning': 'Drehen',
    'grooving': 'Stechen & Abstechen',
    'drilling': 'Bohren',
    'thread': 'Gewinde',
    'milling': 'Fräsen',
    'live': 'Angetriebene Werkzeuge & C-Achse',
    'end': 'Programmende',
    'other': 'Sonstiges',
}
KINDS = {'': 'Drehen und Fräsen', 'lathe': 'Drehen', 'mill': 'Fräsen'}
