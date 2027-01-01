// Lo que se puede hacer con un chat guardado, desde la barra lateral o su título.
import { abrirDividida } from './dividida.js';
import { enPanel } from './panel.js';
import { attempt, data, forget, navigate, refresh, request } from './store.js';
import { confirmDialog, copyText, formDialog, toast } from './ui.js';

async function rename({ id, titulo }) {
  const values = await formDialog('Cambiar nombre', [{ name: 'titulo', label: 'Nombre', value: titulo, required: true }], 'Guardar');
  if (values) await attempt('chat:cambiar', { id, titulo: values.titulo });
}

async function remove({ id, titulo }) {
  const accepted = await confirmDialog(
    'Eliminar chat',
    `Se va a eliminar «${titulo}» con sus archivos adjuntos. No se puede deshacer. Sus artefactos quedan en Tu biblioteca.`,
    'Eliminar',
  );
  if (accepted && (await attempt('chat:eliminar', id)) !== undefined) forget('chat', id);
}

export function chatMenu(chat) {
  const { id, fijado, proyecto, noLeido, enCurso } = chat;
  const mover = [
    { heading: 'Mover' },
    ...data.proyectos.filter((project) => project.id !== proyecto).slice(0, 20)
      .map((project) => ({ label: project.nombre, propio: true, icon: 'proyectos', action: () => attempt('chat:cambiar', { id, proyecto: project.id }) })),
    ...(data.proyectos.length === 0 ? [{ nota: 'Todavía no hay proyectos.' }] : []),
    ...(proyecto ? [{ label: 'Quitar del proyecto', icon: 'cerrar', action: () => attempt('chat:cambiar', { id, proyecto: null }) }] : []),
    'hr', { label: 'Volver', back: true },
  ];
  return [
    { label: 'Abrir en', icon: 'nuevo', submenu: [
      { label: 'Nueva ventana', tecla: '1', action: () => request('ventana:nueva', { modo: 'chat', id }) },
      ...(enPanel ? [] : [{ label: 'Vista dividida', tecla: '2', action: () => abrirDividida('chat', id) }]),
      'hr', { label: 'Volver', back: true },
    ] },
    'hr',
    { label: fijado ? 'Dejar de fijar' : 'Fijar', icon: 'fijar', tecla: 'P', action: () => attempt('chat:cambiar', { id, fijado: !fijado }) },
    { label: noLeido ? 'Marcar como leído' : 'Marcar como no leído', icon: 'espera', tecla: 'U', action: () => attempt('chat:cambiar', { id, noLeido: !noLeido }) },
    { label: 'Cambiar nombre…', icon: 'nuevo', tecla: 'R', action: () => rename(chat) },
    { label: 'Mover', icon: 'proyectos', submenu: mover },
    { label: 'Bifurcar', icon: 'cambios', tecla: 'F', disabled: Boolean(enCurso), action: async () => {
      const copia = await attempt('chat:bifurcar', id);
      if (!copia) return;
      await refresh();
      navigate('chat', copia.id);
    } },
    { label: 'Copiar ID', icon: 'copiar', tecla: 'C', action: async () => { await copyText(id); toast('ID copiado.'); } },
    'hr',
    { label: 'Eliminar…', icon: 'papelera', danger: true, tecla: 'Backspace', action: () => remove(chat) },
  ];
}
