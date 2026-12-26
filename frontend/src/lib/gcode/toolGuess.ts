// Werkzeug aus CAM-Kommentaren erraten, wenn es im Rüstplan fehlt – z. B.
// „( WERKZEUG ID 29: 9. DIA. BOHREN )“, „(T5 FRAESER D10)“, „( 0.8 RAD. 55-GRAD SCHNEIDPL )“.
// Nur für die Darstellung (Abtrag), nicht für die Prüfung.

export interface ToolGuess {
  name: string;
  kind: string;
  diameter: number;
  corner_radius: number;
}

const KINDS: [RegExp, string][] = [
  [/GEWINDEBOHR|\bTAP\b|GEWINDEFORM|\bGEW\.?\s*M\d/, 'tap'],
  [/BOHRSTANGE|INNENDREH|\bBORING\b|AUSDREH/, 'boring'],
  [/ABSTECH|EINSTECH|STECH|SCHWERT|GROOV|\bPART/, 'grooving'],
  [/GEWINDE|THREAD/, 'threading'],
  [/BOHR|\bBOH\.|DRILL|ANSENK|ZENTRIER|SPOT|SENKER|REIB|REAM/, 'drill'],
  // Werkstattkürzel: SL = Schlichtfräser, SR = Schruppfräser, MESS = Messerkopf, FASEN = Fasenfräser
  [/FRAES|FRÄS|MILL|\bS[LR]\.?\s*\d|\bMESS\.|\bFASEN\b/, 'mill'],
  [/SCHNEIDPL|DREH|TURN|SCHRUPP|SCHLICHT|DREIECK|RHOMB|WSP/, 'turning'],
];

const num = (s: string) => parseFloat(s.replace(',', '.'));

/** Kommentare (ohne Klammern) eines Werkzeugwechsels auswerten; null = nichts Brauchbares */
export function guessTool(comments: string[]): ToolGuess | null {
  for (const raw of comments) {
    const t = raw.toUpperCase();
    const kind = KINDS.find(([re]) => re.test(t))?.[1];
    if (!kind) continue;
    const d = /(\d+(?:[.,]\d*)?)\s*(?:MM\s*)?(?:DIA\b|DIA\.|DURCHM)|(?:Ø|\bD|DIA\.?\s*)\s*=?\s*(\d+(?:[.,]\d*)?)/.exec(t)
      // Kürzel mit Maß: „SL16L“, „VHM SL.10“, „BOH.6.8“, „MESS.D20“, „GEW.M8“
      ?? /\b(?:S[LR]|BOH|MESS|GEW)\.?\s*[DM]?\s*(\d+(?:[.,]\d+)?)/.exec(t);
    const r = /(\d*[.,]?\d+)\s*(?:MM\s*)?RAD\b|\bR\s*=?\s*(\d*[.,]?\d+)/.exec(t);
    const name = raw.replace(/^\s*(WERKZEUG|TOOL)\s*(ID\s*)?\d*\s*:\s*/i, '').replace(/[\s,]+$/, '').trim();
    return {
      name, kind,
      diameter: d ? num(d[1] || d[2] || '') || 0 : 0,
      corner_radius: r ? num(r[1] ?? r[2]) || 0 : 0,
    };
  }
  return null;
}
