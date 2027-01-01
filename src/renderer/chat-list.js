// Fijados y Recientes de la barra lateral.
import { abrirDividida } from './dividida.js';
import { chatMenu } from './chat-actions.js';
import { alSumarse, reordenar } from './movimiento.js';
import { data, navigate, request, onData, onRoute, route } from './store.js';
import { $, h, iconButton, openMenu } from './ui.js';

const STORAGE_KEY = 'secciones';
const SECTIONS = {
  pinned: { button: $('#btn-pinned'), list: $('#list-pinned'), chats: () => data.chats.filter(({ fijado }) => fijado), empty: 'Fija un chat para tenerlo a mano' },
  recent: { button: $('#btn-recent'), list: $('#list-recent'), chats: () => data.chats.filter(({ fijado, archivado }) => !fijado && !archivado), empty: 'Todavía no hay chats' },
};
const dot = $('#unread-dot');
// Como en la oficial, «Fijados» arranca colapsado; la persona lo abre si lo necesita.
const open = { pinned: false, recent: true, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') };

// «No leído» se guarda con el chat. Se borra al abrirlo, o si termina de responder mientras se mira.
const leer = (id) => request('chat:cambiar', { id, noLeido: false }).catch(() => {});
const mirando = () => (route().mode === 'chat' && route().view === 'chat' ? data.chats.find(({ id }) => id === route().id) : null);
let wasRunning = new Set();
const chatsNuevos = alSumarse();

function createRow(chat) {
  const current = route().mode === 'chat' && route().view === 'chat' && route().id === chat.id;
  const more = iconButton('puntos', `Opciones de ${chat.titulo}`, () => openMenu(more, chatMenu(chat)), 'row-more');
  return h(
    'li',
    {
      class: 'chat-row',
      oncontextmenu: (event) => {
        event.preventDefault();
        openMenu({ x: event.clientX, y: event.clientY }, chatMenu(chat));
      },
    },
    h(
      'button',
      { class: 'side-item', 'data-chat': chat.id, 'aria-current': current ? 'page' : null, onclick: (event) => (event.altKey ? abrirDividida('chat', chat.id) : navigate('chat', chat.id)) },
      h('span', { class: 'clip', title: chat.titulo, 'data-propio': '' }, chat.titulo),
      chat.enCurso ? h('span', { class: 'marca-fila' }, h('span', { class: 'spinner', ariaLabel: 'Respondiendo' })) : chat.noLeido && h('span', { class: 'marca-fila' }, h('span', { class: 'side-dot', ariaLabel: 'Respuesta nueva' })),
    ),
    more,
  );
}

function render() {
  const running = new Set(data.chats.filter(({ enCurso }) => enCurso).map(({ id }) => id));
  const abierto = mirando();
  if (abierto?.noLeido && wasRunning.has(abierto.id) && !running.has(abierto.id)) {
    abierto.noLeido = false;
    leer(abierto.id);
  }
  wasRunning = running;

  for (const [name, { button, list, chats, empty }] of Object.entries(SECTIONS)) {
    const rows = chats();
    button.setAttribute('aria-expanded', String(open[name]));
    list.hidden = !open[name];
    reordenar(list, 'data-chat', rows.map(({ id }) => id), () => list.replaceChildren(...(rows.length ? rows.map(createRow) : [h('li', { class: 'list-empty' }, empty)])));
  }
  chatsNuevos([...document.querySelectorAll('[data-chat]')].map((fila) => [fila.dataset.chat, fila.parentElement]), { y: -8 });
  dot.hidden = open.recent || !data.chats.some(({ noLeido, fijado, archivado }) => noLeido && !fijado && !archivado);
}

for (const [name, { button }] of Object.entries(SECTIONS)) {
  button.addEventListener('click', () => {
    open[name] = !open[name];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(open));
    render();
  });
}

onRoute(() => {
  const abierto = mirando();
  if (abierto?.noLeido && !abierto.enCurso) {
    abierto.noLeido = false;
    leer(abierto.id);
  }
  render();
});
onData(render);
