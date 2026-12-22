<script setup lang="ts">
import { onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { Atom, CircleHelp, ClipboardList, Cog, LogOut, Puzzle, Wrench } from 'lucide-vue-next';
import { currentProfile, loadMachines, loadProfiles, selectProfile, session } from './stores/session';
import ProfileSelectView from './views/ProfileSelectView.vue';
import ProfileBadge from './components/ProfileBadge.vue';

const route = useRoute();

onMounted(async () => {
  await loadProfiles();
  loadMachines().catch(() => {});
});

const nav = [
  { to: '/', label: 'Aufträge', icon: ClipboardList, match: (n: unknown) => ['orders', 'order', 'editor', 'mazatrol'].includes(String(n)) },
  { to: '/werkzeuge', label: 'Werkzeuge', icon: Wrench, match: (n: unknown) => n === 'tools' },
  { to: '/bausteine', label: 'Bausteine', icon: Puzzle, match: (n: unknown) => n === 'snippets' },
  { to: '/werkstoffe', label: 'Werkstoffe', icon: Atom, match: (n: unknown) => n === 'materials' },
  { to: '/maschinen', label: 'Maschinen', icon: Cog, match: (n: unknown) => n === 'machines' },
  { to: '/hilfe', label: 'Hilfe', icon: CircleHelp, match: (n: unknown) => n === 'help' },
];
</script>

<template>
  <div class="h-full flex flex-col">
    <div v-if="session.loading && !session.profiles.length" class="flex-1 flex items-center justify-center">
      <div class="animate-spin rounded-full h-8 w-8 border-4 border-slate-200 border-t-sky-600"></div>
    </div>

    <ProfileSelectView v-else-if="!currentProfile" />

    <template v-else>
      <header class="h-12 shrink-0 bg-slate-900 text-slate-200 flex items-center gap-2 px-3 print:hidden">
        <RouterLink to="/" class="flex items-center gap-2 mr-3 shrink-0">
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
        <div class="ml-auto flex items-center gap-2">
          <ProfileBadge :profile="currentProfile" size="md" />
          <span class="text-sm hidden lg:inline">{{ currentProfile.name }}</span>
          <button class="p-1.5 rounded-md hover:bg-slate-800 cursor-pointer" title="Profil wechseln" @click="selectProfile(null)">
            <LogOut class="h-4 w-4" />
          </button>
        </div>
      </header>
      <main class="flex-1 min-h-0 overflow-auto">
        <RouterView />
      </main>
    </template>
  </div>
</template>
