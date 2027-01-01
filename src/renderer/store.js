// Copia de lo guardado en el proceso principal, siempre al día, y el historial de
// pantallas de los botones Atrás y Adelante.
import './panel.js';
import { fijarIdioma } from './idioma.js';
import { toast } from './ui.js';

export async function request(channel, value) {
  const { resultado, error } = await window.rusty.pedir(channel, value);
  if (error) throw new Error(error);
  return resultado;
}

// Igual que request, pero si falla lo avisa en pantalla y devuelve undefined.
export async function attempt(channel, value) {
  try {
    return (await request(channel, value)) ?? null;
  } catch (error) {
    toast(error.message);
    return undefined;
  }
}

export const data = await request('datos:todo');
await fijarIdioma(data.ajustes.idioma ?? 'es', { marcaPropia: data.variante === 'distribuible' });

// La tecla que envía un mensaje, según lo elegido en Atajos de teclado.
export const esEnvio = (event) => event.key === 'Enter' && !event.isComposing
  && (data.ajustes.enterNuevaLinea ? event.ctrlKey || event.metaKey : !event.shiftKey);

const dataListeners = [];
export const onData = (listener) => dataListeners.push(listener);

export async function refresh() {
  Object.assign(data, await request('datos:todo'));
  for (const listener of dataListeners) listener();
}

window.rusty.alCambiar(refresh);

export const findChat = (id) => data.chats.find((chat) => chat.id === id);
export const findProject = (id) => data.proyectos.find((project) => project.id === id);

/* ---------- Historial de pantallas ---------- */

// Una pantalla es { mode: 'chat' | 'code', view, id }. Estas páginas existen en los dos modos y se
// abren en el que se está usando, como en la app oficial.
const COMPARTIDAS = new Set(['proyectos', 'proyecto', 'biblioteca', 'explorar', 'plugins', 'programadas']);
export const enPagina = ({ view } = route()) => view !== 'home' && view !== 'chat';
const HOME = { mode: 'chat', view: 'home' };
const history = [HOME];
let position = 0;

const routeListeners = [];
export const onRoute = (listener) => routeListeners.push(listener);
export const route = () => history[position];
export const canGo = (step) => history[position + step] !== undefined;

// Antes de cambiar de pantalla, mientras todavía se ve la anterior.
const alSalirDe = [];
export const alSalir = (listener) => alSalirDe.push(listener);
let vista = HOME;

const notify = () => {
  for (const listener of alSalirDe) listener(vista);
  vista = route();
  for (const listener of routeListeners) listener(route());
};

const same = (a, b) => a.mode === b.mode && a.view === b.view && a.id === b.id;

export function navigate(view, id) {
  // Claude Duet es un chat: su pantalla principal es la conversación.
  if (view === 'duet' && !id && data.claudeWeb && data.ajustes.duetVista !== 'local') return navigate('duet', 'cuenta');
  if (view === 'duet' && !id && data.duet?.activo) return open({ mode: 'chat', view: 'chat', id: data.duet.chat });
  open({ mode: COMPARTIDAS.has(view) ? route().mode : 'chat', view, id });
}

function open(next) {
  if (!same(next, route())) {
    history.splice(position + 1, Infinity, next);
    position += 1;
  }
  notify();
}

export function openMode(mode) {
  if (mode === route().mode && !(mode === 'code' && enPagina())) return notify();
  if (mode === 'code') return open({ mode: 'code', view: 'home' });
  return open(history.slice(0, position).findLast((past) => past.mode === 'chat') ?? HOME);
}

export function go(step) {
  if (!canGo(step)) return;
  position += step;
  notify();
}

// Saca del historial lo que se eliminó y, si se estaba viendo, vuelve al inicio.
export function forget(view, id) {
  const current = route();
  const kept = history.filter((past) => past.view !== view || past.id !== id);
  if (kept.length === history.length) return;
  const wasOpen = !kept.includes(current);
  const clean = kept.filter((past, index) => index === 0 || !same(past, kept[index - 1]));
  history.splice(0, Infinity, ...clean);
  position = wasOpen ? history.length - 1 : Math.max(0, history.findLastIndex((past) => same(past, current)));
  if (wasOpen) navigate('home');
  else notify();
}
