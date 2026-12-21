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
