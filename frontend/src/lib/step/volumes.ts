// Volumen von 3D-Modellen im Hintergrund berechnen und am Anhang speichern (fürs Gewicht in der Auftragsliste).
// Das Backend kann STEP nicht lesen – das macht der Browser beim ersten Öffnen des Auftrags.
import { apiService } from '../../services/api';
import type { Attachment } from '../../types';
import { formatOf } from './parse';

const busy = new Set<number>();

export async function measureMissingVolumes(list: Attachment[]): Promise<void> {
  for (const a of list) {
    const format = formatOf(a.name);
    if (a.volume != null || !format || busy.has(a.id)) continue;
    busy.add(a.id);
    try {
      const { loadModel } = await import('./load');
      const model = await loadModel(apiService.attachmentUrl(a.id), format, () => {});
      Object.assign(a, await apiService.updateAttachment(a.id, { volume: model.volume ?? 0 }));
    } catch {
      // nicht lesbar oder Netz weg: beim nächsten Öffnen des Auftrags erneut versuchen
    } finally {
      busy.delete(a.id);
    }
  }
}
