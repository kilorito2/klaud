// Grabar una Skill: mostrar cómo se hace algo, elegir los pasos y revisar lo que escribe Claude.
import { attempt, navigate, request } from './store.js';
import { createDialog, h, showDialog, toast } from './ui.js';

let grabando = false;
window.rusty.alGrabar(({ activa }) => {
  if (activa || !grabando) return;
  grabando = false;
  revisar();
});

const botones = (dialog, texto, accion) => [
  h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog().close() }, 'Cancelar'),
  h('button', { class: 'btn-light', type: 'button', onclick: accion }, texto),
];

export function grabarSkill() {
  const dialog = createDialog('Grabar una Skill', [
    h('p', { class: 'dialog-text' }, 'Mostrale a Claude cómo hacés una tarea y la convierte en una Skill que puede repetir.'),
    h('ul', { class: 'grabar-puntos' },
      h('li', {}, 'Clawst se minimiza y queda una señal a la vista para terminar.'),
      h('li', {}, 'Anota en qué programa estás y en qué hacés clic, con una captura de esa ventana.'),
      h('li', {}, 'No graba lo que escribís ni el sonido, y saltea los gestores de contraseñas, los campos de contraseña y las ventanas privadas que reconoce.'),
      h('li', {}, 'Al final elegís qué pasos usar. Recién ahí se mandan a Claude.')),
  ], { className: 'grabar-dialog', footer: botones(() => dialog, 'Empezar a grabar', async () => {
    dialog.close();
    grabando = true;
    if ((await attempt('skill:grabar', { accion: 'empezar' })) === undefined) grabando = false;
  }) });
  showDialog(dialog);
}

async function revisar() {
  const grabada = await attempt('skill:grabar', { accion: 'ver' });
  if (!grabada) return;
  if (grabada.error) toast(`La grabación se cortó: ${grabada.error}`);
  if (!grabada.lista.length) { await attempt('skill:grabar', { accion: 'descartar' }); toast('No se grabó ningún paso.'); return; }
  let sigue = false;
  const nota = h('textarea', { class: 'field', rows: 2, placeholder: 'p. ej. Así cargo las facturas del mes. El nombre del cliente cambia cada vez.' });
  const aviso = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const lista = h('ol', { class: 'grabar-pasos' }, grabada.lista.map(({ id, tipo, programa, titulo, elemento, imagen }) => h('li', {}, h('label', {},
    h('input', { type: 'checkbox', checked: true, value: id }),
    h('span', {}, h('b', {}, tipo === 'clic' ? 'Clic' : 'Ventana'), elemento ? h('span', { 'data-propio': '' }, ` ${elemento}`) : '', h('small', { 'data-propio': '' }, `${programa} · ${titulo}`)),
    imagen ? h('img', { src: `data:image/jpeg;base64,${imagen}`, alt: '' }) : ''))));
  const dialog = createDialog('Revisar la grabación', [
    h('p', { class: 'dialog-text' }, 'Sacá los pasos que no hagan falta o que muestren algo privado. Los marcados se mandan a Claude con sus capturas.'),
    grabada.omitidos > 0 && h('p', { class: 'hint' }, `Se saltearon ${grabada.omitidos} clics en lugares privados.`),
    lista,
    h('label', { class: 'grabar-nota' }, h('span', {}, '¿Qué tarea es? (opcional)'), nota),
    aviso,
  ].filter(Boolean), { className: 'grabar-dialog ancho', footer: botones(() => dialog, 'Escribir la Skill', async (evento) => {
    const boton = evento.currentTarget;
    const elegidos = [...lista.querySelectorAll('input:checked')].map(({ value }) => value);
    aviso.hidden = true;
    boton.disabled = true;
    boton.textContent = 'Claude está escribiendo…';
    try {
      const skill = await request('skill:escribir', { elegidos, nota: nota.value });
      if (!dialog.open) return; // Se canceló mientras escribía.
      sigue = true;
      dialog.close();
      corregir(skill);
    } catch (error) {
      aviso.textContent = error.message;
      aviso.hidden = false;
      boton.disabled = false;
      boton.textContent = 'Escribir la Skill';
    }
  }) });
  // Las capturas no se guardan: al cerrar se olvidan.
  dialog.addEventListener('close', () => { if (!sigue) attempt('skill:grabar', { accion: 'descartar' }); });
  showDialog(dialog);
}

function corregir({ nombre, descripcion, instrucciones }) {
  const aviso = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const form = h('form', { class: 'form', onsubmit: async (event) => {
    event.preventDefault();
    try {
      await request('skill:guardar', Object.fromEntries(new FormData(form)));
      dialog.close();
      toast('Skill guardada. Ya se puede usar en el chat y en Code.');
      navigate('plugins');
    } catch (error) { aviso.textContent = error.message; aviso.hidden = false; }
  } },
    h('label', {}, h('span', {}, 'Nombre'), h('input', { class: 'field', name: 'nombre', value: nombre, required: true, placeholder: 'cargar-facturas' })),
    h('label', {}, h('span', {}, 'Cuándo usarla'), h('input', { class: 'field', name: 'descripcion', value: descripcion, required: true })),
    h('label', {}, h('span', {}, 'Instrucciones'), h('textarea', { class: 'field', name: 'instrucciones', rows: 14, required: true }, instrucciones)),
    aviso,
    h('footer', { class: 'dialog-foot' },
      h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Descartar'),
      h('button', { class: 'btn-light', type: 'submit' }, 'Guardar Skill')));
  const dialog = createDialog('Revisar la Skill', form, { className: 'grabar-dialog ancho' });
  dialog.addEventListener('close', () => attempt('skill:grabar', { accion: 'descartar' }));
  showDialog(dialog);
}
