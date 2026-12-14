// Einfacher Zeilen-Diff (gemeinsamer Anfang/Ende + LCS im Mittelteil) für den Versionsvergleich

export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
  /** Zeilennummer (1-basiert) im alten bzw. neuen Text */
  a?: number;
  b?: number;
}

const MAX_CELLS = 4_000_000;

export function diffLines(oldText: string, newText: string): DiffLine[] | null {
  const a = oldText.replace(/\r\n?/g, '\n').split('\n');
  const b = newText.replace(/\r\n?/g, '\n').split('\n');
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);
  if ((am.length + 1) * (bm.length + 1) > MAX_CELLS) return null;

  // LCS-Tabelle von hinten
  const n = am.length, m = bm.length;
  const dp = new Uint32Array((n + 1) * (m + 1));
  const w = m + 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = am[i] === bm[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    }
  }
  const out: DiffLine[] = [];
  for (let k = 0; k < pre; k++) out.push({ type: 'same', text: a[k], a: k + 1, b: k + 1 });
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && am[i] === bm[j]) {
      out.push({ type: 'same', text: am[i], a: pre + i + 1, b: pre + j + 1 });
      i++; j++;
    } else if (i < n && (j >= m || dp[(i + 1) * w + j] >= dp[i * w + j + 1])) {
      out.push({ type: 'del', text: am[i], a: pre + i + 1 });
      i++;
    } else {
      out.push({ type: 'add', text: bm[j], b: pre + j + 1 });
      j++;
    }
  }
  for (let k = 0; k < suf; k++) {
    out.push({ type: 'same', text: a[a.length - suf + k], a: a.length - suf + k + 1, b: b.length - suf + k + 1 });
  }
  return out;
}

/** Nur Änderungen mit etwas Kontext zeigen */
export function compactDiff(lines: DiffLine[], context = 2): (DiffLine | { type: 'gap'; count: number })[] {
  const keep = new Uint8Array(lines.length);
  lines.forEach((l, k) => {
    if (l.type !== 'same') for (let d = -context; d <= context; d++) if (k + d >= 0 && k + d < lines.length) keep[k + d] = 1;
  });
  const out: (DiffLine | { type: 'gap'; count: number })[] = [];
  let gap = 0;
  lines.forEach((l, k) => {
    if (keep[k]) {
      if (gap) out.push({ type: 'gap', count: gap });
      gap = 0;
      out.push(l);
    } else gap++;
  });
  if (gap) out.push({ type: 'gap', count: gap });
  return out;
}
