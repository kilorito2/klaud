// Modo Código: sesiones de Claude Code, carpetas de trabajo, composer y panel lateral.
import { renderMarkdown } from './markdown.js';
import { openRemote } from './remote.js';
import { attempt, data, openMode, onData, onRoute, refresh, request, route } from './store.js';
import { $, confirmDialog, copyText, formDialog, h, icon, iconButton, openMenu, timeAgo, toast } from './ui.js';
import { actualizarUso, porcentajeVentana, toggleUsagePopover } from './usage.js';

const scroller = $('#app');
const scrollEl = $('#code-scroll');
const messagesEl = $('#code-messages');
const dockEl = $('#code-dock');
const homeEl = $('#code-home');
const homeSlot = $('#code-home-slot');
const panelEl = $('#code-panel');
const titleBtn = $('#code-title');
const codeList = $('#code-list');
const foldersList = $('#code-folders');

const PERMISOS = [
  ['auto', 'Automático', 'Claude decide las acciones seguras y pide permiso para lo delicado'],
  ['acceptEdits', 'Aceptar ediciones', 'Aplica cambios de archivos; los comandos que pidan permiso se deniegan'],
  ['plan', 'Solo planificar', 'No modifica archivos: propone un plan'],
  ['manual', 'Preguntar', 'Solo ejecuta lo que ya esté permitido en Claude Code'],
  ['dontAsk', 'No preguntar', 'Deniega automáticamente lo que necesite permiso'],
  ['bypassPermissions', 'Sin permisos', 'Ejecuta todo sin confirmar; úsalo solo en carpetas de confianza'],
];
const TOOL_LABELS = {
  read: 'Leyó un archivo', edit: 'Editó un archivo', write: 'Escribió un archivo', multiedit: 'Editó varios archivos',
  bash: 'Ejecutó un comando', glob: 'Buscó archivos', grep: 'Buscó en archivos', ls: 'Listó una carpeta',
  websearch: 'Buscó en la web', webfetch: 'Leyó una página', task: 'Usó un subagente', agent: 'Usó un subagente',
  todowrite: 'Actualizó la lista de tareas', notebookedit: 'Editó un cuaderno', skill: 'Usó una skill',
};

let actual = null; // sesión abierta (vista)
let actualId = null;
let enCurso = false;
let enviando = false;
let carpetaNueva = '';
let panelTipo = null;
let panelAbierto = false;
const terminales = new Map(); // id de sesión → [{ comando, salida, codigo }]
const abiertosUi = { recientes: true, carpetas: true };

const base = (ruta) => String(ruta ?? '').split(/[\\/]/).filter(Boolean).at(-1) || ruta || '';
const permisos = () => data.codigo?.preferencias?.permisos ?? 'auto';
const prefs = () => data.codigo?.preferencias ?? { modelo: '', esfuerzo: '', permisos: 'auto' };
const modeloNombre = (id) => (id ? data.modelos.find((m) => m.id === id)?.nombre ?? id : 'Predeterminado');
const esfuerzoNombre = (id) => (id ? data.esfuerzos.find((e) => e.id === id)?.nombre ?? id : '');

/* ---------- Composer ---------- */

const box = h(
  'div',
  { class: 'code-box', id: 'code-box' },
  h(
    'div',
    { class: 'composer-wrap' },
    h(
      'svg',
      { class: 'mascot', viewBox: '0 0 50 24', 'aria-hidden': 'true' },
      h('path', { class: 'mascot-shadow', d: 'M0 18H3V19.5H0ZM3 19.5H6V21H3ZM6 21H9V22.5H6ZM8 22.5H16V24H8Z' }),
      h('path', { class: 'mascot-body', d: 'M20 0H44V5H50V11H44V24H41V18H38V24H35V18H29.5V24H26.5V18H23V24H20V12.5H14V6.5H20Z' }),
      h('path', { class: 'mascot-eyes', d: 'M23 5H26V8H23ZM38 5H41V8H38Z' }),
    ),
    h(
      'div',
      { class: 'composer' },
      h('textarea', {
        id: 'prompt-code', rows: 1, placeholder: 'Describe una tarea o haz una pregunta',
        'aria-label': 'Describe una tarea o haz una pregunta',
      }),
      h(
        'div',
        { class: 'composer-tools' },
        h('button', { class: 'tool', id: 'code-folder-btn', type: 'button', title: 'Elegir carpeta de trabajo', 'aria-label': 'Elegir carpeta de trabajo' }, icon('carpeta')),
        h('button', { class: 'tool', id: 'code-dictate', type: 'button', title: 'Dictar', 'aria-label': 'Dictar', onclick: () => { prompt.focus(); attempt('sistema:dictar'); } }, icon('microfono')),
        h('button', { class: 'tool send', id: 'code-send', type: 'button', title: 'Enviar', 'aria-label': 'Enviar', hidden: true }, icon('enviar')),
        h('button', { class: 'tool send', id: 'code-stop', type: 'button', title: 'Detener', 'aria-label': 'Detener', hidden: true }, icon('parar')),
      ),
    ),
  ),
  h(
    'div',
    { class: 'options' },
    h('button', { class: 'option with-icon', id: 'code-folder-opt', type: 'button', title: 'Carpeta de trabajo' }, icon('carpeta'), h('span', { class: 'clip' }, 'Empezar desde cero'), h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' }))),
    h('button', { class: 'option with-icon', id: 'code-local-opt', type: 'button', title: 'Dónde se ejecuta' }, icon('local'), h('span', { class: 'clip' }, 'Local'), h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' }))),
    h('button', { class: 'option with-icon', id: 'code-perm-opt', type: 'button', title: 'Permisos de Claude Code' }, icon('ajustes'), h('span', { class: 'clip' }, 'Automático'), h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' }))),
    h('button', { class: 'option push', id: 'code-model-opt', type: 'button', title: 'Modelo y esfuerzo' }, h('span', { class: 'clip' }, 'Predeterminado'), h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' }))),
  ),
);
homeSlot.append(box);

const prompt = $('#prompt-code');
const sendBtn = $('#code-send');
const stopBtn = $('#code-stop');

const PEDIDO = prompt.placeholder;
const sugerencia = () => (enCurso || actual?.viva ? null : actual?.sugerencia ?? null);

function carpetaElegida() {
  return carpetaNueva || '';
}

function updateComposer() {
  if (!prompt) return;
  const hayTexto = prompt.value.trim() !== '';
  prompt.placeholder = sugerencia() ? `${sugerencia()}  (Tab para usarlo)` : PEDIDO;
  const viva = actual?.viva ?? null;
  // En una terminal se puede escribir mientras trabaja: Claude lo lee al terminar.
  stopBtn.hidden = !enCurso || Boolean(viva && hayTexto);
  sendBtn.hidden = !hayTexto || (enCurso && !viva);
  // Los permisos y el modelo de una terminal abierta son los que ya tiene.
  for (const id of ['perm', 'model', 'local']) box.querySelector(`#code-${id}-opt`).hidden = Boolean(viva);
  renderViva(viva);
  sendBtn.disabled = enviando;
  const carpeta = actual?.carpeta ?? carpetaElegida();
  box.querySelector('#code-folder-opt').lastElementChild.previousElementSibling.textContent = carpeta ? base(carpeta) : 'Empezar desde cero';
  box.querySelector('#code-folder-opt').title = carpeta || 'Elegir carpeta de trabajo';
  const modo = PERMISOS.find(([id]) => id === permisos()) ?? PERMISOS[0];
  box.querySelector('#code-perm-opt span').textContent = modo[1];
  const p = prefs();
  const modeloVisible = p.modelo || p.modeloEfectivo || '';
  const esfuerzoVisible = p.esfuerzo || p.esfuerzoEfectivo || '';
  const modelo = box.querySelector('#code-model-opt');
  modelo.replaceChildren(
    h('span', { class: 'clip' }, modeloNombre(modeloVisible)),
    ...(esfuerzoVisible ? [h('span', { class: 'muted' }, esfuerzoNombre(esfuerzoVisible))] : []),
    h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' })),
  );
  // La oficial muestra siempre el título en el modo Code: «Nueva sesión» en la portada.
  titleBtn.hidden = route().mode !== 'code';
  titleBtn.firstElementChild.textContent = actual ? actual.titulo : 'Nueva sesión';
}

const vivaEl = h('div', { class: 'code-viva', role: 'status', hidden: true });
box.before(vivaEl);
let vivaPintada = '';

// Lo que se va a aprobar, completo: también el contenido que se escribe, no solo la ruta.
const detalleEntrada = (entrada) => Object.entries(entrada ?? {})
  .map(([clave, valor]) => `${['command', 'file_path'].includes(clave) ? '' : `${clave}: `}${typeof valor === 'string' ? valor : JSON.stringify(valor)}`)
  .join('\n');

function renderViva(viva) {
  if (vivaEl.nextElementSibling !== box) box.before(vivaEl);
  vivaEl.hidden = !viva;
  const firma = JSON.stringify([actualId, viva]);
  if (firma === vivaPintada) return; // No se rehacen los botones mientras se los está por tocar.
  vivaPintada = firma;
  if (!viva) return vivaEl.replaceChildren();
  const { permiso } = viva;
  const id = actualId;
  const responder = (permitir) => async () => {
    for (const boton of vivaEl.querySelectorAll('button')) boton.disabled = true;
    await attempt('codigo:responder', { id, herramienta: permiso.id, permitir });
  };
  vivaEl.classList.toggle('espera', viva.estado === 'waiting');
  vivaEl.replaceChildren(...(permiso ? [
    h('div', {}, h('b', {}, `Claude pide permiso para usar ${permiso.nombre}`), h('code', {}, detalleEntrada(permiso.entrada))),
    h('button', { class: 'btn-quiet', type: 'button', onclick: responder(false) }, 'Rechazar'),
    h('button', { class: 'btn-light', type: 'button', onclick: responder(true) }, 'Permitir'),
  ] : viva.estado === 'waiting' ? [
    h('div', {}, h('b', {}, 'La terminal espera una respuesta'), h('span', {}, 'Hay una pregunta o un menú con opciones: contestá en la terminal.')),
  ] : [
    h('span', { class: 'viva-punto' }),
    h('span', {}, 'En vivo en tu terminal. Lo que escribas acá llega a esa sesión.'),
    viva.url && h('button', { class: 'btn-quiet', type: 'button', onclick: () => request('sistema:abrir', { que: 'url', url: viva.url }).catch((error) => toast(error.message)) }, 'Ver en claude.ai'),
  ]).filter(Boolean));
}

/* ---------- Sesiones ---------- */

function nearBottom() {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
}
const toBottom = () => { scroller.scrollTop = scroller.scrollHeight; };

function textoPlano(sesion) {
  return sesion.mensajes
    .filter((m) => m.rol === 'assistant')
    .flatMap((m) => m.bloques.filter((b) => b.t === 'texto').map((b) => b.texto))
    .join('\n\n');
}

// Vista de la transcripción: «enfoque» deja solo los mensajes, y las otras abren el detalle.
const vista = () => prefs().vista ?? 'normal';
const VISTAS = [['normal', 'Normal'], ['enfoque', 'Enfoque'], ['pensamiento', 'Pensamiento'], ['detallada', 'Detallada']];
let vistaPintada = null;

function bloqueHerramienta(bloque) {
  const nombre = String(bloque.nombre ?? 'herramienta');
  const etiqueta = TOOL_LABELS[nombre.toLowerCase()] ?? `Usó ${nombre}`;
  const detalle = bloque.resultado?.error ? 'Falló' : bloque.parcial || !bloque.resultado ? 'En curso…' : '';
  const entrada = bloque.entrada && Object.keys(bloque.entrada).length ? JSON.stringify(bloque.entrada, null, 2) : '';
  return h(
    'details',
    { class: 'step', open: vista() === 'detallada' },
    h('summary', {}, icon('codigo'), h('span', { class: 'clip' }, etiqueta), detalle && h('span', { class: 'step-error' }, detalle)),
    h(
      'div',
      { class: 'step-body' },
      nombre && h('small', { class: 'tool-name' }, nombre),
      entrada && h('pre', {}, entrada),
      bloque.resultado?.salida && h('pre', {}, bloque.resultado.salida),
      bloque.resultado?.error && h('p', {}, bloque.resultado.error),
    ),
  );
}

function renderAssistant(mensaje, index, esUltimo) {
  const cuerpo = h('div', { class: 'message-body' });
  const ultimoTexto = mensaje.bloques.findLast((bloque) => bloque.t === 'texto');
  for (const bloque of mensaje.bloques) {
    if (vista() === 'enfoque' && bloque !== ultimoTexto) continue;
    if (bloque.t === 'texto') cuerpo.append(renderMarkdown(bloque.texto));
    else if (bloque.t === 'pensando') {
      cuerpo.append(h('details', { class: 'step', open: ['pensamiento', 'detallada'].includes(vista()) }, h('summary', {}, icon('programadas'), h('span', { class: 'clip' }, 'Razonamiento')), renderMarkdown(bloque.texto)));
    } else if (bloque.t === 'herramienta') cuerpo.append(bloqueHerramienta(bloque));
  }
  const pie = h('div', { class: 'message-foot' });
  const vivo = esUltimo && enCurso;
  if (vivo) {
    pie.append(h('p', { class: 'working' }, icon('logo'), 'Trabajando…'));
  } else {
    const finales = {
      detenido: 'Detuviste la respuesta.',
      error: null,
      listo: null,
    };
    const mensajeFin = mensaje.error ?? finales[mensaje.fin] ?? null;
    if (mensajeFin) pie.append(h('p', { class: `ending${mensaje.fin === 'error' ? ' error' : ''}` }, mensajeFin));
    const texto = mensaje.bloques.filter((b) => b.t === 'texto').map((b) => b.texto).join('\n\n').trim();
    const partes = [];
    if (texto) {
      const copiar = iconButton('copiar', 'Copiar', () => copyText(texto, copiar));
      partes.push(copiar);
    }
    const porSuscripcion = data.suscripcion?.activa && (data.ajustes.modoAcceso ?? 'auto') !== 'api';
    if (typeof mensaje.costo === 'number' && !porSuscripcion) {
      partes.push(h('span', { class: 'meta' }, `US$ ${mensaje.costo.toFixed(4)}${mensaje.turnos ? ` · ${mensaje.turnos} turnos` : ''}`));
    } else if (mensaje.turnos || porSuscripcion) {
      partes.push(h('span', { class: 'meta' }, `Incluido en tu suscripción${mensaje.turnos ? ` · ${mensaje.turnos} turnos` : ''}`));
    }
    if (esUltimo && mensaje.fin === 'error' && actual) {
      const ultimoUsuario = [...actual.mensajes].reverse().find((m) => m.rol === 'user');
      if (ultimoUsuario) partes.push(h('button', { class: 'btn-quiet', onclick: () => enviarTexto(ultimoUsuario.texto) }, 'Reintentar'));
    }
    if (partes.length) pie.append(h('div', { class: 'actions' }, partes));
  }
  return h('article', { class: 'message assistant' }, cuerpo, pie);
}

function renderMensajes() {
  if (!actual) return;
  const cerca = nearBottom();
  // Se conserva lo que se abrió o cerró a mano mientras llega la respuesta.
  const abiertos = vistaPintada === `${actualId} ${vista()}` ? [...messagesEl.querySelectorAll('details.step')].map(({ open }) => open) : [];
  vistaPintada = `${actualId} ${vista()}`;
  const nodos = [];
  if (actual.mensajes.length === 0) {
    nodos.push(h('p', { class: 'empty code-vacio' }, actual.viva
      ? 'Claude Code está abierto en tu terminal. Escribí acá o allá: es la misma conversación.'
      : 'Esta sesión se importó de Claude Code. Escribe un mensaje para continuar donde quedó.'));
  }
  actual.mensajes.forEach((mensaje, index) => {
    if (mensaje.rol === 'user') {
      const copiar = iconButton('copiar', 'Copiar', () => copyText(mensaje.texto, copiar));
      nodos.push(h('article', { class: 'message user' }, h('div', { class: 'bubble' }, mensaje.texto), h('div', { class: 'actions' }, copiar)));
    } else {
      nodos.push(renderAssistant(mensaje, index, index === actual.mensajes.length - 1));
    }
  });
  // En una terminal, el mensaje aparece antes de que empiece la respuesta.
  if (actual.viva && enCurso && actual.mensajes.at(-1)?.rol === 'user') nodos.push(h('p', { class: 'working' }, icon('logo'), 'Trabajando…'));
  messagesEl.replaceChildren(...nodos);
  messagesEl.querySelectorAll('details.step').forEach((paso, i) => { if (abiertos[i] !== undefined) paso.open = abiertos[i]; });
  if (cerca) requestAnimationFrame(toBottom);
  titleBtn.firstElementChild.textContent = actual.titulo;
}

function showSesion(sesion, { scroll = false } = {}) {
  const sesionPrevia = actualId;
  actual = sesion;
  actualId = sesion.id;
  enCurso = Boolean(sesion.enCurso);
  if (box.parentElement !== dockEl) dockEl.append(box);
  homeEl.hidden = true;
  scrollEl.hidden = false;
  renderMensajes();
  updateComposer();
  renderSesiones();
  if (scroll && (sesionPrevia !== sesion.id || data.ajustes.bajarAlEnviar !== false)) requestAnimationFrame(toBottom);
  if (panelAbierto) dibujarPanel();
}

function showHome() {
  actual = null;
  actualId = null;
  enCurso = false;
  if (box.parentElement !== homeSlot) homeSlot.append(box);
  scrollEl.hidden = true;
  homeEl.hidden = false;
  messagesEl.replaceChildren();
  updateComposer();
  renderSesiones();
  if (panelAbierto) cerrarPanel();
}

async function abrirSesion(id) {
  if (route().mode !== 'code') {
    pendingOpen = id;
    openMode('code');
    return;
  }
  const sesion = await attempt('codigo:abrir', id);
  if (!sesion) return showHome();
  showSesion(sesion);
}

let pendingOpen = null;
// «Nueva sesión» pedida desde otro modo: al entrar a Code se muestra la portada
// en vez de reabrir la última sesión.
let pendingNew = false;

/* ---------- Lista lateral ---------- */

function menuSesion(sesion) {
  return [
    {
      label: 'Cambiar nombre…',
      icon: 'nuevo',
      action: async () => {
        const values = await formDialog('Cambiar nombre', [{ name: 'titulo', label: 'Nombre', value: sesion.titulo, required: true }], 'Guardar');
        if (values) await attempt('codigo:cambiar', { id: sesion.id, titulo: values.titulo });
      },
    },
    { label: sesion.fijado ? 'Dejar de fijar' : 'Fijar', icon: 'fijar', action: () => attempt('codigo:cambiar', { id: sesion.id, fijado: !sesion.fijado }) },
    { label: sesion.archivada ? 'Desarchivar' : 'Archivar', icon: 'archivo', action: () => attempt('codigo:cambiar', { id: sesion.id, archivada: !sesion.archivada }) },
    { label: 'Abrir en una ventana nueva', icon: 'nuevo', action: () => request('ventana:nueva', { modo: 'code', id: sesion.id }) },
    'hr',
    ...(sesion.id === actualId ? [{ heading: 'Vista de la transcripción' }, ...VISTAS.map(([id, label]) => ({
      label, checked: vista() === id, action: async () => { await attempt('codigo:preferencias', { vista: id }); await refresh(); renderMensajes(); },
    })), 'hr'] : []),
    {
      label: 'Eliminar…',
      icon: 'papelera',
      danger: true,
      action: async () => {
        const aceptado = await confirmDialog('Eliminar sesión', `Se va a quitar «${sesion.titulo}» de la app. Los archivos de la carpeta no se tocan.`, 'Eliminar');
        if (!aceptado) return;
        const hecho = await attempt('codigo:eliminar', sesion.id);
        if (hecho !== undefined && actualId === sesion.id) showHome();
      },
    },
  ];
}

let verArchivadas = false;

function renderSesiones() {
  const todas = data.codigo?.sesiones ?? [];
  const archivadas = todas.filter((sesion) => sesion.archivada);
  if (archivadas.length === 0) verArchivadas = false;
  const sesiones = verArchivadas ? archivadas : todas.filter((sesion) => !sesion.archivada);
  codeList.replaceChildren(
    ...(sesiones.length === 0
      ? [h('li', { class: 'list-empty' }, 'Todavía no hay sesiones')]
      : sesiones.map((sesion) => {
          const actualEsta = route().mode === 'code' && sesion.id === actualId;
          const mas = iconButton('puntos', `Opciones de ${sesion.titulo}`, () => openMenu(mas, menuSesion(sesion)), 'row-more');
          const remota = sesion.cliId ? (data.remoto?.sesiones ?? []).find((r) => r.sessionId === sesion.cliId) : null;
          return h(
            'li',
            { class: 'chat-row', oncontextmenu: (event) => { event.preventDefault(); openMenu({ x: event.clientX, y: event.clientY }, menuSesion(sesion)); } },
            h(
              'button',
              { class: 'side-item', 'aria-current': actualEsta ? 'page' : null, title: `${sesion.titulo}\n${sesion.carpeta}`, onclick: () => abrirSesion(sesion.id) },
              h('span', { class: 'clip' }, sesion.titulo),
              sesion.enCurso ? h('span', { class: 'spinner', 'aria-label': 'Respondiendo' }) : sesion.fijado ? icon('fijar', 'tiny') : null,
              sesion.viva ? h('span', { class: 'remote-mark', title: 'En vivo en una terminal' }, icon('remoto', 'tiny')) : remota && h('span', { class: 'remote-mark', title: `Control remoto activo${remota.estado === 'busy' ? ' · trabajando' : ''}` }, icon('remoto', 'tiny')),
            ),
            mas,
          );
        })),
    ...(archivadas.length ? [h('li', { class: 'chat-row' }, h('button', { class: 'side-item suave', onclick: () => { verArchivadas = !verArchivadas; renderSesiones(); } },
      icon(verArchivadas ? 'flecha-izq' : 'archivo', 'tiny'), h('span', { class: 'clip' }, verArchivadas ? 'Volver a recientes' : `Archivadas (${archivadas.length})`)))] : []),
  );
  codeList.hidden = !abiertosUi.recientes;
  $('#btn-code-recent').setAttribute('aria-expanded', String(abiertosUi.recientes));

  const carpetas = data.codigo?.carpetas ?? [];
  foldersList.replaceChildren(
    ...(carpetas.length === 0
      ? [h('li', { class: 'list-empty' }, 'Elige una carpeta para empezar')]
      : carpetas.map((carpeta) =>
          h(
            'li',
            { class: 'chat-row' },
            h(
              'button',
              { class: 'side-item', title: carpeta, onclick: () => nuevaSesionEn(carpeta) },
              icon('carpeta', 'tiny'),
              h('span', { class: 'clip' }, base(carpeta)),
            ),
          ),
        )),
  );
  foldersList.hidden = !abiertosUi.carpetas;
  $('#btn-code-folders').setAttribute('aria-expanded', String(abiertosUi.carpetas));
  const hayRemoto = (data.remoto?.sesiones ?? []).length > 0
    || (data.remoto?.servidores ?? []).some((servidor) => ['iniciando', 'conectado', 'deteniendo'].includes(servidor.estado));
  const punto = $('#remote-dot');
  if (punto) punto.hidden = !hayRemoto;
}

function nuevaSesionEn(carpeta) {
  if (typeof carpeta === 'string') carpetaNueva = carpeta;
  showHome();
  prompt.focus();
}

/* ---------- Enviar ---------- */

async function enviarTexto(texto) {
  texto = String(texto ?? '').trim();
  if (!texto || enviando) return;
  const payload = actual ? { id: actual.id, texto } : { texto, carpeta: carpetaElegida() };
  if (!actual && !payload.carpeta) {
    toast('Elige una carpeta de trabajo para la sesión.');
    return pickFolder();
  }
  enviando = true;
  updateComposer();
  const resultado = await attempt('codigo:enviar', payload);
  enviando = false;
  if (resultado?.sesion) {
    prompt.value = '';
    showSesion(resultado.sesion, { scroll: true });
    if (resultado.enCola) toast('Quedó en cola: Claude lo lee cuando termine lo que está haciendo.');
    await refresh();
  }
  updateComposer();
  prompt.focus();
}

async function pickFolder() {
  const carpeta = await attempt('codigo:carpeta');
  if (carpeta) {
    carpetaNueva = carpeta;
    showHome();
    updateComposer();
    prompt.focus();
  }
}

function menuCarpetas() {
  const actualCarpeta = actual?.carpeta ?? '';
  const recientes = (data.codigo?.carpetas ?? []).map((carpeta) => ({
    label: base(carpeta),
    detail: carpeta,
    checked: !actual && carpetaElegida() === carpeta,
    action: async () => {
      carpetaNueva = carpeta;
      if (actual) showHome();
      updateComposer();
    },
  }));
  return [
    { heading: actual ? `Sesión en ${base(actualCarpeta)}` : 'Carpeta de trabajo' },
    ...(actual ? [{ label: `Nueva sesión en ${base(actualCarpeta)}`, icon: 'mas', action: () => nuevaSesionEn(actualCarpeta) }] : []),
    ...recientes,
    'hr',
    { label: 'Elegir otra carpeta…', icon: 'carpeta', action: pickFolder },
  ];
}

function menuPermisos() {
  return PERMISOS.filter(([id]) => id !== 'bypassPermissions' || prefs().permitirOmision).map(([id, label, detail]) => ({
    label, detail, checked: permisos() === id,
    action: () => attempt('codigo:preferencias', { permisos: id }),
  }));
}

function menuModelo() {
  const p = prefs();
  return [
    { heading: 'Modelo' },
    { label: 'Predeterminado de Claude Code', checked: !p.modelo, action: () => attempt('codigo:preferencias', { modelo: '' }) },
    ...data.modelos.map(({ id, nombre, detalle }) => ({
      label: nombre, detail: detalle, checked: p.modelo === id,
      action: () => attempt('codigo:preferencias', { modelo: id }),
    })),
    'hr',
    { heading: 'Esfuerzo' },
    { label: 'Predeterminado', checked: !p.esfuerzo, action: () => attempt('codigo:preferencias', { esfuerzo: '' }) },
    ...data.esfuerzos.map(({ id, nombre }) => ({
      label: nombre, checked: p.esfuerzo === id,
      action: () => attempt('codigo:preferencias', { esfuerzo: id }),
    })),
  ];
}

/* ---------- Panel lateral ---------- */

function dibujarPanel(forzar = false) {
  if (!actual) {
    if (forzar) toast('Abre o crea una sesión para usar el panel.');
    cerrarPanel();
    return;
  }
  panelAbierto = true;
  panelEl.hidden = false;
  document.body.classList.add('con-panel-code');
  const tabs = [
    ['archivos', 'archivo', 'Archivos'],
    ['cambios', 'cambios', 'Cambios'],
    ['terminal', 'terminal', 'Terminal'],
    ['navegador', 'web', 'Navegador'],
  ];
  const cuerpo = h('div', { class: 'code-panel-body' });
  panelEl.replaceChildren(
    h(
      'header',
      { class: 'artifact-head code-panel-head' },
      h(
        'div',
        { class: 'tabs' },
        ...tabs.map(([id, icono, label]) =>
          h('button', { class: 'tab', 'aria-pressed': String(panelTipo === id), title: label, onclick: () => { panelTipo = id; dibujarPanel(true); } }, icon(icono), h('span', {}, label)),
        ),
      ),
      iconButton('cerrar', 'Cerrar panel', cerrarPanel),
    ),
    cuerpo,
  );
  if (!panelTipo) panelTipo = 'archivos';
  if (panelTipo === 'archivos') pintarArchivos(cuerpo);
  if (panelTipo === 'cambios') pintarCambios(cuerpo);
  if (panelTipo === 'terminal') pintarTerminal(cuerpo);
  if (panelTipo === 'navegador') pintarNavegador(cuerpo);
}

function cerrarPanel() {
  panelAbierto = false;
  panelTipo = null;
  panelEl.hidden = true;
  panelEl.replaceChildren();
  document.body.classList.remove('con-panel-code');
}

function alternarPanel(tipo) {
  if (!actual) {
    toast('Abre o crea una sesión para usar el panel.');
    return;
  }
  if (panelAbierto && panelTipo === tipo) return cerrarPanel();
  panelTipo = tipo;
  dibujarPanel(true);
}

function arbol(nodos, nivel = 0) {
  return h(
    'ul',
    { class: 'file-tree' },
    nodos.map((nodo) =>
      nodo.tipo === 'carpeta'
        ? h('li', {}, h('details', { open: nivel < 1 }, h('summary', {}, icon('carpeta'), h('span', { class: 'clip' }, nodo.nombre)), arbol(nodo.hijos ?? [], nivel + 1)))
        : h('li', {}, h('button', { class: 'file-row', onclick: () => mostrarArchivo(nodo.ruta) }, icon('archivo'), h('span', { class: 'clip' }, nodo.nombre))),
    ),
  );
}

let archivoPedido = null;

async function pintarArbol(cuerpo) {
  archivoPedido = null;
  cuerpo.replaceChildren(h('p', { class: 'empty' }, 'Cargando archivos…'));
  const resultado = await attempt('codigo:archivos', actual.carpeta);
  if (panelTipo !== 'archivos' || !panelAbierto || archivoPedido) return;
  if (!resultado) return cuerpo.replaceChildren(h('p', { class: 'empty' }, 'No se pudieron leer los archivos.'));
  cuerpo.replaceChildren(
    h('div', { class: 'panel-toolbar' }, h('span', { class: 'clip', title: resultado.raiz }, resultado.raiz), iconButton('refrescar', 'Actualizar', () => pintarArbol(cuerpo))),
    resultado.arbol.length === 0 ? h('p', { class: 'empty' }, 'La carpeta está vacía.') : arbol(resultado.arbol),
  );
}

function pintarArchivos(cuerpo) {
  pintarArbol(cuerpo);
}

async function mostrarArchivo(ruta) {
  const cuerpo = panelEl.querySelector('.code-panel-body');
  if (!cuerpo || !actual) return;
  archivoPedido = ruta;
  const resultado = await attempt('codigo:leer', { carpeta: actual.carpeta, ruta });
  if (!resultado || archivoPedido !== ruta) return;
  cuerpo.replaceChildren(
    h('div', { class: 'panel-toolbar' }, h('button', { class: 'btn-quiet', onclick: () => pintarArbol(cuerpo) }, '← Archivos'), h('span', { class: 'clip', title: ruta }, ruta), iconButton('copiar', 'Copiar', (event) => copyText(resultado.contenido, event.currentTarget))),
    h('pre', { class: 'artifact-source' }, resultado.contenido),
  );
}

async function pintarCambios(cuerpo) {
  cuerpo.replaceChildren(h('p', { class: 'empty' }, 'Consultando Git…'));
  const resultado = await attempt('codigo:cambios', actual.carpeta);
  if (panelTipo !== 'cambios' || !panelAbierto) return;
  const barra = h('div', { class: 'panel-toolbar' }, h('span', { class: 'clip' }, 'Cambios sin confirmar'), iconButton('refrescar', 'Actualizar', () => pintarCambios(cuerpo)));
  if (!resultado?.disponible) {
    cuerpo.replaceChildren(barra, h('p', { class: 'empty' }, resultado?.error || 'Esta carpeta no es un repositorio de Git.'));
    return;
  }
  cuerpo.replaceChildren(
    barra,
    h('pre', { class: 'terminal-out' }, resultado.estado || '(sin cambios)'),
    resultado.diff && h('pre', { class: 'terminal-out diff' }, resultado.diff),
  );
}

function pintarTerminal(cuerpo) {
  const id = actual.id;
  if (!terminales.has(id)) terminales.set(id, []);
  const historial = terminales.get(id);
  const salida = h('div', { class: 'terminal-log' });
  const pintar = () => {
    salida.replaceChildren(
      ...historial.flatMap(({ comando, texto, codigo }) => [
        h('div', { class: 'terminal-cmd' }, `$ ${comando}`),
        texto && h('pre', {}, texto),
        h('div', { class: 'terminal-code' }, codigo === 0 ? 'listo' : `código ${codigo}`),
      ]),
    );
    salida.scrollTop = salida.scrollHeight;
  };
  pintar();
  const campo = h('input', { class: 'field', type: 'text', placeholder: 'Escribe un comando y pulsa Enter', spellcheck: false, 'aria-label': 'Comando' });
  let ocupado = false;
  campo.addEventListener('keydown', async (event) => {
    if (event.key !== 'Enter' || ocupado) return;
    const comando = campo.value.trim();
    if (!comando) return;
    campo.value = '';
    ocupado = true;
    historial.push({ comando, texto: 'ejecutando…', codigo: null });
    pintar();
    const resultado = await attempt('codigo:terminal', { carpeta: actual.carpeta, comando });
    historial[historial.length - 1] = {
      comando,
      texto: resultado?.salida ?? resultado?.error ?? '',
      codigo: resultado?.codigo ?? 1,
    };
    ocupado = false;
    if (panelTipo === 'terminal') pintar();
    campo.focus();
  });
  cuerpo.replaceChildren(
    h('div', { class: 'panel-toolbar' }, h('span', {}, 'Terminal de la carpeta'), iconButton('refrescar', 'Limpiar', () => { historial.length = 0; pintar(); })),
    salida,
    h('div', { class: 'terminal-input' }, h('span', {}, '$'), campo),
  );
  campo.focus();
}

// Navegador integrado: una vista aislada, sin acceso a Rusty. main.js decide qué cookies conserva.
let paginaNavegador = '';

const completarUrl = (texto) => {
  const url = String(texto ?? '').trim();
  return !url || /^[a-z]+:\/\//i.test(url) ? url : `${/^(localhost|[\d.]+)(:|\/|$)/i.test(url) ? 'http' : 'https'}://${url}`;
};
const esWeb = (url) => /^https?:\/\//i.test(url);

function pintarNavegador(cuerpo) {
  const campo = h('input', { class: 'field', type: 'text', value: paginaNavegador, placeholder: 'http://localhost:3000', spellcheck: false, 'aria-label': 'Dirección' });
  const zona = h('div', { class: 'code-browser' }, h('p', { class: 'empty' }, 'Escribí una dirección para verla acá.'));
  let marco = null;
  const abrir = () => {
    const url = completarUrl(campo.value);
    if (!url) return;
    if (!esWeb(url)) { toast('Solo se pueden abrir direcciones http o https.'); return; }
    paginaNavegador = url;
    if (marco) { marco.loadURL(url).catch(() => {}); return; }
    marco = h('webview', { src: url, partition: `navegador-${actual.id}` });
    const seguir = ({ url: nueva }) => { if (esWeb(nueva)) { paginaNavegador = nueva; campo.value = nueva; } };
    marco.addEventListener('did-navigate', seguir);
    marco.addEventListener('did-navigate-in-page', (evento) => { if (evento.isMainFrame) seguir(evento); });
    marco.addEventListener('did-start-loading', () => fallo.replaceChildren());
    marco.addEventListener('did-fail-load', ({ isMainFrame, errorCode, errorDescription }) => {
      if (isMainFrame && errorCode !== -3) fallo.replaceChildren(`No se pudo abrir la página (${errorDescription}).`);
    });
    zona.replaceChildren(marco);
  };
  const fallo = h('div', { class: 'browser-note', role: 'status' });
  campo.addEventListener('keydown', (event) => { if (event.key === 'Enter') abrir(); });
  const abrirFuera = () => {
    const url = completarUrl(campo.value);
    if (esWeb(url)) attempt('sistema:abrir', { que: 'url', url });
    else toast('Solo se pueden abrir direcciones http o https.');
  };
  cuerpo.replaceChildren(
    h('div', { class: 'panel-toolbar browser-bar' },
      iconButton('flecha-izq', 'Atrás', () => { if (marco?.canGoBack()) marco.goBack(); }), campo,
      iconButton('refrescar', 'Ir', () => { if (marco && completarUrl(campo.value) === paginaNavegador) marco.reload(); else abrir(); }),
      iconButton('web', 'Abrir en el navegador', abrirFuera)),
    fallo, zona,
  );
  if (campo.value) abrir();
  else campo.focus();
}

function verEnNavegador(url) {
  paginaNavegador = url;
  panelTipo = 'navegador';
  dibujarPanel(true);
}

// Los enlaces de las respuestas se abren en el panel. Con Ctrl van al navegador del sistema.
messagesEl.addEventListener('click', (event) => {
  const enlace = event.target.closest('a[href]');
  if (!enlace || !esWeb(enlace.href) || event.ctrlKey || prefs().enlacesDentro === false) return;
  event.preventDefault();
  verEnNavegador(enlace.href);
});

// Al terminar, muestra el último archivo que escribió Claude dentro de la carpeta.
async function mostrarEscrito(sesion) {
  if (prefs().abrirArchivos === false) return;
  const escrito = sesion.mensajes.at(-1)?.bloques?.findLast((b) => b.t === 'herramienta' && /^write$/i.test(b.nombre ?? '') && b.resultado && !b.resultado.error)?.entrada?.file_path;
  if (!escrito) return;
  const plana = (ruta) => ruta.replaceAll('\\', '/').replace(/\/$/, '');
  const raiz = `${plana(sesion.carpeta)}/`;
  const completa = plana(escrito);
  const relativa = completa.toLowerCase().startsWith(raiz.toLowerCase()) ? completa.slice(raiz.length) : /^([a-z]:|\/)/i.test(completa) ? null : completa;
  if (!relativa) return;
  if (!panelAbierto || panelTipo !== 'archivos') {
    panelTipo = 'archivos';
    dibujarPanel(true);
  }
  await mostrarArchivo(relativa);
}

/* ---------- Eventos ---------- */

prompt.addEventListener('input', updateComposer);
prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Tab' && !event.shiftKey && !prompt.value && sugerencia()) {
    event.preventDefault();
    prompt.value = sugerencia();
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  enviarTexto(prompt.value);
});
sendBtn.addEventListener('click', () => enviarTexto(prompt.value));
stopBtn.addEventListener('click', () => actual && attempt('codigo:detener', actual.id));

box.querySelector('#code-folder-btn').addEventListener('click', pickFolder);
box.querySelector('#code-folder-opt').addEventListener('click', (event) => openMenu(event.currentTarget, menuCarpetas()));
box.querySelector('#code-local-opt').addEventListener('click', (event) => openMenu(event.currentTarget, [
  { heading: 'Dónde se ejecuta' },
  { label: 'Local', detail: 'En este equipo', checked: true, action: () => {} },
  ...(data.variante === 'distribuible' ? [] : [{ label: 'Nube', detail: 'Se abre en claude.ai/code, en tu navegador', action: () => attempt('sistema:abrir', { que: 'url', url: 'https://claude.ai/code' }) }]),
]));
box.querySelector('#code-perm-opt').addEventListener('click', (event) => openMenu(event.currentTarget, menuPermisos()));
box.querySelector('#code-model-opt').addEventListener('click', (event) => openMenu(event.currentTarget, menuModelo()));

$('#btn-code-new').addEventListener('click', () => nuevaSesionEn());
$('#btn-remote').addEventListener('click', () => openRemote({ carpeta: actual?.carpeta ?? carpetaElegida() }));
$('#btn-usage').addEventListener('click', () => toggleUsagePopover($('#btn-usage')));
$('#btn-code-recent').addEventListener('click', () => { abiertosUi.recientes = !abiertosUi.recientes; renderSesiones(); });
$('#btn-code-folders').addEventListener('click', () => { abiertosUi.carpetas = !abiertosUi.carpetas; renderSesiones(); });

titleBtn.addEventListener('click', () => {
  const guardada = (data.codigo?.sesiones ?? []).find((sesion) => sesion.id === actualId);
  if (guardada) openMenu(titleBtn, menuSesion(guardada));
});

window.addEventListener('code-new', () => {
  if (route().mode !== 'code') {
    pendingNew = true;
    pendingOpen = null;
    openMode('code');
    return;
  }
  nuevaSesionEn();
});
// Se escribió `claude` en una terminal: se abre acá, salvo que haya algo a medio escribir.
window.addEventListener('code-viva', async ({ detail: id }) => {
  await refresh();
  document.querySelector('.remote-dialog[open]')?.close();
  const ocupado = prompt.value.trim() || $('#prompt-chat').value.trim() || document.querySelector('dialog[open]');
  if (ocupado) toast('Se abrió Claude Code en una terminal. Está en vivo en Código, en Recientes.');
  else abrirSesion(id);
});
window.addEventListener('code-open', (event) => { if (event.detail) abrirSesion(event.detail); });

window.addEventListener('code-orden', async ({ detail }) => {
  const { orden, valor } = detail;
  if (orden === 'cerrar-code') {
    if (actual) showHome();
    else openMode('chat');
  }
  if (orden === 'panel') alternarPanel(panelTipo ?? 'archivos');
  if (orden === 'panel-archivos') alternarPanel('archivos');
  if (orden === 'panel-cambios') alternarPanel('cambios');
  if (orden === 'panel-terminal') alternarPanel('terminal');
  if (orden === 'panel-navegador') alternarPanel('navegador');
  if (orden === 'abrir-carpeta') pickFolder();
  if (orden === 'abrir-archivo') alternarPanel('archivos');
  if (orden === 'control-remoto') openRemote({ carpeta: actual?.carpeta ?? carpetaElegida() });
  if (orden === 'ventana-nueva') {
    if (actualId) request('ventana:nueva', { modo: 'code', id: actualId });
    else toast('Abre una sesión para llevarla a otra ventana.');
  }
  if (orden === 'sesion-anterior' || orden === 'sesion-siguiente') {
    const lista = (data.codigo?.sesiones ?? []).filter((sesion) => !sesion.archivada);
    if (lista.length === 0) return;
    const indice = lista.findIndex((sesion) => sesion.id === actualId);
    const paso = orden === 'sesion-anterior' ? -1 : 1;
    const siguiente = lista[(indice + paso + lista.length) % lista.length];
    if (siguiente) abrirSesion(siguiente.id);
  }
});

window.rusty.alAvanceCodigo((id, sesion, live) => {
  if (route().mode !== 'code') return;
  if (actualId === id) {
    const cerca = nearBottom();
    const termino = enCurso && !live && !sesion.viva;
    actual = sesion;
    enCurso = live;
    renderMensajes();
    if (termino) mostrarEscrito(sesion);
    updateComposer();
    if (cerca) requestAnimationFrame(toBottom);
  }
  renderSesiones();
});

window.rusty.alAvanceRemoto((estado) => {
  data.remoto = estado;
  renderSesiones();
  if (actual) updateComposer();
});

onRoute(({ mode }) => {
  if (mode === 'code') {
    if (pendingNew) {
      pendingNew = false;
      pendingOpen = null;
      showHome();
      updateComposer();
      return;
    }
    const id = pendingOpen ?? actualId;
    pendingOpen = null;
    if (id && (data.codigo?.sesiones ?? []).some((sesion) => sesion.id === id)) abrirSesion(id);
    else showHome();
    updateComposer();
  } else {
    titleBtn.hidden = true;
  }
});

onData(() => {
  renderSesiones();
  actualizarAnilloUso();
  if (actualId) {
    const resumen = (data.codigo?.sesiones ?? []).find((sesion) => sesion.id === actualId);
    if (!resumen && actual) showHome();
    else if (resumen && actual) {
      actual.titulo = resumen.titulo;
      actual.fijado = resumen.fijado;
    }
  }
  if (!carpetaNueva || !(data.codigo?.carpetas ?? []).includes(carpetaNueva)) {
    if (carpetaNueva && !(data.codigo?.carpetas ?? []).includes(carpetaNueva)) carpetaNueva = '';
  }
  updateComposer();
});

// El anillo del pie (modo Código) refleja el límite de 5 horas o, si el plan no lo informa, el
// semanal. Vacío y con «sin datos actuales» cuando la última medición ya venció.
function actualizarAnilloUso() {
  const anillo = document.querySelector('#btn-usage .usage-value');
  if (!anillo) return;
  const { five_hour: horas, seven_day: semana } = (data.suscripcion?.activa && data.uso?.ventanas) || {};
  const pct = porcentajeVentana(horas ?? semana ?? null);
  anillo.style.strokeDasharray = `${pct ?? 0} 100`;
  $('#btn-usage').title = pct === null ? 'Uso: sin datos actuales' : `Uso: ${pct}% del límite ${horas ? 'de 5 horas' : 'semanal'}`;
}

// Estado inicial (el modo Código puede estar oculto).
carpetaNueva = '';
renderSesiones();
actualizarAnilloUso();
updateComposer();
// Al abrir se pide el uso actual (no gasta cuota), y cada minuto se revisa si algo venció.
if (data.suscripcion?.activa) actualizarUso().then(actualizarAnilloUso);
setInterval(actualizarAnilloUso, 60_000);
