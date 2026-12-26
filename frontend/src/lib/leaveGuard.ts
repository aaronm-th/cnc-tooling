// Ungespeicherte Änderungen beim Verlassen einer Seite: App-eigener Dialog statt window.confirm.
// Beim Schließen/Neuladen des Tabs bleibt es beim Hinweis des Browsers – den kann keine Seite ersetzen.
import { reactive } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';

export type LeaveChoice = 'save' | 'discard' | 'cancel';

export const leaveDialog = reactive({
  open: false,
  message: '',
  canSave: true,
  resolve: null as ((c: LeaveChoice) => void) | null,
});

export function askLeave(message: string, canSave = true): Promise<LeaveChoice> {
  leaveDialog.resolve?.('cancel');
  return new Promise((resolve) => {
    Object.assign(leaveDialog, { open: true, message, canSave, resolve });
  });
}

export function answerLeave(c: LeaveChoice) {
  const r = leaveDialog.resolve;
  Object.assign(leaveDialog, { open: false, resolve: null });
  r?.(c);
}

/** Beim Wechsel innerhalb der App nachfragen: Speichern (und nur bei Erfolg weiter), Verwerfen oder Bleiben */
export function useLeaveGuard(dirty: { readonly value: boolean }, save: () => Promise<unknown>, message = 'Es gibt ungespeicherte Änderungen.') {
  onBeforeRouteLeave(async () => {
    if (!dirty.value) return true;
    const c = await askLeave(message);
    if (c === 'discard') return true;
    if (c === 'cancel') return false;
    await save();
    // Speichern abgebrochen oder fehlgeschlagen (z. B. Konflikt, fehlende Bezeichnung): auf der Seite bleiben
    return !dirty.value;
  });
}
