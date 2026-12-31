// Barra lateral: qué elementos se ven en cada modo, cuáles quedan en "Más" y cómo
// se editan (en chat, arrastrando; en code, con casillas).
import { makeSortable } from './sortable.js';
import { openSearch } from './search.js';
import { attempt, data, navigate, onData, onRoute } from './store.js';
import { newProject } from './projects.js';
import { openMenu, showDialog } from './ui.js';

const LABELS = {
  proyectos: 'Proyectos',
  biblioteca: 'Tu biblioteca',
  programadas: 'Programadas',
  explorar: 'Explorar',
  plugins: 'Plugins',
  duet: 'Claude Duet',
};
const BETA = { chat: ['explorar'], code: ['proyectos', 'explorar'] };

// En code el orden es fijo; en chat lo elige la persona. Como en la app oficial,
// «Programadas» solo está disponible en Code (oculto en «Más») y «Claude Duet» solo en Claude.
const CODE_ORDER = ['proyectos', 'biblioteca', 'programadas', 'explorar', 'plugins'];

const DEFAULTS = {
  chat: { visible: ['proyectos', 'biblioteca', 'explorar', 'plugins'], hidden: ['duet'] },
  code: { visible: ['proyectos', 'biblioteca', 'plugins'], hidden: ['programadas', 'explorar'] },
};
const STORAGE_KEY = 'barra-lateral';

const $ = (selector) => document.querySelector(selector);
const navItems = $('#nav-items');
const moreButton = $('#btn-more');
const flyout = $('#flyout-more');
const flyoutItems = $('#flyout-items');
const normalView = $('#side-normal');
const editView = $('#side-edit');
const editList = $('#edit-list');
const editDivider = $('#edit-divider');
const editDialog = $('#edit-dialog');
const editChecks = $('#edit-checks');

let layout = load();
let mode = 'chat';
let selected = 'crear';

// Lo guardado solo sirve si tiene exactamente los elementos que existen hoy.
function load() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    // Dato dañado: se usa el orden inicial.
  }
  const ids = ({ visible = [], hidden = [] }) => [...visible, ...hidden].sort().join();
  const pick = (name) =>
    saved?.[name] && ids(saved[name]) === ids(DEFAULTS[name]) ? saved[name] : DEFAULTS[name];
  return { chat: pick('chat'), code: pick('code') };
}

function save(visible, hidden) {
  layout[mode] = { visible, hidden };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  render();
}

function createElement(tag, className, ...children) {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

function createIcon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${id}`);
  svg.append(use);
  return svg;
}

function createItem(id) {
  const button = createElement('button', 'side-item', createIcon(id), createElement('span', '', LABELS[id]));
  button.type = 'button';
  button.dataset.id = id;
  if (BETA[mode].includes(id)) button.append(createElement('span', 'badge', 'Beta'));
  return button;
}

// Acciones de fila que la oficial muestra solo en el modo Claude: crear proyecto (+) y
// empezar desde una plantilla en Tu biblioteca. Nombres y orden del menú oficial.
const PLANTILLAS = [
  { id: 'documentos', label: 'Documentos', icon: 'archivo', prompt: 'Crea un documento en un artefacto, con título, secciones y una buena jerarquía visual. Preguntame el tema y el tono antes de empezar.' },
  { id: 'diapositivas', label: 'Diapositivas', icon: 'biblioteca', prompt: 'Crea una presentación de diapositivas en un artefacto HTML, con portada, secciones y diapositivas navegables. Preguntame el tema y la audiencia.' },
  { id: 'diseno', label: 'Diseño', icon: 'explorar', prompt: 'Crea una propuesta de diseño visual en un artefacto HTML: una pantalla completa, moderna y responsive. Preguntame qué producto o marca es.' },
  { id: 'hoja', label: 'Hoja de cálculo', icon: 'cambios', prompt: 'Crea una hoja de cálculo en un artefacto HTML con columnas, filas, totales y fórmulas útiles. Preguntame qué datos quiero organizar.' },
  { id: 'datos', label: 'Datos', icon: 'programadas', prompt: 'Analiza datos y crea un panel visual en un artefacto HTML con gráficos y conclusiones. Preguntame qué datos voy a usar.' },
  { id: 'pizarra', label: 'Pizarra', icon: 'web', prompt: 'Crea una pizarra interactiva en un artefacto HTML para organizar ideas con notas y conexiones. Preguntame sobre qué tema quiero trabajar.' },
  { id: '3d', label: '3D Builds Beta', icon: 'codigo', prompt: 'Crea una escena 3D interactiva en un artefacto HTML con Three.js. Preguntame qué objeto o escena quiero construir.' },
  { id: 'webflow', label: 'Webflow Home · Webflow', icon: 'web', prompt: 'Ayudame a diseñar la página de inicio de un sitio para Webflow: estructura, secciones, textos y estilo. Preguntame de qué negocio se trata.' },
  { id: 'weweb', label: 'WeWeb', icon: 'web', prompt: 'Ayudame a crear una página en WeWeb: estructura, componentes, textos y estilo. Preguntame de qué aplicación se trata.' },
];

const fijas = () => data.ajustes.plantillasFijas ?? [];
const alternarFija = (id) => attempt('ajustes:cambiar', {
  plantillasFijas: fijas().includes(id) ? fijas().filter((otra) => otra !== id) : [...fijas(), id],
});

// Deja escrito el pedido de la plantilla, para completarlo antes de enviar.
function usarPlantilla({ prompt }) {
  navigate('home');
  const campo = $('#prompt-chat');
  campo.value = prompt;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  campo.focus();
}

const menuPlantillas = () => [
  ...PLANTILLAS.map((plantilla) => ({ label: plantilla.label, icon: plantilla.icon, action: () => usarPlantilla(plantilla) })),
  'hr',
  { label: 'Tarea programada', icon: 'programadas', action: () => navigate('programadas') },
  { label: 'Agregar plugins interactivos', icon: 'plugins', action: () => navigate('plugins') },
  {
    label: 'Fijar en la barra lateral',
    icon: 'fijar',
    submenu: [
      { heading: 'Fijar en la barra lateral' },
      ...PLANTILLAS.map(({ id, label }) => ({ label, checked: fijas().includes(id), action: () => alternarFija(id) })),
      'hr',
      { label: 'Volver', back: true },
    ],
  },
];

function crearFija(plantilla) {
  const boton = createElement('button', 'side-item fija', createIcon(plantilla.icon), createElement('span', '', plantilla.label));
  boton.type = 'button';
  boton.addEventListener('click', () => usarPlantilla(plantilla));
  const fila = createElement('div', 'side-row', boton, crearAccion('cerrar', 'Desfijar de la barra lateral', () => alternarFija(plantilla.id)));
  fila.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openMenu({ x: event.clientX, y: event.clientY }, [{ label: 'Desfijar de la barra lateral', icon: 'fijar', action: () => alternarFija(plantilla.id) }]);
  });
  return fila;
}

function crearAccion(icono, etiqueta, onclick) {
  const button = createElement('button', 'side-action', createIcon(icono));
  button.type = 'button';
  button.title = etiqueta;
  button.setAttribute('aria-label', etiqueta);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onclick(button);
  });
  return button;
}

function crearFila(id) {
  if (mode !== 'chat') return createItem(id);
  if (id === 'proyectos') {
    const fila = createElement('div', 'side-row');
    fila.append(createItem(id), crearAccion('mas', 'Crear proyecto', async () => {
      const proyecto = await newProject();
      if (proyecto) navigate('proyecto', proyecto.id);
    }));
    return fila;
  }
  if (id === 'biblioteca') {
    const fila = createElement('div', 'side-row');
    fila.append(createItem(id), crearAccion('plantilla-mas', 'Nuevo desde una plantilla', (boton) => {
      openMenu(boton, menuPlantillas());
    }));
    return fila;
  }
  return createItem(id);
}

function render() {
  const { visible, hidden } = layout[mode];
  const plantillas = mode === 'chat' ? PLANTILLAS.filter(({ id }) => fijas().includes(id)) : [];
  navItems.replaceChildren(...visible.map(crearFila), ...plantillas.map(crearFija));
  flyoutItems.replaceChildren(...hidden.map(createItem));

  for (const item of document.querySelectorAll('.side-nav .side-item')) item.removeAttribute('aria-current');
  // Si lo elegido está dentro de "Más", se marca "Más".
  const current = hidden.includes(selected) ? moreButton : $(`.side-nav [data-id="${selected}"]`);
  current?.setAttribute('aria-current', 'page');
}

for (const container of [normalView, flyout]) {
  container.addEventListener('click', (event) => {
    const item = event.target.closest('.side-item[data-id]');
    if (!item) return;
    closeFlyout();
    openItem(item.dataset.id);
  });
}

function openItem(id) {
  if (id === 'buscar') return openSearch();
  if (id === 'crear') {
    if (mode === 'code') return window.dispatchEvent(new CustomEvent('code-new'));
    navigate('home');
    $('#prompt-chat').focus();
    return;
  }
  // Las páginas (Proyectos, Biblioteca, Programadas…) viven en el modo chat.
  navigate(id);
}

// En chat se marca la pantalla abierta; un chat guardado se marca en su propia lista.
onRoute(({ mode: next, view }) => {
  if (next !== 'chat') return;
  selected = { home: 'crear', proyecto: 'proyectos' }[view] ?? view;
  render();
});

/* ---------- Editar en chat: arrastrando ---------- */

function openEditView() {
  const createRow = (id) => {
    const grip = createElement('button', 'grip', createIcon('grip'));
    grip.type = 'button';
    grip.ariaLabel = `Mover ${LABELS[id]}`;
    const row = createElement('li', 'edit-row', createIcon(id), createElement('span', '', LABELS[id]), grip);
    row.dataset.id = id;
    return row;
  };
  const { visible, hidden } = layout.chat;
  editList.replaceChildren(...visible.map(createRow), editDivider, ...hidden.map(createRow));
  normalView.hidden = true;
  editView.hidden = false;
}

function closeEditView() {
  editView.hidden = true;
  normalView.hidden = false;
}

makeSortable(editList, () => {
  const rows = [...editList.children];
  const divider = rows.indexOf(editDivider);
  const ids = (some) => some.map((row) => row.dataset.id);
  save(ids(rows.slice(0, divider)), ids(rows.slice(divider + 1)));
});

$('#btn-edit-done').addEventListener('click', closeEditView);

/* ---------- Editar en code: con casillas ---------- */

function openEditDialog() {
  editChecks.replaceChildren(
    ...CODE_ORDER.map((id) => {
      const check = createElement('input', 'check');
      check.type = 'checkbox';
      check.value = id;
      check.checked = layout.code.visible.includes(id);
      return createElement('label', 'edit-check', check, createIcon(id), createElement('span', '', LABELS[id]));
    }),
  );
  showDialog(editDialog);
}

editChecks.addEventListener('change', () => {
  const checked = [...editChecks.querySelectorAll(':checked')].map((check) => check.value);
  save(
    CODE_ORDER.filter((id) => checked.includes(id)),
    CODE_ORDER.filter((id) => !checked.includes(id)),
  );
});

/* ---------- Conexiones ---------- */

$('#btn-edit-sidebar').addEventListener('click', () => {
  closeFlyout();
  if (mode === 'chat') openEditView();
  else openEditDialog();
});

let fijasPintadas = JSON.stringify(fijas());
onData(() => {
  const ahora = JSON.stringify(fijas());
  if (ahora === fijasPintadas) return;
  fijasPintadas = ahora;
  render();
});

// Otra ventana de la app cambió la barra.
window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY) return;
  layout = load();
  render();
});

export function closeFlyout() {
  flyout.hidePopover();
}

export function setSidebarMode(next) {
  mode = next;
  if (mode === 'code') selected = 'crear';
  closeFlyout();
  closeEditView();
  editDialog.close();
  render();
}

render();
