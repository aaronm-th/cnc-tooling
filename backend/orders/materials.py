"""Werkstoffliste: gängige Werkstoffe mit Dichte (für das Gewicht aus dem 3D-Modell) und Zuordnung von Freitext."""
import re

GROUPS = {
    'steel': 'Stahl',
    'tool_steel': 'Werkzeugstahl',
    'stainless': 'Edelstahl',
    'cast': 'Guss',
    'aluminium': 'Aluminium',
    'copper': 'Kupfer, Messing, Bronze',
    'titanium': 'Titan',
    'plastic': 'Kunststoff',
    'other': 'Sonstige',
}

# (Gruppe, Werkstoffnummer, Kurzname, weitere/alte Bezeichnungen, Dichte g/cm³)
STANDARD = [
    # Bau-, Vergütungs-, Einsatz- und Automatenstähle
    ('steel', '1.0038', 'S235JR', 'St37-2, RSt37-2', 7.85),
    ('steel', '1.0570', 'S355J2', 'St52-3', 7.85),
    ('steel', '1.0401', 'C15', 'Ck15', 7.85),
    ('steel', '1.0503', 'C45', '', 7.85),
    ('steel', '1.1191', 'C45E', 'Ck45', 7.85),
    ('steel', '1.0715', '11SMn30', '9SMn28', 7.85),
    ('steel', '1.0718', '11SMnPb30', '9SMnPb28', 7.85),
    ('steel', '1.0736', '11SMn37', '9SMn36', 7.85),
    ('steel', '1.7131', '16MnCr5', '', 7.85),
    ('steel', '1.7035', '41Cr4', '', 7.85),
    ('steel', '1.7225', '42CrMo4', '', 7.85),
    ('steel', '1.6582', '34CrNiMo6', '', 7.85),
    ('steel', '1.5752', '15NiCr13', '', 7.85),
    # Werkzeugstähle
    ('tool_steel', '1.2312', '40CrMnMoS8-6', '', 7.85),
    ('tool_steel', '1.2311', '40CrMnMo7', 'P20', 7.85),
    ('tool_steel', '1.2842', '90MnCrV8', 'O2', 7.85),
    ('tool_steel', '1.2379', 'X153CrMoV12', 'D2', 7.70),
    ('tool_steel', '1.2343', 'X37CrMoV5-1', 'H11', 7.80),
    ('tool_steel', '1.2344', 'X40CrMoV5-1', 'H13', 7.80),
    ('tool_steel', '1.2767', '45NiCrMo16', '', 7.85),
    ('tool_steel', '1.3343', 'HS6-5-2C', 'HSS, M2', 8.12),
    # Nichtrostende Stähle
    ('stainless', '1.4301', 'X5CrNi18-10', 'V2A, AISI 304', 7.90),
    ('stainless', '1.4305', 'X8CrNiS18-9', 'AISI 303', 7.90),
    ('stainless', '1.4307', 'X2CrNi18-9', 'AISI 304L', 7.90),
    ('stainless', '1.4401', 'X5CrNiMo17-12-2', 'AISI 316', 8.00),
    ('stainless', '1.4404', 'X2CrNiMo17-12-2', 'AISI 316L', 8.00),
    ('stainless', '1.4571', 'X6CrNiMoTi17-12-2', 'V4A, AISI 316Ti', 8.00),
    ('stainless', '1.4462', 'X2CrNiMoN22-5-3', 'Duplex', 7.80),
    ('stainless', '1.4542', 'X5CrNiCuNb16-4', '17-4PH', 7.80),
    ('stainless', '1.4104', 'X14CrMoS17', 'AISI 430F', 7.70),
    ('stainless', '1.4021', 'X20Cr13', 'AISI 420', 7.70),
    ('stainless', '1.4034', 'X46Cr13', '', 7.70),
    ('stainless', '1.4057', 'X17CrNi16-2', 'AISI 431', 7.70),
    # Guss
    ('cast', 'EN-JL1030', 'EN-GJL-200', 'GG20, GG-20, 0.6020', 7.15),
    ('cast', 'EN-JL1040', 'EN-GJL-250', 'GG25, GG-25, 0.6025', 7.20),
    ('cast', 'EN-JS1030', 'EN-GJS-400-15', 'GGG40, GGG-40, 0.7040', 7.10),
    ('cast', 'EN-JS1050', 'EN-GJS-500-7', 'GGG50, GGG-50, 0.7050', 7.10),
    ('cast', 'EN-JS1060', 'EN-GJS-600-3', 'GGG60, GGG-60, 0.7060', 7.20),
    ('cast', '1.0446', 'GE240', 'GS-C25, Stahlguss', 7.85),
    # Aluminium
    ('aluminium', '3.0255', 'EN AW-1050A', 'Al99,5', 2.70),
    ('aluminium', '3.1645', 'EN AW-2007', 'AlCuMgPb', 2.85),
    ('aluminium', '3.1325', 'EN AW-2017A', 'AlCu4MgSi, AlCuMg1', 2.79),
    ('aluminium', '3.3535', 'EN AW-5754', 'AlMg3', 2.67),
    ('aluminium', '3.3547', 'EN AW-5083', 'AlMg4,5Mn', 2.66),
    ('aluminium', '3.3206', 'EN AW-6060', 'AlMgSi, AlMgSi0,5', 2.70),
    ('aluminium', '3.3211', 'EN AW-6061', 'AlMg1SiCu', 2.70),
    ('aluminium', '3.2315', 'EN AW-6082', 'AlSi1MgMn, AlMgSi1', 2.70),
    ('aluminium', '3.4345', 'EN AW-7022', 'AlZn5Mg3Cu', 2.76),
    ('aluminium', '3.4365', 'EN AW-7075', 'AlZn5,5MgCu, AlZnMgCu1,5', 2.81),
    ('aluminium', '', 'EN AC-42100', 'AlSi7Mg0,3, Alu-Guss', 2.68),
    # Kupfer, Messing, Bronze
    ('copper', '2.0060', 'Cu-ETP', 'E-Cu, E-Cu58', 8.93),
    ('copper', '2.0040', 'Cu-OF', 'OF-Cu', 8.94),
    ('copper', '2.1293', 'CuCrZr', '', 8.91),
    ('copper', '2.0321', 'CuZn37', 'Ms63', 8.44),
    ('copper', '2.0360', 'CuZn40', 'Ms60', 8.41),
    ('copper', '2.0401', 'CuZn39Pb3', 'Ms58', 8.47),
    ('copper', '2.0402', 'CuZn40Pb2', '', 8.44),
    ('copper', '2.1020', 'CuSn6', '', 8.80),
    ('copper', '2.1030', 'CuSn8', '', 8.80),
    ('copper', 'CC493K', 'CuSn7Zn4Pb7-C', 'Rg7, CuSn7ZnPb, 2.1090', 8.80),
    ('copper', '2.0966', 'CuAl10Ni5Fe4', 'Mehrstoff-Aluminiumbronze', 7.60),
    # Titan
    ('titanium', '3.7035', 'Ti Grade 2', 'Reintitan', 4.51),
    ('titanium', '3.7165', 'Ti6Al4V', 'Grade 5', 4.43),
    # Kunststoffe
    ('plastic', '', 'POM-C', 'POM, Copolymer', 1.41),
    ('plastic', '', 'POM-H', 'Delrin', 1.43),
    ('plastic', '', 'PA6', 'Polyamid 6', 1.14),
    ('plastic', '', 'PA66', 'Polyamid 6.6', 1.14),
    ('plastic', '', 'PA6-G', 'Guss-Polyamid', 1.15),
    ('plastic', '', 'PA6 GF30', '', 1.36),
    ('plastic', '', 'PE-HD', 'PE300, HDPE', 0.95),
    ('plastic', '', 'PE-UHMW', 'PE1000', 0.93),
    ('plastic', '', 'PP', 'Polypropylen', 0.91),
    ('plastic', '', 'PVC-U', 'PVC', 1.42),
    ('plastic', '', 'PMMA', 'Acrylglas, Plexiglas', 1.19),
    ('plastic', '', 'PC', 'Polycarbonat', 1.20),
    ('plastic', '', 'PET', 'PETP', 1.39),
    ('plastic', '', 'ABS', '', 1.05),
    ('plastic', '', 'PVDF', '', 1.78),
    ('plastic', '', 'PTFE', 'Teflon', 2.17),
    ('plastic', '', 'PEEK', '', 1.31),
    ('plastic', '', 'PEEK GF30', '', 1.51),
]


def label(number: str, name: str) -> str:
    """Anzeige im Auftrag, z. B. „1.4301 X5CrNi18-10“ oder „POM-C“"""
    return f'{number} {name}'.strip()


def _norm(s: str) -> str:
    return re.sub(r'[\s\-_.,/]+', '', s).lower()


def find_material(text: str, materials):
    """Werkstoff zu einem Freitext („1.4301“, „C45“, „V2A“, „AlMgSi1“, „GG25“) – None, wenn nichts eindeutig passt."""
    text = (text or '').strip()
    if not text:
        return None
    whole = _norm(text)
    tokens = {_norm(t) for t in re.split(r'[\s/;()+]+', text) if t.strip()}
    for exact in (True, False):
        hits = []
        for m in materials:
            names = [m.number, m.name] + [a for a in (m.aliases or '').split(',')]
            keys = {_norm(n) for n in names if n.strip()}
            if exact and (whole in keys or _norm(label(m.number, m.name)) == whole):
                hits.append(m)
            elif not exact and (keys & tokens or (m.number and m.number in text)):
                hits.append(m)
        if len(hits) == 1:
            return hits[0]
        if hits:
            return None
    return None
