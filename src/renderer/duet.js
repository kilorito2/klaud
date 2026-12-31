// Claude Duet: las solapas del hilo, la lista de tareas, lo creado y los ajustes.
import { createThumbnail } from './artifacts.js';
import { locale, t } from './idioma.js';
import { attempt, data, forget, navigate, refresh, request } from './store.js';
import { $, confirmDialog, formDialog, h, icon, iconButton, openMenu, toast } from './ui.js';

// Cómo se ve en el hilo cada mensaje que mandó Rusty a la hora programada.
export const INTERNOS = { resumen: 'Resumen de la mañana', revision: 'Revisión', recordatorio: 'Recordatorio' };
const SOLAPAS = [['chat', 'Chat'], ['tareas', 'Tareas'], ['creado', 'Creado'], ['ajustes', 'Ajustes']];
const REPETIR = { no: 'Una vez', diaria: 'Todos los días', semanal: 'Todas las semanas', mensual: 'Todos los meses' };
const cuando = (ms) => new Date(ms).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const distribuible = () => data.variante === 'distribuible';

async function pedir(canal, valor) {
  const resultado = await attempt(canal, valor);
  if (resultado !== undefined) await refresh();
  return resultado;
}

export function barraDuet(actual) {
  const esperan = data.duet.tareas.filter(({ estado }) => estado === 'espera').length;
  return h('div', { class: 'duet-cabecera' },
    h('b', {}, icon('duet'), h('span', {}, 'Claude Duet'), data.duet.pausado && h('span', { class: 'badge' }, 'En pausa')),
    h('div', { class: 'lib-tabs', role: 'tablist' }, SOLAPAS.map(([id, label]) => h('button', {
      class: 'lib-tab', role: 'tab', 'aria-selected': String(id === actual), onclick: () => navigate('duet', id === 'chat' ? undefined : id),
    }, h('span', {}, label), id === 'tareas' && esperan > 0 && h('span', { class: 'duet-cuenta', title: 'Te esperan' }, String(esperan))))));
}

const IDEAS = [
  ['Organizar mi semana', 'Ayudame a organizar la semana. Preguntame qué tengo pendiente y armá las tareas.'],
  ['Recordarme algo', 'Quiero que me recuerdes algo. Preguntame qué y cuándo.'],
  ['Contarte cómo trabajo', 'Te cuento cómo trabajo y qué me importa, para que lo tengas en cuenta siempre. Haceme preguntas de a una.'],
  ['Seguir un proyecto', 'Quiero que sigas un proyecto conmigo. Preguntame de qué se trata y armá los próximos pasos.'],
];

export function bienvenidaDuet() {
  return h('div', { class: 'duet-bienvenida' },
    icon('duet'),
    h('h2', {}, '¿Por dónde empezamos?'),
    h('p', {}, 'Este es un único hilo que sigue siempre. Contame qué tenés entre manos: armo tareas, guardo lo importante y te escribo a la hora que haga falta.'),
    h('div', { class: 'duet-ideas' }, IDEAS.map(([label, texto]) => h('button', {
      class: 'btn-quiet',
      onclick: () => {
        const campo = $('#prompt-chat');
        campo.value = t(texto);
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        campo.focus();
      },
    }, label))));
}

/* ---------- Presentación ---------- */

function presentacion() {
  const punto = (icono, titulo, texto) => h('li', {}, icon(icono), h('div', {}, h('b', {}, titulo), h('p', {}, texto)));
  const empezar = h('button', {
    class: 'btn-light',
    onclick: async () => {
      empezar.disabled = true;
      if ((await pedir('duet:activar')) !== undefined) navigate('duet');
      empezar.disabled = false;
    },
  }, 'Empezar');
  return [
    h('section', { class: 'duet-presentacion' },
      icon('duet'),
      h('h1', {}, 'Claude Duet'),
      h('p', { class: 'duet-lema' }, 'Un Claude que sigue tus cosas en un solo hilo y te escribe primero cuando hace falta.'),
      h('ul', {},
        punto('listo', 'Tareas compartidas', 'Las que lleva Claude, las que te esperan y las que guardaste. Solo vos las das por hechas.'),
        punto('programadas', 'Resumen de la mañana, revisiones y recordatorios', 'Te escribe a la hora que elijas y revisa tus conectores cada tantas horas. Si no hay nada nuevo, no te molesta.'),
        punto('plugins', 'Con tus conectores', 'Cuando trabaja solo, solo lee lo que ya autorizaste siempre. Lo demás queda esperando tu visto bueno.')),
      h('div', { class: 'duet-aviso' },
        h('p', {}, 'Funciona mientras Rusty está abierto, aunque sea en la bandeja: con la computadora apagada no trabaja. ' + (distribuible() ? 'El resumen y las revisiones gastan de tu clave de la API aunque no estés escribiendo, y podés pausarlos o apagarlos en Ajustes.' : 'El resumen y las revisiones usan tu plan aunque no estés escribiendo, y podés pausarlos o apagarlos en Ajustes.')),
        !distribuible() && h('p', {}, 'Es una versión local. El Claude Duet de Anthropic vive en tu cuenta, trabaja en la nube y no comparte datos con este. ',
          h('button', { class: 'btn-link', onclick: () => abrir('https://claude.ai/duet') }, 'Abrir claude.ai/duet'))),
      empezar),
  ];
}

const abrir = (url) => request('sistema:abrir', { que: 'url', url }).catch((error) => toast(error.message));

/* ---------- Tareas ---------- */

let verHechas = false;

async function editarTarea(tarea) {
  const valores = await formDialog(tarea ? 'Editar tarea' : 'Nueva tarea', [
    { name: 'titulo', label: 'Qué hay que hacer', value: tarea?.titulo, required: true },
    { name: 'detalle', label: 'Detalle', value: tarea?.detalle, long: true },
  ], 'Guardar');
  if (valores) pedir('duet:tarea', { id: tarea?.id, ...valores });
}

function hablarDe(tarea) {
  navigate('duet');
  const campo = $('#prompt-chat');
  campo.value = `${t('Sobre la tarea')} «${tarea.titulo}»: `;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  campo.focus();
}

function filaTarea(tarea) {
  const pasar = (estado) => pedir('duet:tarea', { id: tarea.id, estado });
  const hecha = tarea.estado === 'hecha';
  const mas = iconButton('puntos', 'Opciones de la tarea', () => openMenu(mas, [
    ...(hecha ? [] : [{ label: 'Hablarlo con Claude', icon: 'espera', action: () => hablarDe(tarea) }]),
    { label: 'Editar', icon: 'nuevo', action: () => editarTarea(tarea) },
    ...(tarea.estado === 'activa' ? [{ label: 'Guardar para después', icon: 'programadas', action: () => pasar('guardada') }] : [{ label: 'Pasar a activas', icon: 'play', action: () => pasar('activa') }]),
    'hr',
    { label: 'Eliminar', icon: 'papelera', danger: true, action: () => pedir('duet:tarea', { id: tarea.id, borrar: true }) },
  ]));
  return h('li', { class: `duet-tarea${hecha ? ' hecha' : ''}` },
    h('input', { type: 'checkbox', class: 'check', checked: hecha, ariaLabel: 'Marcar como hecha', onchange: () => pasar(hecha ? 'activa' : 'hecha') }),
    h('div', { 'data-propio': '' }, h('b', {}, tarea.titulo), tarea.detalle && h('p', {}, tarea.detalle)),
    mas);
}

function tareas() {
  const de = (estado) => data.duet.tareas.filter((t) => t.estado === estado);
  const grupo = (titulo, lista) => lista.length > 0 && [h('h2', {}, titulo), h('ul', { class: 'duet-tareas' }, lista.map(filaTarea))];
  const { recordatorios } = data.duet;
  const hechas = de('hecha');
  const vacio = data.duet.tareas.length === 0 && recordatorios.length === 0;
  return [
    h('div', { class: 'duet-acciones' }, h('button', { class: 'btn-light', onclick: () => editarTarea() }, 'Nueva tarea')),
    vacio && h('p', { class: 'empty' }, 'Todavía no hay tareas. Contale a Claude en el chat qué tenés pendiente, o agregá una.'),
    grupo('Te esperan', de('espera')),
    grupo('Activas', de('activa')),
    grupo('Guardadas para después', de('guardada')),
    recordatorios.length > 0 && [h('h2', {}, 'Recordatorios y rutinas'), h('ul', { class: 'duet-tareas' }, [...recordatorios].sort((a, b) => a.cuando - b.cuando).map((r) => h('li', { class: 'duet-tarea' },
      icon('programadas'), h('div', {}, h('b', { 'data-propio': '' }, r.texto), h('p', {}, h('span', {}, REPETIR[r.repetir]), ' · ', h('span', {}, cuando(r.cuando)))),
      iconButton('papelera', 'Eliminar recordatorio', () => pedir('duet:quitar', { recordatorio: r.id })))))],
    hechas.length > 0 && h('details', { class: 'duet-hechas', open: verHechas, ontoggle: (e) => { verHechas = e.target.open; } },
      h('summary', {}, 'Historial'), h('ul', { class: 'duet-tareas' }, hechas.map(filaTarea))),
  ];
}

/* ---------- Creado y ajustes ---------- */

function creado() {
  const lista = data.artefactos.filter(({ chat }) => chat === data.duet.chat);
  return lista.length === 0
    ? [h('p', { class: 'empty' }, 'Acá quedan los informes, páginas y documentos que hagan juntos en este hilo.')]
    : [h('div', { class: 'library' }, lista.map((artefacto, i) => h('div', { class: 'library-item' }, createThumbnail(artefacto, i < 40, true))))];
}

function ajustes() {
  const duet = data.duet;
  const fila = (titulo, detalle, control) => h('div', { class: 'cfg-row' },
    h('div', { class: 'cfg-row-main' }, h('div', { class: 'cfg-row-titulo' }, titulo), detalle && h('div', { class: 'cfg-row-desc' }, detalle)), h('div', { class: 'cfg-row-ctl' }, control));
  const interruptor = (activo, etiqueta, accion) => h('button', { class: `cfg-switch${activo ? ' on' : ''}`, role: 'switch', 'aria-checked': String(activo), 'aria-label': etiqueta, onclick: accion }, h('span', { class: 'cfg-knob' }));
  const cambiar = (cambios) => pedir('duet:cambiar', cambios);
  const reglas = h('textarea', { class: 'field', rows: 5, value: duet.reglas, ariaLabel: 'Reglas', placeholder: 'Por ejemplo: los viernes no me propongas nada nuevo.', onchange: () => cambiar({ reglas: reglas.value }) });
  return [
    duet.ultimoError && h('p', { class: 'form-error', role: 'alert' }, h('span', {}, 'La última vez que quiso escribirte falló: '), h('span', {}, duet.ultimoError)),
    fila('Pausar todo', 'Corta el resumen, las revisiones y los recordatorios. Podés seguir conversando.', interruptor(duet.pausado, 'Pausar todo', () => cambiar({ pausado: !duet.pausado }))),
    fila('Resumen de la mañana', 'Qué hay para hoy, qué espera respuesta y las prioridades.', [
      h('input', { type: 'time', class: 'field duet-hora', value: duet.resumen.hora, ariaLabel: 'Hora del resumen', disabled: !duet.resumen.activo, onchange: (e) => e.target.value && cambiar({ resumen: { hora: e.target.value } }) }),
      interruptor(duet.resumen.activo, 'Resumen de la mañana', () => cambiar({ resumen: { activo: !duet.resumen.activo } }))]),
    fila('Revisiones', 'Mira los conectores autorizados y las tareas abiertas, y te escribe solo si hay algo nuevo. Cada una cuenta para tu uso.',
      h('span', { class: 'cfg-select-wrap caja' }, h('select', { class: 'cfg-select', ariaLabel: 'Revisiones', onchange: (e) => cambiar({ revisiones: Number(e.target.value) }) },
        [[0, 'Nunca'], [2, 'Cada 2 horas'], [4, 'Cada 4 horas'], [6, 'Cada 6 horas'], [12, 'Cada 12 horas']].map(([valor, texto]) => h('option', { value: valor, selected: valor === duet.revisiones }, texto))))),
    h('p', { class: 'hint' }, duet.proxima ? h('span', {}, `Próxima vez: ${cuando(duet.proxima)}.`) : h('span', {}, 'No hay nada programado.'), ' ',
      h('span', {}, 'Las horas de silencio de Configuración → Notificaciones frenan el resumen y las revisiones, no los recordatorios.')),
    h('h2', {}, 'Reglas'),
    h('p', { class: 'hint' }, 'Lo que Claude tiene que respetar siempre en este hilo.'), reglas,
    h('h2', {}, 'Lo que recuerda'),
    duet.notas.length === 0
      ? h('p', { class: 'hint' }, 'Todavía nada. Claude guarda acá lo que le contás y conviene recordar.')
      : h('ul', { class: 'duet-tareas' }, duet.notas.map((nota) => h('li', { class: 'duet-tarea' }, h('div', { 'data-propio': '' }, h('p', {}, nota.texto)), iconButton('papelera', 'Olvidar', () => pedir('duet:quitar', { nota: nota.id }))))),
    h('h2', {}, 'Apagar'),
    fila('Apagar y borrar todo', 'Elimina la conversación, las tareas, las notas y los recordatorios. Lo creado queda en Tu biblioteca.', h('button', {
      class: 'btn-danger',
      onclick: async () => {
        if (!(await confirmDialog('Apagar Claude Duet', 'Se van a eliminar la conversación, las tareas, las notas y los recordatorios. No se puede deshacer.', 'Apagar y borrar'))) return;
        const { chat } = data.duet;
        if ((await pedir('duet:apagar')) === undefined) return;
        forget('chat', chat);
        navigate('duet');
      },
    }, 'Apagar y borrar')),
  ];
}

const PANTALLAS = { tareas, creado, ajustes };

export function duetPage(id) {
  if (!data.duet.activo) return presentacion();
  const solapa = PANTALLAS[id] ? id : 'tareas';
  return [barraDuet(solapa), h('div', { class: 'duet-pagina' }, PANTALLAS[solapa]().flat(3).filter(Boolean))];
}
