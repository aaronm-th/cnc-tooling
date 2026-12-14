// Zerlegt eine NC-Zeile in Adresswörter (Buchstabe + Zahl), ohne Kommentare.

export interface Word {
  letter: string;
  value: number;
  /** Spalte des Buchstabens */
  col: number;
  /** Länge des Wortes im Quelltext */
  len: number;
  /** Zahl wurde mit Dezimalpunkt geschrieben */
  dot: boolean;
}

export interface TokenProblem {
  col: number;
  len: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface TokenizedLine {
  words: Word[];
  /** Satznummer N… (falls vorhanden) */
  n: number | null;
  /** Satz mit "/" ausblendbar */
  blockDelete: boolean;
  /** Zeile enthält Dinge, die nicht simuliert werden können (Makros, Zyklenaufrufe …) */
  unsupported: boolean;
  problems: TokenProblem[];
}

const isDigit = (c: number) => c >= 48 && c <= 57;
const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isSpace = (c: number) => c === 32 || c === 9;

export function tokenizeLine(text: string): TokenizedLine {
  const out: TokenizedLine = { words: [], n: null, blockDelete: false, unsupported: false, problems: [] };
  const len = text.length;
  let i = 0;
  while (i < len) {
    const c = text.charCodeAt(i);
    if (isSpace(c) || c === 13) {
      i++;
      continue;
    }
    if (c === 40 /* ( */) {
      const end = text.indexOf(')', i + 1);
      if (end === -1) {
        out.problems.push({ col: i, len: len - i, message: 'Kommentar ohne schließende Klammer ")"', severity: 'warning' });
        break;
      }
      i = end + 1;
      continue;
    }
    if (c === 59 /* ; */) break;
    if (c === 37 /* % */) {
      i++;
      continue;
    }
    if (c === 47 /* / */ && out.words.length === 0) {
      out.blockDelete = true;
      i++;
      continue;
    }
    if (c === 35 /* # */ || c === 91 /* [ */) {
      out.unsupported = true;
      out.problems.push({ col: i, len: len - i, message: 'Makro-Variablen/Ausdrücke werden nicht simuliert', severity: 'warning' });
      break;
    }
    if (isLetter(c)) {
      const start = i;
      const letter = text[i].toUpperCase();
      i++;
      // Mehrere Buchstaben hintereinander: Schlüsselwort wie CYCLE81, GOTO, IF … – nicht simulierbar
      if (i < len && isLetter(text.charCodeAt(i))) {
        let j = i;
        while (j < len && (isLetter(text.charCodeAt(j)) || isDigit(text.charCodeAt(j)) || text[j] === '_')) j++;
        const word = text.slice(start, j).toUpperCase();
        out.unsupported = true;
        out.problems.push({ col: start, len: j - start, message: `„${word}“ wird nicht simuliert`, severity: 'warning' });
        break;
      }
      while (i < len && isSpace(text.charCodeAt(i))) i++;
      if (text[i] === '=') i++; // Siemens-Schreibweise X=10
      const numStart = i;
      if (text[i] === '+' || text[i] === '-') i++;
      let digits = 0;
      let dot = false;
      while (i < len) {
        const d = text.charCodeAt(i);
        if (isDigit(d)) digits++;
        else if (d === 46 /* . */ && !dot) dot = true;
        else break;
        i++;
      }
      if (digits === 0) {
        out.problems.push({ col: start, len: Math.max(1, i - start), message: `Zahl fehlt nach „${letter}“`, severity: 'error' });
        continue;
      }
      const value = parseFloat(text.slice(numStart, i));
      if (letter === 'N') {
        out.n = value;
        continue;
      }
      if (letter === 'O') continue; // Programmnummer
      out.words.push({ letter, value, col: start, len: i - start, dot });
      continue;
    }
    if (c === 58 /* : */ && out.words.length === 0) {
      // ":1234" = Programmnummer (ISO)
      i++;
      while (i < len && isDigit(text.charCodeAt(i))) i++;
      continue;
    }
    out.problems.push({ col: i, len: 1, message: `Unerwartetes Zeichen „${text[i]}“`, severity: 'error' });
    i++;
  }
  return out;
}
