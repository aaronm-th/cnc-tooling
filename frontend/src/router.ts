import { createRouter, createWebHistory } from 'vue-router';
import HomeView from './views/HomeView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/auftraege', name: 'orders', component: () => import('./views/OrdersView.vue') },
    { path: '/auftrag/:id', name: 'order', component: () => import('./views/OrderView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    // Editor (CodeMirror) & Maschinenverwaltung erst bei Bedarf laden -> schneller Start
    { path: '/programm/:id', name: 'editor', component: () => import('./views/EditorView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    { path: '/einrichteblatt/:id', name: 'mazatrol', component: () => import('./views/MazatrolView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    { path: '/maschinen', name: 'machines', component: () => import('./views/MachinesView.vue') },
    { path: '/modell/:id', name: 'model', component: () => import('./views/ModelView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    { path: '/werkzeuge', name: 'tools', component: () => import('./views/ToolsView.vue') },
    { path: '/bausteine', name: 'snippets', component: () => import('./views/SnippetsView.vue') },
    { path: '/werkstoffe', name: 'materials', component: () => import('./views/MaterialsView.vue') },
    { path: '/viewer', name: 'viewer', component: () => import('./views/ViewerView.vue') },
    { path: '/hilfe', name: 'help', component: () => import('./views/HelpView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
