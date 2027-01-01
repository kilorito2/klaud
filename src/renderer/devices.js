// «Apps y extensiones»: el botón de Dispositivos del pie de la barra lateral.
import { attempt, data, navigate, openMode, request } from './store.js';
import { createDialog, h, icon, showDialog, toast } from './ui.js';

const abrirUrl = (url) => request('sistema:abrir', { que: 'url', url }).catch((error) => toast(error.message));

export function openDevices() {
  const activas = data.remoto?.sesiones ?? [];
  const tarjeta = (icono, titulo, texto, ...acciones) =>
    h(
      'article',
      { class: 'device-card' },
      h('div', { class: 'device-icon' }, icon(icono)),
      h('h3', {}, titulo),
      h('p', {}, texto),
      h('div', { class: 'device-actions' }, ...acciones),
    );
  // Conecta la extensión con las sesiones de Código, o lleva a instalarla.
  const chrome = h('span', { class: 'device-actions' }, 'Buscando la extensión…');
  if (data.variante !== 'distribuible') {
    attempt('codigo:chrome').then((estado) => {
      if (!estado?.instalada) {
        chrome.replaceChildren(h('button', { class: 'btn-quiet', onclick: () => abrirUrl(estado?.enlace ?? 'https://claude.com/chrome') }, icon('web'), h('span', {}, 'Instalar la extensión')));
        return;
      }
      const activa = Boolean(data.codigo?.preferencias?.chrome);
      chrome.replaceChildren(h('button', {
        class: activa ? 'btn-quiet' : 'btn-light',
        onclick: async () => {
          if ((await attempt('codigo:preferencias', { chrome: !activa })) === undefined) return;
          toast(activa ? 'Claude en Chrome quedó desconectado de Código.' : 'Listo: las sesiones de Código ya pueden usar Chrome.');
          dialog.close();
        },
      }, activa ? 'Desconectar de Código' : 'Conectar con Código'));
    });
  }
  const dialog = createDialog(
    'Apps y extensiones',
    [
      h('p', { class: 'dialog-text' }, 'Hacé más con Claude en tus dispositivos y herramientas.'),
      h(
        'div',
        { class: 'device-grid' },
        tarjeta('duet', 'Claude Duet', 'Un hilo que sigue tus tareas, recuerda y te escribe primero. Versión local.',
          h('button', { class: 'btn-light', onclick: () => { dialog.close(); navigate('duet'); } }, 'Abrir Claude Duet')),
        tarjeta('explorar', 'Comparar modelos', 'Dos modelos responden en paralelo al mismo pedido, lado a lado.',
          h('button', { class: 'btn-quiet', onclick: () => { dialog.close(); navigate('comparar'); } }, 'Comparar')),
        // Control remoto, Chrome y el teléfono usan la cuenta de claude.ai.
        ...(data.variante === 'distribuible' ? [] : [
        tarjeta('remoto', 'Control remoto', activas.length
          ? `Hay ${activas.length} ${activas.length === 1 ? 'sesión activa' : 'sesiones activas'} de Claude Code controlables desde claude.ai/code o la app móvil.`
          : 'Iniciá un servidor de Claude Code en una carpeta y seguí la sesión desde claude.ai/code o la app móvil.',
          h('button', {
            class: 'btn-light',
            onclick: () => {
              dialog.close();
              openMode('code');
              window.dispatchEvent(new CustomEvent('code-orden', { detail: { orden: 'control-remoto' } }));
            },
          }, 'Abrir Control remoto')),
        tarjeta('web', 'Claude en Chrome', 'La extensión oficial de Claude para navegar, hacer clic en botones y completar formularios desde el navegador.',
          chrome),
        tarjeta('hoja', 'Claude en Microsoft 365', 'Los complementos oficiales de Claude para Excel, PowerPoint, Word y Outlook. Se instalan y se usan en Microsoft 365, con tu cuenta.',
          h('button', { class: 'btn-quiet', onclick: () => abrirUrl('https://claude.com/download') }, icon('web'), h('span', {}, 'Ver los complementos'))),
        tarjeta('espera', 'App móvil', 'Seguí tus sesiones locales con Control remoto desde el teléfono, o usá Claude en la app móvil oficial.',
          h('button', { class: 'btn-quiet', onclick: () => abrirUrl('https://claude.ai/mobile') }, icon('web'), h('span', {}, 'Abrir claude.ai/mobile'))),
        ]),
        tarjeta('local', 'Ventana rápida', 'Preguntá algo sin abrir la ventana principal. Atajo global configurable en Configuración.',
          h('button', {
            class: 'btn-quiet',
            onclick: () => { dialog.close(); request('ventana:rapida').catch((error) => toast(error.message)); },
          }, icon('local'), h('span', {}, 'Abrir ahora'))),
      ),
    ],
    { className: 'devices-dialog' },
  );
  showDialog(dialog);
}
