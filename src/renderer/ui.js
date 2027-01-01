// Piezas compartidas de la interfaz: elementos, menús flotantes, diálogos y avisos.

import { locale } from './idioma.js';
import { confirmar, salida } from './movimiento.js';
export const $ = (selector) => document.querySelector(selector);

// Crea un elemento. `props` acepta propiedades, `class`, `data` y manejadores `onclick`…
// Etiquetas SVG que se crean con h(): deben ir en el namespace SVG para pintarse.
const SVG_TAGS = new Set(['svg', 'g', 'path', 'use', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'defs', 'symbol', 'text', 'tspan']);

export function h(tag, props = {}, ...children) {
  const esSvg = SVG_TAGS.has(tag);
  const element = esSvg
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (name === 'class') {
      if (esSvg) element.setAttribute('class', value);
      else element.className = value;
    }
    else if (name === 'data') Object.assign(element.dataset, value);
    else if (!esSvg && name in element) element[name] = value;
    else element.setAttribute(name, value);
  }
  if (tag === 'button' && !props.type) element.type = 'button';
  element.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

export function icon(id, className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  use.setAttribute('href', `#i-${id}`);
  svg.append(use);
  return svg;
}

export const iconButton = (id, label, onclick, className = 'icon-btn') =>
  h('button', { class: className, title: label, ariaLabel: label, onclick }, icon(id));

/* ---------- Menú flotante ---------- */

const menu = $('#menu');
let menuAnchor = null;
let menuClosedAt = -Infinity;
let menuCerradoPorItem = false;

menu.addEventListener('toggle', (event) => {
  if (event.newState === 'closed') {
    menuClosedAt = performance.now();
    menuAnchor?.setAttribute('aria-expanded', 'false');
  }
});

// Opciones: { label, detail, icon, checked, danger, shortcut, submenu, action },
// { heading }, { header } (texto no clicable) o 'hr'. `submenu` es otra lista; `back`
// vuelve a la lista principal. El submenú se abre dentro del mismo menú.
// `at` es el botón que lo abre o un punto { x, y }.
// `derecha`: se alinea con el borde derecho del botón. `ancho`: ancho mínimo.
export function openMenu(at, items, { className = '', derecha = false, ancho = 0 } = {}) {
  const isButton = at instanceof Element;
  // El clic en su propio botón ya lo cerró: que no lo reabra.
  if (isButton && at === menuAnchor && !menuCerradoPorItem && performance.now() - menuClosedAt < 150) return;
  menuCerradoPorItem = false;
  menuAnchor = isButton ? at : null;
  if (isButton) at.setAttribute('aria-expanded', 'true');
  menu.className = `flyout menu${className ? ` ${className}` : ''}`;
  menu.style.minWidth = ancho ? `${Math.max(ancho, 130)}px` : '';
  // Con un diálogo abierto, lo que queda afuera no responde: el menú va adentro. Y dentro de una
  // ventanita flotante, para no cerrarla al abrirse.
  const lugar = (isButton && at.closest('.flotante:popover-open, dialog[open]')) || document.body;
  if (menu.parentNode !== lugar && !menu.matches(':popover-open')) lugar.append(menu);

  const box = isButton ? at.getBoundingClientRect() : { left: at.x, top: at.y, bottom: at.y };
  const colocar = () => {
    const { offsetWidth: width, offsetHeight: height } = menu;
    const below = box.bottom + 4 + height <= innerHeight - 8;
    menu.style.left = `${Math.max(8, Math.min(derecha ? box.right - width : box.left, innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, below ? box.bottom + 4 : box.top - 4 - height)}px`;
    menu.style.transformOrigin = `${below ? 'top' : 'bottom'} ${derecha ? 'right' : 'left'}`; // Sale de donde se tocó.
  };

  // Un submenú puede ser una función: se vuelve a llamar cada vez que cambia algo.
  let abierto = items;
  const pintar = (origen) => {
    abierto = origen;
    const lista = typeof origen === 'function' ? origen(() => { if (abierto === origen && menu.matches(':popover-open')) repintar(); }) : origen;
    const checkable = lista.some((item) => item && typeof item === 'object' && item.checked !== undefined);
    menu.replaceChildren(
      ...lista.map((item) => {
        if (item === 'hr') return h('hr');
        if (item.heading) return h('p', { class: 'menu-heading' }, item.heading);
        if (item.nota) return h('p', { class: 'menu-nota' }, item.nota);
        if (item.buscar) return h('input', { class: 'menu-buscar', type: 'search', placeholder: item.buscar, 'aria-label': item.buscar, oninput: filtrar });
        if (item.header !== undefined) return h('p', { class: 'menu-cuenta', title: String(item.header) }, item.header);
        return h(
          'button',
          {
            class: `side-item${item.danger ? ' danger' : ''}`,
            type: 'button',
            role: item.checked === undefined ? 'menuitem' : item.mantener ? 'menuitemcheckbox' : 'menuitemradio',
            'aria-checked': item.checked === undefined ? null : String(item.checked),
            'aria-haspopup': item.submenu ? 'menu' : null,
            'data-tecla': item.tecla ?? null,
            'data-filtra': item.filtra ? '' : null,
            disabled: item.disabled ?? false,
            onclick: () => {
              if (item.submenu) {
                pintar(item.submenu);
                colocar();
                (menu.querySelector('.menu-buscar') ?? menu.querySelector('button'))?.focus({ focusVisible: false });
                return;
              }
              if (item.back) {
                pintar(items);
                colocar();
                menu.querySelector('button')?.focus({ focusVisible: false });
                return;
              }
              // Para marcar varias seguidas: queda abierto y se vuelve a dibujar en el mismo lugar.
              if (item.mantener) {
                Promise.resolve(item.action?.()).then(() => { if (abierto === origen && menu.matches(':popover-open')) repintar(); });
                return;
              }
              // Cerró por elegir una opción: el clic en el botón que lo abrió puede reabrirlo ya.
              menuCerradoPorItem = true;
              menu.hidePopover();
              item.action?.();
            },
          },
          item.icon && icon(item.icon),
          h('span', { class: 'menu-label', 'data-propio': item.propio ? '' : null, ...(item.fuente && { data: { fuente: item.fuente } }) }, item.label, item.detail && h('small', { 'data-propio': item.detallePropio ? '' : null }, item.detail)),
          (item.shortcut || item.tecla) && h('span', { class: 'menu-shortcut' }, item.shortcut ?? NOMBRE_TECLA[item.tecla] ?? item.tecla),
          item.submenu && h('span', { class: 'menu-chevron' }, icon('abajo')),
          checkable && (item.checked ? icon('listo', 'menu-check') : h('span', { class: 'menu-check' })),
        );
      }),
    );
  };

  function filtrar() {
    const palabras = (menu.querySelector('.menu-buscar')?.value ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    for (const fila of menu.querySelectorAll('[role=menuitemcheckbox], [data-filtra]')) fila.hidden = !palabras.every((p) => fila.textContent.toLowerCase().includes(p));
  }
  // Cada fuente se muestra con su propia letra.
  const ponerFuentes = () => { for (const nombre of menu.querySelectorAll('[data-fuente]')) nombre.style.fontFamily = `"${nombre.dataset.fuente.replace(/["\\]/g, '')}", var(--fuente-interfaz)`; };
  const repintar = () => {
    const [arriba, busqueda, enfocado] = [menu.scrollTop, menu.querySelector('.menu-buscar')?.value ?? '', [...menu.children].indexOf(document.activeElement)];
    pintar(abierto);
    ponerFuentes();
    const campo = menu.querySelector('.menu-buscar');
    if (campo && busqueda) { campo.value = busqueda; filtrar(); }
    colocar();
    menu.scrollTop = arriba;
    menu.children[enfocado]?.focus({ preventScroll: true, focusVisible: false });
  };

  pintar(items);
  ponerFuentes();
  menu.showPopover();
  colocar();
  const elegida = className.includes('menu-lista') && menu.querySelector('[aria-checked=true]');
  (menu.querySelector('.menu-buscar') ?? (elegida || menu.querySelector('button')))?.focus({ focusVisible: false });
  if (elegida) menu.scrollTop = elegida.offsetTop - menu.clientHeight / 2;
}

const NOMBRE_TECLA = { Backspace: 'Retroceso' };

menu.addEventListener('keydown', (event) => {
  // Las opciones con `tecla` se eligen con esa letra, salvo que se esté escribiendo en el buscador del menú.
  if (!event.ctrlKey && !event.altKey && !event.metaKey && !event.target.matches('input')) {
    const directa = [...menu.querySelectorAll('[data-tecla]:enabled')].find(({ dataset }) => dataset.tecla.toLowerCase() === event.key.toLowerCase());
    if (directa) { event.preventDefault(); event.stopPropagation(); directa.click(); return; }
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const buttons = [...menu.querySelectorAll('button:enabled:not([hidden])')];
  buttons.at((buttons.indexOf(document.activeElement) + step) % buttons.length).focus();
});

/* ---------- Diálogos ---------- */

// Muestra un diálogo y oscurece también los botones nativos de la ventana.
export function showDialog(dialog) {
  if (dialog.open) return;
  dialog.showModal();
  window.rusty.oscurecerBarra(true);
  dialog.addEventListener('close', () => window.rusty.oscurecerBarra(false), { once: true });
}

export function createDialog(title, body, { footer, className = '' } = {}) {
  const dialog = h('dialog', { class: `dialog ${className}`, ariaLabel: title, closedby: 'any' });
  dialog.append(
    h(
      'header',
      { class: 'dialog-head' },
      h('h2', {}, title),
      iconButton('cerrar', 'Cerrar', () => dialog.close()),
    ),
    ...[body].flat(),
    footer ? h('footer', { class: 'dialog-foot' }, footer) : '',
  );
  // Mientras se desvanece ya no responde a nada.
  dialog.addEventListener('close', () => { dialog.inert = true; setTimeout(() => dialog.remove(), salida()); });
  document.body.append(dialog);
  return dialog;
}

// Pide confirmación; devuelve true o false.
export function confirmDialog(title, text, action) {
  return new Promise((resolve) => {
    let accepted = false;
    const dialog = createDialog(title, h('p', { class: 'dialog-text' }, text), {
      footer: [
        h('button', { class: 'btn-quiet', autofocus: true, onclick: () => dialog.close() }, 'Cancelar'),
        h('button', { class: 'btn-danger', onclick: () => { accepted = true; dialog.close(); } }, action),
      ],
    });
    dialog.addEventListener('close', () => resolve(accepted));
    showDialog(dialog);
  });
}

// Formulario corto. Devuelve los valores, o null si se cancela.
export function formDialog(title, fields, action) {
  return new Promise((resolve) => {
    let result = null;
    const form = h(
      'form',
      {
        class: 'form',
        onsubmit: (event) => {
          event.preventDefault();
          result = Object.fromEntries(new FormData(form));
          dialog.close();
        },
      },
      fields.map(({ name, label, value = '', long, required, placeholder }) =>
        h(
          'label',
          {},
          h('span', {}, label),
          h(long ? 'textarea' : 'input', { class: 'field', name, value, required, placeholder, rows: long ? 4 : undefined }),
        ),
      ),
      h(
        'footer',
        { class: 'dialog-foot' },
        h('button', { class: 'btn-quiet', onclick: () => dialog.close() }, 'Cancelar'),
        h('button', { class: 'btn-light', type: 'submit' }, action),
      ),
    );
    const dialog = createDialog(title, form);
    dialog.addEventListener('close', () => resolve(result));
    showDialog(dialog);
    form.querySelector('.field').select();
  });
}

/* ---------- Avisos ---------- */

const toastBox = $('#toast');
let toastTimer;
let avisosAuto = true;

export function configurarAvisosAuto(activo) {
  avisosAuto = activo !== false;
}

export function toast(text) {
  toastBox.textContent = text;
  // Se reabre para quedar por encima de cualquier diálogo.
  toastBox.hidePopover();
  toastBox.showPopover();
  clearTimeout(toastTimer);
  toastTimer = null;
  if (avisosAuto) toastTimer = setTimeout(() => toastBox.hidePopover(), 5000);
}

toastBox.addEventListener('click', () => {
  if (!avisosAuto) toastBox.hidePopover();
});

export async function copyText(text, button) {
  await navigator.clipboard.writeText(text);
  const use = button.querySelector('use');
  use.setAttribute('href', '#i-listo');
  confirmar(use.closest('svg'));
  setTimeout(() => use.setAttribute('href', '#i-copiar'), 1500);
}

export function timeAgo(time) {
  const minutes = Math.round((Date.now() - time) / 60000);
  const format = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  if (minutes < 1) return 'recién';
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 60 * 24) return format.format(-Math.round(minutes / 60), 'hour');
  if (minutes < 60 * 24 * 30) return format.format(-Math.round(minutes / 60 / 24), 'day');
  return new Date(time).toLocaleDateString(locale(), { dateStyle: 'medium' });
}
