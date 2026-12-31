// Pastilla y panel de contexto de una sesión de Code: cuánto lleva, en qué se va y cuándo compacta.
import { attempt, request } from './store.js';
import { h, icon, timeAgo } from './ui.js';

const FILAS = {
  messages: ['Mensajes', '#2f8af0'], system_tools: ['Herramientas del sistema', '#e8632b'], skills: ['Skills', '#12a87b'], mcp_instructions: ['Instrucciones del servidor MCP', '#d8960c'],
  mcp_tools: ['Herramientas MCP', '#a3a3a3'], system_prompt: ['Prompt del sistema', '#a3a3a3'], custom_agents: ['Agentes personalizados', '#a3a3a3'], memory_files: ['Archivos de memoria', '#a3a3a3'],
  autocompact_buffer: ['Búfer de compactación automática', '#6b6b6b'], compact_buffer: ['Búfer de compactación', '#6b6b6b'], free_space: ['Espacio libre', 'rgb(128 128 128 / 0.35)'],
  mcp_tools_deferred: ['Herramientas MCP (diferidas)', '#6b6b6b'], system_tools_deferred: ['Herramientas del sistema (diferidas)', '#6b6b6b'],
};
const LISTAS = [['mcp', 'Herramientas MCP'], ['agentes', 'Agentes personalizados'], ['skills', 'Skills'], ['diferidas', 'Herramientas MCP (diferidas)']];
const TAMANIOS = [200_000, 400_000, 600_000, 1_000_000];

const redondo = (valor) => String(Math.round(valor * 10) / 10);
export const miles = (n) => (n >= 999_950 ? `${redondo(n / 1_000_000)} M` : n >= 1000 ? `${redondo(n / 1000)} k` : String(Math.round(n)));
export const porcentajeContexto = (ficha) => (ficha?.contexto && ficha.limite && !ficha.aprox ? Math.round((ficha.contexto / ficha.limite) * 100) : null);

export function pintarPastilla(pastilla, ficha) {
  const pct = porcentajeContexto(ficha);
  pastilla.hidden = !ficha?.contexto;
  pastilla.title = ficha?.aprox ? 'Contexto: recién compactado' : pct === null ? `Contexto: ${miles(ficha?.contexto ?? 0)}` : `Contexto: ${pct}% usado`;
  pastilla.setAttribute('aria-label', pastilla.title);
  const relleno = pastilla.querySelector('.uso-relleno');
  relleno.style.width = `${Math.min(100, pct ?? 0)}%`;
  relleno.hidden = !pct;
}

// Después de compactar hay que medir el total: se hace una vez por cada compactación.
const pedidos = new Set();
export function medirSiHaceFalta({ id, ficha, enCurso } = {}) {
  const clave = `${id} ${ficha?.contexto}`;
  if (!ficha?.aprox || enCurso || pedidos.has(clave)) return;
  pedidos.add(clave);
  request('codigo:contexto', id).catch(() => { /* queda «recién compactado» hasta la próxima respuesta */ });
}

let panel = null;

// `sesion()`: la que está abierta. `compactar()`: 0 si es automático. `alCompactar`: manda el pedido.
export function alternarContexto(boton, { sesion, compactar, alCompactar }) {
  if (panel) return panel.hidePopover();
  const de = sesion().id;
  let detalle = null;
  let error = null;
  let pedido = 0;
  const caja = h('div', { class: 'ctx', popover: 'auto', role: 'dialog', 'aria-label': 'Contexto', tabindex: -1 });
  panel = caja;

  const color = (id) => FILAS[id]?.[1] ?? '#a3a3a3';
  const linea = ({ id, nombre, tokens }, limite) => h('div', { class: 'ctx-fila' },
    h('i', { style: `background:${color(id)}` }), FILAS[id] ? h('span', { class: 'clip', title: FILAS[id][0] }, FILAS[id][0]) : h('span', { class: 'clip', 'data-propio': '' }, nombre),
    h('span', {}, miles(tokens)), h('b', {}, limite ? `${((tokens / limite) * 100).toFixed(1)}%` : '—'));

  function selector(ficha) {
    const { viva, enCurso } = sesion();
    const elegido = viva ? (ficha.estimado ? 0 : ficha.limite) : compactar();
    const opciones = [...new Set([...TAMANIOS, ...(elegido ? [elegido] : [])])].sort((a, b) => a - b);
    return h('select', { class: 'ctx-select', 'aria-label': 'Compactar automáticamente', disabled: Boolean(viva && enCurso), onchange: async (event) => {
      await attempt('codigo:modelo', { id: de, compactar: Number(event.target.value) });
      setTimeout(actualizar, viva ? 1500 : 0);
    } },
    h('option', { value: '0', selected: !elegido }, !elegido && ficha.limite ? `Automático (${miles(ficha.limite)})` : 'Automático'),
    ...opciones.map((tamanio) => h('option', { value: String(tamanio), selected: tamanio === elegido }, miles(tamanio))));
  }

  function pintar() {
    const { ficha, viva, enCurso } = sesion();
    if (!ficha) return;
    const { limite } = ficha;
    const total = detalle?.total ?? (ficha.aprox ? null : ficha.contexto);
    const libre = detalle ? [{ id: 'free_space', tokens: detalle.libre }] : [];
    const abiertas = new Set([...caja.querySelectorAll('details[open]')].map((d) => d.dataset.lista));
    const arriba = caja.scrollTop;
    const hasta = detalle && limite && detalle.automatico ? `${miles(detalle.libre)} hasta la compactación automática` : '';
    caja.replaceChildren(...[
      h('h2', {}, 'Contexto'),
      total && h('div', { class: 'ctx-total' }, limite ? h('b', {}, `${Math.round((total / limite) * 100)}% usado`) : h('b', {}, 'Tokens usados'), h('span', {}, limite ? `${miles(total)} / ${miles(limite)}` : miles(total))),
      h('div', { class: 'ctx-barra' }, limite && total && (detalle ? [...detalle.usado, ...detalle.reserva] : [{ id: 'messages', tokens: total }]).map(({ id, tokens }) => h('i', { style: `width:${(tokens / limite) * 100}%;background:${color(id)}` }))),
      h('div', { class: 'ctx-compactar' }, h('b', { class: 'clip', title: 'Compactar automáticamente' }, 'Compactar automáticamente'), selector(ficha)),
      h('p', {}, 'Un valor más bajo consume menos de tu límite. Claude resume antes los mensajes más antiguos.'),
      viva && ficha.estimado && h('p', {}, limite ? 'Claude Code no informa el límite de una terminal: se calculó por el tamaño con el que compactó sola la última vez.' : 'Claude Code no informa el límite de una terminal: se va a ver cuando compacte sola o si elegís un tamaño acá.'),
      ...(detalle ? [
        h('div', { class: 'ctx-filas' }, detalle.usado.map((f) => linea(f, limite))),
        h('div', { class: 'ctx-filas' }, [...detalle.reserva, ...(limite ? libre : [])].map((f) => linea(f, limite))),
        detalle.diferido.length > 0 && h('div', { class: 'ctx-filas' }, detalle.diferido.map((f) => linea(f, null))),
        h('div', { class: 'ctx-listas' }, LISTAS.filter(([clave]) => detalle.listas[clave].length).map(([clave, nombre]) => h('details', { 'data-lista': clave, open: abiertas.has(clave) },
          h('summary', {}, icon('abajo'), h('span', {}, nombre), h('span', {}, String(detalle.listas[clave].length))),
          h('ul', {}, detalle.listas[clave].map((cosa) => h('li', {}, h('span', { class: 'clip', title: cosa.nombre, 'data-propio': '' }, cosa.nombre), h('span', {}, miles(cosa.tokens)))))))),
      ] : [error ? h('p', { class: 'form-error' }, `No se pudo leer el desglose: ${error}`) : h('p', { role: 'status' }, 'Leyendo el desglose…')]),
      h('div', { class: 'ctx-pie' },
        h('span', { class: 'clip', title: hasta }, hasta),
        h('button', { class: 'btn-quiet', type: 'button', disabled: enCurso, title: enCurso ? 'Se puede compactar cuando termine de responder.' : '', onclick: () => { caja.hidePopover(); alCompactar(); } }, 'Compactar sesión')),
      detalle?.compactado && h('p', {}, `Compactado ${timeAgo(detalle.compactado)}`),
    ].filter(Boolean));
    caja.scrollTop = arriba;
    colocar();
  }
  function colocar() {
    const ancla = boton.getBoundingClientRect();
    caja.style.left = `${Math.max(8, Math.min(ancla.right - caja.offsetWidth, innerWidth - caja.offsetWidth - 8))}px`;
    caja.style.bottom = `${Math.max(8, innerHeight - ancla.top + 6)}px`;
    caja.style.maxHeight = `${Math.max(160, ancla.top - 14)}px`;
  }
  async function actualizar() {
    const este = pedido += 1;
    pintar();
    try { const nuevo = await request('codigo:contexto', de); if (este === pedido) { detalle = nuevo; error = null; } } catch (falla) { if (este === pedido) error = falla.message; }
    if (este === pedido && panel === caja) pintar();
  }

  caja.addEventListener('toggle', (event) => {
    if (event.newState !== 'closed') return;
    boton.setAttribute('aria-expanded', 'false');
    setTimeout(() => { caja.remove(); if (panel === caja) panel = null; }, 0);
  });
  document.body.append(caja);
  caja.showPopover();
  boton.setAttribute('aria-expanded', 'true');
  actualizar();
  caja.focus({ preventScroll: true });
  return undefined;
}
