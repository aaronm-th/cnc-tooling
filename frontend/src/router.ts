import { createRouter, createWebHistory } from 'vue-router';
import OrdersView from './views/OrdersView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'orders', component: OrdersView },
    { path: '/auftrag/:id', name: 'order', component: () => import('./views/OrderView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    // Editor (CodeMirror) & Maschinenverwaltung erst bei Bedarf laden -> schneller Start
    { path: '/programm/:id', name: 'editor', component: () => import('./views/EditorView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    { path: '/einrichteblatt/:id', name: 'mazatrol', component: () => import('./views/MazatrolView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    { path: '/maschinen', name: 'machines', component: () => import('./views/MachinesView.vue') },
    { path: '/modell/:id', name: 'model', component: () => import('./views/ModelView.vue'), props: (r) => ({ id: Number(r.params.id) }) },
    { path: '/werkzeuge', name: 'tools', component: () => import('./views/ToolsView.vue') },
    { path: '/bausteine', name: 'snippets', component: () => import('./views/SnippetsView.vue') },
    { path: '/werkstoffe', name: 'materials', component: () => import('./views/MaterialsView.vue') },
    { path: '/hilfe', name: 'help', component: () => import('./views/HelpView.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
