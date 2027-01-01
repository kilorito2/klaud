// Vista dividida: dos chats o sesiones a la vez en la misma ventana.
import { enPanel } from './panel.js';
import { data, onData, navigate, route } from './store.js';
import { $, h, iconButton, toast } from './ui.js';

const EVENTOS = ['alCambiar', 'alAvanzar', 'alRecargar', 'alPermiso', 'alCerrarPermiso', 'alAvanceCodigo', 'alAvanceLateral', 'alAvanceTerminal', 'alAvanceRemoto'];
// Órdenes del menú que van a la mitad donde está el cursor.
const DEL_FOCO = /^(panel.*|chat-lateral|cerrar-code|buscar-(chat|siguiente|anterior)|abrir-archivo)$/;
const oyentes = new Map(EVENTOS.map((nombre) => [nombre, new Set()]));
let abierta = null; // { modo, id, marco }
let ordenar = () => {};

if (!enPanel) {
  for (const nombre of EVENTOS) window.rusty[nombre]((...datos) => { for (const atender of oyentes.get(nombre)) atender(...datos); });
  window.prestarPuente = () => ({
    ...window.rusty,
    ...Object.fromEntries(EVENTOS.map((nombre) => [nombre, (atender) => oyentes.get(nombre).add(atender)])),
    alOrdenar: (atender) => { ordenar = atender; },
    alNavegar: () => {}, alImportarClaude: () => {}, incognito: () => {},
  });
}

const buscar = () => (abierta.modo === 'code' ? data.codigo.sesiones : data.chats).find(({ id }) => id === abierta.id);

export function abrirDividida(modo, id) {
  if (enPanel) return;
  if (route().mode === modo && (modo === 'chat' ? route().id : document.body.dataset.sesion) === id) {
    toast('Ya la estás viendo. Elegí otra para ponerla al lado.');
    return;
  }
  if (abierta?.id === id) { abierta.marco.focus(); return; }
  cerrarDividida();
  const marco = h('iframe', { src: `index.html?panel=1#${modo === 'code' ? 'codigo' : 'chat'}=${encodeURIComponent(id)}`, title: 'Vista dividida' });
  abierta = { modo, id, marco };
  const titulo = h('span', { class: 'clip', 'data-propio': '' }, buscar()?.titulo ?? '');
  $('#dividida').replaceChildren(
    h('header', { class: 'dividida-head' }, titulo,
      iconButton('flecha-izq', 'Abrir en la ventana', () => {
        const { modo: m, id: i } = abierta;
        cerrarDividida();
        if (m === 'code') window.dispatchEvent(new CustomEvent('code-open', { detail: i }));
        else navigate('chat', i);
      }),
      iconButton('cerrar', 'Cerrar vista dividida', cerrarDividida)),
    marco,
  );
  $('#dividida').hidden = false;
  document.body.classList.add('dividida');
  marco.addEventListener('load', () => marco.focus());
}

export function cerrarDividida() {
  if (!abierta) return false;
  for (const lista of oyentes.values()) lista.clear();
  ordenar = () => {};
  abierta = null;
  $('#dividida').hidden = true;
  $('#dividida').replaceChildren();
  document.body.classList.remove('dividida');
  return true;
}

// ¿La orden es para la otra mitad?
export function ordenDividida(orden, valor) {
  if (!abierta || document.activeElement !== abierta.marco || !DEL_FOCO.test(orden)) return false;
  if (orden === 'cerrar-code') cerrarDividida();
  else ordenar(orden, valor);
  return true;
}

onData(() => {
  if (!abierta) return;
  const actual = buscar();
  if (!actual) cerrarDividida();
  else $('#dividida .clip').textContent = actual.titulo;
});
