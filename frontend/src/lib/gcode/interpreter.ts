// G-Code-Interpreter: rechnet ein NC-Programm in Verfahrwege (Segmente) um, schätzt die Laufzeit
// und sammelt Hinweise/Fehler. Unterstützt den gängigen Fanuc/ISO-Sprachumfang für Drehen und Fräsen.
// Bewusst einfach gehalten: Werkzeugkorrekturen werden nicht verrechnet, Zyklen nur angenähert.

import { SIZE_REQUIRED_KINDS } from '../toolKinds.ts';
import { guessTool } from './toolGuess.ts';
import { tokenizeLine, type MacroVars, type TokenizedLine, type Word } from './tokenizer.ts';
import {
  SEGF_AXIAL, SEGF_MILL, SEGF_SUB, SEG_DWELL, SEG_FEED, SEG_RAPID,
  type Bounds, type Diagnostic, type InterpretOptions, type Severity, type ToolInfo, type ToolUse, type Toolpath,
} from './types.ts';
import { DEFAULT_M_EFFECTS, EFFECTS, SIMULATED_EFFECTS, codeKey, type CodeEffect, type MachineAxis, type MachineCode } from './machine.ts';

type Vec = [number, number, number];

/** G-Codes, die ohne Meldung akzeptiert werden (Rest -> Warnung) */
const KNOWN_G = new Set([
  0, 1, 2, 3, 4, 9, 10, 15, 16, 17, 18, 19, 20, 21, 28, 30, 32, 33, 40, 41, 42, 43, 44, 49, 50, 52, 53,
  54, 55, 56, 57, 58, 59, 61, 64, 65, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84,
  85, 86, 87, 88, 89, 90, 91, 92, 94, 95, 96, 97, 98, 99, 107, 112, 113, 54.1, 43.4, 5.1, 7.1, 12.1, 13.1,
]);
/** Moduswechsel C-Achse (Fanuc-Drehen), falls die Code-Tabelle nichts anderes sagt */
const DEFAULT_G_EFFECTS: Record<number, CodeEffect> = {
  12.1: 'polar_on', 112: 'polar_on', 13.1: 'polar_off', 113: 'polar_off', 7.1: 'cylinder_on', 107: 'cylinder_on',
};
const D2R = Math.PI / 180;
/** Drehen: Bohrzyklen stirnseitig (in Z) und radial (in X, mit angetriebenem Werkzeug) */
const SIDE_DRILL_LATHE = new Set([87, 88, 89]);
const DRILL_CYCLES_MILL = new Set([73, 74, 76, 81, 82, 83, 84, 85, 86, 87, 88, 89]);
const DRILL_CYCLES_LATHE = new Set([83, 84, 85, 86, 87, 88, 89]);
const DECIMAL_LETTERS = new Set(['X', 'Y', 'Z', 'U', 'W', 'I', 'J', 'R']);
/** Wirkungen, bei denen die Spindel eines Codes die bearbeitete Spindel wählt */
const SPINDLE_SELECTING = new Set(['builtin', 'ignore', 'select_sub', 'select_main', 'spindle_cw', 'spindle_ccw']);
/** Buchstaben, die Achsen sein können (für die Prüfung gegen die Achsen der Maschine) */
const AXIS_CANDIDATES = new Set(['X', 'Y', 'Z', 'A', 'B', 'C', 'U', 'V', 'W']);
/** Sätze, in denen Achsbuchstaben Parameter sind (Verweilzeit, Datensetzen, Makros, Drehzyklen) */
const PARAM_G_LATHE = [4, 10, 65, 70, 71, 72, 73, 74, 75, 76];
const PARAM_G_MILL = [4, 10, 65];
const AXIS_LETTERS = new Set(['X', 'Y', 'Z', 'U', 'V', 'W', 'I', 'J', 'K', 'R', 'F', 'S', 'T', 'P', 'Q', 'A', 'B', 'C', 'D', 'H', 'L', 'E']);

class SegmentBuffer {
  count = 0;
  pts = new Float32Array(6 * 1024);
  type = new Uint8Array(1024);
  line = new Uint32Array(1024);
  tool = new Uint16Array(1024);
  flags = new Uint8Array(1024);
  tEnd = new Float64Array(1024);

  private grow() {
    const cap = this.type.length * 2;
    const grow = <T extends Float32Array | Uint8Array | Uint32Array | Uint16Array | Float64Array>(a: T, n: number): T => {
      const b = new (a.constructor as any)(n) as T;
      b.set(a);
      return b;
    };
    this.pts = grow(this.pts, cap * 6);
    this.type = grow(this.type, cap);
    this.line = grow(this.line, cap);
    this.tool = grow(this.tool, cap);
    this.flags = grow(this.flags, cap);
    this.tEnd = grow(this.tEnd, cap);
  }

  push(a: Vec, b: Vec, type: number, line: number, tool: number, tEnd: number, flags = 0) {
    if (this.count === this.type.length) this.grow();
    const i = this.count++;
    const o = i * 6;
    this.pts[o] = a[0]; this.pts[o + 1] = a[1]; this.pts[o + 2] = a[2];
    this.pts[o + 3] = b[0]; this.pts[o + 4] = b[1]; this.pts[o + 5] = b[2];
    this.type[i] = type;
    this.line[i] = line;
    this.tool[i] = tool;
    this.flags[i] = flags;
    this.tEnd[i] = tEnd;
  }

  trimmed() {
    const n = this.count;
    return {
      pts: this.pts.slice(0, n * 6), type: this.type.slice(0, n), line: this.line.slice(0, n),
      tool: this.tool.slice(0, n), flags: this.flags.slice(0, n), tEnd: this.tEnd.slice(0, n),
    };
  }
}

/** Wörter einer Zeile, nach Buchstabe gruppiert */
class Block {
  g: number[] = [];
  m: number[] = [];
  private map = new Map<string, Word>();
  tl: TokenizedLine;

  constructor(tl: TokenizedLine, report: (w: Word, msg: string) => void) {
    this.tl = tl;
    for (const w of tl.words) {
      if (w.letter === 'G') this.g.push(Math.round(w.value * 10) / 10);
      else if (w.letter === 'M') this.m.push(Math.round(w.value));
      else {
        if (this.map.has(w.letter)) report(w, `„${w.letter}“ kommt in diesem Satz doppelt vor`);
        else this.map.set(w.letter, w);
      }
    }
  }
  has(l: string) { return this.map.has(l); }
  get(l: string): number | undefined { return this.map.get(l)?.value; }
  word(l: string) { return this.map.get(l); }
  hasG(...codes: number[]) { return this.g.some((g) => codes.includes(g)); }
  consume(...letters: string[]) { for (const l of letters) this.map.delete(l); }
  letters() { return [...this.map.keys()]; }
}

interface CycleState {
  code: number;
  initialZ: number;
  initialX?: number;
  r?: number;
  z?: number;
  q?: number;
  p?: number;
  // Drehzyklen G90/G92/G94 (bzw. G77/G78/G79)
  start?: Vec;
  x?: number;
  taper?: number;
}

export function defaultHome(kind: 'lathe' | 'mill'): Vec {
  return kind === 'lathe' ? [100, 0, 150] : [0, 0, 100];
}

export class Interpreter {
  private buf = new SegmentBuffer();
  private diags: Diagnostic[] = [];
  private once = new Set<string>();
  private lines: TokenizedLine[] = [];
  private texts: string[] = [];
  private nMap = new Map<number, number>();
  private lathe: boolean;
  private home: Vec;
  private toolsByNumber = new Map<number, ToolInfo>();

  // Zustand
  private pos: Vec;
  private time = 0;
  private motion = 0;
  private plane: 17 | 18 | 19;
  private absolute = true;
  private inch = false;
  private feedPerRev: boolean;
  private css = false;
  private feed = 0; // mm/min bzw. mm/U
  private rpm = 0;
  private vc = 0;
  private rpmLimit = 0;
  private spindleOn = false;
  private tool = 0;
  private pendingTool = -1;
  /** Fräsen: T wechselt direkt ein (ohne M6) */
  private directT = false;
  /** Fräsen: Koordinatendrehung G68 (Mittelpunkt, Winkel in rad) */
  private rot: { cx: number; cy: number; a: number } | null = null;
  private cycle: CycleState | null = null;
  private returnInitial = true; // G98 (Fräsen)
  private ended = false;
  private compWarned = false;
  /** Fräserradiuskorrektur (G41/G42 in G17): offene Kette ab Segment `start`, Seite +1 links / -1 rechts */
  private comp: { start: number; side: 1 | -1; r: number } | null = null;
  private compEndPending = false;
  private capture: Vec[] | null = null;
  private curLine = 0;
  private depth = 0;

  // Statistik
  private rapidTime = 0;
  private feedTime = 0;
  private dwellTime = 0;
  private rapidLength = 0;
  private feedLength = 0;
  private toolChanges = 0;
  private maxRpmSeen = 0;
  private toolUses = new Map<number, ToolUse>();

  // Zyklus-Parameter aus dem ersten Satz zweisatziger Drehzyklen
  private g71Depth = 2;
  private g71Retract = 0.5;
  private g72Depth = 2;
  private g73Relief: [number, number, number] = [0, 0, 1];
  private g74Retract = 0.5;
  private g76Params = { first: 0.3, min: 0.05, finish: 0.05 };

  private opt: InterpretOptions & { home?: Vec };
  /** Code-Tabelle der Maschine (null = eingebaute Standards) */
  private codeTable: Map<string, MachineCode> | null = null;
  /** Achsen der Maschine (null = keine Prüfung) */
  private axisTable: Map<string, MachineAxis> | null = null;
  private mainSpindleOn = false;
  private liveToolOn = false;

  // C-Achse (Drehen): Winkel der Hauptspindel in Grad; Bahnen werden in Werkstückkoordinaten ausgegeben
  private c = 0;
  /** Zielwinkel der laufenden Bewegung (wird von moveTo übernommen) */
  private cTo = 0;
  private cMode: 'normal' | 'polar' | 'cyl' = 'normal';
  private polarC0 = 0;
  private cylR = 0;
  private savedPlane: 17 | 18 | 19 = 18;
  private cAxisOn = false;
  private cLetter = 'C';
  private cOnCode = '';
  private hasMill = false;

  // Gegenspindel
  private sub = false;
  private subLetter = '';
  /** Schwenkachse des Fräskopfs (B): Winkel, null = nie programmiert */
  private bLetter = '';
  private bAngle: number | null = null;
  private cSubLetter = '';
  private cOther = 0; // Winkel der jeweils nicht gewählten Spindel
  private subPos: number | null = null;
  private subMoves: number[] = [];
  private hasSub = false;
  private lastCutZ: number | null = null;
  private subPartLength: number | null = null;

  constructor(opt: InterpretOptions & { home?: Vec }) {
    this.opt = opt;
    this.lathe = opt.kind === 'lathe';
    this.directT = !this.lathe && !!opt.toolChangeOnT;
    this.home = opt.home ? [...opt.home] as Vec : defaultHome(opt.kind);
    this.pos = [...this.home] as Vec;
    this.plane = this.lathe ? 18 : 17;
    this.feedPerRev = this.lathe;
    for (const t of opt.tools) this.toolsByNumber.set(t.number, t);
    if (opt.codes?.length) this.codeTable = new Map(opt.codes.map((c) => [codeKey(c.code), c]));
    if (opt.axes?.length) this.axisTable = new Map(opt.axes.map((a) => [a.letter.toUpperCase(), a]));
    if (this.axisTable) this.cLetter = [...this.axisTable.values()].find((a) => a.role === 'c_main')?.letter.toUpperCase() ?? '';
    if (this.axisTable) {
      const role = (r: string) => [...this.axisTable!.values()].find((a) => a.role === r)?.letter.toUpperCase() ?? '';
      this.subLetter = role('sub_travel');
      this.cSubLetter = role('c_sub');
      this.bLetter = role('b');
    }
    if (this.codeTable) this.cOnCode = [...this.codeTable.entries()].find(([, c]) => c.effect === 'c_axis_on')?.[0] ?? '';
  }

  private gEffect(g: number): CodeEffect | undefined {
    const e = this.codeTable?.get(`G${g}`)?.effect;
    return e && e !== 'builtin' && e !== 'info' ? e : DEFAULT_G_EFFECTS[g];
  }

  /** Wechselpunkt in Programmkoordinaten: an der ungespiegelten Gegenspindel liegt er auf der -Z-Seite des Programms,
   *  damit er nach dem Umdrehen von Z wieder vor dem Teil liegt (sonst fährt G28 W0 quer durch das Teil) */
  private homeProg(): Vec {
    return this.sub && this.opt.subMirror === false ? [this.home[0], this.home[1], -this.home[2]] : [...this.home] as Vec;
  }

  /** Programmkoordinate (+ C-Winkel) -> Werkstückkoordinate; Gegenspindel ohne Spiegelung: Z umdrehen */
  private work(p: Vec, c: number): Vec {
    if (!this.lathe) return this.rotate(p, 1);
    const w = this.workRaw(p, c);
    return this.sub && this.opt.subMirror === false ? [w[0], w[1], -w[2]] : w;
  }

  /** Fräsen, G68: Koordinatendrehung in der XY-Ebene um (cx, cy); dir = -1 rechnet zurück */
  private rotate(p: Vec, dir: 1 | -1): Vec {
    if (!this.rot) return p;
    const { cx, cy, a } = this.rot;
    const ca = Math.cos(a * dir), sa = Math.sin(a * dir);
    const dx = p[0] - cx, dy = p[1] - cy;
    return [cx + dx * ca - dy * sa, cy + dx * sa + dy * ca, p[2]];
  }

  /** G68 X Y R (Drehung ein) bzw. G69 (aus) – die Lage des Werkzeugs bleibt, nur ihre Programmkoordinaten ändern sich */
  private setRotation(b: Block | null) {
    const phys = this.rotate(this.pos, 1);
    if (b) {
      const s = this.scale;
      const X = b.get('X'), Y = b.get('Y'), R = b.get('R') ?? 0;
      // ohne Mittelpunkt: aktuelle Lage (Fanuc); inkrementell (G91) wird R zum bisherigen Winkel addiert
      const inc = b.hasG(91) || (!b.hasG(90) && !this.absolute);
      const prev = this.rot?.a ?? 0;
      this.rot = {
        cx: X !== undefined ? (inc ? this.pos[0] + X * s : X * s) : this.pos[0],
        cy: Y !== undefined ? (inc ? this.pos[1] + Y * s : Y * s) : this.pos[1],
        a: (inc ? prev : 0) + R * D2R,
      };
      b.consume('X', 'Y', 'R');
    } else this.rot = null;
    this.pos = this.rotate(phys, -1);
  }

  private workRaw(p: Vec, c: number): Vec {
    if (!this.lathe) return p;
    let a: number;
    if (this.cMode === 'cyl') {
      a = this.cylR > 0 ? p[1] / this.cylR : 0;
      return [p[0] * Math.cos(a), p[0] * Math.sin(a), p[2]];
    }
    a = (this.cMode === 'polar' ? this.polarC0 : c) * D2R;
    if (a === 0) return p;
    const ca = Math.cos(a), sa = Math.sin(a);
    return [p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca, p[2]];
  }

  /** C-Wort lesen: normal -> Zielwinkel, Polar -> virtuelle Achse (mm), Zylinder -> Bogenlänge (mm) */
  private readC(b: Block, t: Vec) {
    if (!this.lathe) return;
    const sysA = this.opt.latheSystem === 'A';
    const cl = this.sub && this.cSubLetter ? this.cSubLetter : this.cLetter;
    const C = cl ? b.get(cl) : undefined;
    const H = sysA ? b.get('H') : undefined;
    if (C === undefined && H === undefined) return;
    const abs = sysA || this.absolute;
    if (this.cMode === 'polar') {
      const s = this.scale;
      if (C !== undefined) t[1] = abs ? C * s : this.pos[1] + C * s;
      if (H !== undefined) t[1] = this.pos[1] + H * s;
      return;
    }
    if (this.cMode === 'cyl') {
      const k = this.cylR * D2R;
      if (C !== undefined) t[1] = abs ? C * k : this.pos[1] + C * k;
      if (H !== undefined) t[1] = this.pos[1] + H * k;
      return;
    }
    let c = this.c;
    if (C !== undefined) c = abs ? C : this.c + C;
    if (H !== undefined) c = this.c + H;
    this.cTo = c;
    if (c !== this.c && this.cOnCode && !this.cAxisOn && !this.capture) {
      this.diagOnce('coff', this.curLine, 'warning', `C-Achse wird bewegt, ist aber nicht eingeschaltet (${this.cOnCode} fehlt)`, b.word(cl) ?? b.word('H'));
    }
  }

  /** Haupt-/Gegenspindel wählen: eigene C-Lage, Werkzeug startet am Wechselpunkt */
  private selectSpindle(sub: boolean) {
    if (sub === this.sub) return;
    this.leaveMode();
    [this.c, this.cOther] = [this.cOther, this.c];
    this.cTo = this.c;
    this.sub = sub;
    this.pos = this.homeProg();
    if (sub) {
      this.hasSub = true;
      if (this.subPartLength === null && this.lastCutZ !== null && this.lastCutZ < -0.5) this.subPartLength = -this.lastCutZ;
    }
  }

  /** Verfahrbewegung der Gegenspindel (z. B. zur Teileübernahme) */
  private moveSub(b: Block) {
    const w = b.word(this.subLetter)!;
    const s = this.scale;
    let target: number | null;
    if (b.hasG(28, 30)) target = null;
    else {
      const abs = (this.opt.latheSystem === 'A' || this.absolute) && !b.hasG(91);
      target = abs || this.subPos === null ? w.value * s : this.subPos + w.value * s;
    }
    const from = this.subPos;
    const rapid = b.hasG(0) || (!b.hasG(1) && this.motion === 0) || target === null;
    const dist = from === null || target === null ? 100 : Math.abs(target - from);
    const rate = rapid ? Math.max(this.opt.rapidRate, 1) : !this.feedPerRev && this.feed > 0 ? this.feed : 1000;
    const dt = (dist / rate) * 60;
    if (!this.capture && dt > 0) {
      const t0 = this.time;
      this.time += dt;
      if (rapid) this.rapidTime += dt; else this.feedTime += dt;
      const p = this.work(this.pos, this.c);
      this.buf.push(p, p, SEG_DWELL, this.curLine, this.tool, this.time, this.sub ? SEGF_SUB : 0);
      this.subMoves.push(t0, this.time, from ?? target ?? NaN, target ?? NaN);
      this.hasSub = true;
    }
    this.subPos = target;
  }

  private resetC() {
    if (!this.lathe) return;
    this.leaveMode();
    this.c = this.cTo = 0;
  }

  private enterPolar() {
    if (this.cMode !== 'normal') return;
    // Werkstück steht still, das Koordinatensystem dreht mit dem aktuellen C-Winkel
    this.polarC0 = this.c;
    this.cMode = 'polar';
    this.savedPlane = this.plane;
    this.plane = 17;
  }

  private leaveMode() {
    if (this.cMode === 'polar') {
      const [x, y, z] = this.pos;
      this.c = this.cTo = this.polarC0 + (Math.abs(x) + Math.abs(y) > 1e-9 ? Math.atan2(y, x) / D2R : 0);
      this.pos = [Math.hypot(x, y), 0, z];
    } else if (this.cMode === 'cyl') {
      this.c = this.cTo = this.cylR > 0 ? this.pos[1] / (this.cylR * D2R) : this.c;
      this.pos = [this.pos[0], 0, this.pos[2]];
    } else return;
    this.cMode = 'normal';
    this.plane = this.savedPlane;
  }

  private enterCylinder(radius: number) {
    this.leaveMode();
    this.cylR = radius;
    this.cMode = 'cyl';
    this.savedPlane = this.plane;
    this.plane = 19; // Ebene Z/C (abgewickelt)
    this.pos = [this.pos[0], this.c * radius * D2R, this.pos[2]];
  }

  /** Ist der Buchstabe an dieser Maschine eine Achse (oder deren Inkremental-Adresse)? */
  private axisAllowed(letter: string): boolean {
    const t = this.axisTable!;
    if (t.has(letter)) return true;
    // Fanuc-Drehen System A: U/V/W = X/Y/Z inkremental
    if (this.lathe && this.opt.latheSystem === 'A') {
      const roles = { U: 'x', V: 'y', W: 'z' } as Record<string, string>;
      if (roles[letter]) return [...t.values()].some((a) => a.role === roles[letter]);
    }
    return false;
  }

  private mEffect(m: number): CodeEffect | undefined {
    if (this.codeTable) return this.codeTable.get(`M${m}`)?.effect;
    return DEFAULT_M_EFFECTS[m];
  }

  /** Prüft die Codes und Achsen eines Satzes gegen die Maschinendefinition */
  private checkMachine(i: number, b: Block) {
    if (this.capture) return;
    const tl = b.tl;
    if (this.codeTable) {
      for (const w of tl.words) {
        if (w.letter !== 'G' && w.letter !== 'M') continue;
        const key = codeKey(`${w.letter}${w.value}`);
        const def = this.codeTable.get(key);
        // G55–G59 gehören zu G54 (die Kurzreferenz führt sie gemeinsam)
        const asG54 = w.letter === 'G' && [55, 56, 57, 58, 59].includes(w.value) && this.codeTable.has('G54');
        if (!def && !asG54) {
          this.diag(i, 'warning', `${key} ist in der Code-Tabelle dieser Maschine nicht hinterlegt`, w);
        } else if (def && w.letter === 'G' && !def.spindle && (def.effect === 'info' ? !KNOWN_G.has(Math.round(w.value * 10) / 10) : !SIMULATED_EFFECTS.has(def.effect))) {
          this.diagOnce(`nosim${key}`, i, 'info', `${key} (${def.text || EFFECTS[def.effect]}) wird in der Simulation nicht dargestellt`, w);
        }
      }
      // Ignorierte Codes ganz herausnehmen
      b.g = b.g.filter((g) => this.codeTable!.get(`G${g}`)?.effect !== 'ignore');
      b.m = b.m.filter((m) => this.codeTable!.get(`M${m}`)?.effect !== 'ignore');
    } else {
      for (const w of tl.words) {
        if (w.letter === 'G' && !KNOWN_G.has(Math.round(w.value * 10) / 10)) {
          this.diag(i, 'warning', `Unbekannter oder nicht simulierter G-Code G${w.value}`, w);
        }
      }
    }
    if (!this.axisTable) return;
    if (b.hasG(...(this.lathe ? PARAM_G_LATHE : PARAM_G_MILL))) return;
    const absolute = this.lathe && this.opt.latheSystem === 'A' ? true : b.hasG(90) || (this.absolute && !b.hasG(91));
    const machineCoords = b.hasG(28, 30, 53);
    for (const w of tl.words) {
      if (!AXIS_CANDIDATES.has(w.letter)) continue;
      if (!this.axisAllowed(w.letter)) {
        this.diag(i, 'warning', `Achse ${w.letter} gibt es an dieser Maschine nicht`, w);
        continue;
      }
      const a = this.axisTable.get(w.letter);
      if (!a || !absolute || machineCoords) continue;
      if ((a.min !== null && w.value < a.min) || (a.max !== null && w.value > a.max)) {
        const range = `${a.min ?? '…'} bis ${a.max ?? '…'}`;
        this.diag(i, 'warning', `${w.letter}${w.value} liegt außerhalb des Bereichs der Achse ${w.letter}${a.name ? ` (${a.name})` : ''}: ${range}`, w);
      }
    }
  }

  // ---------------------------------------------------------------- Meldungen

  private diag(line: number, severity: Severity, message: string, w?: { col: number; len: number }) {
    if (this.capture) return; // Konturvorlauf von Zyklen: keine doppelten Meldungen
    if (this.diags.length > 2000) return;
    this.diags.push({ line, severity, message, from: w?.col, to: w ? w.col + w.len : undefined });
  }

  private diagOnce(key: string, line: number, severity: Severity, message: string, w?: Word) {
    if (this.capture || this.once.has(key)) return;
    this.once.add(key);
    this.diag(line, severity, message, w);
  }

  // ---------------------------------------------------------------- Segmente & Zeit

  private feedPerMinute(radius: number): number {
    if (!this.feedPerRev) return this.feed;
    return this.feed * this.currentRpm(radius);
  }

  private currentRpm(radius: number): number {
    let n = this.rpm;
    if (this.css && this.vc > 0) {
      const d = Math.max(2 * Math.abs(radius), 0.5);
      n = (this.vc * 1000) / (Math.PI * d);
      const limit = this.rpmLimit || this.opt.maxRpm;
      if (limit > 0) n = Math.min(n, limit);
    }
    return n;
  }

  private emit(a: Vec, b: Vec, rapid: boolean, feedOverride?: number) {
    if (this.capture) {
      this.capture.push([...b] as Vec);
      return;
    }
    // Drehen mit C-Achse: Bahn in Werkstückkoordinaten umrechnen, Drehungen in kleine Stücke teilen
    const c0 = this.c, c1 = this.cTo;
    let n = 1;
    if (this.lathe) {
      const ang = this.cMode === 'cyl' ? (this.cylR > 0 ? Math.abs(b[1] - a[1]) / this.cylR / D2R : 0)
        : this.cMode === 'normal' ? Math.abs(c1 - c0) : 0;
      if (ang > 0) n = Math.min(240, Math.max(1, Math.ceil(ang / 3)));
    }
    let wa = this.work(a, c0);
    let wb = n === 1 ? this.work(b, c1) : wa;
    const pieces: [Vec, Vec, number][] = [];
    let len = 0;
    if (n === 1) {
      const l = Math.hypot(wb[0] - wa[0], wb[1] - wa[1], wb[2] - wa[2]);
      pieces.push([wa, wb, l]);
      len = l;
    } else {
      for (let i = 1; i <= n; i++) {
        const f = i / n;
        const p: Vec = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
        wb = this.work(p, c0 + (c1 - c0) * f);
        const l = Math.hypot(wb[0] - wa[0], wb[1] - wa[1], wb[2] - wa[2]);
        pieces.push([wa, wb, l]);
        len += l;
        wa = wb;
      }
    }
    if (len < 1e-9) return;
    let dt: number;
    if (rapid) {
      dt = (len / Math.max(this.opt.rapidRate, 1)) * 60;
      this.rapidTime += dt;
      this.rapidLength += len;
    } else {
      const midR = this.lathe ? (a[0] + b[0]) / 2 : 0;
      let f = feedOverride !== undefined ? feedOverride * this.currentRpm(midR) : this.feedPerMinute(midR);
      if (!(f > 0)) f = 100; // Ohne Vorschub/Drehzahl nicht rechenbar -> grob annehmen (Meldung kommt separat)
      dt = (len / f) * 60;
      this.feedTime += dt;
      this.feedLength += len;
      const use = this.toolUses.get(this.tool);
      if (use) use.cutTime += dt;
    }
    if (this.lathe && !rapid && !this.liveToolOn && Math.abs(a[0]) > 0.6 && Math.abs(b[0]) > 0.6 && Math.abs(b[2] - a[2]) > 0.5) {
      // Drehen: Bohrer/Gewindebohrer (stehend) arbeiten nur auf der Drehmitte – sonst ist die Art im Rüstplan vermutlich falsch
      const info = this.toolsByNumber.get(this.tool);
      if (info && (info.kind === 'drill' || info.kind === 'tap')) {
        this.diagOnce(`kind${this.tool}`, this.curLine, 'warning',
          `T${String(this.tool).padStart(2, '0')} steht im Rüstplan als ${info.kind === 'drill' ? 'Bohrer' : 'Gewindebohrer'}, fährt aber außerhalb der Drehmitte längs – Art im Rüstplan prüfen (Bohrstange/Drehmeißel?)`);
      }
    }
    if (this.lathe && !this.sub && !rapid && b[0] <= 0.5 && a[0] > b[0] + 1 && a[1] === 0 && b[1] === 0 && c0 === 0 && c1 === 0) {
      this.lastCutZ = b[2]; // Abstechen: Länge des Teils für die Gegenspindel
    }
    let flags = (this.sub ? SEGF_SUB : 0) | (this.lathe && (this.liveToolOn || this.cAxisOn || this.cMode !== 'normal' || c0 !== 0 || c1 !== 0
      || a[1] !== 0 || b[1] !== 0) ? SEGF_MILL : 0);
    if (flags & SEGF_MILL) {
      this.hasMill = true;
      if (this.axialTool()) flags |= SEGF_AXIAL;
    }
    const t0 = this.time;
    let acc = 0;
    for (const [pa, pb, l] of pieces) {
      acc += l;
      this.buf.push(pa, pb, rapid ? SEG_RAPID : SEG_FEED, this.curLine, this.tool, t0 + dt * (acc / len), flags);
    }
    this.time = t0 + dt;
  }

  private dwell(seconds: number) {
    if (this.capture || !(seconds > 0)) return;
    this.time += seconds;
    this.dwellTime += seconds;
    const p = this.work(this.pos, this.c);
    this.buf.push(p, p, SEG_DWELL, this.curLine, this.tool, this.time, this.sub ? SEGF_SUB : 0);
  }

  private moveTo(target: Vec, rapid: boolean, feedOverride?: number) {
    this.emit(this.pos, target, rapid, feedOverride);
    this.pos = target;
    this.c = this.cTo;
  }

  // ---------------------------------------------------------------- Koordinaten

  private get scale() { return this.inch ? 25.4 : 1; }

  /** Programmierter X-Wert -> interne Koordinate (Drehen: Radius) */
  private xv(v: number) { return (this.lathe && this.opt.diameterMode ? v / 2 : v) * this.scale; }

  private target(b: Block): Vec {
    const t: Vec = [...this.pos] as Vec;
    const s = this.scale;
    const abs = this.absolute;
    const X = b.get('X'), Y = b.get('Y'), Z = b.get('Z');
    if (X !== undefined) t[0] = abs ? this.xv(X) : this.pos[0] + this.xv(X);
    if (Y !== undefined) t[1] = abs ? Y * s : this.pos[1] + Y * s;
    if (Z !== undefined) t[2] = abs ? Z * s : this.pos[2] + Z * s;
    if (this.lathe) {
      const U = b.get('U'), W = b.get('W');
      if (U !== undefined) t[0] = this.pos[0] + this.xv(U);
      if (W !== undefined && this.subLetter !== 'W') t[2] = this.pos[2] + W * s;
      if (this.opt.latheSystem === 'A' && this.cMode === 'normal') {
        const V = b.get('V');
        if (V !== undefined) t[1] = this.pos[1] + V * s;
      }
      this.readC(b, t);
      this.readB(b);
    }
    return t;
  }

  /** B-Wort (Schwenkkopf) merken – bestimmt, ob ein Fräser axial (Stirnseite) oder radial (Mantel) steht */
  private readB(b: Block) {
    if (!this.bLetter) return;
    const B = b.get(this.bLetter);
    if (B === undefined) return;
    this.bAngle = this.opt.latheSystem === 'A' || this.absolute ? B : (this.bAngle ?? 0) + B;
  }

  /** Fräser steht in Z (Bearbeitung von der Stirnseite): B ≈ 0°/180°, ohne B-Achse in der Ebene G17 */
  /** Bohrrichtung des laufenden Bohrzyklus (Drehen), sonst null */
  private cycleAxis: 'x' | 'z' | null = null;

  private axialTool(): boolean {
    // Bohrzyklen geben die Richtung vor: G83…G86 bohren in Z (Stirnseite), G87…G89 in X (Mantel) – unabhängig von G17/G18/G19
    if (this.cycleAxis) return this.cycleAxis === 'z';
    if (this.bAngle !== null) {
      const m = ((this.bAngle % 180) + 180) % 180;
      return m < 1 || m > 179;
    }
    return this.plane === 17;
  }

  private hasAxis(b: Block) {
    return b.has('X') || b.has('Y') || b.has('Z')
      || (this.lathe && (b.has('U') || b.has('W') || b.has('V') || (!!this.cLetter && b.has(this.cLetter)) || (this.opt.latheSystem === 'A' && b.has('H'))
        || (!!this.bLetter && b.has(this.bLetter))));
  }

  // ---------------------------------------------------------------- Kreisbögen

  private arc(b: Block, cw: boolean) {
    const p0 = this.pos;
    const p1 = this.target(b);
    // Achsen der Ebene: [a, b, Normale]
    const [ia, ib, ic] = this.plane === 17 ? [0, 1, 2] : this.plane === 18 ? [2, 0, 1] : [1, 2, 0];
    const offLetter = ['I', 'J', 'K']; // Mittelpunktsversatz je Achse x, y, z
    const a0 = p0[ia], b0 = p0[ib], a1 = p1[ia], b1 = p1[ib];
    let ca: number, cb: number;
    const s = this.scale;
    const R = b.get('R');
    const line = this.curLine;
    if (R !== undefined && !b.has(offLetter[ia]) && !b.has(offLetter[ib])) {
      const r = R * s;
      const dx = a1 - a0, dy = b1 - b0;
      const d = Math.hypot(dx, dy);
      if (d < 1e-9) {
        this.diag(line, 'error', 'Kreisbogen mit R: Start- und Endpunkt sind gleich');
        this.moveTo(p1, false);
        return;
      }
      let h2 = r * r - (d / 2) * (d / 2);
      if (h2 < -1e-6 * r * r - 1e-6) {
        this.diag(line, 'error', `Radius R${R} ist zu klein für den Abstand ${(d / s).toFixed(3)} zwischen Start und Ende`, b.word('R'));
      }
      h2 = Math.max(h2, 0);
      const h = Math.sqrt(h2) * (r < 0 ? -1 : 1);
      const ma = (a0 + a1) / 2, mb = (b0 + b1) / 2;
      // rechts der Fahrtrichtung für G2, links für G3
      const side = cw ? 1 : -1;
      ca = ma + (side * h * dy) / d;
      cb = mb - (side * h * dx) / d;
    } else {
      const oa = (b.get(offLetter[ia]) ?? 0) * s;
      const ob = (b.get(offLetter[ib]) ?? 0) * s;
      if (!b.has(offLetter[ia]) && !b.has(offLetter[ib])) {
        this.diag(line, 'error', 'Kreisbogen ohne Mittelpunkt (I/J/K) oder Radius (R)');
        this.moveTo(p1, false);
        return;
      }
      ca = a0 + oa;
      cb = b0 + ob;
    }
    const r0 = Math.hypot(a0 - ca, b0 - cb);
    const r1 = Math.hypot(a1 - ca, b1 - cb);
    if (Math.abs(r0 - r1) > 0.01 + 1e-4 * r0) {
      this.diag(line, 'error',
        `Kreisbogen passt nicht: Radius am Start ${(r0 / s).toFixed(3)}, am Ende ${(r1 / s).toFixed(3)}`);
    }
    const st = Math.atan2(b0 - cb, a0 - ca);
    const en = Math.atan2(b1 - cb, a1 - ca);
    let sweep = en - st;
    const full = Math.hypot(a1 - a0, b1 - b0) < 1e-7;
    if (cw) { if (sweep >= -1e-9) sweep -= 2 * Math.PI; if (full) sweep = -2 * Math.PI; }
    else { if (sweep <= 1e-9) sweep += 2 * Math.PI; if (full) sweep = 2 * Math.PI; }
    if (full && R !== undefined && !b.has(offLetter[ia]) && !b.has(offLetter[ib])) sweep = 0;

    const rMax = Math.max(r0, r1, 1e-3);
    const tol = 0.005;
    const step = Math.min(Math.max(2 * Math.acos(Math.max(-1, 1 - tol / rMax)), 0.01), 0.2);
    const n = Math.min(Math.max(Math.ceil(Math.abs(sweep) / step), 1), 720);
    const c0 = p0[ic], c1 = p1[ic];
    let prev = p0;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const ang = st + sweep * t;
      const rr = r0 + (r1 - r0) * t;
      const p: Vec = [0, 0, 0];
      if (k === n) {
        p[0] = p1[0]; p[1] = p1[1]; p[2] = p1[2];
      } else {
        p[ia] = ca + rr * Math.cos(ang);
        p[ib] = cb + rr * Math.sin(ang);
        p[ic] = c0 + (c1 - c0) * t;
      }
      this.emit(prev, p, false);
      prev = p;
    }
    this.pos = p1;
  }

  // ---------------------------------------------------------------- Programmlauf

  run(src: string): Toolpath {
    const texts = src.split('\n');
    this.texts = texts;
    const vars: MacroVars = new Map();
    this.lines = texts.map((t) => tokenizeLine(t, vars));
    // Fräsen ohne M6 im ganzen Programm: T wechselt direkt ein (ältere Fanuc), sonst wäre nie ein Werkzeug aktiv
    if (!this.lathe && this.opt.toolChangeOnT === undefined) {
      this.directT = !this.lines.some((tl) => tl.words.some((w) => w.letter === 'M' && this.mEffect(w.value) === 'tool_change'));
    }
    this.lines.forEach((tl, i) => {
      if (tl.n !== null && !this.nMap.has(tl.n)) this.nMap.set(tl.n, i);
    });
    const startPos = [...this.pos] as Vec;
    let lastCode = -1;
    for (let i = 0; i < this.lines.length; i++) {
      const tl = this.lines[i];
      if (this.ended) {
        if (tl.words.length) this.diagOnce('afterEnd', i, 'info', 'Wird nach Programmende (M30/M2) nicht mehr ausgeführt');
        continue;
      }
      if (tl.words.length) lastCode = i;
      const skipTo = this.execLine(i);
      if (skipTo !== undefined) i = skipTo;
    }
    if (!this.ended && lastCode >= 0) {
      this.diag(lastCode, 'info', 'Kein Programmende (M30 oder M2) gefunden');
    }
    return this.result(startPos, texts.length);
  }

  /** Führt Zeile i aus. Rückgabe: Zeilenindex, nach dem weitergemacht wird (für Zyklen mit P/Q) */
  private execLine(i: number): number | undefined {
    const tl = this.lines[i];
    this.curLine = i;
    if (!this.capture) {
      for (const p of tl.problems) this.diag(i, p.severity, p.message, p);
    }
    if (!tl.words.length) return undefined;
    this.cTo = this.c;
    const b = new Block(tl, (w, msg) => this.diag(i, 'error', msg, w));

    // Unbekannte Adressbuchstaben
    for (const w of tl.words) {
      if (w.letter !== 'G' && w.letter !== 'M' && !AXIS_LETTERS.has(w.letter)) {
        this.diag(i, 'warning', `Unbekannte Adresse „${w.letter}“`, w);
      }
    }
    this.checkMachine(i, b);
    this.checkDecimalPoints(b);
    // Codes, die laut Maschinentabelle eine Spindel wählen (z. B. G54 = Haupt-, G55 = Gegenspindel, M103 = Gegenspindel
    // ein). Bei Kühlmittel, Klemmen, Bremse, C-Achse usw. sagt die Spindel nur, worauf der Code wirkt – das Werkzeug
    // arbeitet weiter an derselben Spindel (z. B. beim Abgreifen: M108, M50, M78 während des Abstechens).
    if (this.codeTable && this.lathe) {
      for (const w of b.tl.words) {
        if (w.letter !== 'G' && w.letter !== 'M') continue;
        const def = this.codeTable.get(codeKey(`${w.letter}${w.value}`));
        if (def?.spindle && SPINDLE_SELECTING.has(def.effect)) this.selectSpindle(def.spindle === 'sub');
      }
    }

    // --- modale G-Codes ohne Bewegung
    for (const g of b.g) {
      switch (g) {
        case 17: case 18: case 19: this.plane = g; break;
        case 20: this.inch = true; this.diagOnce('inch', i, 'info', 'Zoll-Programm (G20): Anzeige in mm umgerechnet'); break;
        case 21: this.inch = false; break;
        case 40: if (this.comp) this.compEndPending = true; break;
        case 41: case 42: this.startComp(i, g === 41 ? 1 : -1); break;
        case 96: this.css = true; break;
        case 97: this.css = false; break;
      }
      if (this.lathe && this.opt.latheSystem === 'A') {
        if (g === 98) this.feedPerRev = false;
        if (g === 99) this.feedPerRev = true;
      } else {
        if (g === 90) this.absolute = true;
        if (g === 91) this.absolute = false;
        if (g === 94) this.feedPerRev = false;
        if (g === 95) this.feedPerRev = true;
        if (!this.lathe && g === 98) this.returnInitial = true;
        if (!this.lathe && g === 99) this.returnInitial = false;
      }
    }

    // --- F, S, T
    const F = b.get('F');
    if (F !== undefined && !b.hasG(76) && !this.isThreadCycleBlock(b)) {
      this.feed = F * this.scale;
      if (this.feedPerRev && F > 2 && !b.hasG(32, 33, 92, 78)) {
        this.diag(i, 'warning', `F${F} mm/U ist ungewöhnlich groß – Vorschub pro Minute gemeint (${this.lathe && this.opt.latheSystem === 'A' ? 'G98' : 'G94'})?`, b.word('F'));
      } else if (!this.feedPerRev && F > 0 && F < 5) {
        this.diag(i, 'warning', `F${F} mm/min ist sehr klein – Vorschub pro Umdrehung gemeint (${this.lathe && this.opt.latheSystem === 'A' ? 'G99' : 'G95'})?`, b.word('F'));
      }
    }
    const S = b.get('S');
    const limitBlock = this.lathe && ((this.opt.latheSystem === 'A' && b.hasG(50)) || (this.opt.latheSystem === 'B' && b.hasG(92)));
    if (S !== undefined) {
      if (limitBlock) this.rpmLimit = S;
      else if (this.css) this.vc = S;
      else this.rpm = S;
      // angetriebenes Werkzeug: wird in diesem Satz eingeschaltet oder läuft schon (und keine Spindel wird gestartet)
      const effs = b.m.map((m) => this.mEffect(m));
      const live = this.lathe && (effs.some((e) => e === 'live_tool_cw' || e === 'live_tool_ccw')
        || (this.liveToolOn && !effs.some((e) => e === 'spindle_cw' || e === 'spindle_ccw')));
      const max = live && (this.opt.maxLiveRpm ?? 0) > 0 ? this.opt.maxLiveRpm! : this.opt.maxRpm;
      if (!limitBlock && !this.css && max > 0 && S > max) {
        const what = live && (this.opt.maxLiveRpm ?? 0) > 0 ? 'Grenze der angetriebenen Werkzeuge' : 'Maschinengrenze';
        this.diag(i, 'warning', `Drehzahl S${S} liegt über der ${what} (${max} 1/min)`, b.word('S'));
      }
    }
    if (this.css && b.hasG(96) && this.lathe && !this.rpmLimit) {
      this.diag(i, 'warning', `Konstante Schnittgeschwindigkeit (G96) ohne Drehzahlbegrenzung – vorher ${this.opt.latheSystem === 'A' ? 'G50' : 'G92'} S… programmieren`);
    }
    const T = b.word('T');
    if (T !== undefined) this.selectTool(b, T);

    // --- M-Codes (Spindel/Werkzeugwechsel vor der Bewegung)
    let end = false;
    for (const m of b.m) {
      const e = this.mEffect(m);
      if (e === 'spindle_cw' || e === 'spindle_ccw') {
        this.mainSpindleOn = true;
        this.resetC(); // Spindel dreht wieder: Lage der C-Achse spielt fürs Drehen keine Rolle mehr
      }
      else if (e === 'spindle_stop') this.mainSpindleOn = false;
      else if (e === 'live_tool_cw' || e === 'live_tool_ccw') this.liveToolOn = true;
      else if (e === 'live_tool_stop') this.liveToolOn = false;
      else if (e === 'select_sub') this.selectSpindle(true);
      else if (e === 'select_main') this.selectSpindle(false);
      else if (e === 'c_axis_on') this.cAxisOn = true;
      else if (e === 'c_axis_off') { this.cAxisOn = false; this.resetC(); }
      else if (e === 'tool_change') this.toolChange(i);
      else if (e === 'subprogram') this.diag(i, 'warning', `Unterprogrammaufruf (M${m}) wird nicht simuliert`);
      else if (e === 'stop') this.diag(i, 'info', this.codeTable?.get(`M${m}`)?.text || (m === 1 ? 'Wahlweiser Halt (M1)' : `Programmhalt (M${m})`));
      else if (e === 'program_end') end = true;
    }
    this.spindleOn = this.mainSpindleOn || this.liveToolOn;
    if (this.spindleOn) this.maxRpmSeen = Math.max(this.maxRpmSeen, this.css ? (this.rpmLimit || this.opt.maxRpm) : this.rpm);

    let skipTo: number | undefined;
    const segsBefore = this.buf.count;
    if (!tl.unsupported) skipTo = this.execMotion(b);
    // G40 ohne Bewegung: abgewählt wird mit dem nächsten Verfahrsatz
    if (this.compEndPending && this.buf.count > segsBefore) { this.compEndPending = false; this.finishComp(true); }

    if (end) this.ended = true;
    return skipTo;
  }

  private isThreadCycleBlock(b: Block) {
    return this.lathe && b.hasG(76) && (b.has('X') || b.has('U'));
  }

  private checkDecimalPoints(b: Block) {
    if (!this.opt.decimalPointCheck || this.capture) return;
    if (b.hasG(4, 10, 65)) return;
    // Zweisatzige Drehzyklen: P/Q/R im ersten Satz sind ganzzahlige Parameter
    const cycleParams = this.lathe && b.hasG(71, 72, 73, 74, 75, 76);
    for (const w of b.tl.words) {
      if (!DECIMAL_LETTERS.has(w.letter) || w.dot || w.value === 0) continue;
      if (cycleParams && w.letter === 'R') continue;
      this.diag(this.curLine, 'warning',
        `${w.letter}${w.value} ohne Dezimalpunkt – viele Steuerungen (Fanuc) lesen das als ${(w.value / 1000).toFixed(3)} mm. Gemeint ist wohl ${w.letter}${w.value}.`, w);
    }
  }

  // ---------------------------------------------------------------- Fräserradiuskorrektur

  /** G41/G42: ab hier wird die Bahn (in G17) um den Fräserradius versetzt – verrechnet beim Abwählen (G40) */
  private startComp(i: number, side: 1 | -1) {
    if (this.capture) return;
    if (this.plane !== 17) {
      if (!this.compWarned) {
        this.compWarned = true;
        this.diag(i, 'info', this.lathe
          ? 'Schneidenradiuskorrektur beim Drehen (G41/G42) wird nicht verrechnet – angezeigt wird die programmierte Bahn'
          : 'Radiuskorrektur außerhalb der Ebene G17 wird nicht verrechnet – angezeigt wird die programmierte Bahn');
      }
      return;
    }
    if (this.comp?.side === side) return;
    if (this.comp) this.finishComp(false);
    const d = this.toolUses.get(this.tool)?.diameter ?? 0;
    const T = `T${String(this.tool).padStart(2, '0')}`;
    if (!(d > 0)) {
      this.diagOnce(`compNoD${this.tool}`, i, 'warning', `Radiuskorrektur (G${side === 1 ? 41 : 42}): ${T} hat keinen Durchmesser im Rüstplan – angezeigt wird die programmierte Bahn`);
      return;
    }
    this.diagOnce(`comp${this.tool}`, i, 'info', `Radiuskorrektur G${side === 1 ? 41 : 42} verrechnet mit dem Radius von ${T} (r ${+(d / 2).toFixed(3)} mm) – angezeigt wird die Fräsermittelpunktbahn`);
    this.comp = { start: this.buf.count, side, r: d / 2 };
  }

  /**
   * Versetzt die Segmente der offenen Kette (Werkstückkoordinaten XY) auf die Fräsermittelpunktbahn.
   * Anfahrsatz: vom unkorrigierten Startpunkt senkrecht zum nächsten Element; Abwahlsatz (G40, cancel): zurück
   * auf den unkorrigierten Endpunkt. Ecken: Schnittpunkt der versetzten Geraden (Gehrung, bei spitzen Ecken begrenzt).
   */
  private finishComp(cancel: boolean) {
    const c = this.comp;
    this.comp = null;
    this.compEndPending = false;
    if (!c) return;
    const buf = this.buf;
    const s0 = c.start, s1 = buf.count;
    if (s1 <= s0) return;
    const P = buf.pts;
    // Richtung (Normale links) je Segment mit Bewegung in XY; Anfahrsatz (erster Satz mit XY-Bewegung) und
    // Abwahlsatz geben keine Richtung vor
    const lastLine = buf.line[s1 - 1];
    let startLine = -1;
    for (let k = s0; k < s1 && startLine < 0; k++) {
      const o = k * 6;
      if (Math.hypot(P[o + 3] - P[o], P[o + 4] - P[o + 1]) >= 1e-6) startLine = buf.line[k];
    }
    const nx = new Float64Array(s1 - s0), ny = new Float64Array(s1 - s0), has = new Uint8Array(s1 - s0);
    for (let k = s0; k < s1; k++) {
      const o = k * 6;
      const dx = P[o + 3] - P[o], dy = P[o + 4] - P[o + 1];
      const l = Math.hypot(dx, dy);
      if (l < 1e-6 || buf.line[k] === startLine || (cancel && buf.line[k] === lastLine)) continue;
      nx[k - s0] = (-dy / l) * c.side;
      ny[k - s0] = (dx / l) * c.side;
      has[k - s0] = 1;
    }
    // Versatz je Knoten (Ende von Segment k): letzte Richtung davor, nächste danach
    const n = s1 - s0;
    const prevIdx = new Int32Array(n), nextIdx = new Int32Array(n);
    let last = -1;
    for (let j = 0; j < n; j++) { if (has[j]) last = j; prevIdx[j] = last; }
    last = -1;
    for (let j = n - 1; j >= 0; j--) { nextIdx[j] = last; if (has[j]) last = j; }
    const off = new Float64Array(2 * n);
    for (let j = 0; j < n; j++) {
      if (cancel && j === n - 1) continue; // Endpunkt der Abwahl bleibt unkorrigiert
      const a = prevIdx[j], b = nextIdx[j];
      let ox = 0, oy = 0;
      if (a >= 0 && b >= 0) {
        const mx = nx[a] + nx[b], my = ny[a] + ny[b];
        const ml = Math.hypot(mx, my);
        if (ml < 1e-6) { ox = nx[a]; oy = ny[a]; } // Umkehr
        else {
          const len = Math.min(2 / ml, 3); // 1/cos(halber Winkel), gekappt
          ox = (mx / ml) * len; oy = (my / ml) * len;
        }
      } else if (a >= 0) { ox = nx[a]; oy = ny[a]; }
      else if (b >= 0) { ox = nx[b]; oy = ny[b]; }
      off[2 * j] = ox * c.r; off[2 * j + 1] = oy * c.r;
    }
    let gouge = -1;
    for (let k = s0; k < s1; k++) {
      const j = k - s0, o = k * 6;
      const dx0 = P[o + 3] - P[o], dy0 = P[o + 4] - P[o + 1];
      if (j > 0) { P[o] += off[2 * (j - 1)]; P[o + 1] += off[2 * (j - 1) + 1]; }
      P[o + 3] += off[2 * j]; P[o + 4] += off[2 * j + 1];
      // läuft der versetzte Weg gegen die Kontur, ist sie zu eng für den Fräser (Innenradius kleiner als Fräserradius)
      if (gouge < 0 && has[j] && (P[o + 3] - P[o]) * dx0 + (P[o + 4] - P[o + 1]) * dy0 < -1e-9) gouge = buf.line[k];
    }
    if (gouge >= 0) {
      this.diag(gouge, 'warning', `Radiuskorrektur: Kontur ist hier enger als der Fräserradius (r ${+c.r.toFixed(3)} mm) – die Steuerung würde abbrechen oder die Kontur verletzen`);
    }
  }

  private selectTool(b: Block, w: Word) {
    const raw = b.tl.words.find((x) => x === w)!;
    const digits = Math.abs(Math.round(raw.value));
    const text = String(digits);
    // Drehen: T0101 = Werkzeug 01, Korrektur 01; Fräsen: T5 = Werkzeug 5
    let num = digits;
    // geschrieben Ziffern (führende Nullen zählen): T0101 → 01|01, T29029 (Tsugami: Werkzeug|Revolver|Korrektur) → 29
    const written = raw.len - 1 - (raw.value < 0 ? 1 : 0);
    if (this.lathe && written === 5) num = Math.floor(digits / 1000);
    else if (this.lathe && (text.length >= 3 || raw.len >= 4)) num = Math.floor(digits / 100);
    if (this.lathe) {
      if (num !== this.tool && num !== 0) this.activateTool(num, w);
    } else if (this.directT) {
      if (num !== this.tool && num !== 0) this.activateTool(num, w);
    } else {
      this.pendingTool = num;
    }
  }

  private toolChange(i: number) {
    if (this.lathe) return;
    if (this.pendingTool < 0) {
      this.diag(i, 'warning', 'Werkzeugwechsel M6 ohne vorher gewähltes Werkzeug (T…)');
      return;
    }
    this.activateTool(this.pendingTool);
  }

  private activateTool(num: number, w?: Word) {
    if (this.capture) return;
    if (this.comp) this.finishComp(false);
    this.tool = num;
    this.toolChanges++;
    if (!this.toolUses.has(num)) {
      const info = this.toolsByNumber.get(num);
      // Nicht im Rüstplan: aus den CAM-Kommentaren davor raten (nur für die Darstellung)
      const guess = info ? null : guessTool(this.commentsBefore(this.curLine));
      this.toolUses.set(num, {
        number: num, firstLine: this.curLine, name: info?.name ?? guess?.name ?? '', kind: info?.kind ?? guess?.kind ?? '',
        diameter: info?.diameter ?? guess?.diameter ?? 0, known: !!info, cutTime: 0,
        ...(guess ? { guessed: true, corner_radius: guess.corner_radius } : {}),
      });
      if (!info && this.toolsByNumber.size > 0) {
        this.diag(this.curLine, 'warning', `T${String(num).padStart(2, '0')} ist im Rüstplan nicht belegt`, w);
      }
      if (info && SIZE_REQUIRED_KINDS.includes(info.kind) && !(info.diameter > 0)) {
        const what = info.kind === 'grooving' ? 'keine Breite' : 'keinen Durchmesser';
        this.diag(this.curLine, 'warning', `T${String(num).padStart(2, '0')} hat im Rüstplan ${what} – bitte eintragen, die Simulation nimmt sonst einen Ersatzwert an`, w);
      }
    }
  }

  /** Kommentare der Zeilen vor einem Werkzeugwechsel (bis zur letzten Zeile mit Bewegung/Wörtern außer N/G/M/T) – nächste zuerst */
  private commentsBefore(line: number): string[] {
    const out: string[] = [];
    for (let i = line; i >= 0 && i >= line - 12; i--) {
      const t = this.texts[i] ?? '';
      for (const m of t.matchAll(/\(([^)]*)\)/g)) out.push(m[1].trim());
      if (i < line && this.lines[i]?.words.some((w) => !'NGMT'.includes(w.letter))) break;
    }
    return out;
  }

  private checkFeedMove(b: Block, threading = false) {
    if (this.capture) return;
    if (!(this.feed > 0) && !threading) {
      this.diagOnce('nofeed', this.curLine, 'error', 'Vorschubbewegung ohne Vorschub – F fehlt');
    }
    if (this.lathe && this.liveToolOn && this.tool > 0) {
      const info = this.toolsByNumber.get(this.tool);
      if (info && !info.live) {
        this.diagOnce(`live${this.tool}`, this.curLine, 'warning',
          `Angetriebenes Werkzeug eingeschaltet, aber T${String(this.tool).padStart(2, '0')} (${info.name || 'ohne Bezeichnung'}) steht im Rüstplan nicht als angetrieben`);
      }
    }
    if (!this.spindleOn) {
      this.diagOnce('nospindle', this.curLine, 'warning', 'Vorschubbewegung bei stehender Spindel (M3/M4 fehlt)');
    }
    if (this.feedPerRev && !this.css && !(this.rpm > 0)) {
      this.diagOnce('norpm', this.curLine, 'warning', 'Vorschub pro Umdrehung, aber keine Drehzahl (S) programmiert');
    }
    if (this.tool === 0 && !this.lathe && this.toolUses.size === 0) {
      this.diagOnce('notool', this.curLine, 'warning', 'Vorschubbewegung ohne eingewechseltes Werkzeug');
    }
    void b;
  }

  // ---------------------------------------------------------------- Bewegungen & Zyklen

  private execMotion(b: Block): number | undefined {
    const i = this.curLine;
    // Verweilzeit: X/U/P sind hier keine Koordinaten
    if (b.hasG(4)) {
      const P = b.get('P'), X = b.get('X'), U = b.get('U');
      this.dwell(P !== undefined ? P / 1000 : (X ?? U ?? 0));
      return undefined;
    }
    if (b.hasG(10, 65)) return undefined; // Datensetzen / Makroaufruf
    if (!this.lathe && b.hasG(68) && this.gEffect(68) !== 'tilt_on') { this.setRotation(b); return undefined; }
    if (!this.lathe && b.hasG(69) && this.rot) this.setRotation(null);
    if (this.lathe && this.subLetter && b.has(this.subLetter)) this.moveSub(b);
    if (b.hasG(28, 30)) {
      // Über Zwischenpunkt zum Referenzpunkt – nur die angegebenen Achsen
      const mid = this.target(b);
      this.moveTo(mid, true);
      const t: Vec = [...this.pos] as Vec;
      if (b.has('X') || b.has('U')) t[0] = this.home[0];
      if (b.has('Y') || b.has('V')) t[1] = this.home[1];
      if (b.has('Z') || b.has('W')) t[2] = this.homeProg()[2];
      this.moveTo(t, true);
      return undefined;
    }
    if (b.hasG(53)) {
      const t: Vec = [...this.pos] as Vec;
      if (b.has('X')) t[0] = this.home[0];
      if (b.has('Y')) t[1] = this.home[1];
      if (b.has('Z')) t[2] = this.homeProg()[2];
      this.moveTo(t, true);
      return undefined;
    }
    const coordSet = (this.lathe && this.opt.latheSystem === 'A' && b.hasG(50)) || ((!this.lathe || this.opt.latheSystem === 'B') && b.hasG(92));
    if (coordSet) {
      if (this.hasAxis(b)) {
        this.pos = this.target(b);
        this.diag(i, 'info', 'Koordinatensystem gesetzt – die Simulation übernimmt die Position ohne Bewegung');
      }
      return undefined;
    }

    // C-Achse: Polarkoordinaten- und Zylinderinterpolation
    if (this.lathe) {
      for (const g of b.g) {
        const e = this.gEffect(g);
        if (e === 'polar_on') this.enterPolar();
        else if (e === 'polar_off') this.leaveMode();
        else if (e === 'cylinder_on' || e === 'cylinder_off') {
          // G7.1 C<Radius> ein, G7.1 C0 aus – das C-Wort ist hier keine Bewegung
          const r = b.get(this.cLetter || 'C') ?? 0;
          if (e === 'cylinder_on' && r > 0) this.enterCylinder(r * this.scale);
          else this.leaveMode();
          return undefined;
        }
      }
    }

    // Drehzyklen
    if (this.lathe) {
      if (b.hasG(70)) return this.cycleG70(b);
      if (b.hasG(71)) return this.cycleG71(b, false);
      if (b.hasG(72)) return this.cycleG71(b, true);
      if (b.hasG(73)) return this.cycleG73(b);
      if (b.hasG(74)) return this.cycleG74(b);
      if (b.hasG(75)) return this.cycleG75(b);
      if (b.hasG(76)) return this.cycleG76(b);
    }

    // Motion-Modus setzen
    for (const g of b.g) {
      if (g === 0 || g === 1 || g === 2 || g === 3 || g === 32 || g === 33) { this.motion = g; this.cycle = null; }
      if (g === 80) this.cycle = null;
    }
    const boxCodes = this.opt.latheSystem === 'A' ? [90, 92, 94] : [77, 78, 79];
    const drillCodes = this.lathe ? DRILL_CYCLES_LATHE : DRILL_CYCLES_MILL;
    let newCycle: number | undefined;
    for (const g of b.g) {
      if (this.lathe && boxCodes.includes(g)) newCycle = g;
      else if (drillCodes.has(g)) newCycle = g;
    }
    if (newCycle !== undefined) {
      this.cycle = { code: newCycle, initialZ: this.pos[2], initialX: this.pos[0], start: [...this.pos] as Vec };
    }
    if (this.cycle) {
      const isBox = this.lathe && boxCodes.includes(this.cycle.code);
      if (isBox) return this.boxCycle(b, newCycle !== undefined);
      return this.drillCycle(b, newCycle !== undefined);
    }

    if (!this.hasAxis(b)) return undefined;
    switch (this.motion) {
      case 0:
        this.moveTo(this.target(b), true);
        break;
      case 1:
        this.checkFeedMove(b);
        this.moveTo(this.target(b), false);
        break;
      case 2:
      case 3:
        this.checkFeedMove(b);
        this.arc(b, this.motion === 2);
        break;
      case 32:
      case 33: {
        this.checkFeedMove(b, true);
        const lead = (b.get('F') ?? b.get('E') ?? this.feed) * this.scale;
        if (b.has('F')) this.feed = lead;
        this.moveTo(this.target(b), false, lead);
        break;
      }
    }
    return undefined;
  }

  // --- Bohrzyklen (Fräsen G81…G89, Drehen G83…G89 in Z-Richtung)
  private drillCycle(b: Block, isNew: boolean): number | undefined {
    if (!this.lathe) return this.drillCycleZ(b, isNew);
    this.cycleAxis = SIDE_DRILL_LATHE.has(this.cycle!.code) ? 'x' : 'z';
    try {
      return this.cycleAxis === 'x' ? this.sideDrillCycle(b, isNew) : this.drillCycleZ(b, isNew);
    } finally {
      this.cycleAxis = null;
    }
  }

  private drillCycleZ(b: Block, isNew: boolean): number | undefined {
    const c = this.cycle!;
    const s = this.scale;
    const R = b.get('R'), Z = b.get('Z'), Q = b.get('Q'), P = b.get('P');
    if (R !== undefined) c.r = R * s;
    if (Z !== undefined) c.z = Z * s;
    if (Q !== undefined) c.q = Q;
    if (P !== undefined) c.p = P;
    const positional = b.has('X') || b.has('Y') || (this.lathe && (b.has('U') || b.has('C')));
    if (!positional && !(isNew && (Z !== undefined || b.has('W')))) return undefined;
    if (c.z === undefined && !b.has('W')) {
      this.diag(this.curLine, 'error', `Bohrzyklus G${c.code} ohne Endtiefe Z`);
      return undefined;
    }
    this.checkFeedMove(b);
    const repeat = Math.max(1, Math.round(b.get('K') ?? b.get('L') ?? 1));
    for (let k = 0; k < repeat; k++) {
      // Positionieren in der Ebene (ohne Z)
      const t: Vec = [...this.pos] as Vec;
      const X = b.get('X'), Y = b.get('Y'), U = b.get('U');
      if (X !== undefined) t[0] = this.absolute ? this.xv(X) : this.pos[0] + this.xv(X);
      if (Y !== undefined) t[1] = this.absolute ? Y * s : this.pos[1] + Y * s;
      if (U !== undefined) t[0] = this.pos[0] + this.xv(U);
      if (k === 0) this.readC(b, t);
      this.moveTo(t, true);
      // R-Ebene: Fräsen absolut (bzw. inkremental bei G91), Drehen immer Abstand vom Ausgangspunkt
      const init = c.initialZ;
      const rLevel = c.r === undefined ? this.pos[2] : (this.lathe || !this.absolute ? init + c.r : c.r);
      let bottom: number;
      if (this.lathe && b.has('W')) bottom = rLevel + (b.get('W')! * s);
      else bottom = !this.absolute && !this.lathe ? rLevel + (c.z ?? 0) : (c.z ?? rLevel);
      this.moveTo([this.pos[0], this.pos[1], rLevel], true);
      this.moveTo([this.pos[0], this.pos[1], bottom], false);
      if ([82, 88, 89].includes(c.code) && c.p) this.dwell(c.p / 1000);
      const retZ = this.lathe ? init : this.returnInitial ? init : rLevel;
      const feedOut = [84, 74, 85, 89].includes(c.code);
      if (feedOut) {
        this.moveTo([this.pos[0], this.pos[1], rLevel], false);
        if (retZ !== rLevel) this.moveTo([this.pos[0], this.pos[1], retZ], true);
      } else {
        this.moveTo([this.pos[0], this.pos[1], retZ], true);
      }
    }
    return undefined;
  }

  /** Radial bohren/gewindebohren/ausdrehen (G87/G88/G89, Drehen mit angetriebenem Werkzeug): Bohrachse X */
  private sideDrillCycle(b: Block, isNew: boolean): number | undefined {
    const c = this.cycle!;
    const s = this.scale;
    const R = b.get('R'), X = b.get('X'), U = b.get('U'), P = b.get('P');
    if (R !== undefined) c.r = R * s; // R ist ein Radiuswert (Abstand Ausgangs- zu R-Ebene)
    if (X !== undefined) c.x = this.xv(X);
    if (P !== undefined) c.p = P;
    const positional = b.has('Z') || b.has('W') || (!!this.cLetter && b.has(this.cLetter)) || b.has('H') || b.has('Y');
    if (!positional && !(isNew && (X !== undefined || U !== undefined))) return undefined;
    if (c.x === undefined && U === undefined) {
      this.diag(this.curLine, 'error', `Bohrzyklus G${c.code} ohne Endtiefe X`);
      return undefined;
    }
    this.checkFeedMove(b);
    const t: Vec = [...this.pos] as Vec;
    const Z = b.get('Z'), W = b.get('W'), Y = b.get('Y');
    if (Z !== undefined) t[2] = Z * s;
    if (W !== undefined) t[2] = this.pos[2] + W * s;
    if (Y !== undefined) t[1] = Y * s;
    this.readC(b, t);
    this.moveTo(t, true);
    const init = c.initialX ?? this.pos[0];
    const rLevel = c.r === undefined ? this.pos[0] : init + c.r;
    const bottom = U !== undefined ? rLevel + this.xv(U) : c.x!;
    this.moveTo([rLevel, this.pos[1], this.pos[2]], true);
    this.moveTo([bottom, this.pos[1], this.pos[2]], false);
    if (c.p) this.dwell(c.p / 1000);
    if (c.code === 88 || c.code === 89) this.moveTo([rLevel, this.pos[1], this.pos[2]], false);
    this.moveTo([init, this.pos[1], this.pos[2]], true);
    return undefined;
  }

  // --- Einfache Drehzyklen G90/G92/G94 (System A) bzw. G77/G78/G79 (System B)
  private boxCycle(b: Block, isNew: boolean): number | undefined {
    const c = this.cycle!;
    if (!this.hasAxis(b)) return undefined;
    if (isNew) c.start = [...this.pos] as Vec;
    const start = c.start!;
    const kind = this.opt.latheSystem === 'A' ? c.code : ({ 77: 90, 78: 92, 79: 94 } as Record<number, number>)[c.code];
    // Zielpunkt relativ zum Startpunkt (U/W) bzw. absolut
    this.pos = [...start] as Vec;
    const t = this.target(b);
    // Nicht programmierte Werte gelten modal aus dem vorigen Zyklussatz
    if (!isNew && c.x !== undefined && !b.has('X') && !b.has('U')) t[0] = c.x;
    if (!isNew && c.z !== undefined && !b.has('Z') && !b.has('W')) t[2] = c.z;
    c.x = t[0];
    c.z = t[2];
    const tw = b.get('R') ?? b.get('I') ?? b.get('K');
    if (tw !== undefined || isNew) c.taper = (tw ?? 0) * this.scale;
    const taper = c.taper ?? 0;
    const threading = kind === 92;
    this.checkFeedMove(b, threading);
    const lead = threading ? (b.get('F') ?? this.feed) * this.scale : undefined;
    if (kind === 94) {
      this.moveTo([start[0], start[1], t[2] + taper], true);
      this.moveTo([t[0], start[1], t[2]], false);
      this.moveTo([t[0], start[1], start[2]], false);
      this.moveTo([...start] as Vec, true);
    } else {
      // R (Kegel) ist beim Drehen ein Radiuswert
      this.moveTo([t[0] + taper, start[1], start[2]], true);
      this.moveTo([t[0], start[1], t[2]], false, lead);
      if (threading) this.moveTo([start[0], start[1], t[2]], true);
      else this.moveTo([start[0], start[1], t[2]], false);
      this.moveTo([...start] as Vec, true);
    }
    return undefined;
  }

  /** Kontur aus den Sätzen N(P)…N(Q) einsammeln, ohne Segmente zu erzeugen */
  private collectContour(ns: number, nf: number, from: Vec): { pts: Vec[]; end: number } | null {
    const a = this.nMap.get(ns), e = this.nMap.get(nf);
    if (a === undefined || e === undefined || e < a) {
      this.diag(this.curLine, 'error', `Kontur N${ns}…N${nf} nicht gefunden`);
      return null;
    }
    if (this.depth > 2) return null;
    const saved = { pos: this.pos, motion: this.motion, cycle: this.cycle, line: this.curLine, ended: this.ended, c: this.c, cTo: this.cTo };
    this.pos = [...from] as Vec;
    this.capture = [[...from] as Vec];
    this.cycle = null;
    this.depth++;
    for (let k = a; k <= e; k++) this.execLine(k);
    this.depth--;
    const pts = this.capture;
    this.capture = null;
    Object.assign(this, { pos: saved.pos, motion: saved.motion, cycle: saved.cycle, curLine: saved.line, ended: saved.ended, c: saved.c, cTo: saved.cTo });
    return { pts, end: e };
  }

  private cycleG70(b: Block): number | undefined {
    const P = b.get('P'), Q = b.get('Q');
    if (P === undefined || Q === undefined) {
      this.diag(this.curLine, 'error', 'G70 braucht P (Startsatz) und Q (Endsatz)');
      return undefined;
    }
    const a = this.nMap.get(P), e = this.nMap.get(Q);
    if (a === undefined || e === undefined || e < a) {
      this.diag(this.curLine, 'error', `Kontur N${P}…N${Q} nicht gefunden`);
      return undefined;
    }
    if (this.depth > 2) return undefined;
    const start = [...this.pos] as Vec;
    const line = this.curLine;
    const savedMotion = this.motion;
    this.depth++;
    for (let k = a; k <= e; k++) this.execLine(k);
    this.depth--;
    this.curLine = line;
    this.motion = savedMotion;
    this.moveTo(start, true);
    return undefined;
  }

  /** G71 (Längs-Schruppen) bzw. G72 (Plan-Schruppen), zweisatzige Fanuc-Schreibweise */
  private cycleG71(b: Block, facing: boolean): number | undefined {
    const s = this.scale;
    const P = b.get('P'), Q = b.get('Q');
    if (P === undefined || Q === undefined) {
      // Erster Satz: Zustelltiefe und Abhebebetrag
      if (facing) { this.g72Depth = (b.get('W') ?? this.g72Depth) * s; }
      else { this.g71Depth = (b.get('U') ?? this.g71Depth) * s; }
      this.g71Retract = (b.get('R') ?? this.g71Retract) * s;
      return undefined;
    }
    if (b.has('D')) {
      const d = b.get('D')! / 1000;
      if (facing) this.g72Depth = d; else this.g71Depth = d;
    }
    const start = [...this.pos] as Vec;
    const contour = this.collectContour(P, Q, start);
    if (!contour) return undefined;
    const allowX = this.xv(b.get('U') ?? 0);
    const allowZ = (b.get('W') ?? 0) * s;
    const pts = contour.pts.map((p) => [p[0] + allowX, p[1], p[2] + allowZ] as Vec);
    const depth = Math.max(facing ? this.g72Depth : this.g71Depth, 0.05);
    const e = Math.max(this.g71Retract, 0.05);
    this.checkFeedMove(b);
    const F = b.get('F');
    if (F !== undefined) this.feed = F * s;

    // Achsen tauschen, damit beide Zyklen gleich gerechnet werden: "lev" = Zustellachse, "run" = Schnittachse
    const li = facing ? 2 : 0, ri = facing ? 0 : 2;
    const startL = start[li];
    const ext = pts.map((p) => p[li]);
    const inward = Math.min(...ext) < startL; // außen schruppen (Ebenen werden kleiner)
    const target = inward ? Math.min(...ext) : Math.max(...ext);
    const dir = inward ? -1 : 1;
    const levels: number[] = [];
    for (let L = startL + dir * depth; dir * (L - target) < -1e-6; L += dir * depth) {
      levels.push(L);
      if (levels.length > 500) break;
    }
    const startR = start[ri];
    for (const L of levels) {
      // Material liegt "innerhalb", solange v > 0 (außen: Kontur unter der Ebene, innen: darüber).
      // Der erste Konturpunkt (Zustellung vom Startpunkt) zählt nicht als Schnittbegrenzung.
      const v = (q: Vec) => dir * (q[li] - L);
      if (pts.length < 2 || v(pts[1]) <= 0) continue;
      let endR = pts[pts.length - 1][ri];
      for (let k = 2; k < pts.length; k++) {
        const va = v(pts[k - 1]), vb = v(pts[k]);
        if (va > 0 && vb <= 0) {
          const t = va / (va - vb);
          endR = pts[k - 1][ri] + (pts[k][ri] - pts[k - 1][ri]) * t;
          break;
        }
      }
      const p = (l: number, r: number): Vec => {
        const v: Vec = [0, start[1], 0];
        v[li] = l; v[ri] = r;
        return v;
      };
      this.moveTo(p(L, startR), true);
      this.moveTo(p(L, endR), false);
      const back = startR > endR ? 1 : -1;
      this.moveTo(p(L - dir * e, endR + back * e), false);
      this.moveTo(p(L - dir * e, startR), true);
    }
    // Schlichtbahn entlang der Kontur (mit Aufmaß)
    this.moveTo([...pts[0]] as Vec, true);
    for (let k = 1; k < pts.length; k++) this.moveTo([...pts[k]] as Vec, false);
    this.moveTo(start, true);
    return contour.end;
  }

  /** G73 Konturparalleles Schruppen: Kontur mehrfach versetzt abfahren */
  private cycleG73(b: Block): number | undefined {
    const s = this.scale;
    const P = b.get('P'), Q = b.get('Q');
    if (P === undefined || Q === undefined) {
      this.g73Relief = [this.xv(b.get('U') ?? 0), 0, (b.get('W') ?? 0) * s];
      this.g73Relief[1] = Math.max(1, Math.round(b.get('R') ?? 1));
      return undefined;
    }
    const start = [...this.pos] as Vec;
    const contour = this.collectContour(P, Q, start);
    if (!contour) return undefined;
    this.checkFeedMove(b);
    const [ri, n, wi] = this.g73Relief;
    const allowX = this.xv(b.get('U') ?? 0), allowZ = (b.get('W') ?? 0) * s;
    for (let k = n - 1; k >= 0; k--) {
      const f = n > 1 ? k / (n - 1) : 0;
      const dx = ri * f + allowX, dz = wi * f + allowZ;
      const pts = contour.pts.map((p) => [p[0] + dx, p[1], p[2] + dz] as Vec);
      this.moveTo(pts[0], true);
      for (let j = 1; j < pts.length; j++) this.moveTo(pts[j], false);
      this.moveTo(start, true);
    }
    return contour.end;
  }

  /** G74 Tieflochbohren in Z (bzw. Planeinstechen) */
  private cycleG74(b: Block): number | undefined {
    const s = this.scale;
    if (!b.has('Z') && !b.has('W')) {
      this.g74Retract = (b.get('R') ?? this.g74Retract) * s;
      return undefined;
    }
    this.checkFeedMove(b);
    const F = b.get('F');
    if (F !== undefined) this.feed = F * s;
    const start = [...this.pos] as Vec;
    const t = this.target(b);
    const stepX = (b.get('P') ?? 0) / 1000 * s / (this.opt.diameterMode ? 2 : 1);
    const xs: number[] = [];
    if (Math.abs(t[0] - start[0]) > 1e-6 && stepX > 0) {
      const dir = Math.sign(t[0] - start[0]);
      for (let x = start[0]; dir * (x - t[0]) <= 1e-6; x += dir * stepX) xs.push(x);
      if (Math.abs(xs[xs.length - 1] - t[0]) > 1e-6) xs.push(t[0]);
    } else xs.push(t[0]);
    for (const x of xs) {
      this.moveTo([x, start[1], start[2]], true);
      this.moveTo([x, start[1], t[2]], false);
      this.moveTo([x, start[1], start[2]], true);
    }
    this.moveTo(start, true);
    return undefined;
  }

  /** G75 Einstechen in X (mehrere Einstiche über Q-Abstand in Z) */
  private cycleG75(b: Block): number | undefined {
    const s = this.scale;
    if (!b.has('X') && !b.has('U')) {
      this.g74Retract = (b.get('R') ?? this.g74Retract) * s;
      return undefined;
    }
    this.checkFeedMove(b);
    const F = b.get('F');
    if (F !== undefined) this.feed = F * s;
    const start = [...this.pos] as Vec;
    const t = this.target(b);
    const stepZ = (b.get('Q') ?? 0) / 1000 * s;
    const zs: number[] = [];
    if (Math.abs(t[2] - start[2]) > 1e-6 && stepZ > 0) {
      const dir = Math.sign(t[2] - start[2]);
      for (let z = start[2]; dir * (z - t[2]) <= 1e-6; z += dir * stepZ) zs.push(z);
      if (Math.abs(zs[zs.length - 1] - t[2]) > 1e-6) zs.push(t[2]);
    } else zs.push(t[2]);
    for (const z of zs) {
      this.moveTo([start[0], start[1], z], true);
      this.moveTo([t[0], start[1], z], false);
      this.moveTo([start[0], start[1], z], true);
    }
    this.moveTo(start, true);
    return undefined;
  }

  /** G76 Gewindezyklus: Zustellungen mit abnehmender Spantiefe */
  private cycleG76(b: Block): number | undefined {
    const s = this.scale;
    if (!b.has('X') && !b.has('U')) {
      // Erster Satz: P(mmrraa) Q(min. Zustellung µm) R(Schlichtaufmaß)
      if (b.has('Q')) this.g76Params.min = b.get('Q')! / 1000 * s;
      if (b.has('R')) this.g76Params.finish = b.get('R')! * s;
      return undefined;
    }
    this.checkFeedMove(b, true);
    const start = [...this.pos] as Vec;
    const t = this.target(b);
    const height = (b.get('P') ?? 0) / 1000 * s; // Gewindetiefe (Radius)
    const first = (b.get('Q') ?? 0) / 1000 * s || height / 4 || 0.3;
    const taper = (b.get('R') ?? 0) * s;
    const lead = (b.get('F') ?? this.feed) * s;
    const outward = t[0] < start[0] ? 1 : -1; // Außengewinde: Kerndurchmesser kleiner als Start
    const crest = t[0] + outward * height;
    const passes: number[] = [];
    let n = 1;
    while (passes.length < 60) {
      const d = Math.max(first * Math.sqrt(n), passes.length ? passes[passes.length - 1] + this.g76Params.min : first);
      if (d >= height - 1e-6) break;
      passes.push(d);
      n++;
    }
    passes.push(height);
    for (const d of passes) {
      const x = crest - outward * d;
      this.moveTo([x + taper, start[1], start[2]], true);
      this.moveTo([x, start[1], t[2]], false, lead);
      this.moveTo([start[0], start[1], t[2]], true);
      this.moveTo([...start] as Vec, true);
    }
    return undefined;
  }

  // ---------------------------------------------------------------- Ergebnis

  private result(start: Vec, lineCount: number): Toolpath {
    if (this.comp) this.finishComp(false);
    const seg = this.buf.trimmed();
    const n = this.buf.count;
    const lineFirst = new Int32Array(lineCount).fill(-1);
    const lineLast = new Int32Array(lineCount).fill(-1);
    for (let k = 0; k < n; k++) {
      const l = seg.line[k];
      if (lineFirst[l] === -1) lineFirst[l] = k;
      lineLast[l] = k;
    }
    const bounds = computeBounds(seg.pts, seg.type, n, false);
    const feedBounds = computeBounds(seg.pts, seg.type, n, true);
    this.diags.sort((a, b) => a.line - b.line);
    return {
      kind: this.opt.kind,
      diameterMode: this.opt.diameterMode,
      count: n,
      ...seg,
      lineCount,
      lineFirst,
      lineLast,
      bounds,
      feedBounds,
      start,
      stats: {
        totalTime: this.time,
        rapidTime: this.rapidTime,
        feedTime: this.feedTime,
        dwellTime: this.dwellTime,
        rapidLength: this.rapidLength,
        feedLength: this.feedLength,
        toolChanges: this.toolChanges,
        maxRpm: this.maxRpmSeen,
      },
      tools: [...this.toolUses.values()].sort((a, b) => a.firstLine - b.firstLine),
      diagnostics: this.diags,
      hasEnd: this.ended,
      hasMill: this.hasMill,
      hasSub: this.hasSub,
      subMoves: new Float64Array(this.subMoves),
      subPartLength: this.subPartLength,
    };
  }
}

function computeBounds(pts: Float32Array, type: Uint8Array, n: number, feedOnly: boolean): Bounds | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let any = false;
  for (let k = 0; k < n; k++) {
    if (feedOnly && type[k] !== SEG_FEED) continue;
    if (type[k] === SEG_DWELL) continue;
    any = true;
    const o = k * 6;
    for (let j = 0; j < 6; j++) {
      const v = pts[o + j];
      const ax = j % 3;
      if (v < min[ax]) min[ax] = v;
      if (v > max[ax]) max[ax] = v;
    }
  }
  return any ? { min, max } : null;
}

export function interpret(src: string, opt: InterpretOptions & { home?: [number, number, number] }): Toolpath {
  return new Interpreter(opt).run(src);
}
