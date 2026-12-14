import { createRouter, createWebHistory } from 'vue-router';
import ProgramsView from './views/ProgramsView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'programs', component: ProgramsView },
    // Editor (CodeMirror) & Maschinenverwaltung erst bei Bedarf laden -> schneller Start
    { path: '/programm/:id', name: 'editor', component: () => import('./views/EditorView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    { path: '/maschinen', name: 'machines', component: () => import('./views/MachinesView.vue') },
    { path: '/hilfe', name: 'help', component: () => import('./views/HelpView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
