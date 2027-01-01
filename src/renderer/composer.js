// Cuadro de texto del chat: mensaje, adjuntos, proyecto, modelo y herramientas.
import { alSumarse } from './movimiento.js';
import { readFiles, recibirArchivos, verPendientes } from './adjuntos.js';
import { t } from './idioma.js';
import { attempt, data, esEnvio, findChat, findProject, navigate, onData, onRoute, refresh, request, route } from './store.js';
import { openSettings } from './configuracion.js';
import { newProject } from './projects.js';
import { $, h, icon, iconButton, openMenu, toast } from './ui.js';
import { conectarComandos } from './comandos.js';
import { menusDelChat, skillsConBarra } from './elegidos.js';
import { conCreditos } from './modelo.js';
import { textoAtajo } from './atajos.js';
import { grabarSkill } from './grabar.js';

const box = $('#chat-box');
const input = $('#prompt-chat');
const chips = $('#chips');
const fileInput = $('#file-input');
const sendButton = $('#btn-send');
const stopButton = $('#btn-stop');
const voiceButton = $('#btn-voice');
const projectButton = $('#opt-project');
const modelButton = $('#opt-model');
const toolsButton = $('#opt-tools');
const ghostButton = $('#btn-ghost');
const incognitoButton = $('#titlebar-incognito');
const incognitoMore = $('#incognito-more');

const TOOLS = [
  { id: 'auto', label: 'Cuando hagan falta', detail: 'Usa los plugins si el pedido lo necesita' },
  { id: 'web', label: 'Buscar siempre en la web', detail: 'Busca antes de cada respuesta' },
  { id: 'ninguna', label: 'Sin herramientas', detail: 'Responde solo con lo que sabe' },
];
// Cuándo pide permiso para usar un conector. Lo que puede cambiar algo se pregunta en los dos.
const PERMISOS = [
  { id: 'manual', label: 'Manual', detail: 'Claude pregunta antes de usar cada herramienta de un conector.' },
  { id: 'auto', label: 'Automático', detail: 'Claude usa sin preguntar las herramientas que solo leen, y se detiene a preguntar si pueden cambiar algo.' },
];

const EXTENSIONES = { html: 'html', react: 'jsx', markdown: 'md', svg: 'svg', mermaid: 'mmd' };

let attachments = [];
let uploading = 0;
let sending = false;
let running = false;
// Proyecto y modo temporal del próximo chat; en uno ya empezado manda el chat.
let draftProject = null;
let temporary = false;
// Lo elegido en + para el próximo mensaje.
let investigar = false;
let sinMemoria = false;
let openChat = null;
let incognitoAplicado = null;

/* ---------- Estado de los botones ---------- */

export function updateComposer() {
  const inChat = route().view === 'chat';
  const hasContent = input.value.trim() !== '' || attachments.length > 0;
  stopButton.hidden = !(inChat && running);
  sendButton.hidden = !stopButton.hidden || !hasContent;
  sendButton.disabled = sending || uploading > 0;
  voiceButton.hidden = !sendButton.hidden || !stopButton.hidden;
  const enDuet = inChat && Boolean(openChat?.duet);
  input.placeholder = t(enDuet ? 'Envía un mensaje a Claude Duet' : inChat ? 'Responder' : '¿Cómo puedo ayudarte hoy?');
  input.ariaLabel = input.placeholder;
  $('#pie-ia').textContent = t(enDuet ? 'Claude Duet es una IA y puede cometer errores.' : 'Claude es una IA y puede cometer errores.');

  const projectId = inChat ? (findChat(route().id)?.proyecto ?? openChat?.proyecto) : draftProject;
  projectButton.firstElementChild.textContent = findProject(projectId)?.nombre ?? t('Proyecto o carpeta');

  const { modelo, esfuerzo, herramientas } = data.ajustes;
  const name = (list, id) => list.find((item) => item.id === id)?.nombre ?? id;
  modelButton.replaceChildren(name(data.modelos, modelo), ' ', h('span', { class: 'muted' }, name(data.esfuerzos, esfuerzo)));
  toolsButton.textContent = t((PERMISOS.find(({ id }) => id === data.ajustes.permisoChat) ?? PERMISOS[0]).label);
  toolsButton.title = t('Modo de permiso');
  const avisos = [
    (investigar || herramientas === 'web') && ['Investigación', () => { investigar = false; if (herramientas === 'web') attempt('ajustes:cambiar', { herramientas: 'auto' }); }],
    herramientas === 'ninguna' && ['Sin herramientas', () => attempt('ajustes:cambiar', { herramientas: 'auto' })],
    sinMemoria && ['Sin memoria', () => { sinMemoria = false; }],
  ].filter(Boolean);
  $('#por-mensaje').replaceChildren(...avisos.map(([texto, quitar]) => h('button', { class: 'por-mensaje', title: t('Quitar'), onclick: () => { quitar(); updateComposer(); input.focus(); } }, h('span', {}, texto), icon('cerrar'))));

  const ghost = inChat ? Boolean(openChat?.temporal) : route().view === 'home' && temporary;
  ghostButton.setAttribute('aria-pressed', String(ghost));
  voiceButton.setAttribute('aria-pressed', String(Boolean(data.ajustes.leerRespuestas)));
  document.body.classList.toggle('temporal', ghost);
  if (ghost !== incognitoAplicado) {
    incognitoAplicado = ghost;
    // El tema visible se resuelve en renderer.js (oscuro forzado); el marco de la
    // ventana y los botones nativos se pintan claros desde main.js.
    window.dispatchEvent(new CustomEvent('rusty-tema'));
    window.rusty.incognito?.(ghost);
  }
}

export function setConversation(chat, isRunning) {
  openChat = chat;
  running = isRunning;
  updateComposer();
}

/* ---------- Adjuntos ---------- */

const adjuntosNuevos = alSumarse(10);
adjuntosNuevos([]);
function renderChips() {
  chips.replaceChildren(...verPendientes(attachments, uploading > 0, (file) => {
    attachments = attachments.filter((other) => other !== file);
    renderChips();
  }));
  adjuntosNuevos(attachments.map((file, i) => [file, chips.children[i]]), { y: 6 });
  updateComposer();
}

// Adjuntos que llegan desde el menú (Abrir archivo…).
export function addAttachments(files) {
  if (!Array.isArray(files) || files.length === 0) return;
  attachments.push(...files);
  renderChips();
  input.focus();
}

async function addFiles(files) {
  if (files.length === 0) return;
  uploading += 1;
  renderChips();
  const saved = await readFiles(files);
  uploading -= 1;
  attachments.push(...saved);
  renderChips();
  input.focus();
}

// El contenido del artefacto va como un archivo más del mensaje.
async function adjuntarArtefacto(id) {
  const artefacto = await attempt('artefacto:abrir', id);
  if (artefacto) addFiles([new File([artefacto.contenido], `${artefacto.titulo.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'artefacto'}.${EXTENSIONES[artefacto.tipo] ?? 'txt'}`)]);
}

fileInput.addEventListener('change', async () => {
  const files = [...fileInput.files];
  fileInput.value = '';
  await addFiles(files);
});

// Se puede soltar un archivo en cualquier lugar de la pantalla de chat.
recibirArchivos(input, () => route().mode === 'chat' && ['home', 'chat'].includes(route().view), addFiles);

/* ---------- Enviar ---------- */

// Envía un mensaje y abre su chat. Devuelve true si salió.
export async function sendMessage(message) {
  const result = await attempt('chat:enviar', message);
  if (result?.faltaClave) {
    openSettings('Para que Claude responda, inicia sesión con tu suscripción de Claude Code o guarda una clave de la API.');
    return false;
  }
  if (!result) return false;
  // Antes de esperar nada: una respuesta rápida puede terminar en el medio, y esta copia la pisaría.
  window.dispatchEvent(new CustomEvent('chat-sent', { detail: result.chat }));
  await refresh();
  navigate('chat', result.chat.id);
  return true;
}

async function submit() {
  if (sendButton.hidden || sendButton.disabled) return;
  const inChat = route().view === 'chat';
  const texto = input.value;
  const files = attachments;
  sending = true;
  updateComposer();
  const sent = await sendMessage({
    texto, adjuntos: files, investigar, sinMemoria,
    ...(inChat ? { id: route().id } : { proyecto: draftProject, temporal: temporary }),
  });
  sending = false;
  if (sent) {
    if (input.value === texto) input.value = '';
    attachments = attachments.filter((file) => !files.includes(file));
    draftProject = null;
    temporary = false;
    investigar = false;
    sinMemoria = false;
  }
  renderChips();
  input.focus();
}

// Antes que el Enter que envía: «/» abre las Skills.
conectarComandos(input, skillsConBarra);
input.addEventListener('focus', () => { if (data.variante !== 'distribuible') input.placeholder = t('Escribe / para ver las Skills'); });
input.addEventListener('blur', () => updateComposer());
input.addEventListener('input', updateComposer);
input.addEventListener('keydown', (event) => {
  if (!esEnvio(event)) return;
  event.preventDefault();
  submit();
});
sendButton.addEventListener('click', submit);
stopButton.addEventListener('click', () => attempt('chat:detener', route().id));

// Deja un texto listo para enviar (ideas de Explorar, chat nuevo de un proyecto).
export function startDraft({ text, project = null } = {}) {
  draftProject = project;
  if (text !== undefined) input.value = text;
  navigate('home');
  input.focus();
}

/* ---------- Menús ---------- */

$('#btn-add').addEventListener('click', (event) =>
  openMenu(event.currentTarget, [
    { label: 'Agregar archivos o fotos', icon: 'archivo', shortcut: textoAtajo('subir'), action: () => fileInput.click() },
    ...(data.artefactos.length ? [{ label: 'Artefactos', icon: 'biblioteca', submenu: [
      { heading: 'Adjuntar un artefacto' },
      ...data.artefactos.slice(0, 12).map((artefacto) => ({ label: artefacto.titulo, propio: true, action: () => adjuntarArtefacto(artefacto.id) })),
      'hr', { label: 'Volver', back: true },
    ] }] : []),
    { label: 'Investigación', icon: 'explorar', checked: investigar || data.ajustes.herramientas === 'web', detail: 'Busca en la web antes de responder este mensaje', action: () => {
      if (data.ajustes.herramientas === 'web') attempt('ajustes:cambiar', { herramientas: 'auto' });
      investigar = !(investigar || data.ajustes.herramientas === 'web');
      updateComposer();
    } },
    ...(data.ajustes.usarMemoria !== false && !temporary && !openChat?.temporal ? [{ label: 'Memoria', icon: 'biblioteca', checked: !sinMemoria, detail: 'Usa tus recuerdos y tus otros chats en este mensaje', action: () => { sinMemoria = !sinMemoria; updateComposer(); } }] : []),
    { label: 'Elegir proyecto', icon: 'proyectos', action: () => openProjectMenu() },
    { label: 'Agregar carpeta…', icon: 'carpeta', action: async () => { const project = await importFolder(); if (project) chooseProject(project.id); } },
    ...(data.variante === 'distribuible' ? [] : [{ label: 'Grabar una Skill', icon: 'grabar', action: grabarSkill }]),
    ...menusDelChat(),
    { label: 'Herramientas', icon: 'ajustes', submenu: [
      { heading: 'Herramientas' },
      ...TOOLS.map(({ id, label, detail }) => ({ label, detail, checked: id === data.ajustes.herramientas, action: () => attempt('ajustes:cambiar', { herramientas: id }) })),
      'hr', { label: 'Volver', back: true },
    ] },
    'hr',
    { label: 'Administrar plugins', icon: 'plugins', action: () => navigate('plugins') },
  ]),
);

async function chooseProject(id) {
  if (route().view === 'chat') {
    // Un chat temporal no figura en la lista guardada: se actualiza también acá.
    if ((await attempt('chat:cambiar', { id: route().id, proyecto: id })) !== undefined && openChat) openChat.proyecto = id;
  } else {
    draftProject = id;
  }
  updateComposer();
}

function openProjectMenu() {
  const inChat = route().view === 'chat';
  const chosen = (inChat ? (findChat(route().id)?.proyecto ?? openChat?.proyecto) : draftProject) ?? null;
  openMenu(projectButton, [
    ...(data.proyectos.length ? [
      { buscar: 'Buscar proyectos' },
      { label: 'Sin proyecto', checked: chosen === null, action: () => chooseProject(null) },
      ...data.proyectos.map(({ id, nombre }) => ({ label: nombre, propio: true, filtra: true, checked: chosen === id, action: () => chooseProject(id) })),
    ] : [{ nota: 'Aún no hay proyectos.' }]),
    'hr',
    {
      label: 'Nuevo proyecto…',
      icon: 'mas',
      action: async () => {
        const project = await newProject();
        if (project) chooseProject(project.id);
      },
    },
    {
      label: 'Elegir una carpeta…',
      icon: 'carpeta',
      action: async () => {
        const project = await importFolder();
        if (project) chooseProject(project.id);
      },
    },
  ]);
}

export async function importFolder() {
  const result = await attempt('proyecto:carpeta');
  if (!result) return null;
  await refresh();
  const { proyecto, omitidos } = result;
  toast(`Copié ${proyecto.archivos.length} archivos a «${proyecto.nombre}»${omitidos ? ` y omití ${omitidos}` : ''}.`);
  return proyecto;
}

projectButton.addEventListener('click', openProjectMenu);

modelButton.addEventListener('click', () =>
  openMenu(modelButton, [
    { heading: 'Modelo' },
    ...data.modelos.map(({ id, nombre, detalle }) => ({
      label: nombre, detail: conCreditos(id) ? 'Requiere créditos de uso' : detalle, checked: id === data.ajustes.modelo,
      action: () => attempt('ajustes:cambiar', { modelo: id }),
    })),
    'hr',
    { label: 'Esfuerzo', shortcut: t(data.esfuerzos.find(({ id }) => id === data.ajustes.esfuerzo)?.nombre), submenu: [
      { heading: 'Esfuerzo' },
      ...data.esfuerzos.map(({ id, nombre }) => ({
        label: nombre, checked: id === data.ajustes.esfuerzo,
        action: () => attempt('ajustes:cambiar', { esfuerzo: id }),
      })),
      'hr', { label: 'Volver', back: true },
    ] },
    ...(data.modelos.some(({ id }) => conCreditos(id)) && data.ajustes.modoAcceso !== 'api' ? [
      { label: 'Comprar créditos', icon: 'web', action: () => request('sistema:abrir', { que: 'url', url: 'https://claude.ai/settings/usage' }).catch((error) => toast(error.message)) },
      { nota: 'Fable está incluido en los planes Max y Ultra, o disponible con créditos de uso en el plan Pro.' },
    ] : []),
  ]),
);

toolsButton.addEventListener('click', () =>
  openMenu(toolsButton, PERMISOS.map(({ id, label, detail }) => ({
    label, detail, checked: id === (data.ajustes.permisoChat ?? 'manual'),
    action: () => attempt('ajustes:cambiar', { permisoChat: id }),
  }))),
);

/* ---------- Voz ---------- */

// Electron no trae reconocimiento de voz: se abre el dictado de Windows sobre el mensaje.
export function dictar() {
  const campo = $(`#prompt-${route().mode}`);
  campo.focus();
  attempt('sistema:dictar');
}
$('#btn-dictate').addEventListener('click', dictar);

const voiceOn = () => Boolean(data.ajustes.leerRespuestas);

voiceButton.addEventListener('click', async () => {
  const activar = !voiceOn();
  if (!activar) speechSynthesis.cancel();
  await attempt('ajustes:cambiar', { leerRespuestas: activar });
  toast(activar ? 'Voy a leer las respuestas en voz alta.' : 'Ya no leo las respuestas en voz alta.');
});

export function speak(text) {
  speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(text);
  const voces = speechSynthesis.getVoices();
  speech.voice = voces.find(({ name }) => name === data.ajustes.vozLectura) ?? voces.find(({ lang }) => lang.startsWith('es')) ?? null;
  speech.lang = speech.voice?.lang ?? 'es';
  speech.rate = Number(data.ajustes.velocidadVoz) || 1;
  speechSynthesis.speak(speech);
}

export const speakReply = (text) => {
  if (voiceOn()) speak(text);
};

/* ---------- Chat temporal y pantallas ---------- */

ghostButton.addEventListener('click', () => {
  if (route().view === 'home') {
    temporary = !temporary;
    updateComposer();
  } else {
    temporary = true;
    navigate('home');
  }
  input.focus();
});

// Salir del modo incógnito: se descarta la sesión temporal y se vuelve al inicio normal.
export function salirDeIncognito() {
  temporary = false;
  openChat = null;
  navigate('home');
  input.focus();
}

incognitoButton.addEventListener('click', salirDeIncognito);

incognitoMore?.addEventListener('click', () => {
  request('sistema:abrir', { que: 'url', url: 'https://support.claude.com/es/articles/12260368-usar-chats-incognito' })
    .catch((error) => toast(error.message));
});

onRoute(({ mode, view }) => {
  if (mode !== 'chat') {
    // El modo Código no tiene incógnito: se deja el chat temporal al volver.
    temporary = false;
    openChat = null;
    updateComposer();
    return;
  }
  const slot = view === 'chat' ? $('#slot-chat') : $('#slot-home');
  if (box.parentElement !== slot) slot.append(box);
  if (view !== 'chat') openChat = null;
  updateComposer();
});
onData(() => {
  if (!findProject(draftProject)) draftProject = null;
  updateComposer();
});
