// Configuración → Aplicación de escritorio → Atajos de teclado: buscar, ver los cambiados y editarlos.
// La lista la arma el proceso principal (src/atajos.js), que es quien los registra.
import { locale } from './idioma.js';
import { attempt, data, refresh } from './store.js';
import { h, icon, iconButton, toast } from './ui.js';

const NOMBRES = { Left: '←', Right: '→', Up: '↑', Down: '↓', Space: 'Espacio' };
let filtro = '';
let soloCambiados = false;
let todos = true;
let editando = null;

const nombreTecla = (parte) => (parte === 'Shift' && locale().startsWith('es') ? 'Mayús' : NOMBRES[parte] ?? parte);
// Cómo se escribe el atajo que tiene hoy una acción, o nada si no tiene.
export const textoAtajo = (id) => data.atajos.find((accion) => accion.id === id)?.teclas[0]?.split('+').map(nombreTecla).join('+') ?? '';
const teclas = (atajo) => h('span', { class: 'atajo-teclas', 'data-atajo': atajo }, ...atajo.split('+').map((parte) => h('kbd', { 'data-propio': '' }, nombreTecla(parte))));

const FISICAS = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', ' ': 'Space' };
// Lo que se apretó, escrito como lo entiende el menú. null mientras solo haya Ctrl, Alt o Mayús.
export function atajoDe({ ctrlKey, altKey, shiftKey, key, code }) {
  if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'Dead', 'CapsLock'].includes(key)) return null;
  const tecla = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit\d$/.test(code) ? code.slice(5) : FISICAS[key] ?? key;
  return [ctrlKey && 'Ctrl', altKey && 'Alt', shiftKey && 'Shift', tecla].filter(Boolean).join('+');
}

export function paneAtajos({ volver, conmutador, redibujar }) {
  const guardar = async (cambio, aviso) => {
    const hecho = await attempt('ajustes:cambiar', { atajos: cambio });
    editando = null;
    if (hecho !== undefined) { await refresh(); if (aviso) toast(aviso); }
    redibujar();
  };

  const fila = (accion) => {
    const propio = editando === accion.id;
    const campo = propio && h('input', {
      class: 'cfg-input atajo-campo', readOnly: true, placeholder: 'Apretá el atajo nuevo', 'aria-label': `Atajo nuevo para ${accion.nombre}`,
      onkeydown: (event) => {
        if (event.key === 'Tab' && !event.ctrlKey && !event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') { editando = null; redibujar(); return; }
        const atajo = atajoDe(event);
        if (atajo) guardar({ [accion.id]: atajo }, 'Atajo guardado.');
      },
    });
    if (campo) requestAnimationFrame(() => campo.focus());
    return h('div', { class: 'cfg-row atajo-fila', 'data-atajo-id': accion.id },
      h('div', { class: 'cfg-row-main' }, h('div', { class: 'cfg-row-titulo' }, accion.nombre)),
      h('div', { class: 'cfg-row-ctl' },
        campo || (accion.teclas.length
          ? accion.teclas.flatMap((atajo, i) => [i > 0 && h('span', { class: 'atajo-o' }, 'o'), teclas(atajo)]).filter(Boolean)
          : h('span', { class: 'atajo-o' }, 'Sin atajo')),
        propio && accion.teclas.length > 0 && iconButton('papelera', 'Quitar atajo', () => guardar({ [accion.id]: '' }, 'Atajo quitado.')),
        accion.cambiado && iconButton('refrescar', 'Volver al original', () => guardar({ [accion.id]: null }, 'Atajo original restaurado.')),
        iconButton(propio ? 'cerrar' : 'nuevo', propio ? 'Cancelar' : `Cambiar atajo de ${accion.nombre}`, () => { editando = propio ? null : accion.id; redibujar(); })));
  };

  const lista = h('div', { class: 'atajo-lista' });
  const pintar = () => {
    const palabras = filtro.toLowerCase().split(/\s+/).filter(Boolean);
    const coincide = (a) => (!soloCambiados || a.cambiado)
      && palabras.every((p) => `${a.nombre} ${a.teclas.join(' ')} ${a.teclas.join(' ').replaceAll('Shift', 'Mayús')}`.toLowerCase().includes(p));
    const visibles = data.atajos.filter(coincide);
    const buscando = palabras.length > 0 || soloCambiados;
    const enter = !buscando && h('div', { class: 'cfg-row' },
      h('div', { class: 'cfg-row-main' }, h('div', { class: 'cfg-row-titulo' }, 'Enter inserta una nueva línea'), h('div', { class: 'cfg-row-desc' }, 'En su lugar, los mensajes se envían con Ctrl+Enter.')),
      h('div', { class: 'cfg-row-ctl' }, conmutador(Boolean(data.ajustes.enterNuevaLinea), async (valor) => {
        await attempt('ajustes:cambiar', { enterNuevaLinea: valor });
        await refresh();
        redibujar();
      }, 'Enter inserta una nueva línea')));
    const fijo = !buscando && h('div', { class: 'cfg-row' }, h('div', { class: 'cfg-row-main' }, h('div', { class: 'cfg-row-titulo' }, 'Detener la respuesta de Claude')), h('div', { class: 'cfg-row-ctl' }, teclas('Esc')));
    lista.replaceChildren(...[
      !buscando && h('h3', { class: 'cfg-h' }, 'Recomendado'), enter, fijo,
      ...(buscando ? [] : visibles.filter((a) => a.recomendado).map(fila)),
      !buscando && h('button', { class: 'atajo-todos', type: 'button', 'aria-expanded': String(todos), onclick: () => { todos = !todos; pintar(); } }, icon('abajo'), h('span', {}, 'Todos los atajos')),
      ...(buscando || todos ? [...new Set(visibles.map(({ grupo }) => grupo))].flatMap((grupo) => [
        h('h3', { class: 'cfg-h' }, grupo), ...visibles.filter((a) => a.grupo === grupo && (buscando || !a.recomendado)).map(fila),
      ]) : []),
      visibles.length === 0 && h('p', { class: 'empty' }, soloCambiados && !palabras.length ? 'Todavía no cambiaste ningún atajo.' : 'Ningún atajo coincide.'),
    ].filter(Boolean));
  };
  pintar();

  return [
    h('nav', { class: 'atajo-ruta', 'aria-label': 'Ruta' },
      h('button', { class: 'cfg-link', type: 'button', onclick: () => { editando = null; volver(); } }, icon('flecha-izq'), h('span', {}, 'Aplicación de escritorio')), h('span', {}, '/'), h('b', {}, 'Atajos de teclado')),
    h('div', { class: 'atajo-barra' },
      h('input', { class: 'cfg-input', type: 'search', placeholder: 'Buscar atajos', 'aria-label': 'Buscar atajos', value: filtro, spellcheck: false, oninput: (event) => { filtro = event.target.value; pintar(); } }),
      h('button', { class: 'cfg-btn-ghost', type: 'button', 'aria-pressed': String(soloCambiados), onclick: (event) => { soloCambiados = !soloCambiados; event.currentTarget.setAttribute('aria-pressed', String(soloCambiados)); pintar(); } }, 'Cambiado'),
      data.atajos.some((a) => a.cambiado) && h('button', { class: 'cfg-btn-ghost', type: 'button', onclick: () => guardar(null, 'Todos los atajos volvieron al original.') }, 'Restablecer todo')),
    lista,
  ];
}
