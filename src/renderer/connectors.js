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

// Conectores remotos conocidos que aceptan iniciar sesión desde una aplicación como Clawst.
export const CONECTORES_CONOCIDOS = [
  { nombre: 'Notion', url: 'https://mcp.notion.com/mcp', descripcion: 'Buscá, leé y actualizá las páginas de tu espacio de Notion.' },
  { nombre: 'Canva', url: 'https://mcp.canva.com/mcp', descripcion: 'Creá, buscá y exportá diseños de Canva.' },
  { nombre: 'Linear', url: 'https://mcp.linear.app/mcp', descripcion: 'Tareas, proyectos y ciclos de tu equipo en Linear.' },
  { nombre: 'Atlassian', url: 'https://mcp.atlassian.com/v1/mcp', descripcion: 'Trabajá con Jira y Confluence.' },
  { nombre: 'Supabase', url: 'https://mcp.supabase.com/mcp', descripcion: 'Bases de datos, funciones y proyectos de Supabase.' },
  { nombre: 'Stripe', url: 'https://mcp.stripe.com', descripcion: 'Consultá y administrá pagos, clientes y productos.' },
  { nombre: 'Context7', url: 'https://mcp.context7.com/mcp', descripcion: 'Documentación al día de librerías y frameworks.' },
  { nombre: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp', descripcion: 'Preguntá sobre cualquier repositorio público de GitHub.', sinSesion: true },
  { nombre: 'Hugging Face', url: 'https://huggingface.co/mcp', descripcion: 'Buscá modelos, datos, papers y Spaces.' },
  { nombre: 'Sentry', url: 'https://mcp.sentry.dev/mcp', descripcion: 'Errores y rendimiento de tus aplicaciones.' },
  { nombre: 'Webflow', url: 'https://mcp.webflow.com/mcp', descripcion: 'Editá sitios, páginas y contenido de Webflow.' },
  { nombre: 'Wix', url: 'https://mcp.wix.com/mcp', descripcion: 'Creá y administrá sitios de Wix.' },
  { nombre: 'monday.com', url: 'https://mcp.monday.com/mcp', descripcion: 'Tableros, tareas y equipos de monday.com.' },
  { nombre: 'Intercom', url: 'https://mcp.intercom.com/mcp', descripcion: 'Conversaciones y clientes de Intercom.' },
  { nombre: 'Cloudinary', url: 'https://asset-management.mcp.cloudinary.com/mcp', descripcion: 'Subí, buscá y transformá imágenes y videos.' },
  { nombre: 'PayPal', url: 'https://mcp.paypal.com/mcp', descripcion: 'Facturas, pagos y reportes de PayPal.' },
];

// Agrega un conector remoto y, si pide sesión, abre el navegador para iniciarla.
export async function sumarConector(valores) {
  const estados = await request('conectores:agregar', valores);
  await refresh();
  const nuevo = estados.find(({ nombre }) => nombre === valores.nombre.trim());
  if (nuevo?.estado === 'sesion') conectar(nuevo.nombre);
  else toast(nuevo?.estado === 'lista' ? 'Conector agregado.' : `Agregué el conector, pero no pude conectarme: ${nuevo?.error ?? ''}`);
}

// Botones según el estado del conector.
export function accionesConector({ nombre, estado, url, conSesion }) {
  const quitar = async () => {
    if (!(await confirmDialog('Quitar conector', `Se va a quitar «${nombre}» de Clawst, con su sesión si la tiene.`, 'Quitar'))) return;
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
          await sumarConector(valores);
          dialog.close();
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

export function editarMcp() {
  request('conectores:leer').then(({ ruta, texto }) => {
    const area = h('textarea', { class: 'field config-json', rows: 16, value: texto, spellcheck: false, 'aria-label': 'Configuración de conectores MCP' });
    const mensaje = h('p', { class: 'form-error', role: 'alert' });
    const guardar = h('button', { class: 'btn-light', type: 'submit' }, 'Guardar y recargar');
    const form = h(
      'form',
      {
        class: 'form',
        onsubmit: async (event) => {
          event.preventDefault();
          mensaje.textContent = '';
          guardar.disabled = true;
          try {
            await request('conectores:guardar', area.value);
            dialog.close();
            toast('Conectores guardados. Los servidores se están iniciando.');
          } catch (error) {
            mensaje.textContent = error.message;
            guardar.disabled = false;
          }
        },
      },
      h('p', { class: 'hint' }, 'Formato de claude_desktop_config.json: ', h('code', {}, '{ "mcpServers": { "nombre": { "command": "…", "args": [], "env": {} } } }'), '. Archivo: ', ruta),
      area,
      mensaje,
      h('footer', { class: 'dialog-foot' }, h('button', { class: 'btn-quiet', type: 'button', onclick: () => request('sistema:abrir', { que: 'mcp' }).catch((error) => toast(error.message)) }, 'Abrir archivo'), h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'), guardar),
    );
    const dialog = createDialog('Conectores MCP', form, { className: 'mcp-dialog' });
    showDialog(dialog);
    area.focus();
  }).catch((error) => toast(error.message));
}
