// Pantalla de un chat: los mensajes, y la respuesta de Claude mientras llega.
import { actividad } from './actividad.js';
import { escucharPermiso } from './voz-permiso.js';
import { darGaleria, verAdjunto } from './adjuntos.js';
import { locale, t } from './idioma.js';
import { openArtifact } from './artifacts.js';
import { bienvenidaDuet, INTERNOS } from './duet.js';
import { chatMenu, darPreguntas, menuCompartir } from './chat-actions.js';
import { sendMessage, setConversation, speak, speakReply } from './composer.js';
import { conEnlaces, escapeHtml, renderMarkdown } from './markdown.js';
import { alSalir, attempt, data, esEnvio, findChat, navigate, onData, onRoute, request, route } from './store.js';
import { $, copyText, createDialog, h, icon, iconButton, openMenu, showDialog, toast } from './ui.js';
import { entrar } from './movimiento.js';
import { tandas } from './tandas.js';
import { pintarVelocidad, velocimetro } from './velocimetro.js';

const scroller = $('#app');
const list = $('#messages');
const title = $('#chat-title');

const TOOL_LABELS = {
  web_search: ({ query }) => ['web', `Buscó en la web${query ? `: ${query}` : ''}`],
  web_fetch: ({ url }) => ['web', `Leyó ${url ?? 'una página'}`],
  bash_code_execution: () => ['codigo', 'Ejecutó código'],
  code_execution: () => ['codigo', 'Ejecutó código'],
  text_editor_code_execution: ({ path }) => ['codigo', `Editó ${path ?? 'un archivo'}`],
  duet_tarea: ({ id, titulo }) => ['listo', `${id ? 'Actualizó una tarea' : 'Anotó una tarea'}${titulo ? `: ${titulo}` : ''}`],
  duet_recordatorio: ({ eliminar }) => ['programadas', eliminar ? 'Quitó un recordatorio' : 'Programó un recordatorio'],
  leer_memoria: () => ['biblioteca', 'Consultó tu memoria'],
  buscar_chats: () => ['buscar', 'Buscó en tus chats'],
  duet_nota: ({ olvidar }) => ['nuevo', olvidar ? 'Borró una nota' : 'Guardó una nota'],
  Skill: ({ skill }) => ['plugins', `Usó la Skill ${String(skill ?? '').replace(/^rusty:/, '')}`],
  Read: () => ['archivo', 'Leyó un archivo de la Skill'],
  ToolSearch: () => ['buscar', 'Buscó una herramienta en tus conectores'],
};
const ENDINGS = {
  detenido: 'Detuviste la respuesta.',
  max_tokens: 'La respuesta llegó al largo máximo.',
  vueltas: 'Claude usó muchas herramientas seguidas y frenó acá.',
  refusal: 'Claude no puede ayudar con este pedido. Prueba a plantearlo de otra forma o con otro modelo.',
  model_context_window_exceeded: 'Este chat llegó al largo máximo. Empieza uno nuevo para seguir.',
};

let chat = null;
// Lo último que se dibujó en cada elemento, para redibujar solo lo que cambió.
const drawn = new WeakMap();

/* ---------- Mensajes ---------- */

const plainText = (message) =>
  message.bloques.filter(({ t }) => t === 'texto').map(({ texto }) => texto).join('').trim();

// Junta los bloques que se muestran como una sola pieza.
function groupBlocks(blocks) {
  const groups = [];
  const sources = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    if (block.t === 'texto') {
      const cites = block.citas.map(({ url, titulo }) => {
        if (!sources.includes(url)) sources.push(url);
        return `<a class="cite" href="${escapeHtml(url)}" title="${escapeHtml(titulo)}">${sources.indexOf(url) + 1}</a>`;
      });
      const text = block.texto + cites.join('');
      if (last?.kind === 'text') last.text += text;
      else groups.push({ kind: 'text', text });
    } else if (block.t === 'pensando') {
      if (last?.kind === 'thinking') last.text += `\n\n${block.texto}`;
      else groups.push({ kind: 'thinking', text: block.texto });
    } else if (block.t === 'herramienta') {
      groups.push({ kind: 'tool', ...block, result: null });
    } else if (block.t === 'resultado') {
      const tool = groups.find((group) => group.id === block.para);
      if (tool) tool.result = block;
    } else if (block.t === 'artefacto') {
      groups.push({ kind: 'artifact', ...block });
    }
  }
  return groups.filter((group) => group.kind === 'artifact' || group.kind === 'tool' || group.text.trim());
}

const TIPOS_ARTEFACTO = { html: 'Página · Clic para abrir', react: 'Componente · Clic para abrir', svg: 'Imagen · Clic para abrir', mermaid: 'Diagrama · Clic para abrir', markdown: 'Documento · Clic para abrir', codigo: 'Código · Clic para abrir' };

const createGroup = {
  text: ({ text }) => renderMarkdown(text),
  thinking: ({ text }) =>
    h('details', { class: 'step' }, h('summary', {}, icon('programadas'), h('span', { class: 'clip' }, 'Razonamiento')), renderMarkdown(text)),
  tool: ({ nombre, entrada, result }) => {
    const esMcp = typeof nombre === 'string' && nombre.startsWith('mcp__');
    const [iconId, label] = esMcp
      ? ['plugins', `Usó ${nombre.split('__').slice(2).join('__') || nombre}`]
      : (TOOL_LABELS[nombre] ?? (() => ['plugins', nombre]))(entrada ?? {});
    const code = entrada?.command ?? entrada?.code ?? entrada?.file_text
      ?? (entrada && Object.keys(entrada).length ? JSON.stringify(entrada, null, 2) : '');
    return h(
      'details',
      { class: 'step' },
      h('summary', {}, icon(iconId), h('span', { class: 'clip' }, label), result?.error && h('span', { class: 'step-error' }, 'Falló')),
      h(
        'div',
        { class: 'step-body' },
        code && h('pre', {}, code),
        result?.salida && h('pre', {}, result.salida),
        result?.enlaces?.map(({ url, titulo }) => h('a', { class: 'clip', href: url, target: '_blank', rel: 'noreferrer' }, titulo)),
        result?.error && h('p', {}, `No funcionó (${result.error}).`),
        !result && h('p', {}, 'Sin resultado.'),
      ),
    );
  },
  artifact: (artifact) =>
    h(
      'button',
      { class: 'artifact-card', disabled: !artifact.listo, onclick: () => openArtifact(artifact) },
      icon(artifact.tipo === 'codigo' ? 'codigo' : 'archivo'),
      h(
        'span',
        { class: 'artifact-info' },
        h('b', { class: 'clip', 'data-propio': '' }, artifact.titulo ?? t('Artefacto')),
        h('small', {}, artifact.listo ? (TIPOS_ARTEFACTO[artifact.tipo] ?? 'Clic para abrir') : running() ? `Escribiendo… ${artifact.largo.toLocaleString(locale())} caracteres` : 'Quedó incompleto'),
      ),
    ),
};

const running = () => Boolean(chat?.enCurso);

// Redibuja `parent` para que tenga una pieza por cada item, sin tocar las que siguen igual.
function reconcile(parent, items, create) {
  items.forEach((item, index) => {
    const signature = JSON.stringify(item);
    const old = parent.children[index];
    if (old && drawn.get(old) === signature) return;
    const element = create(item, index);
    drawn.set(element, signature);
    if (!old) return parent.append(element);
    if (old.open) element.open = true;
    old.replaceWith(element);
  });
  while (parent.children.length > items.length) parent.lastElementChild.remove();
}

function fillAssistant(element, message, index) {
  const isLast = index === chat.mensajes.length - 1;
  const live = isLast && running();
  const [body, foot] = element.children;
  const groups = groupBlocks(message.bloques);
  reconcile(body, groups, (group) => createGroup[group.kind](group));

  const text = plainText(message);
  const working = live && groups.at(-1)?.kind !== 'text';
  const ending = message.error ?? ENDINGS[message.fin];
  reconcile(foot, [{ live, working, ending, isLast, valor: message.valor, text: live ? '' : text }], () => {
    if (live) return h('div', {}, working && h('p', { class: 'working' }, actividad('pensar', t), 'Pensando…'));
    const copyButton = iconButton('copiar', 'Copiar', () => copyText(text, copyButton));
    return h(
      'div',
      {},
      ending && h('p', { class: `ending${message.error ? ' error' : ''}` }, ending),
      h(
        'div',
        { class: 'actions' },
        text && copyButton,
        text && iconButton('voz', 'Leer en voz alta', () => (speechSynthesis.speaking ? speechSynthesis.cancel() : speak(text))),
        text && valorar(message, index, 'bien', 'Buena respuesta'),
        text && valorar(message, index, 'mal', 'Mala respuesta'),
        isLast && !chat.mensajes[index - 1]?.interno && iconButton('repetir', 'Reintentar', () => resend(index - 1)),
        isLast && ['max_tokens', 'vueltas'].includes(message.fin) &&
          h('button', { class: 'btn-quiet', onclick: () => sendMessage({ id: chat.id, texto: 'Continúa desde donde quedaste.' }) }, 'Continuar'),
      ),
    );
  });
}

const valorar = (message, index, valor, nombre) => h('button', {
  class: 'icon-btn', title: nombre, ariaLabel: nombre, 'aria-pressed': String(message.valor === valor),
  onclick: async () => {
    const nuevo = message.valor === valor ? null : valor;
    const { id } = chat;
    if ((await attempt('chat:valorar', { id, indice: index, valor: nuevo })) === undefined || chat?.id !== id) return;
    chat.mensajes[index].valor = nuevo;
    render();
    if (nuevo) toast('Tu valoración queda en esta computadora: no se envía a nadie.');
  },
}, icon(valor));

function createUser(message, index) {
  // Lo que pidió Clawst a la hora programada no lo escribió la persona: se ve como un separador.
  if (message.interno) return h('article', { class: 'message interno' }, h('span', {}, INTERNOS[message.interno] ?? 'Automático'));
  const copyButton = iconButton('copiar', 'Copiar', () => copyText(message.texto, copyButton));
  const element = h(
    'article',
    { class: 'message user' },
    message.adjuntos.length > 0 && h('div', { class: 'attached' }, message.adjuntos.map(verAdjunto)),
    message.texto && h('div', { class: 'bubble' }, conEnlaces(message.texto)),
    h('div', { class: 'actions' }, message.texto && copyButton, iconButton('nuevo', 'Editar', () => editMessage(element, message, index))),
  );
  return element;
}

function editMessage(element, message, index) {
  if (running()) return toast('Espera a que termine la respuesta, o detenla.');
  const field = h('textarea', { class: 'field', value: message.texto, ariaLabel: 'Editar mensaje' });
  const cancel = () => element.isConnected || editor.replaceWith(element);
  const save = async () => {
    if (!field.value.trim() && message.adjuntos.length === 0) return;
    await sendMessage({ id: chat.id, desde: index, texto: field.value, adjuntos: message.adjuntos });
  };
  const editor = h(
    'div',
    {
      class: 'message editing',
      onkeydown: (event) => {
        if (event.key === 'Escape') cancel();
        if (esEnvio(event)) {
          event.preventDefault();
          save();
        }
      },
    },
    field,
    h(
      'div',
      { class: 'dialog-foot' },
      h('button', { class: 'btn-quiet', onclick: cancel }, 'Cancelar'),
      h('button', { class: 'btn-light', onclick: save }, 'Enviar'),
    ),
  );
  drawn.set(editor, drawn.get(element));
  element.replaceWith(editor);
  field.focus();
}

// Vuelve a pedir la respuesta a un mensaje.
function resend(index) {
  const { texto, adjuntos } = chat.mensajes[index];
  return sendMessage({ id: chat.id, desde: index, texto, adjuntos });
}

/* ---------- Pantalla ---------- */

const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
const aLaVista = () => route().mode === 'chat' && route().view === 'chat' && route().id === chat?.id;
const toBottom = () => { if (aLaVista()) scroller.scrollTop = scroller.scrollHeight; };

// Code se desplaza en el mismo lugar: al volver, el chat sigue por donde iba.
const lugares = new Map(); // id del chat → { alto, desde }, o null si estaba al final
alSalir(({ mode, view, id }) => { if (mode === 'chat' && view === 'chat') lugares.set(id, nearBottom() ? null : { alto: scroller.scrollTop, desde: tanda.desde() }); });

// Un chat largo se dibuja por partes.
const tanda = tandas({ scroller, lista: list, total: () => chat?.mensajes.length ?? 0, aLaVista, pintar: () => render() });
let primero = 0; // qué mensaje es el primero dibujado
darPreguntas(() => (chat?.mensajes ?? []).map((message, index) => ({ texto: message.rol === 'user' && !message.interno ? message.texto : '', traer: () => tanda.traer(index) })).filter(({ texto }) => texto));

const pastilla = velocimetro();
$('#opt-tools').after(pastilla);

function render() {
  pintarVelocidad(pastilla, chat.mensajes, running());
  if (list.firstElementChild?.classList.contains('duet-bienvenida')) list.replaceChildren();
  const desde = tanda.desde();
  const vacia = list.childElementCount === 0;
  if (!vacia) {
    for (let i = primero; i < desde; i += 1) list.firstElementChild?.remove();
    if (desde < primero) list.prepend(...Array.from({ length: primero - desde }, () => h('article')));
  }
  primero = desde;
  const habia = list.childElementCount;
  chat.mensajes.slice(desde).forEach((message, lugar) => {
    const index = desde + lugar;
    const old = list.children[lugar];
    if (message.rol === 'user') {
      const signature = `user ${JSON.stringify(message)}`;
      if (old && drawn.get(old) === signature) return;
      const element = createUser(message, index);
      drawn.set(element, signature);
      if (old) old.replaceWith(element);
      else list.append(element);
      return;
    }
    let element = old;
    if (!old?.classList.contains('assistant')) {
      element = h('article', { class: 'message assistant' }, h('div', { class: 'message-body' }), h('div', { class: 'message-foot' }));
      if (old) old.replaceWith(element);
      else list.append(element);
    }
    fillAssistant(element, message, index);
  });
  if (chat.duet && chat.mensajes.length === 0) { list.replaceChildren(bienvenidaDuet(chat.id)); return; }
  while (list.children.length > chat.mensajes.length - desde) list.lastElementChild.remove();
  if (vacia) entrar(list, { y: 0, duracion: 160 });
  else [...list.children].slice(habia).forEach((element) => entrar(element, { y: 10, duracion: 240 }));
}

function renderTitle() {
  const visible = route().mode === 'chat' && route().view === 'chat' && chat;
  title.hidden = !visible || Boolean(chat.duet);
  $('#btn-compartir').hidden = !visible || Boolean(chat.duet);
  if (visible) title.firstElementChild.textContent = chat.temporal ? t('Incógnito') : (findChat(chat.id)?.titulo ?? chat.titulo);
}

$('#btn-compartir').addEventListener('click', (event) => openMenu(event.currentTarget, menuCompartir({ id: chat.id, titulo: findChat(chat.id)?.titulo ?? chat.titulo })));
title.addEventListener('click', () => {
  const saved = findChat(chat.id);
  if (saved) openMenu(title, chatMenu(saved));
});

function show(next) {
  if (chat?.id !== next.id) { list.replaceChildren(); tanda.abrir(lugares.get(next.id)?.desde); }
  chat = next;
  render();
  renderTitle();
  setConversation(chat, running());
  toBottom();
}

// La pantalla recién cambia cuando se enteran todos.
const mostrarEnSuLugar = (next) => queueMicrotask(() => {
  show(next);
  const lugar = lugares.get(next.id) ?? null;
  if (lugar !== null && aLaVista()) scroller.scrollTop = lugar.alto;
  else tanda.acomodar();
});

window.addEventListener('chat-sent', ({ detail }) => {
  const lugar = chat?.id === detail.id && data.ajustes.bajarAlEnviar === false ? scroller.scrollTop : null;
  show(detail);
  if (lugar !== null) scroller.scrollTop = lugar;
});

onRoute(async ({ mode, view, id }) => {
  if (mode !== 'chat' || view !== 'chat') return renderTitle();
  if (chat?.id === id) return mostrarEnSuLugar(chat);
  const opened = await attempt('chat:abrir', id);
  if (route().id !== id) return;
  if (opened) mostrarEnSuLugar(opened);
  else navigate('home');
});

onData(renderTitle);
darGaleria(() => (aLaVista() ? chat.mensajes.flatMap(({ adjuntos }) => adjuntos ?? []) : []));

// Claude Duet escribió primero: se vuelve a leer el hilo si se está viendo.
window.rusty.alRecargar(async (id) => {
  if (chat?.id !== id) return;
  const next = await request('chat:abrir', id).catch(() => null);
  if (!next || chat?.id !== id) return;
  const follow = nearBottom();
  chat = next;
  render();
  setConversation(chat, running());
  if (follow) toBottom();
});

// Los artefactos que terminan mientras se mira el chat se abren solos, uno por respuesta.
const autoabiertos = new Set();
function abrirTerminado(id, index, message) {
  const listo = message.bloques.filter(({ t: clase, listo: si }) => clase === 'artefacto' && si).at(-1);
  if (!listo || route().view !== 'chat' || route().id !== id) return;
  const marca = `${id} ${index} ${listo.identificador} ${listo.contenido.length}`;
  if (autoabiertos.has(marca)) return;
  autoabiertos.add(marca);
  // En una ventana angosta el panel taparía la respuesta: queda la tarjeta para abrirlo.
  if (window.innerWidth > 960) openArtifact(listo, { foco: false });
}

// Cola de un cuadro: por rápido que llegue el texto, se dibuja una vez por cuadro.
let pending = false;
window.rusty.alAvanzar((id, index, message, live) => {
  if (chat?.id !== id) return;
  chat.mensajes[index] = message;
  abrirTerminado(id, index, message);
  const finished = chat.enCurso && !live;
  chat.enCurso = live;
  if (finished) {
    setConversation(chat, false);
    if (route().view === 'chat') speakReply(plainText(message));
  }
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    const follow = nearBottom();
    render();
    if (follow) toBottom();
  });
});

/* ---------- Permisos de herramientas MCP ---------- */

let permisoAbierto = null;
let cerrarPermisoAbierto = null;
const permisosEnCola = [];

function mostrarPermiso(permiso) {
  if (!permiso) return;
  if (permisoAbierto) {
    permisosEnCola.push(permiso);
    return;
  }
  permisoAbierto = permiso;
  let resuelto = false;
  const responder = async (decision) => {
    if (resuelto) return;
    resuelto = true;
    voz?.soltar();
    try {
      await window.rusty.pedir('permiso:responder', { id: permiso.id, decision });
    } catch {
      // El chat pudo haberse detenido mientras se mostraba el diálogo.
    }
    dialog.close();
  };
  cerrarPermisoAbierto = () => responder('denegar');
  const credencial = permiso.clase === 'credencial';
  const voz = escucharPermiso({ sirve: !credencial, responder: (si) => responder(si ? 'una' : 'denegar') });
  const dialog = createDialog(
    credencial ? 'Permiso para usar una credencial' : 'Permiso para usar una herramienta',
    [
      credencial ? h('p', { class: 'dialog-text' }, 'Claude quiere usar tu credencial «', h('b', { 'data-propio': '' }, permiso.herramienta), '» en ', h('b', { 'data-propio': '' }, permiso.servidor), '. No va a ver su valor.') : h(
        'p',
        { class: 'dialog-text' },
        'Claude quiere usar ',
        h('b', {}, permiso.herramienta),
        ' del conector «',
        permiso.servidor,
        '».',
      ),
      h('pre', { class: 'permiso-entrada' }, JSON.stringify(permiso.entrada ?? {}, null, 2)),
      h('p', { class: 'hint' }, !credencial ? 'Revisa los datos antes de permitir. «Permitir siempre» recuerda esta herramienta en todas las conversaciones.'
        : permiso.clave ? '«Permitir siempre» vale para leer de este sitio en todas las conversaciones.' : 'Este pedido puede cambiar algo en el sitio, así que se pregunta cada vez.'),
      voz?.aviso ?? '',
    ],
    {
      className: 'permiso-dialog',
      footer: [
        h('button', { class: 'btn-quiet danger', onclick: () => responder('denegar') }, 'Denegar'),
        h('button', { class: 'btn-quiet', onclick: () => responder('una') }, 'Permitir una vez'),
        permiso.clave ? h('button', { class: 'btn-light', onclick: () => responder('siempre') }, 'Permitir siempre') : '',
      ],
    },
  );
  dialog.addEventListener('close', () => {
    if (!resuelto) responder('denegar');
    permisoAbierto = null;
    cerrarPermisoAbierto = null;
    const siguiente = permisosEnCola.shift();
    if (siguiente) mostrarPermiso(siguiente);
  });
  showDialog(dialog);
}

window.rusty.alPermiso(mostrarPermiso);
window.rusty.alCerrarPermiso((chatId) => {
  for (let i = permisosEnCola.length - 1; i >= 0; i -= 1) {
    if (permisosEnCola[i].chatId === chatId) permisosEnCola.splice(i, 1);
  }
  if (permisoAbierto?.chatId === chatId) cerrarPermisoAbierto?.();
});
