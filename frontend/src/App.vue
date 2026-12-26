<script setup lang="ts">
import { onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { Atom, Box, CircleHelp, ClipboardList, Cog, Puzzle, Wrench } from 'lucide-vue-next';
import { loadMachines, loadProfiles, profilePicker, session } from './stores/session';
import ProfilePicker from './components/ProfilePicker.vue';
import LeaveDialog from './components/LeaveDialog.vue';

const route = useRoute();

onMounted(async () => {
  await loadProfiles();
  loadMachines().catch(() => {});
});

const nav = [
  { to: '/auftraege', label: 'Aufträge', icon: ClipboardList, match: (n: unknown) => ['orders', 'order', 'editor', 'mazatrol', 'model'].includes(String(n)) },
  { to: '/viewer', label: '3D-Viewer', icon: Box, match: (n: unknown) => n === 'viewer' },
  { to: '/werkzeuge', label: 'Werkzeuge', icon: Wrench, match: (n: unknown) => n === 'tools' },
  { to: '/bausteine', label: 'Bausteine', icon: Puzzle, match: (n: unknown) => n === 'snippets' },
  { to: '/werkstoffe', label: 'Werkstoffe', icon: Atom, match: (n: unknown) => n === 'materials' },
  { to: '/maschinen', label: 'Maschinen', icon: Cog, match: (n: unknown) => n === 'machines' },
  { to: '/hilfe', label: 'Hilfe', icon: CircleHelp, match: (n: unknown) => n === 'help' },
];
</script>

<template>
  <div class="h-full flex flex-col">
    <header class="h-12 shrink-0 bg-slate-900 text-slate-200 flex items-center gap-2 px-3 print:hidden">
      <RouterLink to="/" class="flex items-center gap-2 mr-3 shrink-0" title="Startseite">
        <img src="/favicon.svg" alt="" class="h-7 w-7" />
        <span class="font-bold text-white hidden sm:inline">CNC-Werkstatt</span>
      </RouterLink>
      <nav class="flex items-center gap-1 min-w-0">
        <RouterLink
          v-for="n in nav" :key="n.to" :to="n.to"
          class="px-2.5 py-1.5 rounded-md text-sm font-medium flex items-center gap-1.5 transition"
          :class="n.match(route.name) ? 'bg-slate-700 text-white' : 'text-slate-300 hover:text-white hover:bg-slate-800'"
        >
          <component :is="n.icon" class="h-4 w-4" />
          <span class="hidden md:inline">{{ n.label }}</span>
        </RouterLink>
      </nav>
    </header>
    <p v-if="session.loadError" class="shrink-0 text-sm text-rose-700 bg-rose-50 border-b border-rose-200 px-3 py-1.5 print:hidden">
      {{ session.loadError }}
    </p>
    <main class="flex-1 min-h-0 overflow-auto">
      <RouterView />
    </main>
    <LeaveDialog />
    <ProfilePicker v-if="profilePicker.open" />
  </div>
</template>
