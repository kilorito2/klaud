// Pantalla de tareas programadas y el diálogo para crearlas.
import { empty, head } from './pagina.js';
import { t } from './idioma.js';
import { sendMessage } from './composer.js';
import { attempt, data, request } from './store.js';
import { confirmDialog, createDialog, h, icon, iconButton, openMenu, showDialog, toast } from './ui.js';

export const REPETIR = { no: 'Una vez', hora: 'Cada hora', diaria: 'Todos los días', habiles: 'De lunes a viernes', semanal: 'Todas las semanas', mensual: 'Todos los meses' };
export const fmtFecha = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

function valorLocal(ms) {
  const fecha = new Date(ms);
  return new Date(ms - fecha.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

// Puntos de partida: llenan el formulario, y la persona ajusta lo que quiera antes de crear.
const PLANTILLAS_TAREA = [
  { nombre: 'Resumen de noticias', repetir: 'diaria', hora: 8, texto: 'Buscá las noticias más importantes de hoy y resumilas en cinco puntos, con el enlace de cada una.' },
  { nombre: 'Plan del día', repetir: 'diaria', hora: 9, texto: 'Ayudame a planear el día: preguntame qué tengo pendiente y armá una lista corta con prioridades.' },
  { nombre: 'Repaso de la semana', repetir: 'semanal', hora: 18, dia: 5, texto: 'Haceme un repaso de la semana: qué estuvimos charlando, qué quedó pendiente y qué conviene hacer la próxima.' },
  { nombre: 'Seguimiento de un tema', repetir: 'semanal', hora: 10, dia: 1, texto: 'Buscá novedades de esta semana sobre [tema] y contame solo lo que cambió.' },
];
function proximaDe({ hora, dia }) {
  const fecha = new Date();
  fecha.setHours(hora, 0, 0, 0);
  while (fecha <= new Date() || (dia !== undefined && fecha.getDay() !== dia)) fecha.setDate(fecha.getDate() + 1);
  return fecha.getTime();
}

// Claude pregunta lo que falta y deja la tarea creada.
const crearConClaude = () => sendMessage({ texto: t('Quiero crear una tarea programada. ¿Me ayudás a definirla?'), asistente: 'tarea' });

export const menuCrearTarea = (boton) => openMenu(boton, [
  { label: 'Crear con Claude', icon: 'logo', action: crearConClaude },
  { label: 'Configurar manualmente', icon: 'ajustes', action: () => tareaDialog() },
  { label: 'Empezar con una plantilla', icon: 'plantilla', submenu: [
    { heading: 'Plantillas' },
    ...PLANTILLAS_TAREA.map((plantilla) => ({ label: plantilla.nombre, detail: REPETIR[plantilla.repetir], action: () => tareaDialog(null, plantilla) })),
    'hr', { label: 'Volver', back: true },
  ] },
]);

const horariosDe = (tarea) => (tarea?.horarios?.length ? tarea.horarios : tarea ? [{ cuando: tarea.proxima ?? tarea.cuando, repetir: tarea.repetir }] : []);
export const frecuencia = (tarea) => { const todos = horariosDe(tarea); return todos.length > 1 ? `${todos.length} horarios` : REPETIR[tarea.repetir] ?? tarea.repetir; };

const opcion = (valor, elegido, texto, propio) => h('option', { value: valor, selected: valor === elegido, 'data-propio': propio ? '' : null }, texto);

// Un horario del activador: cada cuánto y desde cuándo.
function filaHorario({ cuando, repetir }, alQuitar) {
  const cada = h('select', { class: 'field', ariaLabel: 'Repetir' }, Object.entries(REPETIR).map(([id, label]) => opcion(id, repetir ?? 'no', label)));
  const fecha = h('input', { class: 'field', type: 'datetime-local', value: valorLocal(cuando ?? Date.now() + 3600_000), required: true, ariaLabel: 'Fecha y hora' });
  const fila = h('div', { class: 'tarea-horario' }, cada, fecha, iconButton('cerrar', 'Quitar horario', () => { fila.remove(); alQuitar(); }));
  fila.leer = () => {
    const momento = new Date(fecha.value);
    if (Number.isNaN(momento.getTime())) throw new Error('Elige una fecha y hora válidas.');
    return { cuando: momento.toISOString(), repetir: cada.value };
  };
  return fila;
}

export function tareaDialog(tarea, plantilla) {
  const base = tarea ?? (plantilla && { nombre: t(plantilla.nombre), texto: t(plantilla.texto), repetir: plantilla.repetir, cuando: proximaDe(plantilla) });
  const nombre = h('input', { class: 'field', value: base?.nombre ?? '', required: true, placeholder: 'Ej. Resumen diario de noticias' });
  const texto = h('textarea', { class: 'field', rows: 4, value: base?.texto ?? '', required: true, placeholder: 'Escribe el pedido que se enviará como si lo escribieras vos.' });
  const horarios = h('div', { class: 'tarea-horarios' });
  const unoSolo = () => horarios.classList.toggle('uno', horarios.childElementCount === 1);
  const sumar = (horario) => { horarios.append(filaHorario(horario, unoSolo)); unoSolo(); };
  const iniciales = horariosDe(base);
  (iniciales.length ? iniciales : [{}]).forEach(sumar);
  const modo = h('select', { class: 'field', ariaLabel: 'Modo de permiso' }, opcion('manual', tarea?.modo ?? 'manual', 'Manual'), opcion('auto', tarea?.modo, 'Automático'));
  const modelo = h('select', { class: 'field', ariaLabel: 'Modelo' }, opcion('', tarea?.modelo ?? '', 'Modelo predeterminado'), data.modelos.map(({ id, nombre: uno }) => opcion(id, tarea?.modelo, uno)));
  const proyecto = h('select', { class: 'field' }, opcion('', tarea?.proyecto ?? '', 'Sin proyecto'), data.proyectos.map((p) => opcion(p.id, tarea?.proyecto, p.nombre, true)));
  const avisar = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: tarea?.avisar !== false });

  const disponibles = [...new Set([...(data.conectores ?? []).map((uno) => uno.nombre), ...(data.ajustes.chatConectores ?? [])])];
  const conectores = disponibles.map((uno) => ({ uno, casilla: h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: !tarea?.sinConectores?.includes(uno) }) }));
  const secciones = {
    general: ['General', [
      h('label', {}, h('span', {}, 'Proyecto'), proyecto),
      h('p', { class: 'hint' }, 'Requiere esta computadora: la tarea corre con Clawst abierto o en la bandeja. Si a la hora indicada está cerrado, corre una vez al abrirlo.'),
      data.variante !== 'distribuible' && h('p', { class: 'hint' }, 'Para que corra en la nube o sobre un repositorio, creala en claude.ai/code.'),
    ]],
    conectores: ['Conectores', disponibles.length
      ? [h('p', { class: 'hint' }, 'Esta tarea puede usar los conectores que elijas.'), ...conectores.map(({ uno, casilla }) => h('label', { class: 'tarea-avisar' }, h('span', { 'data-propio': '' }, uno), casilla))]
      : [h('p', { class: 'hint' }, 'No hay conectores en uso. Se agregan en Plugins.')]],
    avisos: ['Notificaciones', [
      h('label', { class: 'tarea-avisar' }, h('span', {}, 'Avisarme cuando esta tarea termine', h('small', {}, 'Con una notificación de Windows. Si falla, te avisa igual.')), avisar),
      h('p', { class: 'hint' }, 'Clawst no manda correos ni avisos al teléfono o a Slack.'),
    ]],
  };
  const cuerpoAvanzado = h('div', { class: 'tarea-seccion' });
  const pestanas = h('div', { class: 'lib-tabs', role: 'tablist' }, Object.entries(secciones).map(([id, [label]]) => h('button', { class: 'lib-tab', type: 'button', role: 'tab', data: { id }, onclick: () => verSeccion(id) }, label)));
  function verSeccion(cual) {
    for (const boton of pestanas.children) boton.setAttribute('aria-selected', String(boton.dataset.id === cual));
    cuerpoAvanzado.replaceChildren(...secciones[cual][1].filter(Boolean));
  }
  verSeccion('general');

  const mensaje = h('p', { class: 'form-error', role: 'alert' });
  const guardar = h('button', { class: 'btn-light', type: 'submit' }, tarea ? 'Guardar' : 'Crear tarea');
  const form = h(
    'form',
    {
      class: 'form',
      onsubmit: async (event) => {
        event.preventDefault();
        mensaje.textContent = '';
        guardar.disabled = true;
        try {
          await request('programada:guardar', {
            id: tarea?.id, nombre: nombre.value, texto: texto.value, horarios: [...horarios.children].map((fila) => fila.leer()),
            proyecto: proyecto.value || null, avisar: avisar.checked, modo: modo.value, modelo: modelo.value,
            sinConectores: conectores.filter(({ casilla }) => !casilla.checked).map(({ uno }) => uno),
          });
          dialog.close();
          toast(tarea ? 'Tarea actualizada.' : 'Tarea programada creada.');
        } catch (error) {
          mensaje.textContent = error.message;
          guardar.disabled = false;
        }
      },
    },
    !tarea && h('button', { class: 'cfg-link tarea-con-claude', type: 'button', onclick: () => { dialog.close(); crearConClaude(); } }, icon('logo'), 'Configurar con Claude en su lugar'),
    h('label', {}, h('span', {}, 'Nombre'), nombre),
    h('label', {}, h('span', {}, 'Instrucciones'), texto),
    h('div', { class: 'tarea-bloque' }, h('div', { class: 'tarea-titulo' }, h('span', {}, 'Activador'), iconButton('mas', 'Agregar horario', () => sumar({}))), horarios),
    h('div', { class: 'row tarea-modos' }, h('label', {}, h('span', {}, 'Modo de permiso'), modo), h('label', {}, h('span', {}, 'Modelo'), modelo)),
    h('p', { class: 'hint' }, 'En Automático usa sin preguntar las herramientas que solo leen. Lo que pueda cambiar algo espera tu permiso en los dos modos, salvo lo que ya autorizaste siempre.'),
    h('details', { class: 'tarea-avanzada' }, h('summary', {}, 'Configuración avanzada'), pestanas, cuerpoAvanzado),
    mensaje,
    h('footer', { class: 'dialog-foot' },
      h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'),
      guardar,
    ),
  );
  const dialog = createDialog(tarea ? 'Editar tarea programada' : 'Nueva tarea programada', form, { className: 'tarea-dialog' });
  showDialog(dialog);
  nombre.focus();
}

export function programadasPage(id) {
  const crear = h('button', { class: 'btn-light lib-crear', onclick: () => menuCrearTarea(crear) }, 'Crear', icon('abajo'));
  const tareas = data.programadas ?? [];
  return [
    head(
      'Programadas',
      'Pedidos que Clawst envía solo a la hora indicada, mientras la aplicación esté abierta.',
      crear,
    ),
    tareas.length === 0
      ? empty('Todavía no tienes tareas programadas. Crea una para que Clawst trabaje por su cuenta.')
      : h(
          'div',
          { class: 'task-list' },
          tareas.map((tarea) =>
            h(
              'article',
              { class: `task${tarea.id === id ? ' elegida' : ''}`, data: { tarea: tarea.id } },
              h(
                'div',
                { class: 'task-head' },
                h('b', { class: 'clip', 'data-propio': '' }, tarea.nombre),
                h('input', {
                  type: 'checkbox', class: 'switch', role: 'switch', checked: tarea.activa,
                  'aria-label': `Activar ${tarea.nombre}`,
                  onchange: (event) => attempt('programada:alternar', { id: tarea.id, activa: event.target.checked }),
                }),
              ),
              h('p', { class: 'task-text', 'data-propio': '' }, tarea.texto),
              h(
                'div',
                { class: 'task-meta' },
                h('span', {}, tarea.activa ? (tarea.proxima ? `Próxima: ${fmtFecha.format(tarea.proxima)}` : 'Sin próxima ejecución') : 'Pausada'),
                (tarea.repetir !== 'no' || tarea.horarios?.length > 1) && h('span', {}, frecuencia(tarea)),
                tarea.modelo && h('span', {}, data.modelos.find((uno) => uno.id === tarea.modelo)?.nombre ?? tarea.modelo),
                tarea.proyecto && h('span', { class: 'clip', 'data-propio': '' }, data.proyectos.find((p) => p.id === tarea.proyecto)?.nombre ?? ''),
                iconButton('play', 'Ejecutar ahora', () => attempt('programada:ejecutar', tarea.id)),
                iconButton('nuevo', 'Editar tarea', () => tareaDialog(tarea)),
                iconButton('papelera', 'Eliminar tarea', async () => {
                  const aceptado = await confirmDialog('Eliminar tarea', `Se va a eliminar «${tarea.nombre}».`, 'Eliminar');
                  if (aceptado) attempt('programada:eliminar', tarea.id);
                }),
              ),
              tarea.ultimoError && h('p', { class: 'form-error' }, `Último error: ${tarea.ultimoError}`),
              tarea.ultima && !tarea.ultimoError && h('small', {}, `Última ejecución: ${fmtFecha.format(tarea.ultima)}`),
            ),
          ),
        ),
  ];
}
