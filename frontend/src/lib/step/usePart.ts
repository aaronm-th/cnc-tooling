// 3D-Modell des Auftrags für die Simulation laden und ins Werkstück-Koordinatensystem legen
import { computed, ref, shallowRef, watch, type Ref } from 'vue';
import { apiService } from '../../services/api';
import type { Attachment, PartSetup } from '../../types';
import type { Model } from './load';
import { formatOf } from './parse';
import { partGeometry, placement, type PartGeometry } from './placement';

export function usePart(attachments: Ref<Attachment[]>, setup: Ref<PartSetup | undefined>, kind: Ref<'lathe' | 'mill'>) {
  /** 3D-Modelle des Auftrags, die sich lesen lassen */
  const models = computed(() => attachments.value.filter((a) => formatOf(a.name)));
  /** gewähltes Modell, sonst das erste */
  const attachment = computed(() =>
    models.value.find((a) => a.id === setup.value?.attachment_id) ?? models.value[0] ?? null);
  const model = shallowRef<Model | null>(null);
  const loading = ref(false);
  const error = ref('');

  let seq = 0;
  watch(attachment, async (a) => {
    const my = ++seq;
    model.value = null;
    error.value = '';
    if (!a) return;
    loading.value = true;
    try {
      const { loadModel } = await import('./load');
      const m = await loadModel(apiService.attachmentUrl(a.id), formatOf(a.name)!);
      if (my === seq) model.value = m;
    } catch (e) {
      if (my === seq) error.value = e instanceof Error ? e.message : String(e);
    } finally {
      if (my === seq) loading.value = false;
    }
  }, { immediate: true });

  /** Kanten und Achsschnitt in Werkstück-Koordinaten (null = ausgeblendet oder kein Modell) */
  const geometry = computed<PartGeometry | null>(() => {
    const m = model.value, s = setup.value;
    if (!m || !s) return null;
    return partGeometry(m, placement(m, s, kind.value), kind.value);
  });
  const part = computed(() => (setup.value?.show ? geometry.value : null));

  return { models, attachment, loading, error, geometry, part };
}
