// Claude Duet: un espacio propio, con su barra lateral, el hilo, los canales, las tareas y Crear.
import { createThumbnail, openArtifact } from './artifacts.js';
import { sendMessage } from './composer.js';
import { locale, t } from './idioma.js';
import { PLANTILLAS } from './plantillas.js';
import { ponerEnBarra } from './sidebar.js';
import { attempt, data, forget, navigate, onData, onRoute, refresh, request, route } from './store.js';
import { abrirEnNavegador, hayWebClaude, paginaClaude } from './web-claude.js';
import { $, confirmDialog, createDialog, formDialog, h, icon, iconButton, openMenu, showDialog, timeAgo, toast } from './ui.js';

// Cómo se ve en el hilo cada mensaje que mandó Klaud a la hora programada.
export const INTERNOS = { resumen: 'Resumen matutino', revision: 'Seguimiento', recordatorio: 'Recordatorio' };
const REPETIR = { no: 'Una vez', diaria: 'Todos los días', semanal: 'Todas las semanas', mensual: 'Todos los meses' };
const cuando = (ms) => new Date(ms).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const distribuible = () => data.variante === 'distribuible';
const redibujar = () => $('#view-page').dispatchEvent(new Event('redibujar'));

const chatsDuet = () => [data.duet.chat, ...data.duet.canales.map(({ chat }) => chat)].filter(Boolean);
const esDuet = ({ view, id } = route()) => view === 'duet' || (view === 'chat' && chatsDuet().includes(id));

async function pedir(canal, valor) {
  const resultado = await attempt(canal, valor);
  if (resultado !== undefined) await refresh();
  return resultado;
}

/* ---------- Hilo ---------- */

const IDEAS = [
  ['Organizar mi semana', 'Ayudame a organizar la semana. Preguntame qué tengo pendiente y armá las tareas.'],
  ['Recordarme algo', 'Quiero que me recuerdes algo. Preguntame qué y cuándo.'],
  ['Contarte cómo trabajo', 'Te cuento cómo trabajo y qué me importa, para que lo tengas en cuenta siempre. Haceme preguntas de a una.'],
  ['Seguir un proyecto', 'Quiero que sigas un proyecto conmigo. Preguntame de qué se trata y armá los próximos pasos.'],
];

function escribir(texto) {
  const campo = $('#prompt-chat');
  campo.value = texto;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  campo.focus();
}

export function bienvenidaDuet(id) {
  const canal = data.duet.canales.find(({ chat }) => chat === id);
  return h('div', { class: 'duet-bienvenida' },
    canal
      ? h('p', { class: 'duet-globo' }, 'Este canal es una conversación aparte para un solo tema. Las tareas, las notas y los recordatorios son los mismos en todo Claude Duet.')
      : h('p', { class: 'duet-globo' }, 'Te doy la bienvenida. Contame qué tenés entre manos: armo tareas, guardo lo importante y te escribo cuando haga falta. Cada día te voy a conocer un poco mejor.'),
    !canal && h('div', { class: 'duet-ideas' }, IDEAS.map(([label, texto]) => h('button', { class: 'btn-quiet', onclick: () => escribir(t(texto)) }, label))));
}

/* ---------- El de la cuenta ---------- */

async function verDuet(duetVista) {
  if (duetVista === 'cuenta' && data.claudeNavegador) return abrirEnNavegador('/duet');
  if ((await attempt('ajustes:cambiar', { duetVista })) === undefined) return;
  await refresh();
  navigate('duet');
}

function deLaCuenta() {
  const { cuerpo, botones } = paginaClaude('/duet');
  return h('section', { class: 'web-pagina' },
    h('header', { class: 'web-cabeza' }, h('h1', {}, 'Claude Duet'),
      h('div', { class: 'lib-tabs', role: 'tablist' },
        h('button', { class: 'lib-tab', role: 'tab', 'aria-selected': 'true' }, 'De tu cuenta'),
        h('button', { class: 'lib-tab', role: 'tab', 'aria-selected': 'false', onclick: () => verDuet('local') }, 'En esta computadora')),
      h('div', { class: 'web-botones' }, botones)),
    cuerpo);
}

/* ---------- Bienvenida y recorrido ---------- */

let paso = 0;

const DATOS = [
  ['Actúa en tu nombre, incluso cuando no estás', 'Mientras Klaud está abierto o en la bandeja, puede preparar el resumen, hacer seguimiento y mandarte recordatorios sin que escribas. Trabajando solo, únicamente lee con los conectores que ya autorizaste siempre: lo demás queda esperando tu visto bueno.'],
  ['Usa tu actividad en Claude', 'Ve este hilo, sus canales, las tareas y las notas. Si dejaste activada la búsqueda en chats anteriores o la memoria, también puede consultarlas.'],
  ['Aprende cómo te gusta trabajar', 'Guarda notas cortas con lo que le contás. Se ven y se borran de a una en los ajustes de Claude Duet.'],
  ['Comparte información cuando las tareas la necesitan', 'Lo que escribís y lo que lee de tus conectores se envía a Claude para responder. Un conector recibe datos solo si la tarea lo usa y vos lo permitiste.'],
  ['Tus controles', 'Podés pausar todo, cambiar los horarios, escribir reglas, olvidar notas o apagarlo y borrar todo. Lo que guarda Claude Duet queda en esta computadora.'],
];

const seguir = (texto = 'Siguiente') => h('button', { class: 'duet-boton', onclick: () => { paso += 1; redibujar(); } }, texto);
const diapositiva = (tono, icono, titulo, texto, ...resto) => ({ tono, contenido: () => [h('div', { class: 'duet-dibujo' }, icon(icono)), h('h1', {}, titulo), texto && h('p', {}, texto), ...(resto.length ? resto.flatMap((una) => una()) : [seguir()])] });

async function terminar() {
  if ((await pedir('duet:activar')) === undefined) return;
  ponerEnBarra('duet', true);
  navigate('chat', data.duet.chat);
}

const RECORRIDO = [
  diapositiva('tierra', 'repetir', 'Mantén el trabajo en marcha', 'Claude Duet sigue tus cosas mientras Klaud está abierto, aunque sea en la bandeja. Con la computadora apagada no trabaja.'),
  diapositiva('noche', 'buscar', 'Claude Duet ve lo que hay que hacer', 'Mira tus tareas abiertas y los conectores que autorizaste, y te escribe solo si hay algo nuevo.'),
  diapositiva('bosque', 'artefacto', 'Reúne todo tu trabajo con Claude', 'El hilo, los canales, las tareas, lo que crearon y tus sesiones de Code, en el mismo lugar.'),
  {
    tono: 'noche',
    contenido: () => [
      h('h1', {}, 'Cómo usa tus datos Claude Duet'),
      h('div', { class: 'duet-datos' }, DATOS.map(([titulo, texto]) => h('details', {}, h('summary', {}, h('span', {}, titulo), icon('abajo')), h('p', {}, texto)))),
      h('p', { class: 'duet-nota' }, distribuible() ? 'El resumen y el seguimiento gastan de tu clave de la API aunque no estés escribiendo.' : 'El resumen y el seguimiento usan tu plan aunque no estés escribiendo.'),
      seguir('Entendido'),
    ],
  },
  diapositiva('bosque', 'listo', 'Lleva tus tareas de principio a fin', 'Agregá una tarea y Claude empieza a trabajar. Te avisa si necesita algo, y solo vos la das por hecha.'),
  diapositiva('tierra', 'plantilla', 'Delega una tarea grande', 'Pedile un informe, una página o una presentación desde Crear, y seguí la charla en el hilo.'),
  diapositiva('noche', 'plugins', 'Conecta tus servicios', 'Con tu correo, tu calendario o tu mensajería, el resumen y el seguimiento tienen algo para mirar.', () => [
    h('button', { class: 'duet-boton', onclick: () => { paso += 1; navigate('plugins', 'directorio'); toast('Cuando termines, volvé a Claude Duet para seguir.'); } }, 'Conectar servicios'),
    h('button', { class: 'duet-boton suave', onclick: () => { paso += 1; redibujar(); } }, 'Ahora no'),
  ]),
  diapositiva('tierra', 'campana', 'Recibe notificaciones', 'Permite las notificaciones para que Claude Duet pueda avisarte cuando se completen las tareas o se necesite tu respuesta.', () => [
    h('button', { class: 'duet-boton', onclick: async () => { if ((await attempt('ajustes:cambiar', { avisoCompletada: 'banner', avisoPermiso: 'banner', avisoProgramada: 'banner' })) !== undefined) terminar(); } }, 'Activar notificaciones'),
    h('button', { class: 'duet-boton suave', onclick: terminar }, 'Ahora no'),
  ]),
];

function bienvenida() {
  return h('section', { class: 'duet-entrada' },
    h('h1', {}, 'Te damos la bienvenida a Claude Duet'),
    h('p', {}, 'Un agente proactivo para tu mejor trabajo.'),
    !distribuible() && h('div', { class: 'duet-celular' },
      h('p', {}, 'El Claude Duet de tu cuenta trabaja en la nube y se usa desde el celular. El de Klaud es una versión local: no comparten datos.'),
      h('button', { class: 'btn-quiet', onclick: () => verDuet('cuenta') }, h('span', {}, 'Usar el de tu cuenta'), icon('duet'))),
    h('button', { class: 'duet-seguir', onclick: () => { paso = 1; redibujar(); } }, icon('local'), h('span', {}, distribuible() ? 'Empezar' : 'O continuar en la aplicación de escritorio')));
}

function recorrido() {
  if (paso === 0) return bienvenida();
  const { tono, contenido } = RECORRIDO[Math.min(paso, RECORRIDO.length) - 1];
  return h('section', { class: `duet-recorrido ${tono}` },
    iconButton('abajo', 'Paso anterior', () => { paso = Math.min(paso, RECORRIDO.length) - 1; redibujar(); }, 'icon-btn duet-anterior'),
    h('div', { class: 'duet-paso' }, contenido()),
    h('ol', { class: 'duet-avance', ariaLabel: `Paso ${paso} de ${RECORRIDO.length}`, role: 'img' }, RECORRIDO.map((_, i) => h('li', { class: i + 1 === paso ? 'actual' : '' }))));
}

/* ---------- Tareas ---------- */

const vistaTareas = { solapa: 'todas', orden: 'recientes', estado: '', busqueda: null, borrador: '', elegida: null, sugiriendo: false };
const ESTADO = { activa: 'En curso', espera: 'Requiere información', guardada: 'Guardada', sugerida: 'Sugerida', hecha: 'Hecha' };
const poner = (cambios) => { Object.assign(vistaTareas, cambios); redibujar(); };

async function editarTarea(tarea) {
  const valores = await formDialog('Editar tarea', [
    { name: 'titulo', label: 'Qué hay que hacer', value: tarea.titulo, required: true },
    { name: 'detalle', label: 'Detalle', value: tarea.detalle, long: true },
  ], 'Guardar');
  if (valores) pedir('duet:tarea', { id: tarea.id, ...valores });
}

const empezar = (tarea) => sendMessage({
  id: data.duet.chat,
  texto: `${t('Empezá a trabajar en esta tarea:')} «${tarea.titulo}»${tarea.detalle ? `\n${tarea.detalle}` : ''}`,
});

async function agregarTarea(titulo) {
  const antes = new Set(data.duet.tareas.map(({ id }) => id));
  if (!titulo.trim() || (await pedir('duet:tarea', { titulo: titulo.trim(), estado: 'activa' })) === undefined) return;
  vistaTareas.borrador = '';
  const nueva = data.duet.tareas.find(({ id }) => !antes.has(id));
  if (nueva) empezar(nueva);
}

async function sugerir() {
  poner({ sugiriendo: true });
  const resultado = await pedir('duet:sugerir');
  poner({ sugiriendo: false });
  if (resultado) toast(resultado.nuevas === 0 ? 'Claude no encontró nada nuevo para sugerir.' : resultado.nuevas === 1 ? 'Hay 1 sugerencia nueva.' : `Hay ${resultado.nuevas} sugerencias nuevas.`);
}

// Un recordatorio propio: texto, fecha y si se repite.
function editarRecordatorio(previo) {
  const local = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const texto = h('textarea', { class: 'field', rows: 3, required: true, value: previo?.texto ?? '' });
  const fecha = h('input', { class: 'field', type: 'datetime-local', required: true, value: local(previo?.cuando ?? Date.now() + 3_600_000) });
  const repetir = h('select', { class: 'field' }, Object.entries(REPETIR).map(([id, label]) => h('option', { value: id, selected: id === (previo?.repetir ?? 'no') }, label)));
  const dialogo = createDialog(previo ? 'Editar recordatorio' : 'Nuevo recordatorio', h('form', {
    class: 'form',
    onsubmit: async (event) => {
      event.preventDefault();
      const hecho = await pedir('duet:recordatorio', { id: previo?.id, texto: texto.value, cuando: new Date(fecha.value).toISOString(), repetir: repetir.value });
      if (hecho !== undefined) dialogo.close();
    },
  },
  h('label', {}, h('span', {}, 'Qué recordarte'), texto), h('div', { class: 'row' }, h('label', {}, h('span', {}, 'Fecha y hora'), fecha), h('label', {}, h('span', {}, 'Repetir'), repetir)),
  h('footer', { class: 'dialog-foot' }, h('button', { class: 'btn-quiet', onclick: () => dialogo.close() }, 'Cancelar'), h('button', { class: 'btn-light', type: 'submit' }, 'Guardar'))));
  showDialog(dialogo);
  texto.focus();
}

// Lo que corre solo: las dos rutinas y los recordatorios.
function programadas() {
  const { resumen, revisiones, recordatorios, horas } = data.duet;
  const proxima = (ms) => (ms ? `Próxima ejecución: ${cuando(ms)}` : 'En pausa');
  return [
    ...(revisiones ? [{ id: 'revision', titulo: 'Seguimiento', lineas: [`Cada ${revisiones} horas`, proxima(horas.revision)] }] : []),
    ...(resumen.activo ? [{ id: 'resumen', titulo: 'Resumen matutino', lineas: [`Todos los días a las ${resumen.hora}`, proxima(horas.resumen)] }] : []),
    ...[...recordatorios].sort((a, b) => a.cuando - b.cuando).map((r) => ({ id: r.id, titulo: r.texto, propio: true, recordatorio: r, lineas: [REPETIR[r.repetir], data.duet.pausado ? 'En pausa' : proxima(r.cuando)] })),
  ];
}

function detalleTarea(tarea) {
  const pasar = (estado) => pedir('duet:tarea', { id: tarea.id, estado });
  const boton = (texto, accion, clase = 'btn-quiet') => h('button', { class: clase, onclick: accion }, texto);
  return [
    h('p', { class: `duet-estado ${tarea.estado}` }, ESTADO[tarea.estado]),
    h('h2', { 'data-propio': '' }, tarea.titulo),
    tarea.detalle && h('p', { class: 'duet-detalle-texto', 'data-propio': '' }, tarea.detalle),
    h('div', { class: 'duet-acciones' },
      ...(tarea.estado === 'sugerida'
        ? [boton('Empezar', async () => { if ((await pasar('activa')) !== undefined) empezar(tarea); }, 'btn-light'), boton('Descartar', () => pedir('duet:tarea', { id: tarea.id, borrar: true }))]
        : tarea.estado === 'hecha'
          ? [boton('Pasar a activas', () => pasar('activa'))]
          : [boton('Marcar como hecha', () => pasar('hecha'), 'btn-light'), boton('Hablarlo con Claude', () => { navigate('duet'); escribir(`${t('Sobre la tarea')} «${tarea.titulo}»: `); }),
            tarea.estado === 'guardada' ? boton('Pasar a activas', () => pasar('activa')) : boton('Guardar para después', () => pasar('guardada'))]),
      boton('Editar', () => editarTarea(tarea)),
      tarea.estado !== 'sugerida' && boton('Eliminar', () => pedir('duet:tarea', { id: tarea.id, borrar: true }))),
  ];
}

function detalleProgramada(una) {
  return [
    h('h2', una.propio ? { 'data-propio': '' } : {}, una.titulo), una.lineas.map((linea) => h('p', { class: 'duet-detalle-texto' }, linea)),
    h('div', { class: 'duet-acciones' }, una.recordatorio
      ? [h('button', { class: 'btn-light', onclick: () => editarRecordatorio(una.recordatorio) }, 'Editar'), h('button', { class: 'btn-quiet', onclick: () => pedir('duet:quitar', { recordatorio: una.id }) }, 'Eliminar recordatorio')]
      : h('button', { class: 'btn-light', onclick: () => navigate('duet', 'ajustes') }, 'Cambiar el horario')),
  ];
}

const vacio = (icono, titulo, texto, ...accion) => h('div', { class: 'duet-vacio' }, icon(icono), h('b', {}, titulo), h('p', {}, texto), accion);

function tareas() {
  const { solapa, orden, estado, busqueda, sugiriendo } = vistaTareas;
  const contiene = (texto) => !busqueda || texto.toLowerCase().includes(busqueda.toLowerCase());
  const elegir = (id) => poner({ elegida: id });
  const filas = solapa === 'programadas'
    ? programadas().filter(({ titulo }) => contiene(titulo))
    : data.duet.tareas.filter((tarea) => (solapa === 'sugeridas') === (tarea.estado === 'sugerida') && (estado ? tarea.estado === estado : true) && contiene(`${tarea.titulo} ${tarea.detalle ?? ''}`));
  if (solapa === 'todas') {
    const peso = ['espera', 'activa', 'guardada', 'hecha'];
    filas.sort((a, b) => (orden === 'nombre' ? a.titulo.localeCompare(b.titulo) : orden === 'estado' ? peso.indexOf(a.estado) - peso.indexOf(b.estado) : (b.estado !== 'hecha') - (a.estado !== 'hecha') || data.duet.tareas.indexOf(b) - data.duet.tareas.indexOf(a)));
  }
  const elegida = filas.find(({ id }) => id === vistaTareas.elegida);
  const campo = h('input', { class: 'duet-agregar-campo', type: 'text', value: vistaTareas.borrador, placeholder: 'Agrega una tarea y Claude comenzará a trabajar', ariaLabel: 'Agrega una tarea', data: { foco: 'tarea' }, oninput: () => { vistaTareas.borrador = campo.value; } });
  const filtro = iconButton('orden', 'Ordenar y filtrar', () => openMenu(filtro, [
    { heading: 'Ordenar por' },
    ...[['recientes', 'Más recientes'], ['estado', 'Estado'], ['nombre', 'Nombre']].map(([id, label]) => ({ label, checked: orden === id, action: () => poner({ orden: id }) })),
    'hr', { heading: 'Mostrar' },
    ...[['', 'Todas'], ...Object.entries(ESTADO).filter(([id]) => id !== 'sugerida')].map(([id, label]) => ({ label, checked: estado === id, action: () => poner({ estado: id }) })),
  ]));
  const nada = busqueda || (estado && solapa === 'todas') ? h('p', { class: 'duet-vacio' }, 'No hay nada que coincida.')
    : solapa === 'todas' ? vacio('lista', 'Aún no hay tareas', 'Aquí aparecerán las tareas que Claude asuma por ti. Los recordatorios están en Programadas.', h('button', { class: 'btn-quiet', onclick: () => campo.focus() }, 'Agregar una tarea'))
      : solapa === 'sugeridas' ? vacio('buscar', 'No hay sugerencias', 'Claude las agrega a medida que encuentra trabajo que puede hacer.')
        : vacio('programadas', 'No hay nada programado', 'El resumen y el seguimiento están apagados y no hay recordatorios.');
  return h('div', { class: 'duet-tareas-vista' },
    h('div', { class: 'duet-columna' },
      h('header', {}, h('h1', {}, 'Tareas')),
      h('div', { class: 'duet-solapas', role: 'tablist' },
        [['todas', 'Todas'], ['sugeridas', 'Sugeridas'], ['programadas', 'Programadas']].map(([id, label]) => h('button', { role: 'tab', 'aria-selected': String(id === solapa), onclick: () => poner({ solapa: id, elegida: null, estado: '' }) }, label)),
        h('span', { class: 'duet-hueco' }), solapa === 'todas' && filtro,
        iconButton('buscar', 'Buscar tareas', () => { poner({ busqueda: busqueda === null ? '' : null }); $('.duet-buscar')?.focus(); })),
      busqueda !== null && h('input', { class: 'field duet-buscar', type: 'search', value: busqueda, placeholder: 'Buscar tareas', ariaLabel: 'Buscar tareas', data: { foco: 'buscar-tareas' }, oninput: (event) => poner({ busqueda: event.target.value }) }),
      solapa === 'todas' && h('form', { class: 'duet-agregar', onsubmit: (event) => { event.preventDefault(); agregarTarea(campo.value); } }, icon('mas'), campo, h('button', { type: 'submit', class: 'icon-btn', title: 'Agregar tarea', ariaLabel: 'Agregar tarea' }, icon('enviar'))),
      filas.length === 0 ? nada : h('ul', { class: 'duet-tareas' }, filas.map((fila) => h('li', { class: `duet-tarea${fila.estado === 'hecha' ? ' hecha' : ''}` },
        solapa === 'todas' ? h('input', { type: 'checkbox', class: 'check', checked: fila.estado === 'hecha', ariaLabel: 'Marcar como hecha', onchange: () => pedir('duet:tarea', { id: fila.id, estado: fila.estado === 'hecha' ? 'activa' : 'hecha' }) }) : icon(solapa === 'sugeridas' ? 'info' : 'programadas'),
        h('button', { class: 'duet-tarea-boton', 'aria-current': fila.id === elegida?.id ? 'true' : null, onclick: () => elegir(fila.id) },
          h('b', fila.lineas && !fila.propio ? {} : { 'data-propio': '' }, fila.titulo),
          fila.lineas ? fila.lineas.map((linea) => h('small', {}, linea)) : h('small', { class: `duet-estado ${fila.estado}` }, ESTADO[fila.estado]))))),
      solapa === 'sugeridas' && h('button', { class: 'btn-quiet duet-centro', disabled: sugiriendo, onclick: sugerir }, sugiriendo ? 'Buscando ideas…' : 'Sugerir tareas'),
      solapa === 'programadas' && h('button', { class: 'btn-quiet duet-centro', onclick: () => editarRecordatorio() }, 'Nuevo recordatorio')),
    h('div', { class: 'duet-detalle' }, elegida ? (solapa === 'programadas' ? detalleProgramada(elegida) : detalleTarea(elegida)).flat(2).filter(Boolean) : null));
}

/* ---------- Crear ---------- */

const vistaCrear = { tipo: null, lista: false, busqueda: null, borrador: '' };
const TIPOS = [{ id: 'pagina', label: 'Página web', icon: 'web' }, ...PLANTILLAS.filter(({ id }) => !['webflow', 'weweb', '3d'].includes(id))];
const ponerCrear = (cambios) => { Object.assign(vistaCrear, cambios); redibujar(); };

function crear() {
  const { tipo, lista, busqueda, borrador } = vistaCrear;
  const elegido = TIPOS.find(({ id }) => id === tipo);
  const campo = h('input', { type: 'text', value: borrador, placeholder: 'Describe qué quieres crear', ariaLabel: 'Describe qué quieres crear', data: { foco: 'crear' }, oninput: () => { vistaCrear.borrador = campo.value; } });
  const elegir = h('button', { type: 'button', class: 'duet-tipo', onclick: () => openMenu(elegir, TIPOS.map(({ id, label, icon: simbolo }) => ({ label, icon: simbolo, action: () => { ponerCrear({ tipo: id }); $('.duet-crear input')?.focus(); } }))) }, 'Tipo', icon('abajo'));
  const enviar = async (event) => {
    event.preventDefault();
    const texto = campo.value.trim();
    if (!texto) return;
    const pedido = elegido ? `${t('Creá en un artefacto')} (${t(elegido.label)}): ${texto}` : `${t('Creá en un artefacto')}: ${texto}`;
    if (await sendMessage({ id: data.duet.chat, texto: pedido })) Object.assign(vistaCrear, { borrador: '', tipo: null });
  };
  const recientes = [...data.artefactos].sort((a, b) => b.modificado - a.modificado).filter(({ titulo }) => !busqueda || String(titulo).toLowerCase().includes(busqueda.toLowerCase())).slice(0, 12);
  return h('div', { class: 'duet-crear' },
    h('header', {}, icon('artefacto'), h('h1', {}, 'Crear')),
    h('div', { class: 'duet-banner' }, h('h2', {}, 'Crea algo que funcione para ti'),
      h('form', { onsubmit: enviar },
        elegido ? h('span', { class: 'duet-chip' }, icon(elegido.icon), h('span', {}, elegido.label), iconButton('cerrar', 'Quitar el tipo', () => ponerCrear({ tipo: null }))) : elegir,
        campo, h('button', { type: 'submit', class: 'icon-btn', title: 'Enviar', ariaLabel: 'Enviar' }, icon('enviar')))),
    h('div', { class: 'duet-recientes' }, h('h2', {}, 'Recientes'),
      busqueda !== null && h('input', { class: 'field', type: 'search', value: busqueda, placeholder: 'Buscar', ariaLabel: 'Buscar en recientes', data: { foco: 'buscar-crear' }, oninput: (event) => ponerCrear({ busqueda: event.target.value }) }),
      iconButton('buscar', 'Buscar en recientes', () => { ponerCrear({ busqueda: busqueda === null ? '' : null }); $('.duet-recientes input')?.focus(); }),
      h('button', { class: 'icon-btn', title: 'Cuadrícula', ariaLabel: 'Cuadrícula', 'aria-pressed': String(!lista), onclick: () => ponerCrear({ lista: false }) }, icon('cuadricula')),
      h('button', { class: 'icon-btn', title: 'Lista', ariaLabel: 'Lista', 'aria-pressed': String(lista), onclick: () => ponerCrear({ lista: true }) }, icon('lista')),
      h('button', { class: 'see-all', onclick: () => navigate('biblioteca') }, 'Ver todo')),
    recientes.length === 0 ? h('p', { class: 'empty' }, busqueda ? 'No hay nada que coincida.' : 'Acá aparece lo que crees con Claude: informes, páginas y documentos.')
      : lista ? h('ul', { class: 'duet-lista' }, recientes.map((artefacto) => h('li', {}, h('button', { onclick: () => openArtifact(artefacto) }, icon('artefacto'), h('b', { class: 'clip', 'data-propio': '' }, artefacto.titulo), h('small', {}, timeAgo(artefacto.modificado))))))
        : h('div', { class: 'library' }, recientes.map((artefacto) => h('div', { class: 'library-item' }, createThumbnail(artefacto, true, true)))));
}

/* ---------- Ajustes ---------- */

function ajustes() {
  const { duet } = data;
  const fila = (titulo, detalle, control) => h('div', { class: 'cfg-row' },
    h('div', { class: 'cfg-row-main' }, h('div', { class: 'cfg-row-titulo' }, titulo), detalle && h('div', { class: 'cfg-row-desc' }, detalle)), h('div', { class: 'cfg-row-ctl' }, control));
  const interruptor = (activo, etiqueta, accion) => h('button', { class: `cfg-switch${activo ? ' on' : ''}`, role: 'switch', 'aria-checked': String(activo), 'aria-label': etiqueta, onclick: accion }, h('span', { class: 'cfg-knob' }));
  const cambiar = (cambios) => pedir('duet:cambiar', cambios);
  const reglas = h('textarea', { class: 'field', rows: 5, value: duet.reglas, ariaLabel: 'Reglas', placeholder: 'Por ejemplo: los viernes no me propongas nada nuevo.', onchange: () => cambiar({ reglas: reglas.value }) });
  return [
    duet.ultimoError && h('p', { class: 'form-error', role: 'alert' }, h('span', {}, 'La última vez que quiso escribirte falló: '), h('span', {}, duet.ultimoError)),
    fila('Pausar todo', 'Corta el resumen, el seguimiento y los recordatorios. Podés seguir conversando.', interruptor(duet.pausado, 'Pausar todo', () => cambiar({ pausado: !duet.pausado }))),
    fila('Resumen matutino', 'Qué hay para hoy, qué espera respuesta y las prioridades.', [
      h('input', { type: 'time', class: 'field duet-hora', value: duet.resumen.hora, ariaLabel: 'Hora del resumen', disabled: !duet.resumen.activo, onchange: (e) => e.target.value && cambiar({ resumen: { hora: e.target.value } }) }),
      interruptor(duet.resumen.activo, 'Resumen matutino', () => cambiar({ resumen: { activo: !duet.resumen.activo } }))]),
    fila('Seguimiento', 'Mira los conectores autorizados y las tareas abiertas, y te escribe solo si hay algo nuevo. Cada una cuenta para tu uso.',
      h('span', { class: 'cfg-select-wrap caja' }, h('select', { class: 'cfg-select', ariaLabel: 'Seguimiento', onchange: (e) => cambiar({ revisiones: Number(e.target.value) }) },
        [[0, 'Nunca'], [2, 'Cada 2 horas'], [4, 'Cada 4 horas'], [6, 'Cada 6 horas'], [12, 'Cada 12 horas']].map(([valor, texto]) => h('option', { value: valor, selected: valor === duet.revisiones }, texto))))),
    h('p', { class: 'hint' }, duet.proxima ? h('span', {}, `Próxima vez: ${cuando(duet.proxima)}.`) : h('span', {}, 'No hay nada programado.'), ' ',
      h('span', {}, 'Las horas de silencio de Configuración → Notificaciones frenan el resumen y el seguimiento, no los recordatorios.')),
    h('p', { class: 'hint' }, 'Claude Duet responde con el modelo y el esfuerzo que elegiste en el chat de Claude.'),
    h('h2', {}, 'Reglas'),
    h('p', { class: 'hint' }, 'Lo que Claude tiene que respetar siempre en este hilo.'), reglas,
    h('h2', {}, 'Lo que recuerda'),
    duet.notas.length === 0
      ? h('p', { class: 'hint' }, 'Todavía nada. Claude guarda acá lo que le contás y conviene recordar.')
      : h('ul', { class: 'duet-tareas' }, duet.notas.map((nota) => h('li', { class: 'duet-tarea' }, h('div', { 'data-propio': '' }, h('p', {}, nota.texto)), iconButton('papelera', 'Olvidar', () => pedir('duet:quitar', { nota: nota.id }))))),
    h('h2', {}, 'Apagar'),
    fila('Apagar y borrar todo', 'Elimina la conversación, los canales, las tareas, las notas y los recordatorios. Lo creado queda en Tu biblioteca.', h('button', {
      class: 'btn-danger',
      onclick: async () => {
        if (!(await confirmDialog('Apagar Claude Duet', 'Se van a eliminar la conversación, los canales, las tareas, las notas y los recordatorios. No se puede deshacer.', 'Apagar y borrar'))) return;
        const chats = chatsDuet();
        if ((await pedir('duet:apagar')) === undefined) return;
        paso = 0;
        navigate('home');
        for (const chat of chats) forget('chat', chat);
        ponerEnBarra('duet', false);
      },
    }, 'Apagar y borrar')),
  ];
}


export function duetPage(id) {
  if (id === 'cuenta' && hayWebClaude()) return [deLaCuenta()];
  if (!data.duet.activo) return [recorrido()];
  if (id === 'crear') return [crear()];
  if (id === 'ajustes') return [h('div', { class: 'duet-pagina' }, h('h1', {}, 'Ajustes de Claude Duet'), ajustes().flat(3).filter(Boolean))];
  return [tareas()];
}

/* ---------- Barra lateral ---------- */

const lateral = $('#side-duet');
const verCanales = { busqueda: null, filtro: 'todos', orden: 'creacion' };
let todasLasSesiones = false;

async function nuevoCanal(grupo = null) {
  const valores = await formDialog('Nuevo canal', [{ name: 'nombre', label: 'Nombre', required: true, placeholder: 'Ej. Sitio web' }], 'Crear');
  if (!valores) return;
  const antes = new Set(data.duet.canales.map(({ id }) => id));
  if ((await pedir('duet:canal', { nombre: valores.nombre, grupo })) === undefined) return;
  const nuevo = data.duet.canales.find(({ id }) => !antes.has(id));
  if (nuevo) navigate('chat', nuevo.chat);
}
async function nuevoGrupo() {
  const valores = await formDialog('Nuevo grupo', [{ name: 'nombre', label: 'Nombre', required: true }], 'Crear');
  if (valores) pedir('duet:grupo', valores);
}
const menuNuevo = (boton) => openMenu(boton, [{ label: 'Nuevo canal', action: () => nuevoCanal() }, { label: 'Nuevo grupo', action: nuevoGrupo }]);

const menuCanal = (canal) => [
  { label: 'Cambiar nombre…', icon: 'nuevo', action: async () => {
    const valores = await formDialog('Cambiar nombre', [{ name: 'nombre', label: 'Nombre', value: canal.nombre, required: true }], 'Guardar');
    if (valores) pedir('duet:canal', { id: canal.id, ...valores });
  } },
  ...(data.duet.grupos.length ? [{ label: 'Mover a un grupo', icon: 'carpeta', submenu: [
    { heading: 'Mover a un grupo' },
    ...data.duet.grupos.map((g) => ({ label: g.nombre, propio: true, checked: canal.grupo === g.id, action: () => pedir('duet:canal', { id: canal.id, grupo: g.id }) })),
    { label: 'Sin grupo', checked: !canal.grupo, action: () => pedir('duet:canal', { id: canal.id, grupo: null }) },
    'hr', { label: 'Volver', back: true },
  ] }] : []),
  'hr',
  { label: 'Eliminar…', icon: 'papelera', danger: true, action: async () => {
    if (!(await confirmDialog('Eliminar canal', `Se va a eliminar «${canal.nombre}» con su conversación. Las tareas y lo creado quedan.`, 'Eliminar'))) return;
    const abierto = route().id === canal.chat;
    if ((await pedir('duet:canal', { id: canal.id, borrar: true })) === undefined) return;
    forget('chat', canal.chat);
    if (abierto) navigate('chat', data.duet.chat);
  } },
];
const menuGrupo = (grupo) => [
  { label: 'Nuevo canal', icon: 'mas', action: () => nuevoCanal(grupo.id) },
  { label: 'Cambiar nombre…', icon: 'nuevo', action: async () => {
    const valores = await formDialog('Cambiar nombre', [{ name: 'nombre', label: 'Nombre', value: grupo.nombre, required: true }], 'Guardar');
    if (valores) pedir('duet:grupo', { id: grupo.id, ...valores });
  } },
  { label: 'Eliminar grupo', icon: 'papelera', danger: true, action: () => pedir('duet:grupo', { id: grupo.id, borrar: true }) },
];

const marcaEstado = ({ noLeido, enCurso }) => (enCurso || noLeido ? h('span', { class: 'marca-fila' }, enCurso ? h('span', { class: 'spinner', ariaLabel: 'Respondiendo' }) : h('span', { class: 'side-dot', title: 'Sin leer' })) : null);

function filaCanal(canal) {
  const mas = iconButton('puntos', `Opciones de ${canal.nombre}`, () => openMenu(mas, menuCanal(canal)), 'row-more');
  return h('li', { class: 'chat-row', oncontextmenu: (event) => { event.preventDefault(); openMenu({ x: event.clientX, y: event.clientY }, menuCanal(canal)); } },
    h('button', { class: 'side-item', 'aria-current': route().id === canal.chat ? 'page' : null, onclick: () => navigate('chat', canal.chat) }, h('span', { class: 'duet-numeral' }, '#'), h('span', { class: 'clip', 'data-propio': '' }, canal.nombre), marcaEstado(canal)), mas);
}

function listaCanales() {
  const { busqueda, filtro, orden } = verCanales;
  const { grupos } = data.duet;
  const canales = data.duet.canales.filter((canal) => (filtro !== 'sinleer' || canal.noLeido) && (!busqueda || canal.nombre.toLowerCase().includes(busqueda.toLowerCase())));
  if (orden === 'nombre') canales.sort((a, b) => a.nombre.localeCompare(b.nombre));
  return [
    ...canales.filter(({ grupo }) => !grupo).map(filaCanal),
    ...grupos.flatMap((grupo) => {
      const suyos = canales.filter((canal) => canal.grupo === grupo.id);
      if ((busqueda || filtro === 'sinleer') && suyos.length === 0) return [];
      const mas = iconButton('puntos', `Opciones de ${grupo.nombre}`, () => openMenu(mas, menuGrupo(grupo)), 'row-more');
      return [h('li', { class: 'chat-row duet-grupo' }, h('span', { class: 'clip', 'data-propio': '' }, grupo.nombre), mas), ...suyos.map(filaCanal)];
    }),
    ...(canales.length === 0 && (busqueda || filtro === 'sinleer') ? [h('li', { class: 'list-empty' }, 'No hay canales que coincidan')] : []),
  ];
}

function filaSesion(sesion) {
  const estado = sesion.esperando ? h('span', { class: 'duet-requiere' }, 'Requiere información') : h('span', {}, sesion.enCurso ? 'Trabajando' : `Se detuvo ${timeAgo(sesion.modificado)}`);
  return h('li', {}, h('button', { class: 'duet-sesion', title: `${sesion.titulo}\n${sesion.carpeta}`, onclick: () => window.dispatchEvent(new CustomEvent('code-open', { detail: sesion.id })) },
    icon('codigo'), h('span', { class: 'duet-sesion-texto' }, h('span', { class: 'clip', 'data-propio': '' }, sesion.titulo), h('small', { class: 'clip' }, estado, ' · ', h('span', {}, 'Tu computadora'))),
    (sesion.esperando || sesion.noLeido) && h('span', { class: 'side-dot' })));
}

function pintarLateral() {
  const { view, id } = route();
  const seccion = (nombre, icono, destino, actual, extra) => h('button', { class: 'side-item', 'aria-current': actual ? 'page' : null, onclick: () => navigate('duet', destino) }, icon(icono), h('span', {}, nombre), extra);
  const filtro = iconButton('orden', 'Filtrar canales', () => openMenu(filtro, [
    { heading: 'Mostrar' }, ...[['todos', 'Todos'], ['sinleer', 'Sin leer']].map(([valor, label]) => ({ label, checked: verCanales.filtro === valor, action: () => { verCanales.filtro = valor; pintarLateral(); } })),
    'hr', { heading: 'Ordenar por' }, ...[['creacion', 'Fecha de creación'], ['nombre', 'Nombre']].map(([valor, label]) => ({ label, checked: verCanales.orden === valor, action: () => { verCanales.orden = valor; pintarLateral(); } })),
  ]), 'side-action');
  const agregar = iconButton('mas', 'Nuevo canal o grupo', () => menuNuevo(agregar), 'side-action');
  const buscar = iconButton('buscar', 'Buscar canales', () => { verCanales.busqueda = verCanales.busqueda === null ? '' : null; pintarLateral(); lateral.querySelector('input')?.focus(); }, 'side-action');
  const canales = h('ul', { class: 'chat-list' }, listaCanales());
  const sesiones = (data.codigo?.sesiones ?? []).filter(({ archivada }) => !archivada).sort((a, b) => b.esperando - a.esperando || b.modificado - a.modificado);
  const esperan = data.duet.tareas.filter(({ estado }) => estado === 'espera').length;
  lateral.replaceChildren(
    h('h2', { class: 'duet-nombre' }, 'Claude Duet'),
    h('nav', { class: 'side-nav' },
      seccion('Todo', 'duet', undefined, view === 'chat' && id === data.duet.chat, marcaEstado(data.duet)),
      seccion('Tareas', 'lista', 'tareas', view === 'duet' && !['crear', 'ajustes'].includes(id), esperan > 0 && h('span', { class: 'duet-cuenta', title: 'Te esperan' }, String(esperan))),
      seccion('Crear', 'artefacto', 'crear', view === 'duet' && id === 'crear'),
      hayWebClaude() && h('button', { class: 'side-item', onclick: () => verDuet('cuenta') }, icon('web'), h('span', {}, 'El de tu cuenta'))),
    h('div', { class: 'duet-seccion' }, h('span', {}, 'Canales'), buscar, agregar, filtro),
    ...(verCanales.busqueda === null ? [] : [h('input', { class: 'field duet-buscar', type: 'search', value: verCanales.busqueda, placeholder: 'Buscar canales', ariaLabel: 'Buscar canales', oninput: (event) => { verCanales.busqueda = event.target.value; canales.replaceChildren(...listaCanales()); } })]),
    canales,
    h('button', { class: 'side-item suave', onclick: () => nuevoCanal() }, icon('mas'), h('span', {}, 'Nuevo canal')),
    h('div', { class: 'duet-seccion' }, h('span', {}, 'Sesiones'), iconButton('mas', 'Nueva sesión de Code', () => window.dispatchEvent(new CustomEvent('code-new')), 'side-action'),
      sesiones.length > 5 && h('button', { class: 'duet-mostrar', onclick: () => { todasLasSesiones = !todasLasSesiones; pintarLateral(); } }, todasLasSesiones ? 'Mostrar menos' : 'Mostrar todas')),
    h('ul', { class: 'duet-sesiones' }, sesiones.length ? sesiones.slice(0, todasLasSesiones ? undefined : 5).map(filaSesion) : h('li', { class: 'list-empty' }, 'Todavía no hay sesiones')));
}

/* ---------- Barra superior y marco ---------- */

const HACIENDO = { resumen: 'Preparando el resumen', revision: 'Revisando tus apps', recordatorio: 'Mandando un recordatorio', sugerencias: 'Buscando tareas para sugerir' };
$('#duet-volver').addEventListener('click', () => navigate('home'));
$('#duet-ver-crear').addEventListener('click', () => navigate('duet', 'crear'));
$('#duet-ver-tareas').addEventListener('click', () => navigate('duet', 'tareas'));
$('#btn-duet-ajustes').addEventListener('click', () => navigate('duet', 'ajustes'));

function pintarEspacio() {
  const dentro = route().mode === 'chat' && esDuet() && !(route().view === 'duet' && route().id === 'cuenta');
  if (!dentro) { delete document.body.dataset.duet; return; }
  const { duet } = data;
  document.body.dataset.duet = duet.activo ? 'espacio' : 'inicio';
  if (!duet.activo) return;
  const enHilo = route().view === 'chat';
  const canal = duet.canales.find(({ chat }) => chat === route().id);
  const abierto = canal ?? duet;
  if (enHilo && abierto.noLeido && !abierto.enCurso) {
    abierto.noLeido = false;
    request('chat:cambiar', { id: route().id, noLeido: false }).catch(() => {});
  }
  const texto = HACIENDO[duet.trabajando] ?? (duet.enCurso ? 'Trabajando' : duet.pausado ? 'En pausa' : null);
  $('#duet-vistas').hidden = !enHilo;
  const estado = $('#duet-ahora');
  estado.hidden = !enHilo;
  estado.replaceChildren(icon('duet'), ...(canal ? [h('b', { class: 'clip', 'data-propio': '' }, canal.nombre)] : texto ? [h('b', {}, texto)] : []));
  // No se rehace mientras se escribe en el buscador de canales.
  if (!lateral.contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') pintarLateral();
}
onRoute(pintarEspacio);
onData(pintarEspacio);
