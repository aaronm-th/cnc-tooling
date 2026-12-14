import { onBeforeUnmount, shallowRef, ref, watch, type Ref } from 'vue';
import type { InterpretOptions, Toolpath } from './types.ts';

/**
 * Rechnet den Verfahrweg im Worker neu, sobald sich Code oder Optionen ändern (entprellt).
 * Ältere Ergebnisse werden verworfen, wenn inzwischen schon neu gerechnet wird.
 */
export function useToolpath(
  code: Ref<string>,
  options: Ref<(InterpretOptions & { home?: [number, number, number] }) | null>,
  delay = 150,
) {
  const toolpath = shallowRef<Toolpath | null>(null);
  const busy = ref(false);
  const error = ref<string | null>(null);
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let reqId = 0;
  let timer: number | undefined;
  let running = false;
  let queued = false;

  worker.onmessage = (e: MessageEvent<{ id: number; tp?: Toolpath; error?: string }>) => {
    running = false;
    if (e.data.id === reqId) {
      busy.value = false;
      if (e.data.tp) {
        toolpath.value = e.data.tp;
        error.value = null;
      } else error.value = e.data.error || 'Fehler bei der Auswertung';
    }
    if (queued) {
      queued = false;
      send();
    }
  };

  function send() {
    if (!options.value) return;
    // Nur ein Auftrag gleichzeitig; schnelle Änderungen werden zusammengefasst
    if (running) {
      queued = true;
      return;
    }
    running = true;
    busy.value = true;
    reqId++;
    worker.postMessage({ id: reqId, src: code.value, opt: JSON.parse(JSON.stringify(options.value)) });
  }

  function schedule(immediate = false) {
    clearTimeout(timer);
    if (immediate) send();
    else timer = window.setTimeout(send, delay);
  }

  watch(code, () => schedule());
  watch(options, () => schedule(true), { deep: true });
  schedule(true);

  onBeforeUnmount(() => {
    clearTimeout(timer);
    worker.terminate();
  });

  return { toolpath, busy, error, refresh: () => schedule(true) };
}
