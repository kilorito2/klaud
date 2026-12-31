// Lo que se puede hacer con un chat guardado, desde la barra lateral o su título.
import { abrirDividida } from './dividida.js';
import { enPanel } from './panel.js';
import { attempt, data, forget } from './store.js';
import { confirmDialog, formDialog } from './ui.js';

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
  const { id, fijado, proyecto } = chat;
  return [
    { label: fijado ? 'Dejar de fijar' : 'Fijar', icon: 'fijar', action: () => attempt('chat:cambiar', { id, fijado: !fijado }) },
    { label: 'Cambiar nombre…', icon: 'nuevo', action: () => rename(chat) },
    ...data.proyectos
      .filter((project) => project.id !== proyecto)
      .slice(0, 8)
      .map((project) => ({
        label: `Mover a «${project.nombre}»`, icon: 'proyectos', action: () => attempt('chat:cambiar', { id, proyecto: project.id }),
      })),
    ...(proyecto ? [{ label: 'Quitar del proyecto', icon: 'proyectos', action: () => attempt('chat:cambiar', { id, proyecto: null }) }] : []),
    ...(enPanel ? [] : [{ label: 'Abrir en vista dividida', icon: 'duet', action: () => abrirDividida('chat', id) }]),
    'hr',
    { label: 'Eliminar…', icon: 'papelera', danger: true, action: () => remove(chat) },
  ];
}
