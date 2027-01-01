// Buscador global con la estructura de la app oficial: diálogo centrado con
// campo de búsqueda, pestañas por tipo, secciones («Recientes», «Acciones»),
// resultados agrupados y pie de atajos.
import { openArtifact } from './artifacts.js';
import { t } from './idioma.js';
import { attempt, data, navigate } from './store.js';
import { h, icon, showDialog } from './ui.js';

const ICONS = { chat: 'espera', proyecto: 'proyectos', artefacto: 'archivo', codigo: 'codigo', programada: 'programadas' };
const TABS = [
  ['todo', 'Todo'],
  ['artefactos', 'Artefactos'],
  ['sesiones', 'Sesiones'],
  ['code', 'Code'],
  ['proyectos', 'Proyectos'],
  ['programadas', 'Programadas'],
];
// Cada clase de resultado pertenece a una pestaña (Todo las muestra todas).
const TIPO_DE_CLASE = { chat: 'sesiones', codigo: 'code', proyecto: 'proyectos', artefacto: 'artefactos', programada: 'programadas' };
const VACIO = {
  todo: 'Todavía no hay nada reciente.',
  artefactos: 'Todavía no hay artefactos.',
  sesiones: 'Todavía no hay chats.',
  code: 'Todavía no hay sesiones de código.',
  proyectos: 'Todavía no hay proyectos.',
  programadas: 'Todavía no hay tareas programadas.',
};
let dialog = null;

function openResult({ clase, id }) {
  dialog.close();
  if (clase === 'codigo') {
    window.dispatchEvent(new CustomEvent('code-open', { detail: id }));
    return;
  }
  if (clase === 'programada') return navigate('programadas', id);
  if (clase !== 'artefacto') return navigate(clase, id);
  navigate('biblioteca');
  openArtifact(data.artefactos.find((artifact) => artifact.id === id));
}

export function openSearch() {
  if (dialog?.isConnected) return;
  let tab = 'todo';
  let selected = 0;
  let lastItems = [];
  let lastQuery = '';
  let turno = 0;

  const field = h('input', {
    class: 'search-field', type: 'search', placeholder: 'Buscar', ariaLabel: 'Buscar',
    role: 'combobox', 'aria-controls': 'search-results', 'aria-expanded': 'true', spellcheck: false,
  });
  const results = h('div', { class: 'results', role: 'listbox', id: 'search-results', ariaLabel: 'Resultados' });
  const tabs = h('div', { class: 'search-tabs', role: 'tablist', ariaLabel: 'Tipo de resultado' },
    ...TABS.map(([id, label]) => h('button', {
      class: 'search-tab', type: 'button', role: 'tab', 'data-tab': id, 'aria-selected': String(tab === id),
      onclick: () => { tab = id; render(); },
    }, label)),
  );
  const pie = h('footer', { class: 'search-foot' },
    h('span', {}, 'Cerrar ', h('kbd', {}, 'Esc')),
    h('span', {}, 'Cambiar tipo ', h('kbd', {}, '←'), h('kbd', {}, '→')),
    h('span', {}, 'Abrir ', h('kbd', {}, '↵')),
  );

  const select = (index) => {
    const options = [...results.querySelectorAll('.result')];
    if (options.length === 0) { selected = 0; return; }
    selected = (index + options.length) % options.length;
    options.forEach((option, position) => option.setAttribute('aria-selected', String(position === selected)));
    options[selected].scrollIntoView({ block: 'nearest' });
  };

  const fila = (item) => h('button', {
    class: 'result', type: 'button', role: 'option', tabIndex: -1, onclick: () => openResult(item),
  }, icon(ICONS[item.clase]), h('span', { class: 'menu-label' },
    h('span', { class: 'clip' }, item.titulo), item.detalle ? h('small', { class: 'clip' }, item.detalle) : null));

  const seccion = (titulo, items) => items.length
    ? [h('p', { class: 'search-heading' }, titulo), ...items.map(fila)]
    : [];

  // Lo que espera un permiso o tiene una respuesta sin leer.
  const requierenAtencion = () => [
    ...(data.codigo?.sesiones ?? []).filter((s) => !s.archivada && (s.esperando || s.noLeido))
      .map((s) => ({ clase: 'codigo', id: s.id, titulo: s.titulo, detalle: s.esperando ? t('Espera tu permiso') : t('Sin leer'), urgente: s.esperando, modificado: s.modificado })),
    ...data.chats.filter((chat) => chat.noLeido && !chat.temporal && !chat.archivado).map((chat) => ({ clase: 'chat', id: chat.id, titulo: chat.titulo, detalle: t('Sin leer'), modificado: chat.modificado })),
  ].filter((item) => tab === 'todo' || TIPO_DE_CLASE[item.clase] === tab)
    .sort((a, b) => Number(Boolean(b.urgente)) - Number(Boolean(a.urgente)) || (b.modificado ?? 0) - (a.modificado ?? 0)).slice(0, 5);

  // Sin consulta: chats y sesiones de código recientes mezclados, como la oficial.
  const recientes = () => {
    const chats = data.chats.filter((chat) => !chat.temporal && !chat.archivado).slice(0, 8)
      .map((chat) => ({ clase: 'chat', id: chat.id, titulo: chat.titulo, modificado: chat.modificado, detalle: '' }));
    const sesiones = (data.codigo?.sesiones ?? []).slice(0, 8)
      .map((sesion) => ({ clase: 'codigo', id: sesion.id, titulo: sesion.titulo, modificado: sesion.modificado, detalle: '' }));
    return [...chats, ...sesiones]
      .sort((a, b) => (b.modificado ?? 0) - (a.modificado ?? 0))
      .filter((item) => tab === 'todo' || TIPO_DE_CLASE[item.clase] === tab)
      .slice(0, 8);
  };

  const render = () => {
    for (const boton of tabs.querySelectorAll('.search-tab')) boton.setAttribute('aria-selected', String(boton.dataset.tab === tab));
    let contenido = [];
    if (lastQuery.trim() === '') {
      const lista = recientes();
      const atencion = requierenAtencion();
      const resto = lista.filter((item) => !atencion.some(({ id }) => id === item.id));
      contenido = lista.length || atencion.length ? [...seccion('Requieren atención', atencion), ...seccion('Recientes', resto)] : [h('p', { class: 'search-empty' }, VACIO[tab])];
      if (tab === 'todo') {
        const nueva = h('button', {
          class: 'result search-action', type: 'button', role: 'option', tabIndex: -1, 'data-accion': 'nueva-sesion',
          onclick: () => {
            dialog.close();
            window.dispatchEvent(new CustomEvent('code-new'));
          },
        }, icon('mas'), h('span', { class: 'menu-label' }, 'Nueva sesión'));
        contenido.push(h('p', { class: 'search-heading' }, 'Acciones'), nueva);
      }
    } else {
      const items = lastItems.filter((item) => tab === 'todo' || TIPO_DE_CLASE[item.clase] === tab);
      contenido = items.length ? seccion('Resultados', items) : [h('p', { class: 'search-empty' }, 'No encontré nada con eso.')];
    }
    results.replaceChildren(...contenido.flat());
    select(0);
  };

  const buscar = async () => {
    const query = field.value;
    if (!query.trim()) {
      turno += 1;
      lastQuery = '';
      lastItems = [];
      render();
      return;
    }
    const mio = ++turno;
    const items = await attempt('datos:buscar', query);
    if (mio !== turno || field.value !== query) return;
    lastQuery = query;
    lastItems = items ?? [];
    render();
  };

  field.addEventListener('input', buscar);
  field.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      select(selected + step);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      results.querySelectorAll('.result')[selected]?.click();
      return;
    }
    // Con el campo vacío, ← → cambian de pestaña como en la oficial; con texto mueven el cursor.
    if (field.value === '' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      const actual = TABS.findIndex(([id]) => id === tab);
      const siguiente = (actual + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
      tab = TABS[siguiente][0];
      render();
    }
  });

  dialog = h('dialog', { class: 'dialog search', ariaLabel: 'Búsqueda', closedby: 'any' });
  dialog.append(
    h('header', { class: 'search-top' }, field,
      h('button', { class: 'icon-btn search-close', type: 'button', title: 'Cerrar', ariaLabel: 'Cerrar', onclick: () => dialog.close() }, icon('cerrar'))),
    tabs,
    h('div', { class: 'search-body' }, results),
    pie,
  );
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  showDialog(dialog);
  field.focus();
  render();
}
