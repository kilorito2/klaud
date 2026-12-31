// Conectores: estados, inicio de sesión y alta de conectores remotos. Lo usan Plugins y Configuración.
import { attempt, refresh, request } from './store.js';
import { confirmDialog, createDialog, h, iconButton, showDialog, toast } from './ui.js';

export const ESTADOS_CONECTOR = {
  lista: 'Conectado', iniciando: 'Iniciando…', conectando: 'Esperando en tu navegador…', sesion: 'Requiere iniciar sesión', error: 'Error', detenido: 'Desactivado',
};

async function conectar(nombre) {
  toast('Completá el inicio de sesión en tu navegador.');
  try {
    await request('conectores:conectar', nombre);
    toast(`Listo: ${nombre} quedó conectado.`);
  } catch (error) {
    toast(error.message);
  }
  await refresh();
}

// Botones según el estado del conector.
export function accionesConector({ nombre, estado, url, conSesion }) {
  const quitar = async () => {
    if (!(await confirmDialog('Quitar conector', `Se va a quitar «${nombre}» de Rusty, con su sesión si la tiene.`, 'Quitar'))) return;
    await attempt('conectores:quitar', nombre);
    await refresh();
  };
  return [
    estado === 'sesion' && h('button', { class: 'btn-light', onclick: () => conectar(nombre) }, 'Conectar'),
    estado === 'conectando' && h('button', { class: 'btn-quiet', onclick: () => attempt('conectores:cancelar', nombre) }, 'Cancelar'),
    conSesion && h('button', { class: 'btn-quiet', onclick: async () => { await attempt('conectores:desconectar', nombre); await refresh(); } }, 'Desconectar'),
    !['detenido', 'conectando', 'sesion'].includes(estado) && iconButton('refrescar', `Reiniciar ${nombre}`, () => attempt('conectores:reiniciar', nombre)),
    url && estado !== 'conectando' && iconButton('papelera', `Quitar ${nombre}`, quitar),
  ].filter(Boolean);
}

export function agregarConector() {
  const campo = (name, label, props = {}) => h('label', {}, h('span', {}, label), h('input', { class: 'field', name, spellcheck: false, autocomplete: 'off', ...props }));
  const error = h('p', { class: 'form-error', role: 'alert' });
  const agregar = h('button', { class: 'btn-light', type: 'submit' }, 'Agregar');
  const form = h(
    'form',
    {
      class: 'form',
      onsubmit: async (event) => {
        event.preventDefault();
        const valores = Object.fromEntries(new FormData(form));
        error.textContent = '';
        agregar.disabled = true;
        try {
          const estados = await request('conectores:agregar', valores);
          await refresh();
          dialog.close();
          const nuevo = estados.find(({ nombre }) => nombre === valores.nombre.trim());
          if (nuevo?.estado === 'sesion') conectar(nuevo.nombre);
          else toast(nuevo?.estado === 'lista' ? 'Conector agregado.' : `Agregué el conector, pero no pude conectarme: ${nuevo?.error ?? ''}`);
        } catch (fallo) {
          error.textContent = fallo.message;
          agregar.disabled = false;
        }
      },
    },
    campo('nombre', 'Nombre', { required: true, maxLength: 41, placeholder: 'p. ej. Notion' }),
    campo('url', 'URL del servidor MCP remoto', { required: true, type: 'url', placeholder: 'https://…' }),
    h('details', { class: 'form-extra' }, h('summary', {}, 'Configuración avanzada'),
      campo('clienteId', 'ID de cliente de OAuth (opcional)'),
      campo('clienteSecreto', 'Secreto de cliente de OAuth (opcional)', { type: 'password' })),
    h('p', { class: 'hint' }, 'Usá solo conectores de desarrolladores en los que confíes: van a recibir lo que Claude les mande.'),
    error,
    h('footer', { class: 'dialog-foot' }, h('button', { class: 'btn-quiet', onclick: () => dialog.close() }, 'Cancelar'), agregar),
  );
  const dialog = createDialog('Agregar conector personalizado', form);
  showDialog(dialog);
  form.querySelector('input').focus();
}
