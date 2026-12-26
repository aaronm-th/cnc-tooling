import type { MachineAxis, MachineCode } from './machine.ts';

// Kurzreferenz der gängigen G- und M-Codes (Fanuc/ISO). Wird für Tooltips im Editor und die Hilfe genutzt.

export interface CodeInfo {
  code: string;
  text: string;
  /** nur für eine Maschinenart */
  only?: 'lathe' | 'mill';
  /** nur für Fanuc-Drehen System A bzw. B */
  system?: 'A' | 'B';
}

export const G_CODES: CodeInfo[] = [
  { code: 'G0', text: 'Eilgang (Positionieren, kein Schnitt)' },
  { code: 'G1', text: 'Gerade im Vorschub' },
  { code: 'G2', text: 'Kreisbogen im Uhrzeigersinn (I/J/K oder R)' },
  { code: 'G3', text: 'Kreisbogen gegen den Uhrzeigersinn (I/J/K oder R)' },
  { code: 'G4', text: 'Verweilzeit (X/U in s oder P in ms)' },
  { code: 'G7.1', text: 'Zylinderinterpolation (G7.1 C<Radius> ein, G7.1 C0 aus)', only: 'lathe' },
  { code: 'G12.1', text: 'Polarkoordinaten-Interpolation ein (Stirnseite fräsen, X/C)', only: 'lathe' },
  { code: 'G13.1', text: 'Polarkoordinaten-Interpolation aus', only: 'lathe' },
  { code: 'G17', text: 'Ebene XY (Fräsen)' },
  { code: 'G18', text: 'Ebene ZX (Drehen)' },
  { code: 'G19', text: 'Ebene YZ' },
  { code: 'G20', text: 'Maßeinheit Zoll' },
  { code: 'G21', text: 'Maßeinheit Millimeter' },
  { code: 'G28', text: 'Referenzpunkt anfahren (über Zwischenpunkt)' },
  { code: 'G32', text: 'Gewindeschneiden (Satz für Satz), F = Steigung', only: 'lathe' },
  { code: 'G33', text: 'Gewindeschneiden, F = Steigung' },
  { code: 'G40', text: 'Schneidenradius-/Fräserradiuskorrektur aus' },
  { code: 'G41', text: 'Radiuskorrektur links von der Kontur' },
  { code: 'G42', text: 'Radiuskorrektur rechts von der Kontur' },
  { code: 'G43', text: 'Werkzeuglängenkorrektur ein (H…)', only: 'mill' },
  { code: 'G49', text: 'Werkzeuglängenkorrektur aus', only: 'mill' },
  { code: 'G50', text: 'Drehzahlbegrenzung (S…) bzw. Koordinatensystem setzen', only: 'lathe', system: 'A' },
  { code: 'G53', text: 'Bewegung in Maschinenkoordinaten' },
  { code: 'G54', text: 'Nullpunktverschiebung 1 (G54–G59)' },
  { code: 'G68', text: 'Koordinatendrehung ein (X Y = Drehpunkt, R = Winkel in Grad)', only: 'mill' },
  { code: 'G69', text: 'Koordinatendrehung aus', only: 'mill' },
  { code: 'G70', text: 'Schlichtzyklus über Kontur P…Q…', only: 'lathe' },
  { code: 'G71', text: 'Längs-Schruppzyklus (1. Satz U=Zustellung R=Abheben, 2. Satz P Q U W F)', only: 'lathe' },
  { code: 'G72', text: 'Plan-Schruppzyklus (1. Satz W=Zustellung R=Abheben, 2. Satz P Q U W F)', only: 'lathe' },
  { code: 'G73', text: 'Konturparalleles Schruppen (Guss/Schmiedeteile)', only: 'lathe' },
  { code: 'G74', text: 'Drehen: Tieflochbohren in Z / Fräsen: Linksgewinde bohren' },
  { code: 'G75', text: 'Einstechzyklus in X (P = X-Zustellung, Q = Z-Versatz in µm)', only: 'lathe' },
  { code: 'G76', text: 'Drehen: Gewindezyklus (2 Sätze) / Fräsen: Feinbohren' },
  { code: 'G80', text: 'Bohrzyklus aus' },
  { code: 'G81', text: 'Bohren (Z = Tiefe, R = Sicherheitsebene)', only: 'mill' },
  { code: 'G82', text: 'Bohren mit Verweilzeit (P)', only: 'mill' },
  { code: 'G83', text: 'Tieflochbohren mit Spanbrechen (Q = Zustellung)' },
  { code: 'G84', text: 'Gewindebohren' },
  { code: 'G85', text: 'Reiben/Ausdrehen (Rückzug im Vorschub)' },
  { code: 'G87', text: 'Radial bohren (angetriebenes Werkzeug, Bohrachse X, Position Z/C)', only: 'lathe' },
  { code: 'G88', text: 'Radial gewindebohren (angetriebenes Werkzeug)', only: 'lathe' },
  { code: 'G89', text: 'Radial ausdrehen (angetriebenes Werkzeug)', only: 'lathe' },
  { code: 'G86', text: 'Ausdrehen (Spindelhalt, Rückzug im Eilgang)', only: 'mill' },
  { code: 'G89', text: 'Ausdrehen mit Verweilzeit', only: 'mill' },
  { code: 'G90', text: 'Drehen System A: Längsdrehzyklus / sonst: Absolutmaß' },
  { code: 'G91', text: 'Kettenmaß (inkremental)' },
  { code: 'G92', text: 'Drehen System A: Gewindezyklus / sonst: Koordinatensystem bzw. Drehzahlgrenze' },
  { code: 'G94', text: 'Drehen System A: Planzyklus / sonst: Vorschub mm/min' },
  { code: 'G95', text: 'Vorschub mm/Umdrehung' },
  { code: 'G96', text: 'Konstante Schnittgeschwindigkeit (S = vc in m/min)' },
  { code: 'G97', text: 'Konstante Drehzahl (S = 1/min)' },
  { code: 'G98', text: 'Drehen System A: Vorschub mm/min / Fräsen: Rückzug auf Ausgangsebene' },
  { code: 'G99', text: 'Drehen System A: Vorschub mm/U / Fräsen: Rückzug auf R-Ebene' },
];

export const M_CODES: CodeInfo[] = [
  { code: 'M0', text: 'Programmhalt' },
  { code: 'M1', text: 'Wahlweiser Halt' },
  { code: 'M2', text: 'Programmende' },
  { code: 'M3', text: 'Spindel ein, rechts' },
  { code: 'M4', text: 'Spindel ein, links' },
  { code: 'M5', text: 'Spindel aus' },
  { code: 'M6', text: 'Werkzeugwechsel', only: 'mill' },
  { code: 'M8', text: 'Kühlmittel ein' },
  { code: 'M9', text: 'Kühlmittel aus' },
  { code: 'M30', text: 'Programmende mit Rücksprung' },
  { code: 'M98', text: 'Unterprogrammaufruf (P…)' },
  { code: 'M99', text: 'Unterprogrammende' },
];

const ADDRESS: Record<string, string> = {
  X: 'X-Koordinate (Drehen: Durchmesser)',
  Y: 'Y-Koordinate',
  Z: 'Z-Koordinate',
  U: 'Drehen: X inkremental (Durchmesser)',
  W: 'Drehen: Z inkremental',
  I: 'Kreismittelpunkt in X (relativ)',
  J: 'Kreismittelpunkt in Y (relativ)',
  K: 'Kreismittelpunkt in Z (relativ) / Wiederholungen',
  R: 'Radius bzw. Rückzugsebene',
  F: 'Vorschub',
  S: 'Drehzahl bzw. Schnittgeschwindigkeit',
  T: 'Werkzeug (Drehen: T0101 = Werkzeug 1, Korrektur 1)',
  N: 'Satznummer',
  P: 'Parameter (Verweilzeit, Startsatz …)',
  Q: 'Parameter (Zustellung, Endsatz …)',
  H: 'Längenkorrektur-Nummer',
  D: 'Radiuskorrektur-Nummer',
};

function normalize(code: string): string {
  const letter = code[0].toUpperCase();
  const num = parseFloat(code.slice(1));
  return isNaN(num) ? code.toUpperCase() : `${letter}${num}`;
}

export interface MachineDefs {
  codes?: MachineCode[];
  axes?: MachineAxis[];
}

export function describeWord(word: string, kind: 'lathe' | 'mill', defs?: MachineDefs): string | null {
  const letter = word[0]?.toUpperCase();
  if ((letter === 'G' || letter === 'M') && defs?.codes?.length) {
    const key = normalize(word);
    const hit = defs.codes.find((c) => normalize(c.code) === key);
    return hit ? `${key}: ${hit.text || '(ohne Beschreibung)'}` : `${key}: an dieser Maschine nicht hinterlegt`;
  }
  if (defs?.axes?.length) {
    const a = defs.axes.find((x) => x.letter.toUpperCase() === letter);
    if (a) {
      const range = a.min !== null || a.max !== null ? ` (Bereich ${a.min ?? '…'} bis ${a.max ?? '…'})` : '';
      return `${letter}: ${a.name || 'Achse'}${range}`;
    }
  }
  if (letter === 'G' || letter === 'M') {
    const key = normalize(word);
    const list = letter === 'G' ? G_CODES : M_CODES;
    const hit = list.find((c) => c.code === key && (!c.only || c.only === kind)) ?? list.find((c) => c.code === key);
    return hit ? `${key}: ${hit.text}` : `${key}: nicht in der Kurzreferenz`;
  }
  return ADDRESS[letter] ? `${letter}: ${ADDRESS[letter]}` : null;
}
