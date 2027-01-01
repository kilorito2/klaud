// Máquinas a las que se entra por SSH para trabajar en Code: agregarlas, editarlas y elegir una carpeta.
import { t } from './idioma.js';
import { attempt, data, refresh, request } from './store.js';
import { conSugerencias } from './controles.js';
import { cerrarTerminal, mostrarTerminal } from './terminal-aparte.js';
import { confirmDialog, createDialog, h, icon, showDialog, toast } from './ui.js';

const PREFIJO = 'ssh://';
export const esRemota = (carpeta) => String(carpeta ?? '').startsWith(PREFIJO);
export const conexiones = () => data.codigo?.conexiones ?? [];
export const conexionDe = (carpeta) => (esRemota(carpeta) ? conexiones().find(({ id }) => id === carpeta.slice(PREFIJO.length).split('/')[0]) ?? null : null);
export const rutaDe = (carpeta) => carpeta.slice(carpeta.indexOf('/', PREFIJO.length));
export const carpetaEn = (conexion, ruta = conexion.carpeta) => `${PREFIJO}${conexion.id}${ruta}`;
// Como se muestra: la ruta de acá, o «servidor: /ruta».
export const verCarpeta = (carpeta) => (esRemota(carpeta) ? `${conexionDe(carpeta)?.nombre ?? 'SSH'}: ${rutaDe(carpeta)}` : carpeta ?? '');

const TERMINAL = 'ssh-nueva';

// Devuelve la conexión guardada, o null.
export function dialogoConexion(previa = null) {
  return new Promise((resolve) => {
    let guardada = null;
    const campo = (name, label, { ayuda, ...props } = {}) => {
      const entrada = h('input', { class: 'field', name, value: previa?.[name] ?? '', spellcheck: false, autocomplete: 'off', ...props });
      return { entrada, fila: h('label', {}, h('span', {}, label), entrada, ayuda && h('small', { class: 'hint' }, ayuda)) };
    };
    const destino = campo('destino', 'Servidor', { placeholder: 'usuario@servidor', required: true, maxLength: 200 });
    const nombre = campo('nombre', 'Nombre', { placeholder: 'Opcional', maxLength: 60 });
    const puerto = campo('puerto', 'Puerto', { placeholder: '22', inputMode: 'numeric', maxLength: 5 });
    const clave = campo('clave', 'Archivo de clave', { placeholder: 'Opcional: usa las de tu carpeta .ssh', maxLength: 500 });
    const carpeta = campo('carpeta', 'Carpeta en esa máquina', { placeholder: '~/proyecto', maxLength: 500 });
    const lugarDestino = h('span');
    destino.entrada.replaceWith(lugarDestino);
    lugarDestino.replaceWith(conSugerencias(destino.entrada, 'Ver los servidores de tu configuración de SSH', async () => (await request('codigo:conexiones')).conocidas));
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const consola = h('div', { class: 'ssh-terminal', hidden: true });
    const confirmar = h('button', { class: 'btn-quiet', type: 'button', hidden: true }, 'Abrir una terminal para confirmarla');
    const guardar = h('button', { class: 'btn-light', type: 'submit' }, 'Probar y guardar');
    const valores = () => ({ ...(previa && { id: previa.id }), ...Object.fromEntries(new FormData(formulario)) });
    const formulario = h('form', { class: 'form', onsubmit: async (event) => {
      event.preventDefault();
      guardar.disabled = true;
      guardar.textContent = t('Conectando…');
      error.hidden = confirmar.hidden = true;
      try {
        guardada = await request('codigo:conexiones', { accion: 'guardar', ...valores() });
        await refresh();
        dialogo.close();
        toast(`${t('Conexión guardada.')} ${guardada.version}`);
      } catch (falla) {
        error.textContent = falla.message;
        error.hidden = false;
        confirmar.hidden = !/identidad de/.test(falla.message);
      }
      guardar.disabled = false;
      guardar.textContent = t('Probar y guardar');
    } },
    h('p', { class: 'dialog-text' }, 'Claude trabaja dentro de esa máquina, con Linux o macOS. Ahí tiene que estar Claude Code con su propia sesión iniciada. Clawst entra con tus claves SSH y no guarda contraseñas.'),
    destino.fila, h('div', { class: 'ssh-fila' }, nombre.fila, puerto.fila), carpeta.fila, clave.fila, error, confirmar, consola,
    h('footer', { class: 'dialog-foot' }, h('button', { class: 'btn-quiet', onclick: () => dialogo.close() }, 'Cancelar'), guardar));
    confirmar.addEventListener('click', async () => {
      confirmar.hidden = true;
      consola.hidden = false;
      error.textContent = t('Compará la huella con la que te dio quien administra la máquina. Si coincide, escribí yes; después salí con exit y probá de nuevo.');
      await cerrarTerminal(TERMINAL);
      const { id: _id, ...conexion } = valores();
      mostrarTerminal(consola, { id: TERMINAL, carpeta: '', conexion, dejarPasar: () => false, textoFin: () => t('La conexión terminó.') });
    });
    const dialogo = createDialog(previa ? 'Editar conexión SSH' : 'Agregar conexión SSH', formulario, { className: 'ssh-dialogo' });
    dialogo.addEventListener('close', () => { cerrarTerminal(TERMINAL); resolve(guardada); });
    showDialog(dialogo);
    destino.entrada.focus();
  });
}

export function dialogoConexiones() {
  const lista = h('div', { class: 'ssh-lista' });
  const pintar = () => lista.replaceChildren(...(conexiones().length ? conexiones().map((una) => h('div', { class: 'ssh-maquina' },
    h('div', {}, h('b', { 'data-propio': '' }, una.nombre), h('small', { 'data-propio': '' }, `${una.destino}${una.puerto ? `:${una.puerto}` : ''} · ${una.carpeta}`)),
    h('button', { class: 'btn-quiet', onclick: async () => { await dialogoConexion(una); pintar(); } }, 'Editar'),
    h('button', { class: 'btn-quiet', onclick: async () => {
      if (!(await confirmDialog('Quitar conexión SSH', `Se quita «${una.nombre}» de Clawst. En esa máquina no se toca nada. Sus sesiones quedan para leer, pero no se pueden seguir.`, 'Quitar'))) return;
      await attempt('codigo:conexiones', { accion: 'quitar', id: una.id });
      await refresh();
      pintar();
    } }, 'Quitar'))) : [h('p', { class: 'empty' }, 'Todavía no hay conexiones.')]));
  pintar();
  const dialogo = createDialog('Conexiones SSH', lista, { className: 'ssh-dialogo', footer: [h('button', { class: 'btn-light', onclick: async () => { await dialogoConexion(); pintar(); } }, 'Agregar conexión SSH')] });
  showDialog(dialogo);
}

// Recorre las carpetas de la otra máquina. Devuelve la elegida, o null.
export function elegirCarpetaRemota(conexion, desde = conexion.carpeta) {
  return new Promise((resolve) => {
    let elegida = null;
    let ruta = desde;
    const donde = h('p', { class: 'ssh-ruta', 'data-propio': '' });
    const lista = h('div', { class: 'ssh-carpetas' });
    const usar = h('button', { class: 'btn-light', onclick: () => { elegida = carpetaEn(conexion, ruta); dialogo.close(); } }, 'Usar esta carpeta');
    const ir = async (destino) => {
      usar.disabled = true;
      lista.replaceChildren(h('p', { class: 'hint' }, 'Conectando…'));
      try {
        const vista = await request('codigo:conexiones', { accion: 'carpetas', id: conexion.id, ruta: destino });
        ruta = vista.ruta;
        donde.textContent = ruta;
        const fila = (nombre, adonde, propio = true) => h('button', { class: 'side-item', onclick: () => ir(adonde), ...(propio && { 'data-propio': '' }) }, icon('carpeta', 'tiny'), h('span', { class: 'clip' }, nombre));
        lista.replaceChildren(...(ruta === '/' ? [] : [fila('Carpeta de arriba', ruta.replace(/\/[^/]+$/, '') || '/', false)]),
          ...vista.carpetas.map((nombre) => fila(nombre, `${ruta === '/' ? '' : ruta}/${nombre}`)));
        usar.disabled = false;
      } catch (falla) { lista.replaceChildren(h('p', { class: 'form-error' }, falla.message)); }
    };
    const dialogo = createDialog('Elegir una carpeta', [donde, lista], { className: 'ssh-dialogo', footer: [h('button', { class: 'btn-quiet', onclick: () => dialogo.close() }, 'Cancelar'), usar] });
    dialogo.addEventListener('close', () => resolve(elegida));
    showDialog(dialogo);
    ir(ruta);
  });
}
