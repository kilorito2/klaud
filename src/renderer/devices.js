// «Apps y extensiones»: el botón de Dispositivos del pie de la barra lateral.
import { data, navigate, openMode, request } from './store.js';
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
  const dialog = createDialog(
    'Apps y extensiones',
    [
      h('p', { class: 'dialog-text' }, 'Hacé más con Claude en tus dispositivos y herramientas.'),
      h(
        'div',
        { class: 'device-grid' },
        tarjeta('duet', 'Claude Duet', 'Dos modelos responden en paralelo al mismo pedido, lado a lado.',
          h('button', { class: 'btn-light', onclick: () => { dialog.close(); navigate('duet'); } }, 'Abrir Claude Duet')),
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
          h('button', { class: 'btn-quiet', onclick: () => abrirUrl('https://chromewebstore.google.com/detail/claude/fcoeoabgfenejglbffodgkkbkcdhcgfn') }, icon('web'), h('span', {}, 'Ver la extensión'))),
        tarjeta('espera', 'App móvil', 'Seguí tus sesiones locales con Control remoto desde el teléfono, o usá Claude en la app móvil oficial.',
          h('button', { class: 'btn-quiet', onclick: () => abrirUrl('https://claude.ai/mobile') }, icon('web'), h('span', {}, 'Abrir claude.ai/mobile'))),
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
