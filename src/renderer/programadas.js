// Pantalla de tareas programadas y el diálogo para crearlas.
import { empty, head } from './pagina.js';
import { t } from './idioma.js';
import { attempt, data, request } from './store.js';
import { confirmDialog, createDialog, h, icon, iconButton, openMenu, showDialog, toast } from './ui.js';

export const REPETIR = { no: 'Una vez', diaria: 'Todos los días', semanal: 'Todas las semanas', mensual: 'Todos los meses' };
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

export const menuCrearTarea = (boton) => openMenu(boton, [
  { label: 'Configurar manualmente', icon: 'ajustes', action: () => tareaDialog() },
  { label: 'Empezar con una plantilla', icon: 'plantilla', submenu: [
    { heading: 'Plantillas' },
    ...PLANTILLAS_TAREA.map((plantilla) => ({ label: plantilla.nombre, detail: REPETIR[plantilla.repetir], action: () => tareaDialog(null, plantilla) })),
    'hr', { label: 'Volver', back: true },
  ] },
]);

export function tareaDialog(tarea, plantilla) {
  const base = tarea ?? (plantilla && { nombre: t(plantilla.nombre), texto: t(plantilla.texto), repetir: plantilla.repetir, cuando: proximaDe(plantilla) });
  const nombre = h('input', { class: 'field', value: base?.nombre ?? '', required: true, placeholder: 'Ej. Resumen diario de noticias' });
  const texto = h('textarea', { class: 'field', rows: 5, value: base?.texto ?? '', required: true, placeholder: 'Escribe el pedido que se enviará como si lo escribieras vos.' });
  const cuando = h('input', { class: 'field', type: 'datetime-local', value: valorLocal(base?.proxima ?? base?.cuando ?? Date.now() + 3600_000), required: true });
  const repetir = h('select', { class: 'field' }, ...Object.entries(REPETIR).map(([id, label]) => h('option', { value: id, selected: (base?.repetir ?? 'no') === id }, label)));
  const proyecto = h('select', { class: 'field' },
    h('option', { value: '', selected: !tarea?.proyecto }, 'Sin proyecto'),
    ...data.proyectos.map((p) => h('option', { value: p.id, selected: tarea?.proyecto === p.id }, p.nombre)),
  );
  const avisar = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: tarea?.avisar !== false });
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
          const fecha = new Date(cuando.value);
          if (Number.isNaN(fecha.getTime())) throw new Error('Elige una fecha y hora válidas.');
          await request('programada:guardar', {
            id: tarea?.id, nombre: nombre.value, texto: texto.value, cuando: fecha.toISOString(),
            repetir: repetir.value, proyecto: proyecto.value || null, avisar: avisar.checked,
          });
          dialog.close();
          toast(tarea ? 'Tarea actualizada.' : 'Tarea programada creada.');
        } catch (error) {
          mensaje.textContent = error.message;
          guardar.disabled = false;
        }
      },
    },
    h('label', {}, h('span', {}, 'Nombre'), nombre),
    h('label', {}, h('span', {}, 'Pedido'), texto),
    h('div', { class: 'row' },
      h('label', {}, h('span', {}, 'Fecha y hora'), cuando),
      h('label', {}, h('span', {}, 'Repetir'), repetir),
    ),
    h('label', {}, h('span', {}, 'Proyecto'), proyecto),
    h('label', { class: 'tarea-avisar' }, h('span', {}, 'Avisarme cuando esta tarea termine', h('small', {}, 'Con una notificación de Windows. Si falla, te avisa igual.')), avisar),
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

export function programadasPage() {
  const crear = h('button', { class: 'btn-light lib-crear', onclick: () => menuCrearTarea(crear) }, 'Crear', icon('abajo'));
  const tareas = data.programadas ?? [];
  return [
    head(
      'Programadas',
      'Pedidos que Rusty envía solo a la hora indicada, mientras la aplicación esté abierta.',
      crear,
    ),
    tareas.length === 0
      ? empty('Todavía no tienes tareas programadas. Crea una para que Rusty trabaje por su cuenta.')
      : h(
          'div',
          { class: 'task-list' },
          tareas.map((tarea) =>
            h(
              'article',
              { class: 'task' },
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
                tarea.repetir !== 'no' && h('span', {}, REPETIR[tarea.repetir] ?? tarea.repetir),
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
