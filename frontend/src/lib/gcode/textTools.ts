// Hilfen zum Bearbeiten des NC-Textes

const N_RE = /^(\s*\/?\s*)N\d+\s?/i;

/** Satznummern neu vergeben (Leer-, Kommentar- und %-Zeilen bleiben ohne Nummer) */
export function renumber(code: string, start = 10, step = 10): string {
  let n = start;
  return code
    .split('\n')
    .map((line) => {
      const body = line.replace(N_RE, '$1');
      const trimmed = body.trim();
      if (!trimmed || trimmed.startsWith('(') || trimmed.startsWith(';') || trimmed.startsWith('%') || /^[O:]\d/i.test(trimmed)) {
        return body;
      }
      const indent = body.match(/^\s*\/?\s*/)![0];
      const out = `${indent}N${n} ${body.slice(indent.length)}`;
      n += step;
      return out;
    })
    .join('\n');
}

/** Satznummern entfernen – außer solchen, auf die Zyklen mit P/Q verweisen */
export function removeNumbers(code: string): string {
  const referenced = new Set<number>();
  for (const m of code.matchAll(/G7[0-3][^\n]*/gi)) {
    for (const r of m[0].matchAll(/[PQ](\d+)/gi)) referenced.add(parseInt(r[1], 10));
  }
  return code
    .split('\n')
    .map((line) => {
      const m = line.match(/^\s*\/?\s*N(\d+)/i);
      if (m && referenced.has(parseInt(m[1], 10))) return line;
      return line.replace(N_RE, '$1');
    })
    .join('\n');
}

export function upperCase(code: string): string {
  // Kommentare unverändert lassen
  return code.replace(/(\([^)]*\))|([^(]+)/g, (_, comment, text) => comment ?? text.toUpperCase());
}

export interface Snippet {
  label: string;
  code: string;
}

export const LATHE_SNIPPETS: Snippet[] = [
  { label: 'Werkzeugwechsel + Spindel (G96)', code: 'G00 X200. Z200.\nT0202 (WERKZEUG)\nG50 S3000\nG96 S200 M03\nG00 X52. Z2. M08' },
  { label: 'Plandrehen', code: 'G00 X52. Z0.\nG01 X-1.6 F0.15\nG00 Z2.' },
  { label: 'Längsdrehen G90 (System A)', code: 'G00 X52. Z2.\nG90 X48. Z-30. F0.25\nX46.\nX44.\nG00 X100. Z100.' },
  {
    label: 'Schruppen G71 + Schlichten G70',
    code: 'G00 X52. Z2.\nG71 U2. R0.5\nG71 P100 Q200 U0.4 W0.1 F0.25\nN100 G00 X20.\nG01 Z0. F0.12\nX24. Z-2.\nZ-20.\nG02 X34. Z-25. R5.\nG01 Z-40.\nN200 X52.\nG70 P100 Q200\nG00 X100. Z100.',
  },
  { label: 'Fase 1x45°', code: 'G01 X18. Z0. F0.1\nX20. Z-1.' },
  { label: 'Einstich G75', code: 'G00 X42. Z-20.\nG75 R0.5\nG75 X30. Z-24. P1500 Q2000 F0.05\nG00 X100.' },
  { label: 'Bohren G74 (Mitte)', code: 'G00 X0. Z5.\nG74 R1.\nG74 Z-30. Q5000 F0.1\nG00 Z100.' },
  { label: 'Gewinde G76 (M20x1,5)', code: 'G00 X22. Z5.\nG76 P020060 Q50 R0.05\nG76 X18.16 Z-20. P920 Q300 F1.5\nG00 X100. Z100.' },
  { label: 'Abstechen', code: 'G97 S800\nG00 X52. Z-45.\nG01 X-0.5 F0.06\nG00 X100.' },
  { label: 'Programmende', code: 'G00 X200. Z200. M09\nM05\nM30' },
];

export const MILL_SNIPPETS: Snippet[] = [
  { label: 'Werkzeugwechsel', code: 'G00 Z100. M09\nM05\nT2 M06 (WERKZEUG)\nS2500 M03\nG00 X0. Y0.\nG43 H2 Z50. M08' },
  { label: 'Planfräsen (Bahnen)', code: 'G00 X-30. Y5. Z2.\nG01 Z-1. F300.\nX130. F600.\nY45.\nX-30.\nG00 Z50.' },
  { label: 'Rechtecktasche (Kontur)', code: 'G00 X20. Y20. Z2.\nG01 Z-5. F150.\nX80. F400.\nY40.\nX20.\nY20.\nG00 Z50.' },
  { label: 'Kreistasche G02 (Vollkreis)', code: 'G00 X50. Y30. Z2.\nG01 Z-3. F150.\nG01 X60. F300.\nG02 X60. Y30. I-10. J0.\nG01 X50.\nG00 Z50.' },
  { label: 'Bohren G81', code: 'G00 Z50.\nG99 G81 X20. Y20. Z-10. R2. F120.\nX40.\nX60.\nG80\nG00 Z50.' },
  { label: 'Tieflochbohren G83', code: 'G00 Z50.\nG98 G83 X20. Y20. Z-30. R2. Q5. F100.\nG80' },
  { label: 'Gewindebohren G84 (M8)', code: 'S500 M03\nG00 Z50.\nG98 G84 X20. Y20. Z-15. R5. F625.\nG80' },
  { label: 'Programmende', code: 'G00 Z100. M09\nM05\nG28 G91 Z0.\nG90\nM30' },
];

/** Bausteine für angetriebene Werkzeuge/C-Achse. M-Codes kommen aus der Code-Tabelle der Maschine. */
export function liveToolSnippets(codes: { code: string; effect: string }[]): Snippet[] {
  const pick = (effect: string, fallback: string) => codes.find((c) => c.effect === effect)?.code ?? fallback;
  const on = pick('live_tool_cw', 'M13'), stop = pick('live_tool_stop', 'M15');
  const cOn = pick('c_axis_on', ''), cOff = pick('c_axis_off', '');
  const lines = (...l: string[]) => l.filter(Boolean).join('\n');
  return [
    {
      label: 'Angetriebenes Werkzeug ein (C-Achse)',
      code: lines('G00 X200. Z200. M05', 'T0505 (BOHRER ANGETRIEBEN)', cOn, `${on} S1500`, 'G98 (VORSCHUB MM/MIN)'),
    },
    { label: 'Bohrbild stirnseitig G83 (4 x 90°)', code: 'G00 X50. Z5. C0.\nG83 X50. C0. Z-15. R-2. Q3000 F120.\nC90.\nC180.\nC270.\nG80' },
    { label: 'Radial bohren G87 (3 x 120°)', code: 'G00 X100. Z-20. C0.\nG87 Z-20. C0. X60. R-3. Q3000 F100.\nC120.\nC240.\nG80' },
    {
      label: 'Sechskant stirnseitig G12.1 (SW 30)',
      code: 'G00 X60. Z2. C0.\nG12.1\nG01 Z-3. F300.\nX34.641 C0.\nX17.321 C15.\nX-17.321 C15.\nX-34.641 C0.\nX-17.321 C-15.\nX17.321 C-15.\nX34.641 C0.\nG00 Z2.\nG13.1',
    },
    { label: 'Nut am Umfang G7.1', code: 'G00 X90. Z-25. C0.\nG7.1 C40.\nG01 X76. F150.\nZ-35. C45.\nG00 X90.\nG7.1 C0' },
    { label: 'Angetriebenes Werkzeug aus', code: lines(stop, cOff, 'G99 (VORSCHUB MM/U)') },
  ];
}
