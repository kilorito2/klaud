// Modo Código: sesiones de Claude Code, carpetas de trabajo, composer y panel lateral.
import { actividad } from './actividad.js';
import { miniClaude } from './mini.js';
import { escucharPermiso } from './voz-permiso.js';
import { darGaleria, readFiles, recibirArchivos, miniaturas, verAdjunto, verPendientes } from './adjuntos.js';
import { atajoDe, textoAtajo } from './atajos.js';
import { conectarComandos } from './comandos.js';
import { alternarContexto, medirSiHaceFalta, pintarPastilla } from './contexto.js';
import { locale, t } from './idioma.js';
import { conEnlaces, renderMarkdown } from './markdown.js';
import { abrirDividida } from './dividida.js';
import { abrirMenuModelo, nombreModelo } from './modelo.js';
import { enPanel } from './panel.js';
import { speakReply } from './composer.js';
import { tarjetaPr } from './pr.js';
import { carpetaEn, conexionDe, conexiones, dialogoConexion, dialogoConexiones, elegirCarpetaRemota, esRemota, rutaDe, verCarpeta } from './maquinas.js';
import { cerrarTerminal, limpiarTerminal, mostrarTerminal, olvidarTerminal, reiniciarTerminal } from './terminal-aparte.js';
import { alSalir, attempt, data, esEnvio, openMode, onData, onRoute, refresh, request, route } from './store.js';
import { $, confirmDialog, copyText, formDialog, h, icon, iconButton, openMenu, timeAgo, toast } from './ui.js';
import { actualizarUso, porcentajeVentana, toggleUsagePopover } from './usage.js';
import { agrupar, carpetaDe, claveCarpeta, CUMPLE, estadoDe, filtrar, hayFiltro, VACIO } from './filtro-sesiones.js';
import { tandas } from './tandas.js';
import { alSumarse, entrar, reordenar } from './movimiento.js';
import { revelador } from './revelar.js';
import { pintarVelocidad, velocimetro } from './velocimetro.js';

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
  ['acceptEdits', 'Aceptar ediciones', 'Aplica cambios de archivos y pregunta antes de ejecutar comandos'],
  ['plan', 'Solo planificar', 'No modifica archivos: propone un plan'],
  ['manual', 'Preguntar', 'Pregunta antes de cambiar archivos o ejecutar comandos'],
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
const ultimas = new Map(); // id de la sesión → última versión de la que se avisó
const openRemote = async (opciones) => (await import('./remote.js')).openRemote(opciones);
let actualId = null;
let enCurso = false;
let enviando = false;
let carpetaNueva = '';
let ultracodeNueva = false; // para la próxima sesión
let ramaBase = ''; // rama de partida del próximo worktree; vacía: la actual
let panelTipo = null;
let panelAbierto = false;
let panelAmpliado = false;
const abiertosUi = { recientes: true, carpetas: true };

const base = (ruta) => String(ruta ?? '').split(/[\\/]/).filter(Boolean).at(-1) || ruta || '';
const permisos = (sesion = actual) => sesion?.permisos ?? data.codigo?.preferencias?.permisos ?? 'auto';
const prefs = () => data.codigo?.preferencias ?? { modelo: '', esfuerzo: '', permisos: 'auto' };
// En el modo Code también se abren páginas (biblioteca, plugins…): ahí no hay una sesión a la vista.
const enCode = () => route().mode === 'code' && route().view === 'home';
const esfuerzoNombre = (id) => (id ? data.esfuerzos.find((e) => e.id === id)?.nombre ?? id : '');

/* ---------- Composer ---------- */

// El Claude chiquito es parte de la marca oficial: la edición para distribuir no lo lleva.
const mini = data.variante === 'distribuible' ? null : miniClaude({ ropa: data.ajustes, titulo: t('Tocalo'), aLaVista: () => mini.elemento.checkVisibility() });
function acomodarMini() {
  if (!mini) return;
  mini.elemento.toggleAttribute('hidden', data.ajustes.miniVisible === false);
  mini.elemento.dataset.tamano = data.ajustes.miniTamano ?? 'normal';
  mini.elemento.dataset.lado = data.ajustes.miniLado ?? 'derecha';
  mini.vestir(data.ajustes);
  mini.andarSolo(data.ajustes.miniSolo !== false);
}
acomodarMini();
onData(acomodarMini);
const box = h(
  'div',
  { class: 'code-box', id: 'code-box' },
  h(
    'div',
    { class: 'composer-wrap' },
    mini?.elemento,
    h(
      'div',
      { class: 'composer' },
      h('div', { class: 'chips', id: 'code-chips' }),
      h('textarea', {
        id: 'prompt-code', rows: 1, placeholder: 'Describe una tarea o haz una pregunta',
        'aria-label': 'Describe una tarea o haz una pregunta',
      }),
      h(
        'div',
        { class: 'composer-tools' },
        h('button', { class: 'tool', id: 'code-mas', type: 'button', title: 'Agregar archivos y más', 'aria-label': 'Agregar archivos y más', 'aria-haspopup': 'menu' }, icon('mas')),
        h('button', { class: 'tool', id: 'code-dictate', type: 'button', title: 'Dictar', 'aria-label': 'Dictar', onclick: () => { prompt.focus(); attempt('sistema:dictar'); } }, icon('microfono')),
        h('button', { class: 'tool', id: 'code-voz', type: 'button', title: 'Leer las respuestas en voz alta', 'aria-label': 'Leer las respuestas en voz alta', 'aria-pressed': 'false' }, icon('voz')),
        h('button', { class: 'tool send', id: 'code-send', type: 'button', title: 'Enviar', 'aria-label': 'Enviar', hidden: true }, icon('enviar')),
        h('button', { class: 'tool send', id: 'code-stop', type: 'button', title: 'Detener', 'aria-label': 'Detener', hidden: true }, icon('parar')),
      ),
    ),
  ),
  h(
    'div',
    { class: 'options' },
    h('button', { class: 'option with-icon', id: 'code-remoto-opt', type: 'button', hidden: true, title: 'Remote Control' }, icon('remoto'), h('span', { class: 'clip' }, 'Remote Control')),
    h('button', { class: 'option with-icon', id: 'code-folder-opt', type: 'button', title: 'Carpeta de trabajo' }, icon('carpeta'), h('span', { class: 'clip' }, 'Empezar desde cero'), h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' }))),
    h('button', { class: 'option with-icon', id: 'code-local-opt', type: 'button', title: 'Dónde se ejecuta' }, icon('local'), h('span', { class: 'clip' }, 'Local'), h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' }))),
    h('button', { class: 'option with-icon', id: 'code-perm-opt', type: 'button', title: 'Permisos de Claude Code' }, icon('ajustes'), h('span', { class: 'clip' }, 'Automático'), h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' }))),
    h('button', { class: 'option with-icon', id: 'code-viva-opt', type: 'button', hidden: true }, icon('pantalla'), h('span', { class: 'clip' })),
    h('button', { class: 'option push', id: 'code-model-opt', type: 'button', title: 'Modelo y esfuerzo' }, h('span', { class: 'clip' }, 'Predeterminado'), h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' }))),
    velocimetro(),
    h('button', { class: 'uso-pildora', id: 'code-uso', type: 'button', 'aria-haspopup': 'dialog' }, h('span', { class: 'uso-riel' }, h('span', { class: 'uso-relleno' }))),
  ),
);
const fileInput = h('input', { type: 'file', multiple: true, hidden: true, id: 'code-file-input' });
box.append(fileInput);
homeSlot.append(box);

const prompt = $('#prompt-code');
const sendBtn = $('#code-send');
const stopBtn = $('#code-stop');

const PEDIDO = prompt.placeholder;
const PEDIDO_SESION = 'Escribe / para comandos';

let adjuntos = []; // archivos del próximo mensaje
let subiendo = 0;

function pintarPendientes() {
  $('#code-chips').replaceChildren(...verPendientes(adjuntos, subiendo > 0, (file) => {
    adjuntos = adjuntos.filter((otro) => otro !== file);
    pintarPendientes();
  }));
  updateComposer();
}

async function agregarArchivos(files) {
  if (files.length === 0) return;
  subiendo += 1;
  pintarPendientes();
  const nuevos = await readFiles(files);
  subiendo -= 1;
  adjuntos.push(...nuevos);
  pintarPendientes();
  prompt.focus();
}
const sugerencia = () => (enCurso || actual?.viva ? null : actual?.sugerencia ?? null);

function carpetaElegida() {
  return carpetaNueva || '';
}

function estadoModelo() {
  const p = prefs();
  const viva = Boolean(actual?.viva);
  return {
    id: actual?.id ?? null, enTerminal: viva, propio: p.modelo,
    modelo: viva ? actual.ficha?.modelo ?? '' : p.modelo || p.modeloEfectivo || '',
    esfuerzo: viva ? actual.ficha?.esfuerzo ?? '' : p.esfuerzo || p.esfuerzoEfectivo || '',
    ultracode: actual ? actual.ultracode === true : ultracodeNueva, flujos: viva || p.flujos !== false,
  };
}

function updateComposer() {
  if (!prompt) return;
  const hayMensaje = prompt.value.trim() !== '' || adjuntos.length > 0;
  prompt.placeholder = sugerencia() ? `${sugerencia()}  (Tab para usarlo)` : actual ? PEDIDO_SESION : PEDIDO;
  const viva = actual?.viva ?? null;
  // En una terminal se puede escribir mientras trabaja: Claude lo lee al terminar.
  stopBtn.hidden = !enCurso || Boolean(viva && hayMensaje);
  // En una sesión la flecha está siempre, apagada hasta que haya algo para mandar.
  sendBtn.hidden = !stopBtn.hidden || (!hayMensaje && !actual);
  sendBtn.classList.toggle('apagado', !hayMensaje);
  // La carpeta y los permisos de una terminal abierta son los que ya tiene.
  for (const id of ['perm', 'folder', 'local']) box.querySelector(`#code-${id}-opt`).hidden = Boolean(viva);
  const remota = box.querySelector('#code-remoto-opt');
  // La edición para distribuir no tiene Remote Control: el botón directamente no está.
  if (data.variante === 'distribuible') remota?.remove();
  else remota.hidden = !actual || Boolean(viva) || esRemota(actual.carpeta);
  if (remota && !remota.hidden) remota.classList.toggle('activo', estadoRemoto().activo);
  pintarCorte();
  $('#code-voz').setAttribute('aria-pressed', String(Boolean(data.ajustes?.leerRespuestas)));
  const enVivo = box.querySelector('#code-viva-opt');
  enVivo.hidden = !viva;
  if (viva) {
    enVivo.lastElementChild.textContent = viva.url ? 'Remote Control' : 'Terminal';
    enVivo.title = `${t('En vivo en tu terminal. Lo que escribas acá llega a esa sesión.')}\n${actual.carpeta}`;
  }
  renderViva(viva?.estado === 'waiting' ? viva : (actual?.permiso ? { estado: 'waiting', permiso: actual.permiso } : null));
  sendBtn.disabled = enviando || subiendo > 0 || !hayMensaje;
  const carpeta = actual?.arbol?.raiz ?? actual?.carpeta ?? carpetaElegida();
  const maquina = conexionDe(carpeta);
  const conArbol = !esRemota(carpeta) && (actual ? actual.arbol : prefs().arbol);
  box.querySelector('#code-local-opt span').textContent = conArbol ? `Worktree${actual ? `: ${actual.arbol.rama}` : ''}` : maquina?.nombre ?? (esRemota(carpeta) ? 'SSH' : t('Local'));
  box.querySelector('#code-local-opt').title = actual?.arbol?.rama ?? t('Dónde se ejecuta');
  box.querySelector('#code-folder-opt').lastElementChild.previousElementSibling.textContent = carpeta ? base(carpeta) : t('Empezar desde cero');
  box.querySelector('#code-folder-opt').title = verCarpeta(carpeta) || 'Elegir carpeta de trabajo';
  const modo = PERMISOS.find(([id]) => id === permisos()) ?? PERMISOS[0];
  box.querySelector('#code-perm-opt span').textContent = modo[1];
  const p = prefs();
  // En una terminal manda lo que usó en su última respuesta, no lo elegido en Clawst.
  const { modelo: modeloVisible, esfuerzo: esfuerzoVisible } = estadoModelo();
  const modelo = box.querySelector('#code-model-opt');
  modelo.style.visibility = viva && !modeloVisible ? 'hidden' : '';
  pintarPastilla($('#code-uso'), actual?.ficha);
  pintarVelocidad(box.querySelector('.velocidad'), actual?.mensajes, enCurso);
  if (actual) medirSiHaceFalta({ ...actual, enCurso });
  modelo.replaceChildren(
    h('span', { class: 'clip' }, nombreModelo(modeloVisible)),
    ...(esfuerzoVisible ? [h('span', { class: 'muted' }, esfuerzoNombre(esfuerzoVisible))] : []),
    h('svg', { class: 'chevron', 'aria-hidden': 'true' }, h('use', { href: '#i-abajo' })),
  );
  // La oficial muestra siempre el título en el modo Code: «Nueva sesión» en la portada.
  titleBtn.hidden = !enCode();
  for (const id of ['compartir', 'vista']) $(`#btn-code-${id}`).hidden = !actual || !enCode();
  titleBtn.firstElementChild.textContent = actual ? actual.titulo : t('Nueva sesión');
}

// Aviso de que la sesión dejó de poder seguirse desde claude.ai o el teléfono.
const corteEl = h('div', { class: 'code-corte', role: 'status', hidden: true });
box.before(corteEl);
const conectadas = new Set(); // sesiones que se vieron conectadas
function pintarCorte() {
  const activa = actual && data.variante !== 'distribuible' && estadoRemoto().activo;
  if (activa) conectadas.add(actualId);
  corteEl.hidden = !actual || activa || !conectadas.has(actualId);
  if (corteEl.hidden) return;
  const id = actualId;
  const { carpeta } = actual;
  corteEl.replaceChildren(icon('remoto'), h('div', {}, h('b', {}, 'No se puede conectar con tu computadora'), h('small', {}, 'Se cortó Remote Control: por ahora esta sesión no se puede seguir desde claude.ai ni desde el teléfono. Acá sigue funcionando.')),
    h('button', { class: 'btn-quiet', type: 'button', onclick: () => openRemote({ carpeta }) }, 'Volver a conectar'),
    iconButton('cerrar', 'Cerrar aviso', () => { conectadas.delete(id); corteEl.hidden = true; }));
}

const vivaEl = h('div', { class: 'code-viva', role: 'status', hidden: true });
box.before(vivaEl);
let vivaPintada = '';

// Lo que se va a aprobar, completo: también el contenido que se escribe, no solo la ruta.
const detalleEntrada = (entrada) => Object.entries(entrada ?? {})
  .map(([clave, valor]) => `${['command', 'file_path'].includes(clave) ? '' : `${clave}: `}${typeof valor === 'string' ? valor : JSON.stringify(valor)}`)
  .join('\n');

const tituloPermiso = ({ clase, nombre, entrada }) => {
  if (clase === 'sitio') return `Claude quiere usar ${entrada.sitio} en el navegador`;
  if (clase === 'credencial') return `Claude quiere usar tu credencial de ${entrada.sitio}`;
  if (clase === 'apps') return 'Claude quiere controlar estas aplicaciones de tu computadora';
  if (nombre === 'ExitPlanMode') return 'Claude terminó el plan y quiere empezar';
  if (nombre.startsWith('mcp__claude-in-chrome__')) return `Claude quiere usar Chrome: ${nombre.split('__').at(-1)}`;
  return `Claude pide permiso para usar ${nombre}`;
};

let vozViva = null;
function renderViva(viva) {
  if (vivaEl.nextElementSibling !== box) box.before(vivaEl);
  vivaEl.hidden = !viva;
  const firma = JSON.stringify([actualId, viva]);
  if (firma === vivaPintada) return; // No se rehacen los botones mientras se los está por tocar.
  vivaPintada = firma;
  vozViva?.soltar();
  vozViva = null;
  if (!viva) return vivaEl.replaceChildren();
  const { permiso } = viva;
  const id = actualId;
  const responder = (permitir, recordar = false) => async () => {
    for (const boton of vivaEl.querySelectorAll('button')) boton.disabled = true;
    await attempt('codigo:responder', { id, herramienta: permiso.id, permitir, recordar });
  };
  vivaEl.classList.toggle('espera', viva.estado === 'waiting');
  // Por voz, solo las herramientas comunes: ni credenciales, ni la computadora, ni el navegador.
  if (permiso) vozViva = escucharPermiso({ sirve: !['sitio', 'apps', 'credencial'].includes(permiso.clase) && !permiso.nombre.startsWith('mcp__claude-in-chrome__'), responder: (si) => responder(si)() });
  vivaEl.replaceChildren(...(permiso ? [
    h('div', {}, h('b', {}, tituloPermiso(permiso)), h('code', {}, detalleEntrada(permiso.entrada)), permiso.cuantos > 1 && h('span', {}, `Hay ${permiso.cuantos} pedidos en espera`), vozViva?.aviso),
    h('button', { class: 'btn-quiet', type: 'button', onclick: responder(false) }, 'Rechazar'),
    permiso.recordable && h('button', { class: 'btn-quiet', type: 'button', onclick: responder(true, true) }, permiso.clase === 'sitio' ? 'Permitir siempre' : 'Permitir en esta sesión'),
    h('button', { class: 'btn-light', type: 'button', onclick: responder(true) }, 'Permitir'),
  ] : [
    h('div', {}, h('b', {}, 'La terminal espera una respuesta'), h('span', {}, 'Hay una pregunta o un menú con opciones: contestá en la terminal.')),
  ]).filter(Boolean));
}

/* ---------- Sesiones ---------- */

function nearBottom() {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
}
const toBottom = () => { if (enCode()) scroller.scrollTop = scroller.scrollHeight; };

// El chat y Code se desplazan en el mismo lugar: cada sesión recuerda por dónde iba.
const lugares = new Map(); // id de la sesión → { alto, desde }, o null si estaba al final
let aLaVistaId = null; // la que se está viendo ahora
function guardarLugar() {
  if (aLaVistaId) lugares.set(aLaVistaId, nearBottom() ? null : { alto: scroller.scrollTop, desde: tanda.desde() });
  aLaVistaId = null;
}
function volverAlLugar(id) {
  aLaVistaId = id;
  const lugar = lugares.get(id) ?? null;
  if (lugar !== null) scroller.scrollTop = lugar.alto;
  else { toBottom(); tanda.acomodar(); }
}
alSalir(guardarLugar);

// Una sesión larga se dibuja por partes.
const tanda = tandas({ scroller, lista: messagesEl, total: () => actual?.mensajes.length ?? 0, aLaVista: () => enCode() && Boolean(actual), pintar: () => renderMensajes({ seguir: false }) });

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

// Lo que se abrió o cerró a mano se conserva mientras llega la respuesta.
const pasosAbiertos = new Map(); // id del paso → abierto
function plegable(id, clase, abierto, resumen, contenido) {
  const cuerpo = h('div', { class: 'step-body' });
  const paso = h('details', { class: `step ${clase}`, open: pasosAbiertos.get(id) ?? abierto }, h('summary', {}, resumen), cuerpo);
  const llenar = () => { if (paso.open && !cuerpo.childElementCount) cuerpo.append(...contenido().filter(Boolean)); };
  paso.addEventListener('toggle', () => { pasosAbiertos.set(id, paso.open); llenar(); });
  llenar();
  return paso;
}

function nombrePaso(nombre) {
  const propia = /^mcp__(rusty_navegador|rusty_computadora|claude-in-chrome)__/.exec(nombre)?.[1];
  return propia ? { rusty_navegador: 'Usó el navegador', rusty_computadora: 'Usó la computadora', 'claude-in-chrome': 'Usó Chrome' }[propia] : TOOL_LABELS[nombre.toLowerCase()] ?? `Usó ${nombre}`;
}

const detalleHerramienta = (bloque) => {
  const entrada = bloque.entrada && Object.keys(bloque.entrada).length ? JSON.stringify(bloque.entrada, null, 2) : '';
  return [
    bloque.nombre && h('small', { class: 'tool-name' }, bloque.nombre),
    entrada && h('pre', {}, entrada),
    bloque.resultado?.salida && h('pre', {}, bloque.resultado.salida),
    bloque.resultado?.imagenes && h('div', { class: 'paso-imagenes' }, bloque.resultado.imagenes.map(verAdjunto)),
    bloque.resultado?.error && h('p', {}, bloque.resultado.error),
  ];
};

// Cada clase de paso: en pasado, uno y varios; en curso, uno y varios.
const CLASES_PASO = {
  editar: ['editó un archivo', (n) => `editó ${n} archivos`, 'Editando un archivo', (n) => `Editando ${n} archivos`],
  leer: ['leyó un archivo', (n) => `leyó ${n} archivos`, 'Leyendo un archivo', (n) => `Leyendo ${n} archivos`],
  buscar: ['buscó en los archivos', (n) => `buscó ${n} veces en los archivos`, 'Buscando en los archivos', () => 'Buscando en los archivos'],
  comando: ['ejecutó un comando', (n) => `ejecutó ${n} comandos`, 'Ejecutando un comando', (n) => `Ejecutando ${n} comandos`],
  web: ['consultó la web', (n) => `consultó la web ${n} veces`, 'Consultando la web', () => 'Consultando la web'],
  agente: ['usó un subagente', (n) => `usó ${n} subagentes`, 'Trabajando con un subagente', (n) => `Trabajando con ${n} subagentes`],
  otra: ['usó una herramienta', (n) => `usó ${n} herramientas`, 'Usando una herramienta', (n) => `Usando ${n} herramientas`],
};
const CLASE_DE = {
  edit: 'editar', write: 'editar', multiedit: 'editar', notebookedit: 'editar', read: 'leer', grep: 'buscar', glob: 'buscar', ls: 'buscar',
  bash: 'comando', powershell: 'comando', websearch: 'web', webfetch: 'web', task: 'agente', agent: 'agente',
};
const claseDe = ({ nombre }) => CLASE_DE[String(nombre).toLowerCase()] ?? 'otra';
const enFrase = (partes) => { const frase = partes.join(', '); return frase.charAt(0).toUpperCase() + frase.slice(1); };
const contar = (clase, n, enMarcha) => { const [uno, varios, haciendo, haciendoVarios] = CLASES_PASO[clase]; return t(enMarcha ? (n === 1 ? haciendo : haciendoVarios(n)) : n === 1 ? uno : varios(n)); };

// «Editó 3 archivos, ejecutó un comando». Un comando que editó archivos cuenta como edición.
function frasePasos(herramientas) {
  const cuenta = {};
  const editados = new Set();
  for (const bloque of herramientas) {
    const clase = bloque.hecho ? 'editar' : claseDe(bloque);
    if (clase === 'editar') for (const ruta of bloque.hecho?.archivos ?? [bloque.entrada?.file_path ?? bloque.entrada?.notebook_path ?? bloque.id]) editados.add(ruta);
    else cuenta[clase] = (cuenta[clase] ?? 0) + 1;
  }
  if (editados.size) cuenta.editar = editados.size;
  return enFrase(Object.keys(CLASES_PASO).filter((clase) => cuenta[clase]).map((clase) => contar(clase, cuenta[clase])));
}

// Lo que pasó desde que se mandó el mensaje.
function hace(desde) {
  const s = Math.max(0, Math.floor((Date.now() - desde) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}min ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}min`;
}
// Qué icono va con cada paso en curso.
const ICONO_DE = { write: 'crear', toolsearch: 'esperar' };
const esperaPermiso = () => Boolean(actual?.permiso) || actual?.viva?.estado === 'waiting';
const actividadDe = (bloque) => (esperaPermiso() ? 'esperar' : ICONO_DE[String(bloque.nombre).toLowerCase()] ?? (['leer', 'buscar', 'web'].includes(claseDe(bloque)) ? 'pensar' : 'trabajar'));
const tiempoVivo = () => { const desde = actual?.mensajes.findLast((m) => m.rol === 'user')?.hora; return desde && h('span', { class: 'tiempo-vivo', 'data-propio': '', 'data-desde': desde }, hace(desde)); };
const trabajando = () => h('p', { class: 'working' }, actividad(esperaPermiso() ? 'esperar' : 'trabajar', t), h('span', {}, 'Trabajando…'), tiempoVivo());
setInterval(() => { for (const el of messagesEl.querySelectorAll('.tiempo-vivo')) el.textContent = hace(Number(el.dataset.desde)); }, 1000);

darGaleria(() => (actual?.mensajes ?? []).flatMap(({ adjuntos, bloques }) => [...(adjuntos ?? []), ...(bloques ?? []).flatMap((bloque) => bloque.resultado?.imagenes ?? [])]));

// Los pasos seguidos van en un solo renglón; adentro está el detalle de cada uno.
function grupoPasos(bloques, id, vivo) {
  const herramientas = bloques.filter((bloque) => bloque.t === 'herramienta');
  const pendientes = vivo ? herramientas.filter((bloque) => bloque.parcial || !bloque.resultado) : [];
  const flecha = icon('abajo', 'paso-flecha');
  const renglon = (bloque) => {
    const comando = claseDe(bloque) === 'comando' && bloque.entrada?.description;
    return comando ? h('span', { class: 'clip', 'data-propio': '' }, comando) : h('span', { class: 'clip' }, nombrePaso(String(bloque.nombre ?? 'herramienta')));
  };
  const razonamiento = (bloque, n) => plegable(`${id}:r${n}`, 'paso', false, [h('span', { class: 'clip' }, 'Razonamiento'), icon('abajo', 'paso-flecha')], () => [renderMarkdown(bloque.texto)]);
  const fallo = (cuantos) => cuantos > 0 && h('span', { class: 'step-error' }, cuantos === 1 ? 'Falló' : `Fallaron ${cuantos}`);
  const lineas = (hechos) => { const [mas, menos] = [hechos.reduce((n, x) => n + x.mas, 0), hechos.reduce((n, x) => n + x.menos, 0)]; return mas + menos > 0 && lineasCambiadas({ mas, menos }); };
  const fotos = (pasos) => miniaturas(pasos.flatMap((bloque) => bloque.resultado?.imagenes ?? []).filter(({ clase }) => clase === 'imagen'));
  const unPaso = (bloque) => plegable(bloque.id, 'paso', false, [renglon(bloque), bloque.hecho && lineas([bloque.hecho]), fallo(bloque.resultado?.error ? 1 : 0), icon('abajo', 'paso-flecha'), fotos([bloque])].filter(Boolean), () => detalleHerramienta(bloque));
  const adentro = () => bloques.map((bloque, n) => (bloque.t === 'pensando' ? razonamiento(bloque, n) : unPaso(bloque)));
  if (pendientes.length) {
    const clase = claseDe(pendientes.at(-1));
    const cuantos = pendientes.filter((bloque) => claseDe(bloque) === clase).length;
    return plegable(`${id}:grupo`, 'paso vivo', false, [actividad(actividadDe(pendientes.at(-1)), t), h('span', { class: 'clip', 'data-propio': '' }, pendientes.length === 1 && clase === 'comando' && pendientes[0].entrada?.description || contar(clase, cuantos, true)), tiempoVivo(), flecha, fotos(herramientas)].filter(Boolean), adentro);
  }
  if (bloques.length === 1) return adentro()[0];
  // Un solo paso con su razonamiento: el renglón es el del paso.
  const [unico] = herramientas;
  const texto = herramientas.length === 0 ? h('span', { class: 'clip' }, 'Razonamiento')
    : herramientas.length === 1 ? renglon(unico)
      : h('span', { class: 'clip', 'data-propio': '' }, frasePasos(herramientas));
  return plegable(`${id}:grupo`, 'paso', false, [texto, lineas(herramientas.flatMap((bloque) => bloque.hecho ?? [])), fallo(herramientas.filter((bloque) => bloque.resultado?.error).length), flecha, fotos(herramientas)].filter(Boolean), adentro);
}

// En la vista detallada, cada paso por separado y abierto.
const bloqueHerramienta = (bloque) => {
  const detalle = bloque.resultado?.error ? 'Falló' : bloque.parcial || !bloque.resultado ? 'En curso…' : '';
  return plegable(`${bloque.id}:detalle`, '', true, [icon('codigo'), h('span', { class: 'clip' }, nombrePaso(String(bloque.nombre ?? 'herramienta'))), detalle && h('span', { class: 'step-error' }, detalle)].filter(Boolean), () => detalleHerramienta(bloque));
};
const bloqueRazonamiento = (bloque, id) => plegable(id, '', true, [icon('programadas'), h('span', { class: 'clip' }, 'Razonamiento')], () => [renderMarkdown(bloque.texto)]);

const lineaCompactado = () => h('p', { class: 'code-compactado' }, h('span', {}, 'Claude resumió la conversación para liberar contexto'));

const cambiosDesplegados = new Set(); // respuestas con la lista completa a la vista
const diffsAbiertos = new Map(); // «respuesta ruta» → lo que se muestra al abrir el archivo
const numero = (n) => n.toLocaleString(locale(), { useGrouping: 'always' });
const lineasCambiadas = ({ mas, menos }) => h('span', { class: 'hechos-lineas' }, h('b', {}, `+${numero(mas)}`), h('i', {}, `−${numero(menos)}`));

function filaHecho(turno, archivo) {
  const propia = `${turno} ${archivo.ruta}`;
  const nombre = h('span', { class: 'clip', 'data-propio': '' }, base(archivo.ruta));
  // Claude Code avisó que cambió, pero no guardó las líneas: no se inventan.
  if (archivo.mas === undefined) return h('div', { class: 'hecho', title: archivo.ruta }, icon('codigo'), nombre, h('small', {}, 'Sin detalle'));
  const contenido = h('div', { class: 'cambio-diff' }, diffsAbiertos.get(propia));
  const fila = h('details', { class: 'hecho-detalle', open: diffsAbiertos.has(propia) }, h('summary', { class: 'hecho', title: archivo.ruta }, icon('codigo'), nombre, lineasCambiadas(archivo)), contenido);
  fila.addEventListener('toggle', async () => {
    if (!fila.open) { diffsAbiertos.delete(propia); return; }
    if (diffsAbiertos.has(propia)) return;
    const caja = h('div', {}, h('p', { class: 'hint' }, 'Leyendo el cambio…'));
    diffsAbiertos.set(propia, caja);
    contenido.replaceChildren(caja);
    try { caja.replaceChildren(verDiff(await request('codigo:diff', { id: actualId, turno, ruta: archivo.ruta }))); } catch (error) { caja.replaceChildren(h('p', { class: 'form-error' }, error.message)); }
  });
  return fila;
}

// Al final de cada respuesta: qué archivos cambió Claude, con las líneas de todas sus ediciones.
function tarjetaHechos(cambios) {
  const { id, total, archivos } = cambios;
  const todos = cambiosDesplegados.has(id);
  const resto = archivos.length - 3;
  const tarjeta = h('section', { class: 'hechos' },
    h('header', {}, h('span', {}, total === 1 ? 'Se modificó 1 archivo' : `Se modificaron ${numero(total)} archivos`), archivos.some((archivo) => archivo.mas !== undefined) && lineasCambiadas(cambios)),
    archivos.slice(0, todos ? undefined : 3).map((archivo) => filaHecho(id, archivo)),
    resto > 0 && h('button', { class: 'hechos-mas', type: 'button', 'aria-expanded': String(todos), onclick: () => {
      if (todos) cambiosDesplegados.delete(id); else cambiosDesplegados.add(id);
      const nueva = tarjetaHechos(cambios);
      tarjeta.replaceWith(nueva);
      nueva.querySelector('.hechos-mas').focus();
    } }, todos ? 'Mostrar menos' : `Mostrar ${numero(resto)} más`),
    todos && total > archivos.length && h('p', { class: 'hint' }, `Se muestran los primeros ${archivos.length}.`));
  return tarjeta;
}

// Mientras Claude trabaja, la última respuesta se rehace con cada paso: los textos que ya estaban se aprovechan.
const textosDelUltimo = new Map(); // «mensaje:bloque» → { texto, nodo }
function textoDelUltimo(clave, texto) {
  const previo = textosDelUltimo.get(clave);
  if (previo?.texto === texto) return previo.nodo;
  const nodo = renderMarkdown(texto);
  textosDelUltimo.set(clave, { texto, nodo });
  return nodo;
}

// De qué depende cómo se ve un mensaje: si no cambió, su dibujo sirve tal cual.
const firmas = new WeakMap(); // elemento → firma
const escritos = new WeakMap(); // mensaje → su texto en la firma: los que no cambiaron siguen siendo el mismo objeto
function escrito(mensaje) {
  if (!escritos.has(mensaje)) escritos.set(mensaje, JSON.stringify(mensaje));
  return escritos.get(mensaje);
}
function firmaDe(mensaje, index, esUltimo) {
  return (esUltimo ? JSON.stringify(mensaje) : escrito(mensaje)) + JSON.stringify([mensaje.bloques?.some(({ t: clase }) => clase === 'pensando') && index,
    esUltimo && [index, enCurso, actual.viva?.estado, Boolean(actual.permiso)], data.suscripcion?.activa, data.ajustes.modoAcceso]);
}

// Pone los mensajes en orden tocando solo lo que cambió.
function acomodar(nodos) {
  const quedan = new Set(nodos);
  for (const hijo of [...messagesEl.children]) if (!quedan.has(hijo)) hijo.remove();
  let lugar = messagesEl.firstElementChild;
  for (const nodo of nodos) {
    if (nodo === lugar) lugar = lugar.nextElementSibling;
    else messagesEl.insertBefore(nodo, lugar);
  }
}

function renderAssistant(mensaje, index, esUltimo) {
  const cuerpo = h('div', { class: 'message-body' });
  const ultimoTexto = mensaje.bloques.findLast((bloque) => bloque.t === 'texto');
  const vivo = esUltimo && enCurso;
  let juntos = [];
  const soltar = (alFinal = false) => {
    if (juntos.length) cuerpo.append(grupoPasos(juntos, juntos.find((bloque) => bloque.id)?.id ?? `${actualId}:${index}:${cuerpo.childElementCount}`, vivo && alFinal));
    juntos = [];
  };
  mensaje.bloques.forEach((bloque, n) => {
    if (vista() === 'enfoque' && bloque !== ultimoTexto) return;
    const paso = bloque.t === 'herramienta' || bloque.t === 'pensando';
    if (paso && vista() !== 'detallada' && !(bloque.t === 'pensando' && vista() === 'pensamiento')) { juntos.push(bloque); return; }
    soltar();
    if (bloque.t === 'texto') cuerpo.append(esUltimo ? textoDelUltimo(`${index}:${n}`, bloque.texto) : renderMarkdown(bloque.texto));
    else if (bloque.t === 'pensando') cuerpo.append(bloqueRazonamiento(bloque, `${actualId}:${index}:r${n}`));
    else if (bloque.t === 'herramienta') cuerpo.append(bloqueHerramienta(bloque));
    else if (bloque.t === 'compactado') cuerpo.append(lineaCompactado());
  });
  soltar(true);
  const pie = h('div', { class: 'message-foot' });
  if (vivo) {
    // Mientras corre un paso, su renglón ya dice qué está haciendo.
    if (!cuerpo.lastElementChild?.classList.contains('vivo')) pie.append(trabajando());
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
      if (ultimoUsuario) partes.push(h('button', { class: 'btn-quiet', onclick: () => enviarTexto(ultimoUsuario.texto, ultimoUsuario.adjuntos ?? []) }, 'Reintentar'));
    }
    if (partes.length) pie.append(h('div', { class: 'actions' }, partes));
  }
  // Una terminal que espera un permiso todavía no terminó.
  const sigue = vivo || (esUltimo && actual?.viva?.estado === 'waiting');
  return h('article', { class: 'message assistant' }, cuerpo, !sigue && mensaje.cambios && tarjetaHechos(mensaje.cambios), pie);
}

// Lo que Claude escribe en una terminal aparece corrido aunque llegue de a renglones.
const revelar = revelador(() => {
  const i = (actual?.mensajes.length ?? 0) - 1;
  const dibujado = messagesEl.children[i - tanda.desde()];
  if (!enCode() || actual?.mensajes[i]?.rol !== 'assistant' || !dibujado) return;
  const cerca = nearBottom();
  dibujado.replaceWith(renderAssistant(aLaVista(actual.mensajes[i]), i, true));
  if (cerca) toBottom();
});
function aLaVista(mensaje, entero = false) {
  const ultimo = mensaje.bloques.at(-1);
  if (!actual.viva || ultimo?.t !== 'texto') return mensaje;
  const texto = revelar(`${actualId} ${actual.mensajes.length} ${mensaje.bloques.length}`, ultimo.texto, entero || document.body.classList.contains('movimiento-reducido'));
  return texto === ultimo.texto ? mensaje : { ...mensaje, bloques: [...mensaje.bloques.slice(0, -1), { ...ultimo, texto }] };
}

let mensajesNuevos = alSumarse(2);
function renderMensajes({ seguir = true } = {}) {
  if (!actual) return;
  const cerca = seguir && nearBottom();
  const otra = vistaPintada !== `${actualId} ${vista()}`;
  // Al cambiar de sesión o de vista, los pasos vuelven a como van.
  if (otra) { pasosAbiertos.clear(); textosDelUltimo.clear(); mensajesNuevos = alSumarse(2); }
  vistaPintada = `${actualId} ${vista()}`;
  const nodos = [];
  const desde = tanda.desde();
  const dibujados = new Map();
  if (!otra) for (const hijo of messagesEl.children) if (firmas.has(hijo)) dibujados.set(firmas.get(hijo), [...(dibujados.get(firmas.get(hijo)) ?? []), hijo]);
  if (actual.mensajes.length === 0) {
    nodos.push(h('p', { class: 'empty code-vacio' }, actual.viva
      ? 'Claude Code está abierto en tu terminal. Escribí acá o allá: es la misma conversación.'
      : 'Esta sesión se importó de Claude Code. Escribe un mensaje para continuar donde quedó.'));
  }
  actual.mensajes.slice(desde).forEach((original, lugar) => {
    const index = desde + lugar;
    const esUltimo = index === actual.mensajes.length - 1 && original.rol === 'assistant';
    const mensaje = esUltimo ? aLaVista(original, otra) : original;
    const firma = firmaDe(mensaje, index, esUltimo);
    const igual = dibujados.get(firma)?.shift();
    if (igual) { nodos.push(igual); return; }
    if (mensaje.rol === 'user') {
      const copiar = iconButton('copiar', 'Copiar', () => copyText(mensaje.texto, copiar));
      nodos.push(h('article', { class: 'message user' },
        mensaje.adjuntos?.length > 0 && h('div', { class: 'attached' }, mensaje.adjuntos.map(verAdjunto)),
        mensaje.texto && h('div', { class: 'bubble' }, conEnlaces(mensaje.texto)),
        mensaje.texto && h('div', { class: 'actions' }, copiar)));
    } else if (mensaje.rol === 'nota') {
      nodos.push(mensaje.clase === 'compactado' ? lineaCompactado() : h('pre', { class: 'code-nota', 'data-propio': '' }, mensaje.texto));
    } else {
      nodos.push(renderAssistant(mensaje, index, esUltimo));
    }
    firmas.set(nodos.at(-1), firma);
  });
  // En una terminal, el mensaje aparece antes de que empiece la respuesta.
  if (actual.viva && enCurso && actual.mensajes.at(-1)?.rol === 'user') nodos.push(trabajando());
  // Lo mandado mientras trabaja: se ve enseguida, aunque Claude todavía no lo leyó.
  for (const { texto, adjuntos: archivos = [], cuantos } of actual.enEspera ?? []) {
    nodos.push(h('article', { class: 'message user en-espera' },
      archivos.length > 0 && h('div', { class: 'attached' }, archivos.map(verAdjunto)),
      texto && h('div', { class: 'bubble' }, texto),
      h('p', { class: 'espera-nota' }, icon('espera'), cuantos ? (cuantos === 1 ? 'Un mensaje en espera en la terminal. Aparece acá cuando Claude lo lee.' : `${cuantos} mensajes en espera en la terminal. Aparecen acá cuando Claude los lee.`) : 'En espera')));
  }
  acomodar(nodos);
  mensajesNuevos(actual.mensajes.slice(desde).map((_, i) => [desde + i, nodos[i]]), { y: 10, duracion: 240 });
  if (otra) entrar(messagesEl, { y: 0, duracion: 160 });
  if (cerca) requestAnimationFrame(toBottom);
  titleBtn.firstElementChild.textContent = actual.titulo;
}

function showSesion(sesion, { scroll = false } = {}) {
  const sesionPrevia = actualId;
  const entra = enCode() && aLaVistaId !== sesion.id;
  if (entra) { guardarLugar(); tanda.abrir(lugares.get(sesion.id)?.desde); }
  actual = sesion;
  actualId = sesion.id;
  document.body.dataset.sesion = sesion.id;
  enCurso = Boolean(sesion.enCurso);
  if (box.parentElement !== dockEl) dockEl.append(box);
  homeEl.hidden = true;
  scrollEl.hidden = false;
  renderMensajes({ seguir: !entra });
  updateComposer();
  renderSesiones();
  if (entra) volverAlLugar(sesion.id);
  if (scroll && (sesionPrevia !== sesion.id || data.ajustes.bajarAlEnviar !== false)) requestAnimationFrame(toBottom);
  if (panelAbierto && (sesionPrevia !== sesion.id || !panelTipo)) dibujarPanel();
  if (sesion.version < ultimas.get(sesion.id)) ponerseAlDia(sesion.id);
}

function showHome() {
  guardarLugar();
  actual = null;
  actualId = null;
  delete document.body.dataset.sesion;
  enCurso = false;
  if (box.parentElement !== homeSlot) homeSlot.append(box);
  scrollEl.hidden = true;
  if (homeEl.hidden) mini?.empezar();
  homeEl.hidden = false;
  messagesEl.replaceChildren();
  updateComposer();
  renderSesiones();
  if (panelAbierto) dibujarPanel();
}

async function abrirSesion(id) {
  if (!enCode()) {
    pendingOpen = id;
    openMode('code');
    return;
  }
  const sesion = await attempt('codigo:abrir', id);
  if (!sesion) return showHome();
  if (sesion.noLeido && !sesion.enCurso) leida(id);
  showSesion(sesion);
}

// Se marca leída al abrirla, o si termina mientras se la mira.
function leida(id) {
  const guardada = data.codigo?.sesiones?.find((sesion) => sesion.id === id);
  if (guardada) guardada.noLeido = false;
  request('codigo:cambiar', { id, noLeido: false }).catch(() => {});
}

let pendingOpen = null;
// «Nueva sesión» pedida desde otro modo: al entrar a Code se muestra la portada
// en vez de reabrir la última sesión.
let pendingNew = false;

/* ---------- Lista lateral ---------- */

// Lo mismo que hace `claude --resume` en esa carpeta, listo para pegar en cualquier terminal.
const comandoTerminal = ({ carpeta, cliId }) => (esRemota(carpeta) ? `ssh -t ${conexionDe(carpeta)?.destino ?? 'servidor'} 'cd "${verCarpeta(carpeta).split(': ').slice(1).join(': ')}" && claude --resume ${cliId}'` : `cd "${carpeta}"${/^[a-z]:/i.test(carpeta) ? '; ' : ' && '}claude --resume ${cliId}`);

const menuVistas = () => VISTAS.map(([id, label]) => ({
  label, checked: vista() === id, action: async () => { await attempt('codigo:preferencias', { vista: id }); await refresh(); renderMensajes(); },
}));

// La dirección con la que claude.ai y el teléfono siguen esta sesión. Solo existe mientras está conectada.
const enlaceRemoto = (sesion) => (actualId === sesion.id && actual?.viva?.url) || (sesion.cliId && (data.remoto?.sesiones ?? []).find((otra) => otra.sessionId === sesion.cliId)?.url) || null;

async function textoSesion({ id, titulo }) {
  const { mensajes } = await request('codigo:abrir', id);
  const partes = mensajes.map(({ rol, texto, bloques }) => {
    const dicho = rol === 'user' ? texto : (bloques ?? []).filter(({ t: clase }) => clase === 'texto').map((bloque) => bloque.texto).join('\n\n');
    return dicho?.trim() && `**${rol === 'user' ? t('Vos') : 'Claude'}:**\n\n${dicho.trim()}`;
  });
  return `# ${titulo}\n\n${partes.filter(Boolean).join('\n\n---\n\n')}\n`;
}

const menuCompartirSesion = (sesion) => [
  { heading: 'Compartir' },
  { label: 'Copiar la conversación', icon: 'copiar', action: async () => { try { await navigator.clipboard.writeText(await textoSesion(sesion)); toast('Conversación copiada.'); } catch (error) { toast(error.message); } } },
  { label: 'Guardar como archivo…', icon: 'bajar', action: async () => { try { await request('artefacto:descargar', { titulo: sesion.titulo, tipo: 'markdown', contenido: await textoSesion(sesion) }); } catch (error) { toast(error.message); } } },
  { nota: 'Esta sesión está solo en tu computadora: no tiene un enlace público.' },
];

function menuSesion(sesion) {
  const volver = ['hr', { label: 'Volver', back: true }];
  const modo = PERMISOS.find(([id]) => id === permisos(sesion)) ?? PERMISOS[0];
  const enlace = enlaceRemoto(sesion);
  const proyectos = data.proyectos ?? [];
  return [
    { label: 'Abrir en', icon: 'nuevo', submenu: [
      { label: 'Nueva ventana', tecla: '1', action: () => request('ventana:nueva', { modo: 'code', id: sesion.id }) },
      { label: 'Terminal (copiar comando)', tecla: '2', disabled: !sesion.cliId, action: async () => { await copyText(comandoTerminal(sesion)); toast('Comando copiado: pegalo en una terminal.'); } },
      ...(enPanel ? [] : [{ label: 'Vista dividida', tecla: '3', action: () => abrirDividida('code', sesion.id) }]),
      ...volver,
    ] },
    'hr',
    { label: sesion.fijado ? 'Dejar de fijar' : 'Fijar', icon: 'fijar', tecla: 'P', action: () => attempt('codigo:cambiar', { id: sesion.id, fijado: !sesion.fijado }) },
    { label: sesion.noLeido ? 'Marcar como leído' : 'Marcar como no leído', icon: 'espera', tecla: 'U', action: () => attempt('codigo:cambiar', { id: sesion.id, noLeido: !sesion.noLeido }) },
    {
      label: 'Cambiar nombre…',
      icon: 'nuevo',
      tecla: 'R',
      action: async () => {
        const values = await formDialog('Cambiar nombre', [{ name: 'titulo', label: 'Nombre', value: sesion.titulo, required: true }], 'Guardar');
        if (values) await attempt('codigo:cambiar', { id: sesion.id, titulo: values.titulo });
      },
    },
    ...(data.variante === 'distribuible' ? [] : [{ label: 'Copiar enlace', icon: 'web', tecla: 'C', disabled: !enlace, detail: enlace ? null : 'Existe mientras Remote Control está conectado', action: async () => { await navigator.clipboard.writeText(enlace); toast('Enlace copiado: se abre con tu cuenta de Claude.'); } }]),
    { label: 'Mover', icon: 'proyectos', submenu: [
      { heading: 'Mover a un proyecto' },
      ...(proyectos.length > 8 ? [{ buscar: 'Buscar proyectos' }] : []),
      { label: 'Sin proyecto', checked: !sesion.proyecto, action: () => attempt('codigo:cambiar', { id: sesion.id, proyecto: null }) },
      ...proyectos.map(({ id, nombre }) => ({ label: nombre, propio: true, filtra: true, checked: sesion.proyecto === id, action: () => attempt('codigo:cambiar', { id: sesion.id, proyecto: id }) })),
      ...volver,
    ] },
    { label: 'Copiar ID de sesión', icon: 'copiar', tecla: 'I', disabled: !sesion.cliId, action: async () => { await copyText(sesion.cliId); toast('ID copiado.'); } },
    'hr',
    { label: 'Bifurcar', icon: 'cambios', tecla: 'F', disabled: !sesion.cliId || sesion.enCurso || Boolean(sesion.arbol), action: async () => {
      const copia = await attempt('codigo:bifurcar', sesion.id);
      if (!copia) return;
      await refresh();
      abrirSesion(copia.id);
    } },
    { label: 'Compartir', icon: 'compartir', submenu: [...menuCompartirSesion(sesion), ...volver] },
    // Una terminal abierta conserva el modo con el que arrancó.
    ...(sesion.viva ? [] : [{ label: 'Modo de permisos', icon: 'ajustes', shortcut: t(modo[1]), submenu: [{ heading: 'Modo de permisos' }, { nota: 'Vale para esta sesión.' }, ...menuPermisos(sesion), ...volver] }]),
    ...(sesion.id === actualId ? [{ label: 'Vista de la transcripción', icon: 'archivo', submenu: [{ heading: 'Vista de la transcripción' }, ...menuVistas(), ...volver] }] : []),
    'hr',
    { label: sesion.archivada ? 'Desarchivar' : 'Archivar', icon: 'archivo', tecla: 'A', action: async () => { const { aviso } = (await attempt('codigo:cambiar', { id: sesion.id, archivada: !sesion.archivada })) ?? {}; if (aviso) toast(aviso); } },
    {
      label: 'Eliminar…',
      icon: 'papelera',
      tecla: 'Backspace',
      danger: true,
      action: async () => {
        const aceptado = await confirmDialog('Eliminar sesión', sesion.arbol && !sesion.arbol.quitado
          ? `Se va a quitar «${sesion.titulo}» de la app. Su worktree también se quita, salvo que tenga cambios sin confirmar.`
          : `Se va a quitar «${sesion.titulo}» de la app. Los archivos de la carpeta no se tocan.`, 'Eliminar');
        if (!aceptado) return;
        const hecho = await attempt('codigo:eliminar', sesion.id);
        if (hecho) olvidarTerminal(sesion.id);
        if (hecho === undefined) return;
        olvidarNavegador(sesion.id);
        if (hecho?.aviso) toast(hecho.aviso);
        if (actualId === sesion.id) showHome();
      },
    },
  ];
}

let verArchivadas = false;

// Cómo está cada sesión, siempre en el mismo casillero (donde aparece «…» al pasar el mouse).
const marca = (titulo, contenido) => h('span', { class: 'marca-fila', role: 'img', title: titulo, 'aria-label': titulo }, contenido);
const estadoSesion = (sesion) => estadoDe(sesion, sesion.cliId ? (data.remoto?.sesiones ?? []).find((r) => r.sessionId === sesion.cliId) : null);
const MARCAS = {
  espera: ['Espera tu permiso', () => h('span', { class: 'viva-punto espera' })],
  trabajando: ['Trabajando', () => h('span', { class: 'punto-trabajo' })],
  'sin-nube': ['Abierta en una terminal, pero no se pudo conectar con la nube', () => icon('aviso', 'tiny')],
  activa: ['Sesión activa', () => icon('pantalla', 'tiny')],
  cerrada: ['La sesión ya no está activa', () => icon('pantalla-no', 'tiny')],
};
function marcaSesion(sesion) {
  const estado = estadoSesion(sesion);
  // La edición distribuible no sigue terminales: no hay más que mostrar.
  if (data.variante === 'distribuible' && !['espera', 'trabajando'].includes(estado)) return null;
  const [titulo, dibujo] = MARCAS[estado];
  return marca(titulo, dibujo());
}

/* ---------- Filtro de la lista ---------- */

const LISTA_GUARDADA = 'rusty.sesiones.lista';
// Cómo se agrupa y ordena queda guardado; los filtros no, para que al abrir Clawst no falten sesiones.
const verLista = { agrupar: 'nada', orden: 'actividad', ...JSON.parse(localStorage.getItem(LISTA_GUARDADA) ?? '{}') };
let filtro = { ...VACIO };
const ESTADOS_FILTRO = [['activas', 'Activas'], ['trabajando', 'Trabajando'], ['espera', 'Esperan tu permiso'], ['sin-nube', 'Sin conexión con la nube'], ['cerradas', 'Cerradas'], ['sinleer', 'Sin leer']];
const ACTIVIDAD = [[null, 'Cualquier momento'], ['hoy', 'Hoy'], ['semana', 'Últimos 7 días'], ['mes', 'Últimos 30 días']];
const AGRUPAR = [['nada', 'Sin agrupar'], ['fecha', 'Fecha'], ['estado', 'Estado'], ['carpeta', 'Carpeta']];
const ORDENAR = [['actividad', 'Última actividad'], ['creacion', 'Fecha de creación'], ['nombre', 'Nombre']];
const GRUPOS = { hoy: 'Hoy', ayer: 'Ayer', semana: 'Últimos 7 días', mes: 'Últimos 30 días', antes: 'Más antiguas', espera: 'Esperan tu permiso', trabajando: 'Trabajando', activa: 'Activas', 'sin-nube': 'Sin conexión con la nube', cerrada: 'Cerradas' };
const nombreDe = (opciones, valor) => opciones.find(([id]) => id === valor)?.[1];
const buscarSesion = $('#code-filtro-texto');

function cambiarFiltro(cambios) {
  filtro = { ...filtro, ...cambios };
  renderSesiones();
}
function cambiarLista(cambios) {
  Object.assign(verLista, cambios);
  localStorage.setItem(LISTA_GUARDADA, JSON.stringify(verLista));
  renderSesiones();
}
function quitarFiltros() {
  buscarSesion.value = '';
  buscarSesion.hidden = true;
  cambiarFiltro(VACIO);
}
const alternar = (lista, valor) => (lista.includes(valor) ? lista.filter((otro) => otro !== valor) : [...lista, valor]);

// Carpetas con sesiones, la más usada primero. Con el mismo nombre se distinguen por la ruta.
function carpetasConSesiones() {
  const mapa = new Map();
  for (const sesion of (data.codigo?.sesiones ?? []).filter((una) => Boolean(una.archivada) === verArchivadas)) {
    const ruta = carpetaDe(sesion);
    const clave = claveCarpeta(ruta);
    mapa.set(clave, { clave, ruta, cuantas: (mapa.get(clave)?.cuantas ?? 0) + 1 });
  }
  return [...mapa.values()].sort((a, b) => b.cuantas - a.cuantas);
}
const nombreCarpeta = (clave) => base(carpetasConSesiones().find((una) => una.clave === clave)?.ruta ?? clave);

function menuFiltro() {
  const volver = ['hr', { label: 'Volver', back: true }];
  const todas = data.codigo?.sesiones ?? [];
  const lista = todas.filter((sesion) => Boolean(sesion.archivada) === verArchivadas);
  const cuantas = (cual) => String(lista.filter((sesion) => CUMPLE[cual](sesion, estadoSesion(sesion))).length);
  const archivadas = todas.filter((sesion) => sesion.archivada).length;
  const estados = data.variante === 'distribuible' ? ESTADOS_FILTRO.filter(([id]) => ['trabajando', 'espera', 'sinleer'].includes(id)) : ESTADOS_FILTRO;
  const elegir = (titulo, opciones, actual, cambiar) => [{ heading: titulo }, ...opciones.map(([id, label]) => ({ label, checked: actual === id, action: () => cambiar(id) })), ...volver];
  return [
    { heading: 'Estado' },
    { label: 'Todas', checked: !filtro.estados.length && !verArchivadas, mantener: true, action: () => { verArchivadas = false; cambiarFiltro({ estados: [] }); } },
    ...estados.map(([id, label]) => ({ label, shortcut: cuantas(id), checked: filtro.estados.includes(id), mantener: true, action: () => cambiarFiltro({ estados: alternar(filtro.estados, id) }) })),
    { label: 'Archivadas', shortcut: String(archivadas), checked: verArchivadas, mantener: true, disabled: !archivadas, action: () => { verArchivadas = !verArchivadas; renderSesiones(); } },
    'hr',
    { label: 'Carpeta', icon: 'carpeta', detail: filtro.carpetas.map(nombreCarpeta).join(', ') || 'Todas', detallePropio: filtro.carpetas.length > 0, submenu: () => [
      { buscar: 'Buscar carpetas' },
      ...carpetasConSesiones().map(({ clave, ruta, cuantas: n }) => ({ label: base(ruta), propio: true, detail: verCarpeta(ruta), detallePropio: true, shortcut: String(n), checked: filtro.carpetas.includes(clave), mantener: true, action: () => cambiarFiltro({ carpetas: alternar(filtro.carpetas, clave) }) })),
      ...volver] },
    { label: 'Última actividad', icon: 'programadas', detail: nombreDe(ACTIVIDAD, filtro.actividad), submenu: elegir('Última actividad', ACTIVIDAD, filtro.actividad, (actividad) => cambiarFiltro({ actividad })) },
    { label: 'Buscar por nombre', icon: 'buscar', action: () => { buscarSesion.hidden = false; abiertosUi.recientes = true; renderSesiones(); buscarSesion.focus(); } },
    'hr',
    { label: 'Agrupar por', icon: 'lista', detail: nombreDe(AGRUPAR, verLista.agrupar), submenu: elegir('Agrupar por', AGRUPAR, verLista.agrupar, (valor) => cambiarLista({ agrupar: valor })) },
    { label: 'Ordenar por', icon: 'orden', detail: nombreDe(ORDENAR, verLista.orden), submenu: elegir('Ordenar por', ORDENAR, verLista.orden, (valor) => cambiarLista({ orden: valor })) },
    ...(hayFiltro(filtro) ? ['hr', { label: 'Quitar filtros', icon: 'cerrar', action: quitarFiltros }] : []),
  ];
}

const botonFiltro = $('#btn-code-filtro');
botonFiltro.addEventListener('click', () => openMenu(botonFiltro, menuFiltro, { className: 'menu-filtro' }));
buscarSesion.addEventListener('input', () => cambiarFiltro({ texto: buscarSesion.value }));
buscarSesion.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.stopPropagation();
  buscarSesion.value = '';
  buscarSesion.hidden = true;
  cambiarFiltro({ texto: '' });
  botonFiltro.focus({ focusVisible: false });
});

// Qué se está filtrando, para que nunca parezca que faltan sesiones.
function resumenFiltro(cuantas, total) {
  const partes = [
    ...filtro.estados.map((id) => h('span', {}, nombreDe(ESTADOS_FILTRO, id))),
    ...filtro.carpetas.map((clave) => h('span', { 'data-propio': '' }, nombreCarpeta(clave))),
    filtro.actividad && h('span', {}, nombreDe(ACTIVIDAD, filtro.actividad)),
    filtro.texto.trim() && h('span', { 'data-propio': '' }, `«${filtro.texto.trim()}»`),
  ].filter(Boolean);
  return h('li', { class: 'filtro-resumen' },
    h('span', { class: 'clip' }, partes.flatMap((parte, i) => (i ? [' · ', parte] : [parte]))),
    h('span', { class: 'filtro-cuantas', title: 'Sesiones que coinciden' }, `${cuantas}/${total}`),
    iconButton('cerrar', 'Quitar filtros', quitarFiltros, 'side-action'));
}

let sesionesVisibles = [];
const sesionesNuevas = alSumarse();

function renderSesiones() {
  const todas = data.codigo?.sesiones ?? [];
  const archivadas = todas.filter((sesion) => sesion.archivada);
  if (archivadas.length === 0) verArchivadas = false;
  const sesiones = verArchivadas ? archivadas : todas.filter((sesion) => !sesion.archivada);
  const opciones = { estado: estadoSesion, orden: verLista.orden };
  const grupos = agrupar(filtrar(sesiones, filtro, opciones), verLista.agrupar, opciones);
  sesionesVisibles = grupos.flatMap((grupo) => grupo.sesiones);
  const filtrando = hayFiltro(filtro);
  botonFiltro.classList.toggle('activo', filtrando || verArchivadas);
  reordenar(codeList, 'data-sesion', grupos.flatMap(({ sesiones: suyas }) => suyas.map(({ id }) => id)), () => codeList.replaceChildren(
    ...(filtrando ? [resumenFiltro(sesionesVisibles.length, sesiones.length)] : []),
    ...(sesionesVisibles.length === 0 ? [h('li', { class: 'list-empty' }, filtrando ? 'Ninguna sesión coincide con el filtro' : 'Todavía no hay sesiones')] : []),
    ...grupos.flatMap(({ clave, sesiones: suyas }) => [
      clave !== null && h('li', { class: 'list-grupo', 'data-propio': verLista.agrupar === 'carpeta' ? '' : null, title: verLista.agrupar === 'carpeta' ? verCarpeta(carpetaDe(suyas[0])) : null }, verLista.agrupar === 'carpeta' ? base(carpetaDe(suyas[0])) : GRUPOS[clave]),
      ...suyas.map((sesion) => {
          const actualEsta = enCode() && sesion.id === actualId;
          const mas = iconButton('puntos', `Opciones de ${sesion.titulo}`, () => openMenu(mas, menuSesion(sesion)), 'row-more');
          return h(
            'li',
            { class: 'chat-row', 'data-sesion': sesion.id, oncontextmenu: (event) => { event.preventDefault(); openMenu({ x: event.clientX, y: event.clientY }, menuSesion(sesion)); } },
            h(
              'button',
              { class: 'side-item', 'aria-current': actualEsta ? 'page' : null, title: `${sesion.titulo}\n${verCarpeta(sesion.carpeta)}`, onclick: (event) => (event.altKey ? abrirDividida('code', sesion.id) : abrirSesion(sesion.id)) },
              h('span', { class: 'clip', 'data-propio': '' }, sesion.titulo),
              sesion.noLeido && !sesion.enCurso ? h('span', { class: 'side-dot', title: 'Sin leer' }) : sesion.fijado ? icon('fijar', 'tiny') : null,
              marcaSesion(sesion),
            ),
            mas,
          );
        })]).filter(Boolean),
    ...(archivadas.length ? [h('li', { class: 'chat-row' }, h('button', { class: 'side-item suave', onclick: () => { verArchivadas = !verArchivadas; renderSesiones(); } },
      icon(verArchivadas ? 'flecha-izq' : 'archivo', 'tiny'), h('span', { class: 'clip' }, verArchivadas ? 'Volver a recientes' : `Archivadas (${archivadas.length})`)))] : []),
  ));
  sesionesNuevas([...codeList.querySelectorAll('[data-sesion]')].map((fila) => [fila.dataset.sesion, fila]), { y: -8 });
  codeList.hidden = !abiertosUi.recientes;
  $('#btn-code-recent').setAttribute('aria-expanded', String(abiertosUi.recientes));

  // El punto del botón Código: hay algo esperando o sin leer.
  const abiertas = todas.filter((sesion) => !sesion.archivada);
  $('.mode[data-mode="code"] .dot').hidden = !abiertas.some((sesion) => sesion.esperando || sesion.noLeido);
  const enEspera = abiertas.filter((sesion) => sesion.esperando);
  $('#code-espera').replaceChildren(...enEspera.slice(0, 3).map((sesion) => h('button', { class: 'code-espera-fila', type: 'button', onclick: () => abrirSesion(sesion.id) },
    icon('espera'), h('b', {}, 'En espera'), h('span', { class: 'clip', 'data-propio': '' }, sesion.titulo))));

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
              { class: 'side-item', title: verCarpeta(carpeta), onclick: () => nuevaSesionEn(carpeta) },
              icon('carpeta', 'tiny'),
              h('span', { class: 'clip', 'data-propio': '' }, base(carpeta)),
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

async function enviarTexto(texto, archivos = adjuntos) {
  texto = String(texto ?? '').trim();
  if ((!texto && archivos.length === 0) || enviando || subiendo > 0) return;
  const aparte = /^\/btw\s+([\s\S]+)/i.exec(texto)?.[1];
  if (aparte && actual) {
    prompt.value = '';
    updateComposer();
    abrirLateral();
    await attempt('codigo:lateral', { id: actual.id, accion: 'enviar', texto: aparte });
    return;
  }
  const payload = { texto, ...(archivos.length > 0 && { adjuntos: archivos }), ...(actual ? { id: actual.id } : { carpeta: carpetaElegida(), desdeCero: !carpetaElegida(), ultracode: ultracodeNueva }) };
  enviando = true;
  updateComposer();
  if (!actual && payload.carpeta && prefs().arbol && !esRemota(payload.carpeta)) {
    const git = await attempt('codigo:git', payload.carpeta);
    if (git?.repo) payload.arbol = { base: ramaBase };
    else toast(`${t(git?.motivo ?? 'Esta carpeta no es un repositorio de Git.')} ${t('La sesión trabaja directamente en ella.')}`);
  }
  const resultado = await attempt('codigo:enviar', payload);
  enviando = false;
  if (resultado?.sesion) {
    if (payload.desdeCero) toast(`${t('Claude trabaja en una carpeta nueva:')} ${resultado.sesion.carpeta}`);
    ramaBase = '';
    ultracodeNueva = false;
    // `/compact` no sale del cuadro: lo que se estaba escribiendo queda.
    if (prompt.value.trim() === texto) prompt.value = '';
    adjuntos = adjuntos.filter((file) => !archivos.includes(file));
    pintarPendientes();
    showSesion(resultado.sesion, { scroll: true });
    if (resultado.enCola) toast('Quedó en cola: Claude lo lee cuando termine lo que está haciendo.');
    await refresh();
  }
  updateComposer();
  prompt.focus();
}

async function pickFolder() {
  // Con una conexión SSH elegida, se recorren las carpetas de esa máquina.
  const maquina = conexionDe(actual?.carpeta ?? carpetaElegida());
  const carpeta = maquina ? await elegirCarpetaRemota(maquina) : await attempt('codigo:carpeta');
  if (carpeta) {
    carpetaNueva = carpeta;
    showHome();
    updateComposer();
    prompt.focus();
  }
}

const abrirNube = () => attempt('sistema:abrir', { que: 'url', url: 'https://claude.ai/code' });

function menuCarpetas() {
  const actualCarpeta = actual?.arbol?.raiz ?? actual?.carpeta ?? '';
  const recientes = (data.codigo?.carpetas ?? []).map((carpeta) => ({
    label: base(carpeta),
    propio: true,
    detallePropio: true,
    filtra: true,
    detail: verCarpeta(carpeta),
    checked: !actual && carpetaElegida() === carpeta,
    action: async () => {
      carpetaNueva = carpeta;
      if (actual) showHome();
      updateComposer();
    },
  }));
  return [
    { buscar: 'Buscar carpetas' },
    { heading: actual ? `Sesión en ${base(actualCarpeta)}` : 'Recientes' },
    { label: 'Empezar desde cero', detail: 'Claude trabaja en una carpeta nueva, dentro de Clawst en tu carpeta personal', icon: 'mas', checked: !actual && !carpetaElegida(), action: () => { carpetaNueva = ''; if (actual) showHome(); updateComposer(); } },
    ...(actual ? [{ label: `Nueva sesión en ${base(actualCarpeta)}`, icon: 'mas', action: () => nuevaSesionEn(actualCarpeta) }] : []),
    ...recientes,
    'hr',
    { label: 'Abrir una carpeta…', icon: 'carpeta', action: pickFolder },
    ...(data.variante === 'distribuible' ? [] : [{ label: 'Repositorios y entornos en la nube', detail: 'Se abren en claude.ai/code, en tu navegador', icon: 'web', action: abrirNube }]),
  ];
}

// En una sesión cambia solo la suya; en la portada, el modo de las que no eligieron otro.
function menuPermisos(sesion = actual) {
  return PERMISOS.filter(([id]) => id !== 'bypassPermissions' || prefs().permitirOmision).map(([id, label, detail]) => ({
    label, detail, checked: permisos(sesion) === id,
    action: async () => {
      if (!sesion) return attempt('codigo:preferencias', { permisos: id });
      await attempt('codigo:cambiar', { id: sesion.id, permisos: id });
      if (actualId === sesion.id) { actual.permisos = id; updateComposer(); }
    },
  }));
}

/* ---------- Panel lateral ---------- */

const HERRAMIENTAS_PANEL = [
  { id: 'cambios', icono: 'panel-cambios', label: 'Cambios' },
  { id: 'navegador', icono: 'web', label: 'Navegador' },
  { id: 'archivos', icono: 'carpeta', label: 'Archivos' },
  { id: 'terminal', icono: 'terminal', label: 'Terminal' },
];
const botonPanel = $('#btn-panel');

// Con qué trabaja el panel: la sesión abierta o, en la portada, la carpeta elegida.
const delPanel = () => actual ?? { id: 'portada', carpeta: carpetaElegida() };
const idTerminal = () => actual?.id ?? `carpeta:${carpetaElegida()}`;
const sinCarpeta = () => [h('div', { class: 'empty panel-sin-carpeta' }, h('p', {}, 'Elegí una carpeta para verla acá.'), h('button', { class: 'btn-quiet', type: 'button', onclick: pickFolder }, 'Elegir carpeta…'))];

function herramientasPanel() {
  return HERRAMIENTAS_PANEL.filter(({ id }) => id !== 'navegador' || !enPanel).map((una) => ({ ...una, atajo: textoAtajo(una.id) }));
}

function pintarBotonPanel() {
  botonPanel?.setAttribute('aria-expanded', String(panelAbierto));
  botonPanel?.setAttribute('title', panelAbierto ? 'Cerrar panel' : 'Panel lateral');
  botonPanel?.setAttribute('aria-label', panelAbierto ? 'Cerrar panel' : 'Panel lateral');
}

function menuPanel() {
  return herramientasPanel().map(({ id, icono, label, atajo }) => ({
    label,
    icon: icono,
    shortcut: atajo,
    action: () => abrirHerramientaPanel(id),
  }));
}

function abrirHerramientaPanel(tipo) {
  if (panelAbierto && panelTipo === tipo) return;
  panelTipo = tipo;
  dibujarPanel();
}

// Si esta sesión se puede seguir desde claude.ai o el teléfono, según lo que informa Claude Code.
function estadoRemoto() {
  if (actual.viva?.url) return { titulo: 'Conectado', detalle: actual.viva.url, activo: true };
  const remota = actual.cliId && (data.remoto?.sesiones ?? []).find((otra) => otra.sessionId === actual.cliId);
  if (remota?.url) return { titulo: 'Conectado', detalle: remota.url, activo: true };
  return { titulo: 'Sin conectar', detalle: 'Abrir Control remoto', activo: false };
}

function menuOpcionesPanel() {
  const { carpeta } = delPanel();
  return [
    ...(['cambios', 'archivos', 'terminal'].includes(panelTipo) && carpeta ? [{ label: 'Actualizar', icon: 'refrescar', action: () => dibujarPanel() }] : []),
    ...(panelTipo === 'terminal' && carpeta ? [
      { label: 'Limpiar la terminal', icon: 'papelera', action: () => limpiarTerminal(idTerminal()) },
      { label: 'Detener y reiniciar la terminal', icon: 'parar', action: () => reiniciarTerminal(idTerminal()) },
      { label: 'Cerrar la terminal', icon: 'cerrar', action: async () => { await cerrarTerminal(idTerminal()); panelTipo = null; dibujarPanel(); } },
    ] : []),
    ...(esRemota(carpeta) ? ['hr'] : carpeta ? [
      { label: 'Abrir la carpeta', icon: 'carpeta', action: () => attempt('sistema:abrir', { que: 'carpeta', carpeta }) },
      { label: 'Copiar la ruta', icon: 'copiar', action: async () => { await navigator.clipboard.writeText(carpeta); toast('Ruta copiada.'); } },
      'hr',
    ] : []),
    { label: 'Cerrar panel', icon: 'cerrar', shortcut: textoAtajo('cerrar-panel'), action: cerrarPanel },
  ];
}

function pintarInicioPanel(cuerpo) {
  cuerpo.classList.add('code-panel-inicio');
  // En una sesión se ve su entorno; las herramientas están en «+». En la portada, el iniciador.
  const conEntorno = actual && data.variante !== 'distribuible' && !esRemota(actual.carpeta);
  const { titulo, detalle, activo } = actual ? estadoRemoto() : {};
  cuerpo.replaceChildren(conEntorno ? h('section', { class: 'code-entorno', 'aria-label': 'Entorno' },
      h('h3', {}, 'Entorno'),
      h('button', { class: 'code-entorno-fila', type: 'button', title: detalle, onclick: () => openRemote({ carpeta: actual.carpeta }) },
        icon('remoto'), h('span', {}, 'Remote Control'), h('small', { class: activo ? 'activo' : '' }, titulo)))
    : h(
      'nav',
      { class: 'code-panel-lanzador', 'aria-label': 'Herramientas del panel' },
      ...herramientasPanel().map(({ id, icono, label, atajo }) =>
        h(
          'button',
          { class: 'code-panel-opcion', type: 'button', data: { panel: id }, onclick: () => abrirHerramientaPanel(id) },
          icon(icono, 'code-panel-opcion-icono'),
          h('span', { class: 'code-panel-opcion-label' }, label),
          h('span', { class: 'code-panel-atajo' }, atajo),
        )),
    ),
  );
}

function dibujarPanel() {
  if (panelTipo === 'lateral' && !actual) panelTipo = null;
  panelAbierto = true;
  panelEl.hidden = false;
  document.body.classList.add('con-panel-code');
  pintarBotonPanel();
  const activo = HERRAMIENTAS_PANEL.find(({ id }) => id === panelTipo)
    ?? (panelTipo === 'lateral' ? { label: 'Chat lateral', icono: 'espera' } : null);
  const cuerpo = h('div', { class: 'code-panel-body' });
  const botonMas = h(
    'button',
    { class: 'icon-btn code-panel-mas', id: 'code-panel-mas', type: 'button', title: 'Agregar', 'aria-label': 'Agregar', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    icon('mas'),
  );
  botonMas.addEventListener('click', () => openMenu(botonMas, menuPanel(), { className: 'panel-menu' }));
  const botonOpciones = iconButton('puntos', 'Más opciones', () => openMenu(botonOpciones, menuOpcionesPanel()));
  const botonAmpliar = iconButton('ampliar', panelAmpliado ? 'Reducir panel' : 'Ampliar panel', () => { panelAmpliado = !panelAmpliado; dibujarPanel(); });
  botonAmpliar.setAttribute('aria-pressed', String(panelAmpliado));
  document.body.classList.toggle('panel-code-ampliado', panelAmpliado);
  panelEl.replaceChildren(
    h(
      'header',
      { class: `artifact-head code-panel-head${activo ? ' code-panel-head--activo' : ''}` },
      botonMas,
      activo && h('div', { class: 'code-panel-pestana' }, icon(activo.icono), h('h2', { class: 'code-panel-titulo clip' }, activo.label),
        iconButton('cerrar', 'Cerrar pestaña', () => { panelTipo = null; dibujarPanel(); }, 'icon-btn code-panel-quitar')),
      h('span', { class: 'code-panel-aire' }),
      botonOpciones, botonAmpliar,
      iconButton('cerrar', 'Cerrar panel', cerrarPanel, 'icon-btn code-panel-cerrar'),
    ),
    cuerpo,
  );
  if (panelTipo === 'archivos') pintarArchivos(cuerpo);
  if (panelTipo === 'cambios') pintarCambios(cuerpo);
  if (panelTipo === 'terminal') pintarTerminal(cuerpo);
  if (panelTipo === 'navegador') pintarNavegador(cuerpo);
  else ubicarNavegadores(null);
  if (panelTipo === 'lateral') pintarLateral(cuerpo);
  if (!panelTipo) pintarInicioPanel(cuerpo);
}

function cerrarPanel() {
  panelAbierto = false;
  panelTipo = null;
  panelEl.hidden = true;
  panelEl.replaceChildren();
  ubicarNavegadores(null);
  document.body.classList.remove('con-panel-code', 'panel-code-ampliado');
  pintarBotonPanel();
}

function alternarPanel(tipo) {
  if (!actual && tipo === 'lateral') return toast('El chat lateral necesita una sesión abierta.');
  if (panelAbierto && panelTipo === tipo) return cerrarPanel();
  panelTipo = tipo;
  dibujarPanel();
}

function alternarBarraPanel() {
  if (panelAbierto) {
    cerrarPanel();
    return;
  }
  panelTipo = null;
  dibujarPanel();
}

function arbol(nodos, nivel = 0) {
  return h(
    'ul',
    { class: 'file-tree' },
    nodos.map((nodo) =>
      nodo.tipo === 'carpeta'
        ? h('li', {}, h('details', { open: nivel < 1 }, h('summary', {}, icon('carpeta'), h('span', { class: 'clip', 'data-propio': '' }, nodo.nombre)), arbol(nodo.hijos ?? [], nivel + 1)))
        : h('li', {}, h('button', { class: 'file-row', onclick: () => mostrarArchivo(nodo.ruta) }, icon('archivo'), h('span', { class: 'clip', 'data-propio': '' }, nodo.nombre))),
    ),
  );
}

let archivoPedido = null;

async function pintarArbol(cuerpo) {
  archivoPedido = null;
  const { carpeta } = delPanel();
  if (!carpeta) return cuerpo.replaceChildren(...sinCarpeta());
  cuerpo.replaceChildren(h('p', { class: 'empty' }, 'Cargando archivos…'));
  const resultado = await attempt('codigo:archivos', carpeta);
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
  const { carpeta } = delPanel();
  if (!cuerpo || !carpeta) return;
  archivoPedido = ruta;
  const resultado = await attempt('codigo:leer', { carpeta, ruta });
  if (!resultado || archivoPedido !== ruta) return;
  cuerpo.replaceChildren(
    h('div', { class: 'panel-toolbar' }, h('button', { class: 'btn-quiet', onclick: () => pintarArbol(cuerpo) }, '← Archivos'), h('span', { class: 'clip', title: ruta }, ruta), iconButton('copiar', 'Copiar', (event) => copyText(resultado.contenido, event.currentTarget))),
    h('pre', { class: 'artifact-source' }, resultado.contenido),
  );
}

const ESTADOS_CAMBIO = { nuevo: ['U', 'Sin seguimiento'], agregado: ['A', 'Agregado'], modificado: ['M', 'Modificado'], eliminado: ['D', 'Eliminado'], renombrado: ['R', 'Renombrado'], conflicto: ['!', 'En conflicto'] };

// Un diff de git, línea por línea. Lo anterior al primer bloque son datos del archivo.
function verDiff({ diff, cortado }) {
  if (/^Binary files /m.test(diff)) return h('p', { class: 'hint' }, 'Es un archivo binario: no se puede mostrar qué cambió.');
  const desde = diff.indexOf('@@');
  if (desde < 0) return h('p', { class: 'hint' }, 'No cambió el contenido.');
  return h('div', {}, h('pre', { class: 'diff-codigo', 'data-propio': '' }, diff.slice(desde).replace(/\n$/, '').split('\n').map((linea) =>
    h('span', { class: { '+': 'mas', '-': 'menos', '@': 'bloque' }[linea[0]] ?? '' }, linea || ' '))), cortado && h('p', { class: 'hint' }, 'El cambio es muy largo: se muestra el comienzo.'));
}

const cambiosAbiertos = new Set(); // rutas desplegadas

function filaCambio(carpeta, { ruta, antes, estado, mas, menos }) {
  const [letra, nombre] = ESTADOS_CAMBIO[estado];
  const contenido = h('div', { class: 'cambio-diff' });
  const fila = h('details', { class: 'cambio', open: cambiosAbiertos.has(ruta) },
    h('summary', { title: antes ? `${antes} → ${ruta}` : ruta },
      h('span', { class: `cambio-estado ${estado}`, title: nombre, ariaLabel: nombre }, letra),
      h('span', { class: 'clip', 'data-propio': '' }, base(ruta), h('small', {}, ruta.includes('/') ? ruta.slice(0, ruta.lastIndexOf('/')) : '')),
      (mas > 0 || menos > 0) && h('span', { class: 'cambio-lineas' }, h('b', {}, `+${mas}`), h('i', {}, `−${menos}`))),
    contenido);
  const leer = async () => {
    if (!fila.open) { cambiosAbiertos.delete(ruta); return; }
    cambiosAbiertos.add(ruta);
    if (contenido.childElementCount) return;
    contenido.replaceChildren(h('p', { class: 'hint' }, 'Leyendo el cambio…'));
    try { contenido.replaceChildren(verDiff(await request('codigo:diff', { carpeta, ruta }))); } catch (error) { contenido.replaceChildren(h('p', { class: 'form-error' }, error.message)); }
  };
  fila.addEventListener('toggle', leer);
  return fila;
}

async function pintarCambios(cuerpo) {
  const { carpeta } = delPanel();
  if (!carpeta) return cuerpo.replaceChildren(...sinCarpeta());
  if (!cuerpo.childElementCount) cuerpo.replaceChildren(h('p', { class: 'empty' }, 'Consultando Git…'));
  const resultado = await attempt('codigo:cambios', carpeta);
  if (panelTipo !== 'cambios' || !panelAbierto || delPanel().carpeta !== carpeta || !cuerpo.isConnected) return;
  const barra = h('div', { class: 'panel-toolbar' }, h('span', { class: 'clip' }, resultado?.rama ? h('span', { 'data-propio': '' }, resultado.rama) : 'Cambios sin confirmar'), iconButton('refrescar', 'Actualizar', () => pintarCambios(cuerpo)));
  if (!resultado?.disponible) {
    cuerpo.replaceChildren(barra, h('p', { class: 'empty' }, resultado?.error || 'Esta carpeta no es un repositorio de Git.'));
    return;
  }
  const { archivos, total } = resultado;
  cuerpo.replaceChildren(...[
    barra,
    actual && !esRemota(carpeta) && tarjetaPr(actual, { pendientes: total > 0, pintar: async () => { const nueva = await attempt('codigo:abrir', actualId); if (nueva) actual = nueva; if (panelTipo === 'cambios' && panelAbierto) pintarCambios(cuerpo); } }),
    total === 0 ? h('p', { class: 'empty' }, 'No hay cambios sin confirmar.')
      : h('div', { class: 'cambios-lista' }, h('p', { class: 'cambios-total' }, total === 1 ? '1 archivo con cambios' : `${total} archivos con cambios`), archivos.map((archivo) => filaCambio(carpeta, archivo)),
        total > archivos.length && h('p', { class: 'hint' }, `Se muestran los primeros ${archivos.length}.`)),
  ].filter(Boolean));
}

// Los atajos que siguen siendo de Clawst con el foco en la terminal; el resto le llega al programa.
const DE_RUSTY = ['terminal', 'cerrar-panel', 'cambios', 'archivos', 'navegador'];
function dejarPasar(event) {
  const pulsado = atajoDe(event);
  return Boolean(pulsado) && DE_RUSTY.some((id) => data.atajos.find((accion) => accion.id === id)?.teclas.includes(pulsado));
}

async function pintarTerminal(cuerpo) {
  const { carpeta } = delPanel();
  if (!carpeta) return cuerpo.replaceChildren(...sinCarpeta());
  await mostrarTerminal(cuerpo, { id: idTerminal(), carpeta, dejarPasar, textoFin: () => t('La terminal se cerró. Presioná Enter para abrir otra.') });
}

// Navegador integrado: una vista aislada, sin acceso a Clawst. main.js decide qué cookies conserva.
// Cada sesión tiene la suya, y sigue viva fuera de la pantalla: Claude puede usarla aunque se esté
// viendo otra cosa. Moverla en la página la recargaría, así que se ubica encima del panel.
const navegadores = new Map(); // id de sesión → { marco, url, error }
const MAX_NAVEGADORES = 6;
const navegadoresEl = $('#code-navegadores');
let alMoverNavegador = () => {};
const midePanel = new ResizeObserver(() => alMoverNavegador());

const completarUrl = (texto) => {
  const url = String(texto ?? '').trim();
  return !url || /^[a-z]+:\/\//i.test(url) ? url : `${/^(localhost|[\d.]+)(:|\/|$)/i.test(url) ? 'http' : 'https'}://${url}`;
};
const esWeb = (url) => /^https?:\/\//i.test(url);

function ubicarNavegadores(id, zona) {
  midePanel.disconnect();
  alMoverNavegador = () => {};
  navegadoresEl.classList.toggle('visible', Boolean(zona));
  navegadoresEl.removeAttribute('style');
  for (const [duenio, { marco }] of navegadores) marco.classList.toggle('actual', duenio === id);
  if (!zona) return;
  alMoverNavegador = () => {
    const caja = zona.getBoundingClientRect();
    const base_ = navegadoresEl.offsetParent.getBoundingClientRect();
    Object.assign(navegadoresEl.style, { left: `${caja.left - base_.left}px`, top: `${caja.top - base_.top}px`, width: `${caja.width}px`, height: `${caja.height}px` });
  };
  midePanel.observe(zona);
  midePanel.observe(navegadoresEl.offsetParent);
  alMoverNavegador();
}

function olvidarNavegador(id) {
  navegadores.get(id)?.marco.remove();
  navegadores.delete(id);
}

function abrirPagina(id, url) {
  const abierto = navegadores.get(id);
  if (abierto) { abierto.url = url; abierto.marco.loadURL(url).catch(() => {}); return; }
  if (navegadores.size >= MAX_NAVEGADORES) olvidarNavegador([...navegadores.keys()].find((otro) => otro !== delPanel().id));
  const marco = h('webview', { src: url, partition: `navegador-${id}` });
  const estado = { marco, url, error: '' };
  const avisar = () => { if (panelTipo === 'navegador' && delPanel().id === id) pintarEstadoNavegador?.(); };
  const seguir = ({ url: nueva }) => { if (esWeb(nueva)) { estado.url = nueva; avisar(); } };
  marco.addEventListener('did-navigate', seguir);
  marco.addEventListener('did-navigate-in-page', (evento) => { if (evento.isMainFrame) seguir(evento); });
  marco.addEventListener('did-start-loading', () => { estado.error = ''; avisar(); });
  marco.addEventListener('did-fail-load', ({ isMainFrame, errorCode, errorDescription }) => {
    if (isMainFrame && errorCode !== -3) { estado.error = `No se pudo abrir la página (${errorDescription}).`; avisar(); }
  });
  navegadores.set(id, estado);
  navegadoresEl.append(marco);
}

let pintarEstadoNavegador = null;

function pintarNavegador(cuerpo) {
  const { id } = delPanel();
  const abierto = () => navegadores.get(id);
  const campo = h('input', { class: 'field', type: 'text', value: abierto()?.url ?? '', placeholder: 'http://localhost:3000', spellcheck: false, 'aria-label': 'Dirección' });
  const zona = h('div', { class: 'code-browser' }, h('p', { class: 'empty' }, 'Escribí una dirección para verla acá.'));
  const fallo = h('div', { class: 'browser-note', role: 'status' });
  pintarEstadoNavegador = () => {
    if (document.activeElement !== campo) campo.value = abierto()?.url ?? '';
    fallo.replaceChildren(abierto()?.error ?? '');
    ubicarNavegadores(id, abierto() ? zona : null);
  };
  const abrir = () => {
    const url = completarUrl(campo.value);
    if (!url) return;
    if (!esWeb(url)) { toast('Solo se pueden abrir direcciones http o https.'); return; }
    abrirPagina(id, url);
    campo.blur();
    pintarEstadoNavegador();
  };
  campo.addEventListener('keydown', (event) => { if (event.key === 'Enter') abrir(); });
  const abrirFuera = () => {
    const url = completarUrl(campo.value);
    if (esWeb(url)) attempt('sistema:abrir', { que: 'url', url });
    else toast('Solo se pueden abrir direcciones http o https.');
  };
  cuerpo.replaceChildren(
    h('div', { class: 'panel-toolbar browser-bar' },
      iconButton('flecha-izq', 'Atrás', () => { if (abierto()?.marco.canGoBack()) abierto().marco.goBack(); }), campo,
      iconButton('refrescar', 'Ir', () => { if (abierto() && completarUrl(campo.value) === abierto().url) abierto().marco.reload(); else abrir(); }),
      iconButton('web', 'Abrir en el navegador', abrirFuera)),
    fallo, zona,
  );
  pintarEstadoNavegador();
  if (!abierto()) campo.focus();
}

function verEnNavegador(url) {
  abrirPagina(delPanel().id, url);
  panelTipo = 'navegador';
  dibujarPanel();
}

// Claude abre una página: si se está viendo su sesión, se muestra; si no, trabaja sin interrumpir.
window.rusty.alNavegar((id, url) => {
  if (!esWeb(url)) return;
  if (enCode() && actualId === id && !document.querySelector('dialog[open]')) verEnNavegador(url);
  else abrirPagina(id, url);
});

/* ---------- Chat lateral ---------- */

let lateral = { mensajes: [], enCurso: false };
let pintarHilo = null;

function abrirLateral() {
  panelTipo = 'lateral';
  dibujarPanel();
}

async function pintarLateral(cuerpo) {
  const { id } = actual;
  const hilo = h('div', { class: 'lateral-hilo' });
  const campo = h('textarea', { class: 'field', rows: 2, placeholder: 'Preguntá algo sobre esta sesión', 'aria-label': 'Preguntá algo sobre esta sesión' });
  const parar = iconButton('parar', 'Detener', () => attempt('codigo:lateral', { id, accion: 'detener' }));
  pintarHilo = () => {
    const abajo = hilo.scrollHeight - hilo.scrollTop - hilo.clientHeight < 80;
    parar.hidden = !lateral.enCurso;
    hilo.replaceChildren(...(lateral.mensajes.length === 0
      ? [h('p', { class: 'empty' }, 'Claude lee la conversación para contestarte, pero nada de lo que hables acá se agrega a ella ni cambia archivos.')]
      : lateral.mensajes.map((m, i) => (m.rol === 'user' ? h('div', { class: 'message user' }, h('div', { class: 'bubble' }, conEnlaces(m.texto)))
        : h('div', { class: 'message assistant' }, m.texto && renderMarkdown(m.texto), m.error && h('p', { class: 'form-error' }, m.error),
          lateral.enCurso && i === lateral.mensajes.length - 1 && !m.texto && h('p', { class: 'working' }, actividad('pensar', t), 'Pensando…'))))));
    if (abajo) hilo.scrollTop = hilo.scrollHeight;
  };
  campo.addEventListener('keydown', async (event) => {
    if (!esEnvio(event)) return;
    event.preventDefault();
    const texto = campo.value.trim();
    if (!texto || lateral.enCurso) return;
    if (await attempt('codigo:lateral', { id, accion: 'enviar', texto })) campo.value = '';
  });
  cuerpo.replaceChildren(
    h('div', { class: 'panel-toolbar' }, h('span', { class: 'clip' }, 'No se guarda ni se suma a la sesión'), parar,
      iconButton('papelera', 'Vaciar el chat lateral', async () => { lateral = (await attempt('codigo:lateral', { id, accion: 'limpiar' })) && { mensajes: [], enCurso: false }; pintarHilo(); })),
    hilo, h('div', { class: 'lateral-pie' }, campo),
  );
  lateral = (await attempt('codigo:lateral', { id })) ?? { mensajes: [], enCurso: false };
  if (actualId !== id || panelTipo !== 'lateral') return;
  pintarHilo();
  campo.focus();
}

window.rusty.alAvanceLateral((id, estado) => {
  if (id !== actualId || !panelAbierto || panelTipo !== 'lateral') return;
  lateral = estado;
  pintarHilo?.();
});

// Los enlaces de las respuestas se abren en el panel. Con Ctrl van al navegador del sistema.
messagesEl.addEventListener('click', (event) => {
  const enlace = event.target.closest('a[href]');
  if (!enlace || !esWeb(enlace.href) || event.ctrlKey || enPanel || prefs().enlacesDentro === false) return;
  event.preventDefault();
  verEnNavegador(enlace.href);
});

// Al terminar, muestra el último archivo que escribió Claude dentro de la carpeta.
async function mostrarEscrito(sesion) {
  if (prefs().abrirArchivos === false) return;
  const escrito = sesion.mensajes.at(-1)?.bloques?.findLast((b) => b.t === 'herramienta' && /^write$/i.test(b.nombre ?? '') && b.resultado && !b.resultado.error)?.entrada?.file_path;
  if (!escrito) return;
  const plana = (ruta) => ruta.replaceAll('\\', '/').replace(/\/$/, '');
  const remota = esRemota(sesion.carpeta);
  const raiz = `${plana(remota ? rutaDe(sesion.carpeta) : sesion.carpeta)}/`;
  const completa = plana(escrito);
  const relativa = (remota ? completa.startsWith(raiz) : completa.toLowerCase().startsWith(raiz.toLowerCase())) ? completa.slice(raiz.length) : /^([a-z]:|\/)/i.test(completa) ? null : completa;
  if (!relativa) return;
  if (!panelAbierto || panelTipo !== 'archivos') {
    panelTipo = 'archivos';
    dibujarPanel();
  }
  await mostrarArchivo(relativa);
}

/* ---------- Eventos ---------- */

conectarComandos(prompt, {
  carpeta: () => actual?.carpeta ?? carpetaElegida(),
  propios: () => (actual ? [{ nombre: 'btw', argumentos: '<pregunta>', descripcion: 'Pregunta aparte, sin sumarla a la sesión', deRusty: true }] : []),
});
prompt.addEventListener('input', updateComposer);
prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Tab' && !event.shiftKey && !prompt.value && sugerencia()) {
    event.preventDefault();
    prompt.value = sugerencia();
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (!esEnvio(event)) return;
  event.preventDefault();
  enviarTexto(prompt.value);
});
sendBtn.addEventListener('click', () => enviarTexto(prompt.value));
stopBtn.addEventListener('click', () => actual && attempt('codigo:detener', actual.id));

recibirArchivos(prompt, enCode, agregarArchivos);
fileInput.addEventListener('change', () => {
  const files = [...fileInput.files];
  fileInput.value = '';
  agregarArchivos(files);
});
box.querySelector('#code-mas').addEventListener('click', (event) => openMenu(event.currentTarget, [
  { label: 'Agregar archivos o fotos', icon: 'archivo', action: () => fileInput.click() },
  { label: 'Skills y comandos', icon: 'codigo', action: () => {
    prompt.focus();
    if (!prompt.value) prompt.value = '/';
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
  } },
  { label: 'Carpeta de trabajo', icon: 'carpeta', submenu: menuCarpetas() },
]));
box.querySelector('#code-viva-opt').addEventListener('click', (event) => {
  const url = actual?.viva?.url;
  openMenu(event.currentTarget, [
    { heading: 'En vivo en tu terminal' },
    { nota: 'Lo que escribas acá llega a esa sesión.' },
    ...(url ? [{ label: 'Ver en claude.ai', icon: 'web', action: () => request('sistema:abrir', { que: 'url', url }).catch((error) => toast(error.message)) }] : []),
    { label: 'Control remoto…', icon: 'remoto', action: () => openRemote({ carpeta: actual?.carpeta }) },
  ]);
});
box.querySelector('#code-remoto-opt').addEventListener('click', () => openRemote({ carpeta: actual?.carpeta }));
box.querySelector('#code-voz').addEventListener('click', async () => {
  const activar = !data.ajustes.leerRespuestas;
  if (!activar) speechSynthesis.cancel();
  await attempt('ajustes:cambiar', { leerRespuestas: activar });
  toast(activar ? 'Voy a leer las respuestas en voz alta.' : 'Ya no leo las respuestas en voz alta.');
});
box.querySelector('#code-uso').addEventListener('click', (event) => alternarContexto(event.currentTarget, {
  sesion: () => actual ?? {}, compactar: () => prefs().compactar ?? 0, alCompactar: () => enviarTexto('/compact', []),
}));
box.querySelector('#code-folder-opt').addEventListener('click', (event) => openMenu(event.currentTarget, menuCarpetas()));
box.querySelector('#code-local-opt').addEventListener('click', async (event) => {
  const boton = event.currentTarget;
  const carpeta = carpetaElegida();
  const git = !actual && carpeta ? await attempt('codigo:git', carpeta) : null;
  openMenu(boton, menuLocal(git));
});
const trabajarEn = (carpeta) => { carpetaNueva = carpeta; if (actual) showHome(); updateComposer(); prompt.focus(); };
const agregarConexion = async () => { const nueva = await dialogoConexion(); if (nueva) trabajarEn(carpetaEn(nueva)); };
const menuLocal = (git, maquina = conexionDe(actual?.carpeta ?? carpetaElegida())) => [
  { heading: 'Se ejecuta en' },
  { label: 'Local', detail: 'En este equipo', icon: 'local', checked: !maquina, action: () => { if (maquina) trabajarEn(''); } },
  ...conexiones().map((una) => ({ label: una.nombre, propio: true, detallePropio: true, detail: `${una.destino} · SSH`, icon: 'terminal', checked: una.id === maquina?.id, action: () => { if (una.id !== maquina?.id) trabajarEn(carpetaEn(una)); } })),
  { label: 'Agregar conexión SSH', icon: 'mas', action: agregarConexion },
  ...(conexiones().length ? [{ label: 'Administrar conexiones SSH', icon: 'ajustes', action: dialogoConexiones }] : []),
  ...(data.variante === 'distribuible' ? [] : [{ label: 'Nube', detail: 'Se abre en claude.ai/code, en tu navegador', action: abrirNube }, { label: 'Otras máquinas', detail: 'Las que tengan Remote Control conectado aparecen en claude.ai/code', action: abrirNube }]),
  ...(maquina ? [] : ['hr']),
  ...(maquina ? [] : actual ? [{ label: actual.arbol ? `Worktree: ${actual.arbol.rama}` : 'Sin worktree', detail: actual.arbol ? actual.carpeta : 'Se elige al empezar una sesión nueva', checked: Boolean(actual.arbol), action: () => {} }] : [
    { label: 'Worktree', detail: git && !git.repo ? git.motivo : 'Trabaja en una copia aparte del repositorio, con su propia rama', checked: Boolean(prefs().arbol), action: () => attempt('codigo:preferencias', { arbol: !prefs().arbol }) },
    ...(prefs().arbol && git?.repo ? [{ label: 'Rama de partida', detail: ramaBase || git.rama || 'HEAD', icon: 'cambios', submenu: [
      { label: 'La rama actual', detail: git.rama, checked: !ramaBase, action: () => { ramaBase = ''; } },
      ...git.ramas.slice(0, 15).map((rama) => ({ label: rama, checked: ramaBase === rama, action: () => { ramaBase = rama; } })),
    ] }] : []),
  ]),
];
box.querySelector('#code-perm-opt').addEventListener('click', (event) => openMenu(event.currentTarget, menuPermisos()));
box.querySelector('#code-model-opt').addEventListener('click', (event) => abrirMenuModelo(event.currentTarget, estadoModelo, (valor) => { ultracodeNueva = valor; }));

$('#btn-code-new').addEventListener('click', () => nuevaSesionEn());
$('#btn-code-compartir').addEventListener('click', (event) => { if (actual) openMenu(event.currentTarget, menuCompartirSesion({ id: actualId, titulo: actual.titulo })); });
$('#btn-code-vista').addEventListener('click', (event) => openMenu(event.currentTarget, [{ heading: 'Vista de la transcripción' }, ...menuVistas()]));
$('#btn-remote').addEventListener('click', () => openRemote({ carpeta: actual?.carpeta ?? carpetaElegida() }));
$('#btn-usage').addEventListener('click', () => toggleUsagePopover($('#btn-usage')));
$('#btn-code-recent').addEventListener('click', () => { abiertosUi.recientes = !abiertosUi.recientes; renderSesiones(); });
$('#btn-code-folders').addEventListener('click', () => { abiertosUi.carpetas = !abiertosUi.carpetas; renderSesiones(); });

titleBtn.addEventListener('click', () => {
  const guardada = (data.codigo?.sesiones ?? []).find((sesion) => sesion.id === actualId);
  if (guardada) openMenu(titleBtn, menuSesion(guardada));
});

window.addEventListener('code-new', () => {
  if (!enCode()) {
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
  const ocupado = prompt.value.trim() || adjuntos.length > 0 || $('#prompt-chat').value.trim() || document.querySelector('dialog[open]');
  if (ocupado) toast('Se abrió Claude Code en una terminal. Está en vivo en Código, en Recientes.');
  else abrirSesion(id);
});
window.addEventListener('code-menu', ({ detail: { id, boton } }) => {
  const sesion = data.codigo.sesiones.find((otra) => otra.id === id);
  if (sesion) openMenu(boton, menuSesion(sesion));
});
window.addEventListener('code-open', (event) => { if (event.detail) abrirSesion(event.detail); });

window.addEventListener('code-orden', async ({ detail }) => {
  const { orden, valor } = detail;
  if (orden === 'cerrar-code' && panelAbierto) cerrarPanel();
  else if (orden === 'cerrar-code') {
    if (actual) showHome();
    else openMode('chat');
  }
  if (orden === 'panel') alternarBarraPanel();
  if (orden === 'cerrar-panel' && panelAbierto) cerrarPanel();
  if (orden === 'panel-archivos') alternarPanel('archivos');
  if (orden === 'panel-cambios') alternarPanel('cambios');
  if (orden === 'panel-terminal') alternarPanel('terminal');
  if (orden === 'panel-navegador' && !enPanel) alternarPanel('navegador');
  if (orden === 'chat-lateral') alternarPanel('lateral');
  if (orden === 'abrir-carpeta') pickFolder();
  if (orden === 'abrir-archivo') alternarPanel('archivos');
  if (orden === 'subir') fileInput.click();
  if (orden === 'crear-igual') nuevaSesionEn(actual?.arbol?.raiz ?? actual?.carpeta ?? carpetaElegida());
  if (orden === 'detener' && actual && enCurso) attempt('codigo:detener', actual.id);
  if (orden === 'control-remoto') openRemote({ carpeta: actual?.carpeta ?? carpetaElegida() });
  if (orden === 'ventana-nueva') {
    if (actualId) request('ventana:nueva', { modo: 'code', id: actualId });
    else toast('Abre una sesión para llevarla a otra ventana.');
  }
  if (orden === 'sesion-anterior' || orden === 'sesion-siguiente') {
    const lista = sesionesVisibles; // el mismo orden y filtro que se ve en la barra
    if (lista.length === 0) return;
    const indice = lista.findIndex((sesion) => sesion.id === actualId);
    const paso = orden === 'sesion-anterior' ? -1 : 1;
    const siguiente = lista[(indice + paso + lista.length) % lista.length];
    if (siguiente) abrirSesion(siguiente.id);
  }
});

let prPintado = null;
// Cada avance trae solo los mensajes desde el primero que cambió. `version` dice sobre qué se apoya: si acá
// falta algo de antes, se pide la sesión entera.
const poniendose = new Set();
async function ponerseAlDia(id) {
  if (poniendose.has(id)) return;
  poniendose.add(id);
  try {
    let entera;
    for (let intento = 0; intento < 5 && !(entera?.version >= (ultimas.get(id) ?? 0)); intento += 1) entera = await request('codigo:abrir', id);
    if (enCode() && actualId === id) avanzar(entera, Boolean(entera.enCurso));
  } catch { /* la sesión se cerró mientras tanto */ } finally { poniendose.delete(id); }
}
window.rusty.alAvanceCodigo((id, { base, desde, cola, ...resto }, live) => {
  if (resto.version) ultimas.set(id, resto.version);
  if (!enCode()) return;
  if (actualId === id) {
    if (actual.version !== base) { ponerseAlDia(id); return; }
    const igual = cola.length === 0 && desde === actual.mensajes.length;
    avanzar({ ...resto, mensajes: igual ? actual.mensajes : [...actual.mensajes.slice(0, desde), ...cola] }, live);
  }
  renderSesiones();
});
function avanzar(sesion, live) {
  const cerca = nearBottom();
  const termino = enCurso && !live && !sesion.viva;
  actual = sesion;
  enCurso = live;
  renderMensajes();
  if (termino && sesion.noLeido) leida(sesion.id);
  if (termino) mostrarEscrito(sesion);
  if (termino) speakReply((sesion.mensajes.at(-1)?.bloques ?? []).filter(({ t: clase }) => clase === 'texto').map(({ texto }) => texto).join('\n'));
  if (panelAbierto && panelTipo === 'cambios' && (termino || JSON.stringify(sesion.pr) !== prPintado)) dibujarPanel();
  prPintado = JSON.stringify(sesion.pr);
  updateComposer();
  if (cerca) requestAnimationFrame(toBottom);
}

window.rusty.alAvanceRemoto((estado) => {
  data.remoto = estado;
  renderSesiones();
  if (actual) updateComposer();
});

onRoute(() => {
  if (enCode()) {
    if (pendingNew) {
      pendingNew = false;
      pendingOpen = null;
      showHome();
      updateComposer();
      return;
    }
    const id = pendingOpen ?? actualId;
    pendingOpen = null;
    if (id && (data.codigo?.sesiones ?? []).some((sesion) => sesion.id === id)) {
      // Ya está dibujada: aparece en su lugar, sin esperar a que se vuelva a leer.
      if (id === actualId) queueMicrotask(() => { if (enCode() && id === actualId) volverAlLugar(id); });
      abrirSesion(id);
    }
    else showHome();
    updateComposer();
  } else {
    titleBtn.hidden = true;
    renderSesiones();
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
    if (carpetaNueva && !(esRemota(carpetaNueva) ? conexionDe(carpetaNueva) : (data.codigo?.carpetas ?? []).includes(carpetaNueva))) carpetaNueva = '';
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
