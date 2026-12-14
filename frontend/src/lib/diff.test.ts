import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactDiff, diffLines } from './diff.ts';

test('Zeilen-Diff erkennt Einfügen und Löschen', () => {
  const d = diffLines('a\nb\nc\nd', 'a\nB\nc\nd\ne')!;
  assert.deepEqual(d.map((l) => `${l.type}:${l.text}`), ['same:a', 'del:b', 'add:B', 'same:c', 'same:d', 'add:e']);
  const c = compactDiff(diffLines('1\n2\n3\n4\n5\n6\n7\n8', '1\n2\n3\n4\n5\n6\n7\nX')!, 1);
  assert.equal(c[0].type, 'gap');
});
