// Crear, editar y eliminar proyectos.
import { archivosSoltados, readFiles } from './adjuntos.js';
import { attempt, forget, refresh } from './store.js';
import { confirmDialog, createDialog, formDialog, h, icon, openMenu, showDialog, toast } from './ui.js';

const fields = ({ nombre, descripcion } = {}) => [
  { name: 'nombre', label: 'Nombre', value: nombre, required: true, placeholder: '¿En qué estás trabajando?' },
  { name: 'descripcion', label: 'Descripción', value: descripcion, long: true, placeholder: '¿Qué quieres lograr? (opcional)' },
];

const ICONOS = [['proyectos', 'Proyecto'], ['carpeta', 'Carpeta'], ['codigo', 'Código'], ['web', 'Web'], ['paleta', 'Diseño'], ['barras', 'Datos'], ['hoja', 'Planilla'], ['diapositivas', 'Presentación'], ['cubo', '3D'], ['formas', 'Formas'], ['archivo', 'Documento'], ['planes', 'Destacado']];
export const iconoProyecto = ({ icono } = {}) => (ICONOS.some(([id]) => id === icono) ? icono : 'proyectos');

// El botón con el ícono del proyecto: abre la lista para cambiarlo.
function elegirIcono(inicial) {
  let actual = iconoProyecto({ icono: inicial });
  const boton = h('button', {
    class: 'proj-input-icon', type: 'button', title: 'Cambiar ícono', ariaLabel: 'Cambiar ícono',
    onclick: (event) => {
      event.preventDefault();
      openMenu(boton, ICONOS.map(([id, label]) => ({ label, icon: id, checked: id === actual, action: () => { actual = id; boton.replaceChildren(icon(id)); } })));
    },
  }, icon(actual));
  return { boton, valor: () => actual };
}

export async function newProject() {
  return new Promise((resolve) => {
    let resultado = null;
    const adjuntos = [];
    const icono = elegirIcono();
    const nombre = h('input', { class: 'field proj-nombre', name: 'nombre', ariaLabel: 'Nombre', placeholder: 'Rendimiento de la API', required: true, autocomplete: 'off' });
    const trabajo = h('textarea', { class: 'field proj-trabajo', name: 'instrucciones', rows: 3, placeholder: 'Finaliza el plan de lanzamiento del T3' });
    const listaArchivos = h('div', { class: 'proj-context-files' });
    const pintarArchivos = () => {
      listaArchivos.replaceChildren(...adjuntos.map((adjunto) => h(
        'span',
        { class: 'proj-file' },
        icon('archivo'),
        h('span', { class: 'clip', title: adjunto.nombre, 'data-propio': '' }, adjunto.nombre),
        h('button', {
          class: 'proj-file-remove',
          type: 'button',
          title: `Quitar ${adjunto.nombre}`,
          ariaLabel: `Quitar ${adjunto.nombre}`,
          onclick: () => {
            const indice = adjuntos.indexOf(adjunto);
            if (indice >= 0) adjuntos.splice(indice, 1);
            attempt('adjunto:descartar', adjunto);
            pintarArchivos();
          },
        }, icon('cerrar')),
      )));
    };
    const elegir = async () => {
      const nuevos = await attempt('archivo:elegir');
      if (!Array.isArray(nuevos) || nuevos.length === 0) return;
      adjuntos.push(...nuevos);
      pintarArchivos();
    };
    const dropzone = h('button', {
      class: 'proj-dropzone', type: 'button', onclick: elegir,
      ondragover: (event) => { event.preventDefault(); dropzone.classList.add('encima'); },
      ondragleave: () => dropzone.classList.remove('encima'),
      ondrop: async (event) => {
        event.preventDefault();
        event.stopPropagation();
        dropzone.classList.remove('encima');
        adjuntos.push(...await readFiles(await archivosSoltados(event.dataTransfer)));
        pintarArchivos();
      },
    }, 'Suelta archivos o carpetas, o agrégalos manualmente');
    const form = h(
      'form',
      {
        class: 'form proyecto-form',
        onsubmit: async (event) => {
          event.preventDefault();
          const titulo = nombre.value.trim();
          if (!titulo) {
            nombre.focus();
            toast('Ponele un nombre al proyecto.');
            return;
          }
          const proyecto = await attempt('proyecto:guardar', { nombre: titulo, descripcion: '', instrucciones: trabajo.value.trim(), icono: icono.valor() });
          if (!proyecto) return;
          if (adjuntos.length > 0) await attempt('proyecto:archivos', { id: proyecto.id, agregar: adjuntos });
          resultado = proyecto;
          dialog.close();
        },
      },
      h(
        'div',
        { class: 'proj-field' },
        h('span', { class: 'proj-label' }, 'Nombre'),
        h('span', { class: 'proj-input-wrap' }, icono.boton, nombre),
      ),
      h(
        'label',
        { class: 'proj-field' },
        h('span', { class: 'proj-label' }, '¿En qué quieres trabajar? ', h('span', { class: 'proj-opcional' }, '(opcional)')),
        trabajo,
      ),
      h(
        'div',
        { class: 'proj-context' },
        h(
          'div',
          { class: 'proj-context-head' },
          h('span', { class: 'proj-label' }, 'Contexto ', h('span', { class: 'proj-opcional' }, '(opcional)')),
          h('button', { class: 'proj-add', type: 'button', title: 'Agregar archivos', ariaLabel: 'Agregar archivos', onclick: elegir }, icon('mas')),
        ),
        listaArchivos,
        dropzone,
      ),
      h(
        'footer',
        { class: 'dialog-foot' },
        h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'),
        h('button', { class: 'btn-light', type: 'submit' }, 'Crear proyecto'),
      ),
    );
    const dialog = createDialog('Nuevo proyecto', form, { className: 'proyecto-dialog' });
    dialog.addEventListener('close', async () => {
      if (!resultado) {
        for (const adjunto of adjuntos) {
          try { await attempt('adjunto:descartar', adjunto); } catch { /* nada */ }
        }
      }
      if (resultado) { await refresh(); resolve(resultado); }
      else resolve(null);
    });
    showDialog(dialog);
    nombre.focus();
  });
}

export async function editProject(project) {
  return new Promise((resolve) => {
    let resultado = null;
    const icono = elegirIcono(project.icono);
    const nombre = h('input', { class: 'field proj-nombre', name: 'nombre', ariaLabel: 'Nombre', value: project.nombre || '', required: true, autocomplete: 'off', placeholder: 'Rendimiento de la API' });
    const trabajo = h('textarea', { class: 'field proj-trabajo', name: 'instrucciones', rows: 3, placeholder: 'Finaliza el plan de lanzamiento del T3' });
    trabajo.value = project.instrucciones || '';
    const form = h(
      'form',
      {
        class: 'form proyecto-form',
        onsubmit: async (event) => {
          event.preventDefault();
          const titulo = nombre.value.trim();
          if (!titulo) {
            nombre.focus();
            toast('Ponele un nombre al proyecto.');
            return;
          }
          const proyecto = await attempt('proyecto:guardar', { id: project.id, nombre: titulo, instrucciones: trabajo.value.trim(), icono: icono.valor() });
          if (!proyecto) return;
          resultado = proyecto;
          dialog.close();
        },
      },
      h(
        'div',
        { class: 'proj-field' },
        h('span', { class: 'proj-label' }, 'Nombre'),
        h('span', { class: 'proj-input-wrap' }, icono.boton, nombre),
      ),
      h(
        'label',
        { class: 'proj-field' },
        h('span', { class: 'proj-label' }, '¿En qué quieres trabajar? ', h('span', { class: 'proj-opcional' }, '(opcional)')),
        trabajo,
      ),
      project.archivos?.length
        ? h('p', { class: 'proj-hint' }, `${project.archivos.length} archivo${project.archivos.length === 1 ? '' : 's'} de contexto. Los archivos se agregan y quitan desde la página del proyecto.`)
        : null,
      h(
        'footer',
        { class: 'dialog-foot' },
        h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'),
        h('button', { class: 'btn-light', type: 'submit' }, 'Guardar'),
      ),
    );
    const dialog = createDialog('Editar proyecto', form, { className: 'proyecto-dialog' });
    dialog.addEventListener('close', async () => {
      if (resultado) { await refresh(); resolve(resultado); }
      else resolve(null);
    });
    showDialog(dialog);
    nombre.focus();
  });
}

export async function removeProject({ id, nombre }) {
  const accepted = await confirmDialog(
    'Eliminar proyecto',
    `Se va a eliminar «${nombre}» con sus instrucciones y archivos. No se puede deshacer. Sus chats no se borran.`,
    'Eliminar',
  );
  if (accepted && (await attempt('proyecto:eliminar', id)) !== undefined) forget('proyecto', id);
}
