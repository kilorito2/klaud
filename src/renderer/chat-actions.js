// Lo que se puede hacer con un chat guardado, desde la barra lateral o su título.
import { abrirDividida } from './dividida.js';
import { enPanel } from './panel.js';
import { t } from './idioma.js';
import { attempt, data, forget, navigate, refresh, request } from './store.js';
import { confirmDialog, formDialog, toast } from './ui.js';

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

// La conversación como texto: un enlace público solo lo puede crear claude.ai.
async function conversacion({ id, titulo }) {
  const { mensajes } = await request('chat:abrir', id);
  const partes = mensajes.filter(({ interno }) => !interno).map(({ rol, texto, bloques }) => {
    const dicho = rol === 'user' ? texto : bloques.filter((bloque) => bloque.t === 'texto').map((bloque) => bloque.texto).join('\n\n');
    return dicho?.trim() && `**${rol === 'user' ? t('Vos') : 'Claude'}:**\n\n${dicho.trim()}`;
  });
  return `# ${titulo}\n\n${partes.filter(Boolean).join('\n\n---\n\n')}\n`;
}
export const menuCompartir = (chat) => [
  { heading: 'Compartir' },
  { label: 'Copiar la conversación', icon: 'copiar', action: async () => {
    try { await navigator.clipboard.writeText(await conversacion(chat)); toast('Conversación copiada.'); } catch (error) { toast(error.message); }
  } },
  { label: 'Guardar como archivo…', icon: 'bajar', action: async () => {
    try { await request('artefacto:descargar', { titulo: chat.titulo, tipo: 'markdown', contenido: await conversacion(chat) }); } catch (error) { toast(error.message); }
  } },
  { nota: 'Este chat está solo en tu computadora: no tiene un enlace público.' },
];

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
    { label: 'Compartir', icon: 'compartir', submenu: menuCompartir(chat) },
    { label: 'Copiar ID', icon: 'copiar', tecla: 'C', action: async () => { await navigator.clipboard.writeText(id); toast('ID copiado.'); } },
    'hr',
    { label: chat.archivado ? 'Desarchivar' : 'Archivar', icon: 'archivo', tecla: 'A', action: async () => { if ((await attempt('chat:cambiar', { id, archivado: !chat.archivado })) !== undefined) toast(chat.archivado ? 'El chat volvió a Recientes.' : 'Chat archivado: está en Tu biblioteca → Chats → Archivados.'); } },
    { label: 'Eliminar…', icon: 'papelera', danger: true, tecla: 'Backspace', action: () => remove(chat) },
  ];
}
