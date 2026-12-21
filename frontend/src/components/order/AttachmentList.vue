<script setup lang="ts">
// Liste von Anhängen eines Auftrags: anzeigen, Beschreibung/Art ändern, herunterladen, löschen
import { Download, Eye, Trash2 } from 'lucide-vue-next';
import { apiService, errorMessage } from '../../services/api';
import type { Attachment, AttachmentKind } from '../../types';
import { ATTACHMENT_KINDS, formatDate, formatSize, previewType } from '../../utils';
import ProfileBadge from '../ProfileBadge.vue';

defineProps<{
  attachments: Attachment[];
  /** gerade angezeigter Anhang (hervorgehoben) */
  selected?: number | null;
  /** Zusatz rechts, z. B. Gewicht eines 3D-Modells */
  extra?: (a: Attachment) => { text: string; title: string } | null;
  /** Auswahl der Art ausblenden (Zeichnungs-/Modell-Kachel: die Art ist dort schon klar) */
  hideKind?: boolean;
}>();
const emit = defineEmits<{ (e: 'show', a: Attachment): void; (e: 'removed', a: Attachment): void }>();

async function changeKind(a: Attachment, kind: AttachmentKind) {
  try {
    Object.assign(a, await apiService.updateAttachment(a.id, { kind }));
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function changeDescription(a: Attachment, description: string) {
  if (description === a.description) return;
  try {
    Object.assign(a, await apiService.updateAttachment(a.id, { description }));
  } catch (e) {
    alert(errorMessage(e));
  }
}

async function remove(a: Attachment) {
  if (!confirm(`Anhang „${a.name}“ löschen?`)) return;
  try {
    await apiService.deleteAttachment(a.id);
    emit('removed', a);
  } catch (e) {
    alert(errorMessage(e));
  }
}
</script>

<template>
  <ul class="divide-y divide-slate-100">
    <li
      v-for="a in attachments" :key="a.id" class="flex items-center gap-3 px-3 py-2 text-sm"
      :class="selected === a.id ? 'bg-sky-50' : ''"
    >
      <button
        class="shrink-0 h-10 w-10 rounded border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center text-[10px] font-bold text-slate-500 uppercase cursor-pointer"
        :title="previewType(a) ? 'Anzeigen' : 'Öffnen'" @click="emit('show', a)"
      >
        <img v-if="previewType(a) === 'image'" :src="apiService.attachmentUrl(a.id)" alt="" loading="lazy" decoding="async" class="h-full w-full object-cover" />
        <template v-else>{{ a.extension.replace('.', '') || '?' }}</template>
      </button>
      <div class="min-w-0 flex-1">
        <button class="font-semibold text-slate-900 truncate max-w-full text-left hover:text-sky-700 cursor-pointer block" @click="emit('show', a)">{{ a.name }}</button>
        <input
          :value="a.description" class="w-full text-xs text-slate-500 bg-transparent border-0 p-0 focus:ring-0 focus:outline-none placeholder:text-slate-300"
          placeholder="Beschreibung hinzufügen …" maxlength="200"
          @change="changeDescription(a, ($event.target as HTMLInputElement).value)" @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
      </div>
      <select
        v-if="!hideKind" :value="a.kind" class="input !w-auto !py-1 !text-xs hidden sm:block" title="Art – bestimmt, unter welcher Kachel der Anhang erscheint"
        @change="changeKind(a, ($event.target as HTMLSelectElement).value as AttachmentKind)"
      >
        <option v-for="(label, key) in ATTACHMENT_KINDS" :key="key" :value="key">{{ label }}</option>
      </select>
      <span
        v-if="extra?.(a)" class="text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap hidden sm:block" :title="extra(a)!.title"
      >{{ extra(a)!.text }}</span>
      <span class="text-xs text-slate-400 tabular-nums w-16 text-right hidden md:block">{{ formatSize(a.size) }}</span>
      <span class="hidden lg:inline-flex items-center gap-1 text-xs text-slate-500 w-24"><ProfileBadge :profile="a.uploaded_by" />{{ formatDate(a.created_at) }}</span>
      <div class="whitespace-nowrap">
        <button v-if="previewType(a)" class="btn-ghost !p-1.5" title="Anzeigen" @click="emit('show', a)"><Eye class="h-4 w-4" /></button>
        <a :href="apiService.attachmentUrl(a.id, true)" class="btn-ghost !p-1.5" title="Herunterladen"><Download class="h-4 w-4" /></a>
        <button class="btn-ghost !p-1.5 hover:!text-rose-600" title="Löschen" @click="remove(a)"><Trash2 class="h-4 w-4" /></button>
      </div>
    </li>
  </ul>
</template>
