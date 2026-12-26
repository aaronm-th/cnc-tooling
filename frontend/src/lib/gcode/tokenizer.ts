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

/** Makrovariablen (#1 … #999) eines Programms – werden beim Zerlegen Zeile für Zeile gesetzt */
export type MacroVars = Map<number, number>;

class MacroError extends Error {}

/** Rechenausdruck ab text[pos] auswerten (Fanuc-Makro: #n, #[…], [ ], + - * /, SIN COS TAN ATAN SQRT ABS ROUND FIX FUP) */
function evalExpr(text: string, pos: number, vars: MacroVars, stopAtWord: boolean): { value: number; end: number } {
  let i = pos;
  const ws = () => { while (i < text.length && isSpace(text.charCodeAt(i))) i++; };
  const num = (): number => {
    ws();
    const st = i;
    if (text[i] === '+' || text[i] === '-') i++;
    while (i < text.length && (isDigit(text.charCodeAt(i)) || text[i] === '.')) i++;
    const v = parseFloat(text.slice(st, i));
    if (Number.isNaN(v)) throw new MacroError('Zahl erwartet');
    return v;
  };
  const variable = (): number => {
    i++; // #
    ws();
    let n: number;
    if (text[i] === '[') { i++; n = expr(); ws(); if (text[i] !== ']') throw new MacroError('„]“ fehlt'); i++; }
    else {
      const st = i;
      while (i < text.length && (isDigit(text.charCodeAt(i)) || text[i] === '.')) i++;
      n = parseFloat(text.slice(st, i));
      if (Number.isNaN(n)) throw new MacroError('Variablennummer fehlt');
    }
    n = Math.round(n);
    if (n === 0) return 0; // #0: leer
    const v = vars.get(n);
    if (v === undefined) throw new MacroError(`#${n} ist nicht gesetzt`);
    return v;
  };
  const FUNCS: Record<string, (x: number) => number> = {
    SIN: (x) => Math.sin((x * Math.PI) / 180), COS: (x) => Math.cos((x * Math.PI) / 180), TAN: (x) => Math.tan((x * Math.PI) / 180),
    ATAN: (x) => (Math.atan(x) * 180) / Math.PI, SQRT: Math.sqrt, ABS: Math.abs, ROUND: Math.round, FIX: Math.trunc,
    FUP: (x) => (x < 0 ? Math.floor(x) : Math.ceil(x)),
  };
  const atom = (): number => {
    ws();
    const ch = text[i];
    if (ch === '-') { i++; return -atom(); }
    if (ch === '+') { i++; return atom(); }
    if (ch === '#') return variable();
    if (ch === '[') {
      i++;
      const v = expr();
      ws();
      if (text[i] !== ']') throw new MacroError('„]“ fehlt');
      i++;
      return v;
    }
    if (isLetter(text.charCodeAt(i))) {
      const st = i;
      while (i < text.length && isLetter(text.charCodeAt(i))) i++;
      const f = FUNCS[text.slice(st, i).toUpperCase()];
      ws();
      if (!f || text[i] !== '[') throw new MacroError(`„${text.slice(st, i)}“ wird nicht unterstützt`);
      return f(atom());
    }
    return num();
  };
  const term = (): number => {
    let v = atom();
    for (;;) {
      ws();
      if (text[i] === '*') { i++; v *= atom(); }
      else if (text[i] === '/') { i++; const d = atom(); if (d === 0) throw new MacroError('Division durch 0'); v /= d; }
      else return v;
    }
  };
  const expr = (): number => {
    let v = term();
    for (;;) {
      ws();
      if (text[i] === '+') { i++; v += term(); }
      else if (text[i] === '-') { i++; v -= term(); }
      else return v;
    }
  };
  // Im Adresswort (X#1, Z[…]) nur ein Atom – sonst gehört „-“ in „X#1Y-2“ schon zum nächsten Wort
  const value = stopAtWord ? atom() : expr();
  return { value, end: i };
}

export function tokenizeLine(text: string, vars?: MacroVars): TokenizedLine {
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
    // Zuweisung #100 = … (nur in einer Zeile ohne weitere Wörter, wie bei Fanuc)
    if (c === 35 && vars && out.words.length === 0) {
      const m = /^#\s*(\d+)\s*=/.exec(text.slice(i));
      if (m) {
        try {
          const r = evalExpr(text, i + m[0].length, vars, false);
          let rest = r.end;
          while (rest < len && (isSpace(text.charCodeAt(rest)) || text.charCodeAt(rest) === 13)) rest++;
          if (rest < len && text[rest] !== '(' && text[rest] !== ';') throw new MacroError(`Unerwartetes Zeichen „${text[rest]}“`);
          vars.set(Number(m[1]), r.value);
          i = rest;
          continue;
        } catch (e) {
          if (!(e instanceof MacroError)) throw e;
          out.unsupported = true;
          out.problems.push({ col: i, len: len - i, message: `Makro-Ausdruck wird nicht simuliert: ${e.message}`, severity: 'warning' });
          break;
        }
      }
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
      // Wert aus Variable oder Ausdruck: X#100, Z[-410.+#555], X-#1
      const neg = text[i] === '-' && (text[i + 1] === '#' || text[i + 1] === '[');
      const exprAt = neg ? i + 1 : i;
      if (vars && (text[exprAt] === '#' || text[exprAt] === '[')) {
        try {
          const r = evalExpr(text, exprAt, vars, true);
          const value = neg ? -r.value : r.value;
          i = r.end;
          if (letter === 'N') { out.n = value; continue; }
          out.words.push({ letter, value, col: start, len: i - start, dot: true });
          continue;
        } catch (e) {
          if (!(e instanceof MacroError)) throw e;
          out.unsupported = true;
          out.problems.push({ col: start, len: len - start, message: `Makro-Ausdruck wird nicht simuliert: ${e.message}`, severity: 'warning' });
          break;
        }
      }
      // Eingabefeld aus einem Baustein, noch nicht ausgefüllt
      const q = text[i] === '-' || text[i] === '+' ? i + 1 : i;
      if (text.startsWith('??', q)) {
        i = q + 2;
        out.problems.push({ col: start, len: i - start, message: `Eingabefeld „??“ nach „${letter}“ noch nicht ausgefüllt – Wert eintragen (Tab springt zum nächsten Feld)`, severity: 'error' });
        continue;
      }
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
    if (text.startsWith('??', i)) {
      out.problems.push({ col: i, len: 2, message: 'Eingabefeld „??“ noch nicht ausgefüllt – Wert eintragen (Tab springt zum nächsten Feld)', severity: 'error' });
      i += 2;
      continue;
    }
    out.problems.push({ col: i, len: 1, message: `Unerwartetes Zeichen „${text[i]}“`, severity: 'error' });
    i++;
  }
  return out;
}
