// Tu biblioteca: todo lo creado, repartido en pestañas. En Code van las sesiones; en Claude, los chats.
import { createThumbnail, openArtifact } from './artifacts.js';
import { chatMenu } from './chat-actions.js';
import { locale } from './idioma.js';
import { conFoco, desplegable, empty, redibujar } from './pagina.js';
import { PLANTILLAS, PROPIA, usarPlantilla } from './plantillas.js';
import { fmtFecha, frecuencia, menuCrearTarea, REPETIR, tareaDialog } from './programadas.js';
import { attempt, data, navigate, route } from './store.js';
import { confirmDialog, h, icon, iconButton, openMenu, timeAgo } from './ui.js';

// Más allá de estas, las miniaturas muestran el texto en vez de una vista en vivo.
const LIVE_THUMBNAILS = 40;
const TANDA = { filas: 60, tarjetas: 24 };

const TIPOS = { html: 'HTML', react: 'React', svg: 'SVG', mermaid: 'Diagrama', markdown: 'Markdown', codigo: 'Código' };
const CLASES = { artefacto: 'Artefacto', chat: 'Chat', code: 'Code', archivo: 'Archivo', tarea: 'Tarea programada' };
const ICONOS = { artefacto: 'artefacto', chat: 'espera', code: 'codigo', archivo: 'archivo', programada: 'programadas', tarea: 'programadas' };
const NOVEDADES = PLANTILLAS.filter(({ color }) => color);

const PERSONAS = [
  ['todas', 'Cualquier persona'],
  ['mias', 'Creados por mí'],
  ['claude', 'Creados por Claude', 'En tareas programadas o en Claude Duet'],
];
const ESTADOS = [['activos', 'Activos'], ['archivados', 'Archivados'], ['todo', 'Todo']];
const ESTADOS_TAREA = [['todo', 'Todas'], ['activos', 'Activas'], ['archivados', 'Pausadas']];
const ORDENES = [['recientes', 'Más recientes primero'], ['viejos', 'Más antiguos primero'], ['nombre', 'Por nombre']];

// Lo que se eligió en cada modo: la pestaña de Code no cambia la de Claude.
const elegido = {
  chat: { tab: 'recientes', texto: '', tipo: '', persona: 'todas', estado: 'activos', tareas: 'todo', orden: 'recientes', vista: 'grid', tandas: 1 },
  code: { tab: 'recientes', texto: '', tipo: '', persona: 'todas', estado: 'activos', tareas: 'todo', orden: 'recientes', vista: 'grid', tandas: 1 },
};
const actual = () => elegido[route().mode];
const elegir = (cambios) => { Object.assign(actual(), { tandas: 1 }, cambios); redibujar(); };

/* ---------- Qué hay ---------- */

async function eliminarArtefacto({ id, titulo }) {
  const accepted = await confirmDialog('Eliminar artefacto', `Se va a eliminar «${titulo}» de tu biblioteca. No se puede deshacer.`, 'Eliminar');
  if (accepted) attempt('artefacto:eliminar', id);
}

const deClaude = (id) => id === data.duet?.chat || data.duet?.canales.some(({ chat }) => chat === id) || Boolean(data.chats.find((chat) => chat.id === id)?.automatico);

const PIEZAS = {
  artefacto: () => data.artefactos.map((artefacto) => ({
    clase: 'artefacto', artefacto, tipo: artefacto.tipo, titulo: artefacto.titulo, tiempo: artefacto.modificado, claude: deClaude(artefacto.chat),
    abrir: () => openArtifact(artefacto),
    menu: () => [
      ...(data.chats.some(({ id }) => id === artefacto.chat) ? [{ label: 'Ir al chat', icon: 'espera', action: () => navigate('chat', artefacto.chat) }] : []),
      { label: 'Descargar…', icon: 'bajar', action: () => attempt('artefacto:descargar', artefacto) },
      'hr',
      { label: 'Eliminar…', icon: 'papelera', danger: true, action: () => eliminarArtefacto(artefacto) },
    ],
  })),
  chat: () => data.chats.map((chat) => ({
    clase: 'chat', titulo: chat.titulo, tiempo: chat.modificado, claude: chat.automatico, archivado: chat.archivado, miniatura: data.artefactos.find((artefacto) => artefacto.chat === chat.id), abrir: () => navigate('chat', chat.id), menu: () => chatMenu(chat),
  })),
  code: () => (data.codigo?.sesiones ?? []).map((sesion) => ({
    clase: 'code', titulo: sesion.titulo, tiempo: sesion.modificado, archivado: sesion.archivada, detalle: sesion.carpeta?.split(/[\\/]/).filter(Boolean).at(-1), ayuda: sesion.carpeta,
    abrir: () => window.dispatchEvent(new CustomEvent('code-open', { detail: sesion.id })),
    menu: (boton) => { window.dispatchEvent(new CustomEvent('code-menu', { detail: { id: sesion.id, boton } })); },
  })),
  tarea: () => (data.programadas ?? []).map((tarea) => ({
    clase: 'tarea', titulo: tarea.nombre, tiempo: tarea.ultima ?? tarea.creado ?? 0, detalle: REPETIR[tarea.repetir], claude: false, abrir: () => navigate('programadas', tarea.id),
  })),
  archivo: () => data.archivos.map((archivo) => ({
    clase: 'archivo', titulo: archivo.nombre, tiempo: data.chats.find(({ id }) => id === archivo.chat)?.modificado ?? 0, detalle: archivo.tituloChat, abrir: () => navigate('chat', archivo.chat),
  })),
};
const EN_RECIENTES = { chat: ['artefacto', 'chat', 'archivo'], code: ['artefacto', 'code', 'tarea'] };

function buscar(piezas, { texto, orden }) {
  const palabras = texto.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const vale = ({ titulo, detalle }) => { const todo = `${titulo} ${detalle ?? ''}`.toLowerCase(); return palabras.every((palabra) => todo.includes(palabra)); };
  return piezas.filter(vale).sort({
    recientes: (a, b) => b.tiempo - a.tiempo, viejos: (a, b) => a.tiempo - b.tiempo, nombre: (a, b) => a.titulo.localeCompare(b.titulo, locale()),
  }[orden]);
}

const filtrar = (piezas, { persona, estado, tipo }) => piezas.filter((pieza) =>
  (persona === 'todas' || Boolean(pieza.claude) === (persona === 'claude'))
  && (estado === 'todo' || Boolean(pieza.archivado) === (estado === 'archivados'))
  && (!tipo || pieza.clase === tipo || (pieza.clase === 'artefacto' && pieza.tipo === tipo)));

/* ---------- Cómo se ve ---------- */

function opciones(pieza) {
  if (!pieza.menu) return null;
  const boton = iconButton('puntos', `Opciones de ${pieza.titulo}`, () => { const lista = pieza.menu(boton); if (lista) openMenu(boton, lista); }, 'icon-btn lib-mas');
  return boton;
}

function fila(pieza, conClase) {
  const datos = [conClase && CLASES[pieza.clase]].filter(Boolean);
  return h('li', { class: 'lib-fila', data: { clase: pieza.clase } },
    h('button', { class: 'lib-fila-abrir', title: pieza.ayuda ?? pieza.titulo, onclick: pieza.abrir },
      pieza.miniatura ? h('span', { class: 'lib-fila-mini', 'aria-hidden': 'true' }, pieza.miniatura.muestra ?? '') : icon(ICONOS[pieza.clase]),
      h('span', { class: 'lib-fila-titulo clip', 'data-propio': '' }, pieza.titulo),
      h('span', { class: 'lib-fila-datos' },
        pieza.detalle && h('span', { class: 'clip', 'data-propio': '' }, pieza.detalle),
        datos.map((dato) => h('span', {}, dato)),
        pieza.archivado && h('span', {}, 'Archivado'),
        pieza.tiempo > 0 && h('time', {}, timeAgo(pieza.tiempo)))),
    opciones(pieza));
}

// «Hoy», «Ayer», la semana, el mes y después mes por mes.
function grupo(tiempo) {
  const hoy = new Date().setHours(0, 0, 0, 0);
  if (tiempo >= hoy) return 'Hoy';
  const dias = Math.ceil((hoy - tiempo) / 86_400_000);
  if (dias <= 1) return 'Ayer';
  if (dias <= 7) return 'Últimos 7 días';
  if (dias <= 30) return 'Últimos 30 días';
  const mes = new Date(tiempo).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  return mes.charAt(0).toUpperCase() + mes.slice(1);
}

function agrupadas(piezas, conClase, orden) {
  const lista = (algunas) => h('ul', { class: 'lib-filas' }, algunas.map((pieza) => fila(pieza, conClase)));
  if (orden === 'nombre') return [lista(piezas)];
  return [...Map.groupBy(piezas, ({ tiempo }) => grupo(tiempo))].map(([nombre, suyas]) => h('section', { class: 'lib-grupo' }, h('h2', {}, nombre), lista(suyas)));
}

const tarjeta = (pieza, index) => h('div', { class: 'library-item' },
  createThumbnail(pieza.artefacto, index < LIVE_THUMBNAILS),
  h('div', { class: 'library-info' }, h('span', { class: 'clip', title: pieza.titulo, 'data-propio': '' }, pieza.titulo), opciones(pieza)));

function mostrarMas(total, visibles) {
  return total > visibles && h('button', { class: 'btn-quiet lib-mostrar-mas', onclick: () => { actual().tandas += 1; redibujar(); }, ...conFoco('mostrar-mas') }, 'Mostrar más');
}

function plantillas() {
  const tira = h('div', { class: 'lib-tiles' }, [...NOVEDADES, PROPIA, ...PLANTILLAS.filter(({ color }) => !color)].map((plantilla) =>
    h('button', { class: 'lib-tile', type: 'button', title: plantilla.label, onclick: () => usarPlantilla(plantilla) },
      h('span', { class: 'lib-tile-ico', data: { color: plantilla.color ?? 'gris' } }, icon(plantilla.icon)), h('span', { class: 'lib-tile-label' }, plantilla.label))));
  const flecha = (sentido, nombre) => iconButton(sentido < 0 ? 'flecha-izq' : 'flecha-derecha', nombre, () => tira.scrollBy({ left: sentido * 384, behavior: 'smooth' }), `lib-flecha ${sentido < 0 ? 'antes' : 'despues'}`);
  const [antes, despues] = [flecha(-1, 'Ver plantillas anteriores'), flecha(1, 'Ver más plantillas')];
  const medir = () => {
    antes.hidden = tira.scrollLeft < 8;
    despues.hidden = tira.scrollLeft + tira.clientWidth > tira.scrollWidth - 8;
  };
  tira.addEventListener('scroll', medir);
  new ResizeObserver(medir).observe(tira);
  return h('section', { class: 'lib-nuevo' }, h('h2', {}, 'Crea algo nuevo'), h('div', { class: 'lib-tira' }, tira, antes, despues));
}

/* ---------- Contenido de cada pestaña ---------- */

const VACIO = {
  recientes: { chat: 'Lo que hagas con Claude va a aparecer acá.', code: 'Las sesiones que inicies y los artefactos que crees van a aparecer acá.' },
  artefactos: 'Pídele a Claude una página, un documento o un gráfico y va a aparecer acá.',
  chats: 'Todavía no hay chats.',
  code: 'Las sesiones que inicies aparecerán aquí.',
  programadas: 'Todavía no hay tareas programadas.',
};

function filasTareas(estado) {
  const tareas = (data.programadas ?? []).map((tarea) => ({ clase: 'programada', tarea, titulo: tarea.nombre, detalle: tarea.texto, tiempo: tarea.proxima ?? tarea.ultima ?? tarea.creado ?? 0 }));
  return tareas.filter(({ tarea }) => estado === 'todo' || (tarea.activa !== false) === (estado === 'activos'));
}

const filaTarea = ({ tarea }) => {
  const boton = iconButton('puntos', `Opciones de ${tarea.nombre}`, () => openMenu(boton, [
    { label: 'Ejecutar ahora', icon: 'play', action: () => attempt('programada:ejecutar', tarea.id) },
    { label: 'Editar tarea', icon: 'nuevo', action: () => tareaDialog(tarea) },
    { label: tarea.activa ? 'Pausar' : 'Activar', icon: tarea.activa ? 'parar' : 'listo', action: () => attempt('programada:alternar', { id: tarea.id, activa: !tarea.activa }) },
    ...(data.chats.some(({ id }) => id === tarea.ultimoChat) ? [{ label: 'Ver el último resultado', icon: 'espera', action: () => navigate('chat', tarea.ultimoChat) }] : []),
    'hr',
    { label: 'Ver en Programadas', icon: 'programadas', action: () => navigate('programadas') },
  ]), 'icon-btn lib-mas');
  return h('li', { class: 'lib-fila', data: { clase: 'programada' } },
    h('button', { class: 'lib-fila-abrir', title: tarea.texto, onclick: () => tareaDialog(tarea) },
      icon('programadas'),
      h('span', { class: 'lib-fila-titulo clip', 'data-propio': '' }, tarea.nombre),
      h('span', { class: 'lib-fila-datos' },
        h('span', {}, frecuencia(tarea)),
        tarea.ultima && h('span', {}, `Última: ${fmtFecha.format(tarea.ultima)}`),
        h('span', {}, !tarea.activa ? 'Pausada' : tarea.proxima ? `Próxima: ${fmtFecha.format(tarea.proxima)}` : 'Sin próxima ejecución'))),
    boton);
};

function contenido() {
  const { mode } = route();
  const estado = actual();
  const { tab, texto, tandas, orden } = estado;
  const nada = (hay) => empty(texto.trim() ? 'No encontré nada con eso.' : hay ? 'No hay nada con esos filtros.' : VACIO[tab][mode] ?? VACIO[tab]);
  if (tab === 'programadas') {
    const tareas = buscar(filasTareas(estado.tareas), { texto, orden: orden === 'recientes' ? 'viejos' : orden === 'viejos' ? 'recientes' : orden });
    return tareas.length ? [h('ul', { class: 'lib-filas' }, tareas.map(filaTarea))] : [nada(data.programadas?.length)];
  }
  const clases = { recientes: EN_RECIENTES[mode], artefactos: ['artefacto'], chats: ['chat'], code: ['code'] }[tab];
  const todas = clases.flatMap((clase) => PIEZAS[clase]());
  const piezas = buscar(filtrar(todas, { ...estado, estado: tab === 'artefactos' ? 'todo' : estado.estado }), estado);
  const nuevo = tab === 'artefactos' && !texto.trim() && plantillas();
  if (piezas.length === 0) return [nuevo, estado.estado === 'archivados' && tab !== 'artefactos' && !texto.trim() ? empty(tab === 'chats' ? 'Los chats archivados aparecerán aquí.' : 'Lo que archives aparecerá aquí.') : nada(todas.length)];
  const conTarjetas = tab === 'artefactos' && estado.vista === 'grid';
  const visibles = tandas * (conTarjetas ? TANDA.tarjetas : TANDA.filas);
  const algunas = piezas.slice(0, visibles);
  return [
    nuevo,
    ...(conTarjetas ? [h('div', { class: 'library' }, algunas.map(tarjeta))] : agrupadas(algunas, tab === 'recientes', orden)),
    mostrarMas(piezas.length, visibles),
  ];
}

/* ---------- Pantalla ---------- */

const NOMBRE_CLASE = { artefacto: 'Artefactos', chat: 'Chat', code: 'Code', archivo: 'Archivos', tarea: 'Tareas programadas' };

// «Ver todo» de la portada.
export const verArtefactos = () => { Object.assign(elegido[route().mode], { tab: 'artefactos', tipo: '', texto: '', persona: 'todas', tandas: 1 }); navigate('biblioteca'); };

function filtros(mode) {
  const { tab, tipo, persona, estado, tareas, orden, vista } = actual();
  const tipos = Object.assign([['', 'Todos los tipos'], ...Object.entries(TIPOS).filter(([id]) => data.artefactos.some((a) => a.tipo === id))], { titulo: 'Tipo' });
  const ordenar = iconButton('orden', 'Ordenar por', () => openMenu(ordenar, [{ heading: 'Ordenar por' }, ...ORDENES.map(([id, label]) => ({ label, checked: orden === id, action: () => elegir({ orden: id }) }))]));
  Object.assign(ordenar.dataset, { foco: 'orden' });
  const verComo = (id, icono, nombre) => h('button', { class: 'icon-btn', title: nombre, ariaLabel: nombre, 'aria-pressed': String(vista === id), onclick: () => elegir({ vista: id }), ...conFoco(`vista-${id}`) }, icon(icono));
  const crear = h('button', { class: 'btn-light lib-crear', onclick: () => {
    if (tab === 'programadas') menuCrearTarea(crear);
    else if (mode === 'code') window.dispatchEvent(new CustomEvent('code-new'));
    else openMenu(crear, [...PLANTILLAS, PROPIA].map((plantilla) => ({ label: plantilla.label, icon: plantilla.icon, action: () => usarPlantilla(plantilla) })));
  } }, 'Crear', (mode === 'chat' || tab === 'programadas') && icon('abajo'));
  return h('div', { class: 'lib-filtros' },
    tab === 'recientes' && desplegable(Object.assign([['', 'Todo'], ...EN_RECIENTES[mode].map((clase) => [clase, NOMBRE_CLASE[clase]])], { titulo: 'Tipo' }), tipo, (id) => elegir({ tipo: id }), openMenu, 'tipo'),
    tab === 'artefactos' && desplegable(tipos, tipo, (id) => elegir({ tipo: id }), openMenu, 'tipo'),
    tab !== 'programadas' && tab !== 'code' && desplegable(PERSONAS, persona, (id) => elegir({ persona: id }), openMenu, 'persona'),
    tab === 'programadas' && desplegable(ESTADOS_TAREA, tareas, (id) => elegir({ tareas: id }), openMenu, 'tareas'),
    ['recientes', 'code', 'chats'].includes(tab) && desplegable(ESTADOS, estado, (id) => elegir({ estado: id }), openMenu, 'estado'),
    tab === 'artefactos' && h('div', { class: 'lib-vistas' }, verComo('grid', 'cuadricula', 'Vista de cuadrícula'), verComo('lista', 'lista', 'Vista de lista')),
    ordenar,
    crear);
}

export function libraryPage(_id, recienAbierta) {
  const { mode } = route();
  const estado = actual();
  if (recienAbierta) Object.assign(estado, { texto: '', tandas: 1 });
  const tabs = [['recientes', 'Recientes'], ['artefactos', 'Artefactos'], mode === 'code' ? ['code', 'Code'] : ['chats', 'Chats'], ['programadas', 'Programadas']];
  const cuerpo = h('div', { class: 'lib-cuerpo' }, contenido().filter(Boolean));
  const campo = h('input', {
    type: 'search', value: estado.texto, placeholder: 'Buscar', ariaLabel: 'Buscar en la biblioteca', ...conFoco('buscar'),
    oninput: () => { Object.assign(estado, { texto: campo.value, tandas: 1 }); cuerpo.replaceChildren(...contenido().filter(Boolean)); },
  });
  return [
    h('header', { class: 'page-head library-head' },
      h('div', {}, h('h1', {}, 'Tu biblioteca')),
      h('label', { class: 'library-search' }, icon('buscar'), campo, h('kbd', { 'aria-hidden': 'true' }, 'Ctrl'), h('kbd', { 'aria-hidden': 'true' }, 'F'))),
    h('div', { class: 'lib-toolbar' },
      h('div', { class: 'lib-tabs', role: 'tablist' }, tabs.map(([id, label]) =>
        h('button', { class: 'lib-tab', role: 'tab', 'aria-selected': String(estado.tab === id), onclick: () => elegir({ tab: id, tipo: '' }), ...conFoco(`tab-${id}`) }, label))),
      filtros(mode)),
    cuerpo,
  ];
}
