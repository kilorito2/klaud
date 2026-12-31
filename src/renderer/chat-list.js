// Fijados y Recientes de la barra lateral.
import { abrirDividida } from './dividida.js';
import { chatMenu } from './chat-actions.js';
import { data, navigate, onData, onRoute, route } from './store.js';
import { $, h, iconButton, openMenu } from './ui.js';

const STORAGE_KEY = 'secciones';
const SECTIONS = {
  pinned: { button: $('#btn-pinned'), list: $('#list-pinned'), chats: () => data.chats.filter(({ fijado }) => fijado), empty: 'Fija un chat para tenerlo a mano' },
  recent: { button: $('#btn-recent'), list: $('#list-recent'), chats: () => data.chats.filter(({ fijado }) => !fijado), empty: 'Todavía no hay chats' },
};
const dot = $('#unread-dot');
// Como en la oficial, «Fijados» arranca colapsado; la persona lo abre si lo necesita.
const open = { pinned: false, recent: true, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') };

// Chats que terminaron de responder mientras se miraba otra cosa.
const unread = new Set();
let wasRunning = new Set();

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
      { class: 'side-item', 'aria-current': current ? 'page' : null, onclick: (event) => (event.altKey ? abrirDividida('chat', chat.id) : navigate('chat', chat.id)) },
      h('span', { class: 'clip', title: chat.titulo, 'data-propio': '' }, chat.titulo),
      chat.enCurso ? h('span', { class: 'spinner', ariaLabel: 'Respondiendo' }) : unread.has(chat.id) && h('span', { class: 'side-dot', ariaLabel: 'Respuesta nueva' }),
    ),
    more,
  );
}

function render() {
  const running = new Set(data.chats.filter(({ enCurso }) => enCurso).map(({ id }) => id));
  for (const id of wasRunning) if (!running.has(id)) unread.add(id);
  wasRunning = running;
  if (route().mode === 'chat' && route().view === 'chat') unread.delete(route().id);

  for (const [name, { button, list, chats, empty }] of Object.entries(SECTIONS)) {
    const rows = chats();
    button.setAttribute('aria-expanded', String(open[name]));
    list.hidden = !open[name];
    list.replaceChildren(...(rows.length ? rows.map(createRow) : [h('li', { class: 'list-empty' }, empty)]));
  }
  dot.hidden = open.recent || ![...unread].some((id) => data.chats.some((chat) => chat.id === id));
}

for (const [name, { button }] of Object.entries(SECTIONS)) {
  button.addEventListener('click', () => {
    open[name] = !open[name];
    localStorage.setItem(STORAGE_KEY, JSON.stringify(open));
    render();
  });
}

onRoute(render);
onData(render);
