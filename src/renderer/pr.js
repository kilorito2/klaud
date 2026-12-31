// Pull request de una sesión de Código, dentro del panel Cambios.
import { attempt, request } from './store.js';
import { createDialog, formDialog, h, iconButton, showDialog, toast } from './ui.js';

const ESTADOS = { OPEN: 'Abierto', MERGED: 'Unido', CLOSED: 'Cerrado' };
const RESUMEN = { bien: 'Comprobaciones: todo bien', falla: 'Hay comprobaciones que fallaron', pendiente: 'Comprobaciones en curso', ninguna: 'Sin comprobaciones' };

function crearPr(sesion, plan) {
  return new Promise((resolve) => {
    let creado = false;
    const marcar = (name, texto, checked) => h('label', { class: 'form-check' }, h('input', { type: 'checkbox', name, checked }), h('span', {}, texto));
    const enviar = h('button', { class: 'btn-light', type: 'submit' }, 'Publicar pull request');
    const aviso = h('p', { class: 'form-error', role: 'alert' });
    const form = h('form', {
      class: 'form',
      onsubmit: async (evento) => {
        evento.preventDefault();
        enviar.disabled = true;
        aviso.textContent = '';
        const valores = new FormData(form);
        try {
          await request('codigo:pr', { id: sesion.id, accion: 'crear', titulo: valores.get('titulo'), cuerpo: valores.get('cuerpo'), borrador: valores.has('borrador'), confirmar: valores.has('confirmar') });
          creado = true;
          dialog.close();
        } catch (error) {
          aviso.textContent = error.message;
          enviar.disabled = false;
        }
      },
    },
    h('p', { class: 'dialog-text' }, h('span', { 'data-propio': '' }, `${plan.repositorio}: ${plan.rama} → ${plan.base}`)),
    h('label', {}, h('span', {}, 'Título'), h('input', { class: 'field', name: 'titulo', value: plan.titulo, required: true })),
    h('label', {}, h('span', {}, 'Descripción'), h('textarea', { class: 'field', name: 'cuerpo', rows: 5 })),
    plan.pendientes.length > 0 && marcar('confirmar', `Incluir los cambios sin confirmar (${plan.pendientes.length})`, true),
    plan.pendientes.length > 0 && h('pre', { class: 'pr-archivos' }, plan.pendientes.slice(0, 200).join('\n')),
    marcar('borrador', 'Publicarlo como borrador', false),
    aviso,
    h('footer', { class: 'dialog-foot' }, h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'), enviar));
    const dialog = createDialog('Crear pull request', form);
    dialog.addEventListener('close', () => resolve(creado));
    showDialog(dialog);
  });
}

// `pintar` vuelve a dibujar el panel con lo último.
export function tarjetaPr(sesion, { pendientes, pintar }) {
  const { pr } = sesion;
  const pedir = async (datos) => { const listo = await attempt('codigo:pr', { id: sesion.id, ...datos }); pintar(); return listo; };
  if (!pr?.numero) {
    const crear = h('button', {
      class: 'btn-quiet', type: 'button', onclick: async () => {
        crear.disabled = true;
        const plan = await attempt('codigo:pr', { id: sesion.id, accion: 'preparar' });
        crear.disabled = false;
        if (!plan) return;
        if (!plan.commits.length && !plan.pendientes.length) { toast('Todavía no hay cambios para un pull request.'); return; }
        if (await crearPr(sesion, plan)) pintar();
      },
    }, 'Crear pull request…');
    return h('div', { class: 'pr-card' }, h('div', { class: 'pr-fila' }, h('span', { class: 'clip' }, 'Esta rama no tiene pull request'), crear), pr?.error && h('p', { class: 'form-error' }, pr.error));
  }
  const abierto = pr.estado === 'OPEN';
  return h('div', { class: 'pr-card' },
    h('div', { class: 'pr-fila' }, h('span', { class: `pr-estado ${pr.estado.toLowerCase()}` }, pr.borrador && abierto ? 'Borrador' : ESTADOS[pr.estado] ?? pr.estado),
      h('b', { class: 'clip', 'data-propio': '', title: pr.titulo }, `#${pr.numero} ${pr.titulo}`),
      iconButton('refrescar', 'Actualizar el pull request', () => pedir({ accion: 'revisar' })),
      iconButton('web', 'Ver en GitHub', () => attempt('sistema:abrir', { que: 'url', url: pr.url }))),
    abierto && h('details', { class: 'pr-checks', open: pr.comprobaciones === 'falla' }, h('summary', {}, h('span', { class: `pr-punto ${pr.comprobaciones}` }), RESUMEN[pr.comprobaciones]),
      h('ul', {}, (pr.checks ?? []).map((c) => h('li', {}, h('span', { class: `pr-punto ${c.estado}` }), h('span', { class: 'clip', 'data-propio': '' }, c.nombre))))),
    pr.corrigiendo && h('p', { class: 'pr-nota' }, 'Claude está corrigiendo lo que falló.'),
    abierto && h('div', { class: 'pr-fila' },
      h('label', { class: 'form-check' }, h('input', { type: 'checkbox', checked: pr.unir, disabled: pr.borrador, onchange: (evento) => pedir({ accion: 'unir', activo: evento.target.checked }) }), h('span', {}, 'Unir cuando esté listo')),
      h('button', { class: 'btn-quiet', type: 'button', onclick: async () => {
        const mensaje = pendientes ? await pedirMensaje() : '';
        if (mensaje !== null) pedir({ accion: 'subir', mensaje });
      } }, 'Subir cambios')),
    pr.error && h('p', { class: 'form-error' }, pr.error));
}

async function pedirMensaje() {
  const valores = await formDialog('Subir los cambios al pull request', [{ name: 'mensaje', label: 'Mensaje del commit', required: true }], 'Subir');
  return valores ? valores.mensaje : null;
}
