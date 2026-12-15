// Web Worker: rechnet das Programm im Hintergrund, damit der Editor beim Tippen flüssig bleibt
import { interpret } from './interpreter.ts';
import type { InterpretOptions } from './types.ts';

interface Request {
  id: number;
  src: string;
  opt: InterpretOptions & { home?: [number, number, number] };
}

self.onmessage = (e: MessageEvent<Request>) => {
  const { id, src, opt } = e.data;
  try {
    const tp = interpret(src, opt);
    const transfer = [tp.pts.buffer, tp.type.buffer, tp.line.buffer, tp.tool.buffer, tp.flags.buffer, tp.tEnd.buffer,
      tp.lineFirst.buffer, tp.lineLast.buffer, tp.subMoves.buffer] as ArrayBuffer[];
    (self as unknown as Worker).postMessage({ id, tp }, transfer);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
