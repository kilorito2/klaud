// Configuración: ventana de dos paneles (navegación + sección) con la misma estructura
// y lenguaje visual que Claude Desktop. Cada control está conectado a una función real.
import { colorDe, CON_COLOR, CONJUNTOS, CUERPOS, GESTOS, miniClaude, muestraMini, ROPERO, SIN_ROPA } from './mini.js';
import { locale, t } from './idioma.js';
import { attempt, data, navigate, onData, refresh, request } from './store.js';
import { speak } from './composer.js';
import { accionesConector, agregarConector, editarMcp, ESTADOS_CONECTOR } from './connectors.js';
import { abrirPerfil, avatar, tienePerfil } from './profile.js';
import { openRemote } from './remote.js';
import { actualizarUso, filaUsoAjustes, planBonito, textoActualizado, ventanasUso } from './usage.js';
import { paneAtajos } from './atajos.js';
import { colorear, TEMAS_CODIGO } from './colores.js';
import { abrirCredenciales } from './credenciales.js';
import { abrirBienvenida } from './bienvenida.js';
import { abrirImportarEditor } from './importar-editor.js';
import { conSugerencias, elegirColor } from './controles.js';
import { FONDOS, muestraFondo, muestraPropia, previaFondo, seMueve } from './fondo.js';
import { confirmDialog, copyText, createDialog, formDialog, h, icon, iconButton, openMenu, showDialog, timeAgo, toast } from './ui.js';
import { conControles, conMarca, enFila, llenar, salida } from './movimiento.js';

const NS = 'http://www.w3.org/2000/svg';

const ICONOS = {
  cuenta: '<circle cx="10" cy="6.300" r="3.200"/><path d="M3.400 17c.500-3.300 3.100-5.300 6.600-5.300s6.100 2 6.600 5.300"/>',
  facturacion: '<rect x="2.500" y="4.500" width="15" height="11" rx="2"/><path d="M2.500 8.200h15M5.500 12.200h3.500"/>',
  uso: '<path d="M4 16.200V10.500M8.200 16.200V6M12.400 16.200V8.800M16.600 16.200V4.300"/>',
  apariencia: '<path d="M10 2.800a7.200 7.200 0 1 0 0 14.400c1 0 1.600-.800 1.600-1.600 0-.400-.200-.800-.200-1.200 0-.900.700-1.600 1.600-1.600h1.800A3.200 3.200 0 0 0 18 9.600C17.600 5.800 14.200 2.800 10 2.800Z"/><circle cx="6.300" cy="10.300" r=".9"/><circle cx="8.400" cy="6.300" r=".9"/><circle cx="12.400" cy="6.100" r=".9"/><circle cx="15.200" cy="9.100" r=".9"/>',
  tuclaude: '<path d="M2.800 9.400 10 3.200l7.200 6.200v5.800A1.300 1.300 0 0 1 15.900 16.500H4.100A1.300 1.300 0 0 1 2.800 15.200Z"/><path d="M7.800 16.500v-4.300h4.400v4.300"/>',
  capacidades: '<rect x="3" y="6.600" width="14" height="10.400" rx="2"/><path d="M7.500 6.600V5.100A1.100 1.100 0 0 1 8.600 4h2.800A1.100 1.100 0 0 1 12.500 5.100V6.600M3 10.800h14"/>',
  notificaciones: '<path d="M4.300 13.800c.900-.900 1.300-2.200 1.300-3.600V8.400a4.400 4.400 0 0 1 8.800 0v1.800c0 1.400.400 2.700 1.300 3.600ZM8.200 16.300a1.900 1.900 0 0 0 3.600 0"/>',
  privacidad: '<path d="M10 2.800 3.800 5.300v4.200c0 3.700 2.500 6.400 6.200 7.700 3.700-1.300 6.200-4 6.200-7.700V5.300Z"/><path d="M7.300 10.100 9.200 12l3.500-3.700"/>',
  bienestar: '<path d="M10 16.800 4.100 11.200A3.700 3.700 0 0 1 9.400 6l.600.700.600-.700a3.700 3.700 0 0 1 5.300 5.200Z"/>',
  plugins: '<path d="M10.200 4.700 15.300 9.800 13.100 12.500A4.800 4.800 0 0 1 6.500 13.500 4.800 4.800 0 0 1 7.500 6.900ZM6.400 13.600 2.900 16.900M11.700 6.200 14.300 3.400M13.800 8.300 16.600 5.700"/>',
  code: '<path d="M7 6 2.800 10 7 14M13 6l4.200 4-4.200 4"/>',
  aplicacion: '<rect x="3" y="4" width="14" height="10" rx="1.500"/><path d="M7 17h6M10 14v3"/>',
  monitor: '<rect x="3" y="4" width="14" height="10" rx="1.500"/><path d="M7 17h6M10 14v3"/>',
  sol: '<circle cx="10" cy="10" r="3.300"/><path d="M10 2.500V4M10 16v1.500M2.500 10H4M16 10h1.500M4.700 4.700 5.800 5.800M14.200 14.200l1.100 1.100M15.300 4.700 14.200 5.800M5.800 14.200 4.700 15.300"/>',
  luna: '<path d="M16.500 11.500A7 7 0 0 1 8.500 3.500 7 7 0 1 0 16.500 11.500Z"/>',
  plan: '<circle cx="10" cy="4.600" r="2"/><path d="M10 6.600v3M6.200 10.400h7.600M6.200 10.400 4.200 16.200M13.800 10.400l2 5.800M10 9.600v6"/>',
  cerrar: '<path d="M5.500 5.500 14.500 14.500M14.500 5.500 5.500 14.500"/>',
};

const SECCIONES = [
  { id: 'cuenta', label: 'Cuenta', grupo: 1, palabras: 'perfil foto apodo trabajo idioma nombre acceso suscripcion clave api iniciar sesion comprobar id instalacion anthropic' },
  { id: 'facturacion', label: 'Facturación', grupo: 1, palabras: 'plan pro factura pago suscripcion api consola' },
  { id: 'uso', label: 'Uso', grupo: 1, palabras: 'limites uso plan 5 horas semanal sesion actual todos los modelos creditos' },
  { id: 'apariencia', label: 'Apariencia', grupo: 2, palabras: 'tema fondo pantalla wallpaper imagen video gif estilo minecraft bloques color sombra claro oscuro sistema ancho conversacion fuente letra tamaño codigo contraste dislexia desplazarse atajos tecla idioma accesibilidad movimiento reducir' },
  { id: 'tuclaude', label: 'Tu Claude', grupo: 2, palabras: 'instrucciones personales memoria buscar chats personalizacion' },
  { id: 'capacidades', label: 'Capacidades', grupo: 2, palabras: 'artefactos graficos diagramas busqueda web leer paginas ejecutar codigo plugins voz leer respuestas dictado aprobar credenciales contraseña token clave sitio diseño' },
  { id: 'notificaciones', label: 'Notificaciones', grupo: 2, palabras: 'avisos notificaciones banners insignia sonido parpadeo permisos preguntas tarea completada tareas programadas' },
  { id: 'privacidad', label: 'Privacidad', grupo: 2, palabras: 'datos carpeta registros diagnostico privacidad' },
  { id: 'bienestar', label: 'Bienestar', grupo: 2, palabras: 'descanso recordatorio pausa bienestar horas de silencio no molestar' },
  { id: 'plugins', label: 'Plugins', grupo: 3, palabras: 'conectores mcp servidores herramientas mcp.json' },
  { id: 'code', label: 'Code', grupo: 3, palabras: 'claude code modelo esfuerzo permisos control remoto importar sesiones memoria estilo sugerencias flujos archivar navegador cookies transcripcion settings.json sandbox aislamiento worktree rama prefijo pull request github chrome extension computadora sitios permitidos aplicaciones bloqueadas importar editor vscode cursor windsurf carpetas' },
  { id: 'aplicacion', label: 'Aplicación de escritorio', grupo: 4, palabras: 'version actualizaciones inicio arranque windows descargas dictado suspender activa atajo entrada rapida bandeja aceleracion hardware diagnostico registros reiniciar atajos teclado' },
];

const MODOS_CODIGO = [
  ['auto', 'Automático'], ['acceptEdits', 'Aceptar ediciones'], ['plan', 'Solo planificar'],
  ['manual', 'Preguntar'], ['dontAsk', 'No preguntar'], ['bypassPermissions', 'Sin permisos'],
];
const TRABAJOS = ['Ingeniería de software', 'Producto', 'Diseño', 'Ciencia de datos', 'Marketing', 'Ventas', 'Finanzas', 'Operaciones', 'Recursos humanos', 'Legal', 'Educación', 'Estudiante', 'Investigación', 'Creación de contenido', 'Otro'];
const FUENTES = [['predeterminada', 'Predeterminada'], ['sistema', 'Del sistema'], ['atkinson', 'Atkinson Hyperlegible Next'], ['dislexia', 'OpenDyslexic'], ['bloques', 'Bloques'], ['consola', 'Consola'], ['mano', 'Escrita a mano']];
// Estilos de letra listos. Lo que un estilo no nombra queda en lo de siempre (LETRA_BASE).
const LETRA_BASE = { fuenteInterfaz: 'predeterminada', fuenteRespuestas: 'interfaz', tamanoLetra: 15, espaciadoLetra: 0, interlineado: 1.6, sombraLetra: false, colorLetra: '' };
const LETRAS = [
  ['clasica', 'Clásica', {}],
  ['bloques', 'Bloques', { fuenteInterfaz: 'bloques', tamanoLetra: 18, sombraLetra: true }],
  ['libro', 'Libro', { fuenteRespuestas: 'serif', tamanoLetra: 17, interlineado: 1.8 }],
  ['consola', 'Consola', { fuenteInterfaz: 'consola', tamanoLetra: 14, colorLetra: '#9fe3a8' }],
  ['mano', 'A mano', { fuenteInterfaz: 'mano', tamanoLetra: 15, interlineado: 1.8 }],
  ['facil', 'Fácil de leer', { fuenteInterfaz: 'atkinson', tamanoLetra: 18, espaciadoLetra: 2, interlineado: 1.8 }],
];
const NIVELES = [['no', 'Desactivado'], ['insignia', 'Solo insignia'], ['banner', 'Banners']];
const DIAS = [[1, 'L', 'Lunes'], [2, 'M', 'Martes'], [3, 'X', 'Miércoles'], [4, 'J', 'Jueves'], [5, 'V', 'Viernes'], [6, 'S', 'Sábado'], [0, 'D', 'Domingo']];
export const IDIOMAS = [['es', 'Español'], ['en', 'English']];
// Palabras para buscar una sección cuando Clawst está en inglés.
const EN_INGLES = {
  cuenta: 'profile photo name nickname work language access subscription api key sign in', uso: 'usage limits plan weekly session', facturacion: 'billing payment invoices',
  apariencia: 'theme wallpaper background image video letters style color shadow dark light font size width contrast dyslexia motion zoom shortcuts', tuclaude: 'instructions memory search chats', capacidades: 'artifacts charts web search tools voice dictation code',
  notificaciones: 'notifications sound banner quiet hours', privacidad: 'privacy data folder logs import export', bienestar: 'break reminder quiet hours',
  plugins: 'connectors mcp tools', code: 'model effort permissions memory style browser cookies archive settings.json sandbox isolation worktree branch prefix pull request github chrome extension computer use allowed sites denied apps', aplicacion: 'startup tray shortcuts updates downloads version hardware storage',
};
const distribuible = () => data.variante === 'distribuible';

let dialog = null;
let seccionActual = 'cuenta';
let razon = null;
let paneEl = null;
let navLista = null;
let buscador = null;
let filtroPlugins = '';
let sistema = { usuario: '', atajoError: null };
let escuchaDatos = false;

// Texto corto para avisar el resultado de una importación de Claude.
export function resumenImportacion(resultado) {
  if (!resultado) return '';
  const partesDeExport = (r) => {
    const partes = [];
    if (r.conversacionesNuevas > 0) partes.push(`${r.conversacionesNuevas} conversaciones`);
    else if (r.conversacionesActualizadas > 0) partes.push(`${r.conversacionesActualizadas} conversaciones actualizadas`);
    if (r.proyectosNuevos > 0) partes.push(`${r.proyectosNuevos} proyecto${r.proyectosNuevos === 1 ? '' : 's'}`);
    if (r.diseno?.chatsNuevos > 0) partes.push(`${r.diseno.chatsNuevos} chats de diseño`);
    if (r.nube?.sesionesNuevas > 0) partes.push(`${r.nube.sesionesNuevas} sesiones de Claude Code en la nube`);
    if (r.memorias?.documentos > 0) partes.push(`${r.memorias.documentos} archivos de memoria`);
    if (r.artefactos?.artefactos > 0) partes.push(`${r.artefactos.artefactos} artefactos publicados`);
    return partes;
  };
  if (resultado.tipo === 'export') {
    if (resultado.yaImportado) return `El export «${resultado.archivo}» ya se había importado.`;
    const partes = partesDeExport(resultado);
    if (partes.length === 0) {
      if (resultado.conversacionesExistentes > 0) return `El export «${resultado.archivo}» ya estaba importado.`;
      return (resultado.categorias?.length ?? 0) > 0
        ? `El archivo «${resultado.archivo}» se archivó en Clawst (${resultado.categorias.join(', ')}).`
        : `El export «${resultado.archivo}» no tenía conversaciones nuevas.`;
    }
    return `Importé ${partes.join(', ')} de Claude${resultado.conversaciones > 0 ? ` (${resultado.mensajes} mensajes)` : ''}.`;
  }
  if (resultado.tipo === 'export-lote') {
    const partes = [];
    if (resultado.conversacionesNuevas > 0) partes.push(`${resultado.conversacionesNuevas} conversaciones`);
    else if (resultado.conversacionesActualizadas > 0) partes.push(`${resultado.conversacionesActualizadas} conversaciones actualizadas`);
    if (resultado.proyectosNuevos > 0) partes.push(`${resultado.proyectosNuevos} proyecto${resultado.proyectosNuevos === 1 ? '' : 's'}`);
    if (resultado.disenoChats > 0) partes.push(`${resultado.disenoChats} chats de diseño`);
    if (resultado.nubeSesiones > 0) partes.push(`${resultado.nubeSesiones} sesiones de Claude Code en la nube`);
    if (resultado.memoriasDocumentos > 0) partes.push(`${resultado.memoriasDocumentos} archivos de memoria`);
    if (resultado.artefactos > 0) partes.push(`${resultado.artefactos} artefactos publicados`);
    return `Importé el export de Claude (${resultado.archivos} archivos)${partes.length ? `: ${partes.join(', ')}` : ''}.`;
  }
  if (resultado.tipo === 'manifiesto') {
    const faltan = resultado.faltantes?.length ?? 0;
    if (resultado.yaRegistrado) return '';
    return faltan > 0
      ? `Claude exportó un manifiesto con ${resultado.total} archivos. Faltan descargar ${faltan}: abrí los enlaces del export en tu navegador y dejalos en Descargas; Clawst los importa solos.`
      : `El manifiesto de export de Claude ya tiene sus ${resultado.total} archivos en Descargas; Clawst los está importando.`;
  }
  if (resultado.tipo === 'local') {
    const partes = [];
    if (resultado.sesiones > 0) partes.push(`${resultado.sesiones} sesiones de Claude Code`);
    if (resultado.conectores?.length > 0) partes.push(`${resultado.conectores.length} conector${resultado.conectores.length === 1 ? '' : 'es'}`);
    if (resultado.instrucciones) partes.push('tus instrucciones');
    return partes.length > 0 ? `Importé ${partes.join(', ')} de Claude.` : '';
  }
  return '';
}

/* ---------- Utilidades ---------- */

const normalizar = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function svgIcono(contenido, clase = 'cfg-ico') {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', clase);
  svg.innerHTML = contenido;
  return svg;
}

async function abrirUrl(url) {
  try { await request('sistema:abrir', { que: 'url', url }); } catch (error) { toast(error.message); }
}

async function accionSistema(que) {
  try { await request('sistema:abrir', { que }); } catch (error) { toast(error.message); }
}

async function cambiar(cambios) {
  const resultado = await attempt('ajustes:cambiar', cambios);
  if (resultado !== undefined) {
    try { await refresh(); } catch { /* sin cambios */ }
    renderPane();
  }
  return resultado;
}

async function cambiarCodigo(cambios) {
  const resultado = await attempt('codigo:preferencias', cambios);
  if (resultado !== undefined) {
    try { await refresh(); } catch { /* sin cambios */ }
    renderPane();
  }
  return resultado;
}

/* ---------- Piezas de interfaz ---------- */

function fila(titulo, descripcion, control) {
  return h(
    'div',
    { class: 'cfg-row' },
    h(
      'div',
      { class: 'cfg-row-main' },
      typeof titulo === 'string' ? h('div', { class: 'cfg-row-titulo' }, titulo) : titulo,
      descripcion ? h('div', { class: 'cfg-row-desc' }, descripcion) : null,
    ),
    control ? h('div', { class: 'cfg-row-ctl' }, control) : null,
  );
}

function bloque(titulo, descripcion, ...contenido) {
  return h(
    'div',
    { class: 'cfg-block' },
    typeof titulo === 'string' ? h('div', { class: 'cfg-row-titulo' }, titulo) : titulo,
    descripcion ? h('div', { class: 'cfg-row-desc' }, descripcion) : null,
    h('div', { class: 'cfg-block-body' }, ...contenido),
  );
}

const tituloGrupo = (texto) => h('h3', { class: 'cfg-h' }, texto);
const tituloSeccion = (texto, extra) => h('h2', { class: 'cfg-titulo' }, texto, extra ? h('span', { class: 'cfg-plan' }, extra) : null);

function boton(texto, accion, { clase = 'cfg-btn', title, icono } = {}) {
  return h(
    'button',
    { class: clase, type: 'button', title: title ?? null, onclick: (evento) => { evento.stopPropagation(); accion(evento); } },
    icono ? icon(icono) : null,
    h('span', {}, texto),
  );
}

function enlace(texto, url) {
  return h('button', { class: 'cfg-link', type: 'button', onclick: () => abrirUrl(url) }, texto);
}

function conmutador(activo, accion, etiqueta) {
  const botonSwitch = h('button', {
    class: `cfg-switch${activo ? ' on' : ''}`, type: 'button', role: 'switch', 'aria-checked': String(Boolean(activo)),
    'aria-label': etiqueta ?? null,
  });
  botonSwitch.append(h('span', { class: 'cfg-knob' }));
  botonSwitch.addEventListener('click', async () => {
    if (botonSwitch.dataset.ocupado === '1') return;
    botonSwitch.dataset.ocupado = '1';
    try { await accion(!activo); } finally { botonSwitch.dataset.ocupado = ''; }
  });
  return botonSwitch;
}

function selector(opciones, valor, accion, { caja = false, etiqueta } = {}) {
  const sel = h(
    'select',
    { class: 'cfg-select', 'aria-label': etiqueta ?? null, onchange: (evento) => accion(evento.target.value) },
    ...opciones.map(([v, l]) => h('option', { value: v, selected: v === valor }, l)),
  );
  return h('span', { class: `cfg-select-wrap${caja ? ' caja' : ''}` }, sel, svgIcono('<path d="M5.500 7.800 10 12.200l4.500-4.400"/>', 'cfg-chevron'));
}

function segmentado(opciones, valor, accion, { iconos = false, etiqueta } = {}) {
  return h(
    'div',
    { class: `cfg-seg${iconos ? ' iconos' : ''}`, role: 'group', 'aria-label': etiqueta ?? null },
    ...opciones.map(([v, l, ico]) => h(
      'button',
      {
        type: 'button', class: v === valor ? 'sel' : '', title: l, 'aria-label': l, 'aria-pressed': String(v === valor),
        onclick: () => accion(v),
      },
      ico ? svgIcono(ico, 'cfg-seg-ico') : l,
    )),
  );
}

// Fila con un interruptor o una lista atados a un ajuste.
const filaAjuste = (clave, titulo, descripcion) => fila(titulo, descripcion, conmutador(Boolean(data.ajustes[clave]), (valor) => cambiar({ [clave]: valor }), titulo));
const filaLista = (clave, titulo, descripcion, opciones) => fila(titulo, descripcion, selector(opciones, data.ajustes[clave], (valor) => cambiar({ [clave]: valor }), { caja: true, etiqueta: titulo }));

/* ---------- Secciones ---------- */

function paneCuenta() {
  const ajustes = data.ajustes;
  const sub = data.suscripcion ?? { disponible: false, activa: false };
  const usuario = sistema.usuario || '';
  const noticia = razon ? h('p', { class: 'cfg-aviso', role: 'alert' }, razon) : null;

  const estado = h('div', { class: 'cfg-status' });
  const pintarEstado = (info) => {
    if (!info) {
      estado.className = 'cfg-status';
      estado.textContent = 'Comprobando la suscripción…';
      return;
    }
    estado.className = `cfg-status ${info.activa ? 'activo' : 'inactivo'}`;
    if (info.activa) {
      const plan = info.plan ? `Claude ${String(info.plan).toUpperCase()}` : 'Suscripción de Claude';
      estado.replaceChildren(
        h('b', {}, `Conectado con ${plan}`),
        info.email && h('span', { class: 'cfg-privado' }, info.email),
        info.vence && h('small', {}, `Sesión válida hasta ${new Date(info.vence).toLocaleDateString(locale(), { dateStyle: 'long' })}.`),
      );
    } else {
      estado.replaceChildren(
        h('b', {}, info.disponible ? 'Claude Code está instalado, pero sin sesión de Claude' : 'Claude Code no está instalado'),
        h('span', {}, info.error ?? 'Ejecutá `claude auth login` para iniciar sesión.'),
      );
    }
  };
  pintarEstado(sub);

  const nombre = h('input', {
    class: 'cfg-input', type: 'text', value: ajustes.nombrePerfil || usuario, maxLength: 60, spellcheck: false,
    ariaLabel: 'Nombre completo', placeholder: usuario,
    onchange: (evento) => cambiar({ nombrePerfil: evento.target.value }),
  });

  const comprobar = boton('Comprobar de nuevo', async () => {
    estado.className = 'cfg-status';
    estado.textContent = 'Comprobando la suscripción…';
    const info = await attempt('suscripcion:estado', true);
    if (info) {
      data.suscripcion = info;
      pintarEstado(info);
      toast(info.activa ? 'Suscripción de Claude activa y lista.' : 'La suscripción de Claude no está activa.');
    }
  }, { clase: 'cfg-btn-ghost' });

  const iniciarSesion = boton('Iniciar sesión en Claude Code', async () => {
    const resultado = await attempt('suscripcion:iniciar-sesion');
    if (resultado !== undefined) {
      toast('Se abrió una ventana para iniciar sesión en Claude Code. Completá el inicio y pulsá «Comprobar de nuevo».');
    }
  });

  const clave = h('input', {
    class: 'cfg-input', type: 'password', autocomplete: 'off', spellcheck: false, ariaLabel: 'Clave de la API de Claude',
    placeholder: ajustes.tieneClave ? 'Hay una clave guardada. Pegá otra para cambiarla.' : 'sk-ant-…',
  });
  const mensajeClave = h('p', { class: 'form-error', role: 'alert' });
  const guardarClave = h('button', {
    class: 'cfg-btn', type: 'button',
    onclick: async (evento) => {
      const control = evento.currentTarget;
      const valor = clave.value.trim();
      mensajeClave.textContent = '';
      if (!valor) {
        mensajeClave.textContent = 'Pegá una clave primero.';
        return;
      }
      control.disabled = true;
      control.textContent = 'Comprobando…';
      try {
        await request('ajustes:clave', valor);
        await refresh();
        toast('Listo: la clave funciona y quedó guardada.');
        renderPane();
      } catch (error) {
        mensajeClave.textContent = error.message;
        control.disabled = false;
        control.textContent = 'Guardar';
      }
    },
  }, 'Guardar');

  const quitarClave = ajustes.tieneClave && boton('Quitar clave', async () => {
    await attempt('ajustes:clave', null);
    await refresh();
    toast('Quité la clave de este equipo.');
    renderPane();
  }, { clase: 'cfg-btn-ghost' });

  const copiarId = async () => {
    try {
      await navigator.clipboard.writeText(ajustes.idInstalacion ?? '');
      toast('ID de instalación copiado.');
    } catch {
      toast('No se pudo copiar el ID.');
    }
  };

  return [
    noticia,
    tituloSeccion('Perfil'),
    fila(tienePerfil() ? 'Tu perfil' : 'Perfil', 'Foto, presentación y los artefactos que quieras mostrar. Se guarda en esta computadora.',
      h('span', { class: 'cfg-perfil' }, avatar('perfil-foto chica'), boton(tienePerfil() ? 'Ver perfil' : 'Crear perfil', () => { dialog.close(); abrirPerfil(); }))),
    fila('Nombre completo', 'Así te llamamos en Clawst. Se guarda solo en esta computadora.', nombre),
    fila('¿Cómo querés que Claude te llame?', 'Claude lo usa en los chats de Clawst.', h('input', {
      class: 'cfg-input', type: 'text', value: ajustes.apodo ?? '', maxLength: 60, spellcheck: false, ariaLabel: '¿Cómo querés que Claude te llame?',
      onchange: (evento) => cambiar({ apodo: evento.target.value }),
    })),
    fila('¿Qué describe mejor tu trabajo?', 'Ayuda a Claude a dar ejemplos que te sirvan.', selector(
      [['', 'Elegí una opción'], ...TRABAJOS.map((trabajo) => [trabajo, trabajo])], ajustes.trabajo ?? '', (valor) => cambiar({ trabajo: valor }),
      { caja: true, etiqueta: '¿Qué describe mejor tu trabajo?' },
    )),
    fila('Idioma', 'Idioma de los menús y las pantallas. Claude responde en el idioma en que le escribas.', selector(IDIOMAS, ajustes.idioma ?? 'es', cambiarIdioma, { caja: true, etiqueta: 'Idioma' })),
    fila('Saludarte por tu nombre en esta aplicación', 'Si lo desactivás, el saludo de inicio no usa tu nombre.', conmutador(ajustes.saludarPorNombre !== false, (valor) => cambiar({ saludarPorNombre: valor }), 'Saludarte por tu nombre en esta aplicación')),
    tituloGrupo('Acceso a Claude'),
    distribuible() ? h('p', { class: 'cfg-parrafo' }, 'Clawst usa tu propia clave de la API de Claude. Se crea en platform.claude.com y el consumo se factura en tu cuenta.') : [
    h('div', { class: 'cfg-status-block' }, estado, h('div', { class: 'cfg-acciones' }, comprobar, iniciarSesion)),
    h('p', { class: 'cfg-parrafo' }, 'La suscripción usa el SDK oficial de Claude Agent con tu sesión de Claude Code (plan Pro o Max). La clave de la API es opcional y solo se usa si elegís esa vía o si la suscripción no está disponible en modo Automático.'),
    fila('Método de acceso', 'Automático usa la suscripción si está activa; si no, la clave de la API.', selector(
      [['auto', 'Automático (suscripción primero)'], ['suscripcion', 'Solo suscripción de Claude'], ['api', 'Solo clave de la API']],
      ajustes.modoAcceso ?? 'auto', (valor) => cambiar({ modoAcceso: valor }), { caja: true, etiqueta: 'Método de acceso' },
    )),
    ],
    bloque(
      distribuible() ? 'Clave de la API' : 'Clave de la API (alternativa)',
      distribuible() ? 'Se guarda cifrada con tu cuenta de Windows y nunca llega a la interfaz.' : 'Se guarda cifrada con tu cuenta de Windows y nunca llega a la interfaz. El plan Pro no incluye el uso de la API: se paga aparte en platform.claude.com.',
      h('div', { class: 'cfg-campo-fila' }, clave, guardarClave, quitarClave || null),
      mensajeClave,
    ),
    tituloGrupo('Instalación'),
    fila('ID de la instalación', h('code', { class: 'cfg-code cfg-privado' }, ajustes.idInstalacion ?? ''), boton('Copiar', copiarId, { clase: 'cfg-btn-ghost', title: 'Copiar ID de instalación' })),
    ...(distribuible() ? [] : [
      tituloGrupo('Seguridad de tu cuenta'),
      h('p', { class: 'cfg-parrafo' }, 'Esto es de tu cuenta de Anthropic: Clawst no lo ve ni lo puede cambiar. Cada botón abre claude.ai.'),
      fila('Verificación en dos pasos', 'Pide un código además de tu sesión.', boton('Configurar', () => abrirUrl('https://claude.ai/settings/account'), { clase: 'cfg-btn-ghost' })),
      fila('Dónde tienes la sesión iniciada', 'Dispositivos, ubicación y última actividad. También se cierran todas las sesiones desde ahí.', boton('Ver', () => abrirUrl('https://claude.ai/settings/account'), { clase: 'cfg-btn-ghost' })),
      fila('ID de la organización y datos de la cuenta', 'Identificador, correo y eliminación de la cuenta.', boton('Ver', () => abrirUrl('https://claude.ai/settings/account'), { clase: 'cfg-btn-ghost' })),
    ]),
  ];
}

export async function cambiarIdioma(idioma) {
  // Se recarga para volver a dibujar todo en el idioma nuevo.
  if ((await attempt('ajustes:cambiar', { idioma })) !== undefined) location.reload();
}

function paneFacturacion() {
  const ajustes = data.ajustes;
  const sub = data.suscripcion ?? {};
  const plan = sub.activa ? `Claude ${planBonito(sub.plan)}` : null;
  const vence = sub.vence ? new Date(sub.vence).toLocaleDateString(locale(), { dateStyle: 'long' }) : null;
  return [
    h('div', { class: 'cfg-plan-box' },
      svgIcono(ICONOS.plan, 'cfg-plan-ico'),
      h('div', {}, h('b', {}, plan ?? 'Sin suscripción activa'), h('span', {}, sub.activa ? (sub.metodo === 'claude.ai' ? 'Suscripción de Claude' : `Método: ${sub.metodo}`) : (ajustes.tieneClave ? 'Clave de la API' : 'Iniciá sesión en Cuenta'))),
    ),
    tituloSeccion('Facturación'),
    fila('Suscripción de Claude', sub.activa ? 'La suscripción se gestiona en claude.ai o en la app móvil; Clawst la usa a través de Claude Code.' : 'No hay una suscripción activa detectada en Claude Code.', boton('Administrar en claude.ai', () => abrirUrl('https://claude.ai/settings/billing'))),
    fila('Sesión de Claude Code', vence ? `Válida hasta el ${vence}.` : 'Sin una sesión de claude.ai detectada.', boton('Abrir Cuenta', () => irASeccion('cuenta'), { clase: 'cfg-btn-ghost' })),
    fila('Método de pago y facturas', 'Agregar o actualizar la tarjeta, ver su vencimiento y descargar facturas.', boton('Abrir en claude.ai', () => abrirUrl('https://claude.ai/settings/billing'), { clase: 'cfg-btn-ghost' })),
    tituloGrupo('Consumo de la API'),
    fila('Clave de la API de Anthropic', 'Si elegís la clave de API como método de acceso, el consumo se factura y se consulta en la consola de Anthropic.', boton('Abrir consola', () => abrirUrl('https://console.anthropic.com/settings/billing'))),
    h('p', { class: 'cfg-parrafo' }, 'Clawst no guarda datos de pago ni puede modificar tu suscripción: los cobros y las facturas se administran en claude.ai o en la tienda desde la que te suscribiste.'),
  ];
}

let consultandoUso = false;
let falloUso = null;

async function consultarUso(forzar) {
  if (consultandoUso || !data.suscripcion?.activa) return;
  consultandoUso = true;
  if (seccionActual === 'uso') renderPane();
  falloUso = await actualizarUso({ forzar });
  consultandoUso = false;
  if (seccionActual === 'uso') renderPane();
}

function paneUso() {
  const uso = data.uso ?? null;
  const activa = Boolean(data.suscripcion?.activa);
  const plan = activa ? data.suscripcion.plan : null;
  const cuerpo = [tituloSeccion('Límites de uso del plan', plan ? planBonito(plan) : null)];
  const filas = activa ? ventanasUso(uso) : [];
  if (!activa) {
    cuerpo.push(h('p', { class: 'cfg-parrafo' }, 'No hay una suscripción activa. Iniciá sesión en Cuenta para ver los límites de tu plan.'));
  } else if (filas.length === 0) {
    cuerpo.push(h('p', { class: 'cfg-parrafo' }, consultandoUso ? 'Consultando los límites de tu plan…' : 'Tu plan no informó ningún límite.'));
  } else {
    cuerpo.push(...filas.filter(({ semanal }) => !semanal).map(filaUsoAjustes));
    cuerpo.push(tituloGrupo('Límites semanales'));
    cuerpo.push(h('button', { class: 'cfg-link cfg-link-uso', type: 'button', onclick: () => abrirUrl('https://support.claude.com/articles/11647753-understanding-usage-and-length-limits') }, 'Más información sobre los límites de uso'));
    cuerpo.push(...filas.filter(({ semanal }) => semanal).map(filaUsoAjustes));
  }
  if (activa) {
    if (falloUso) cuerpo.push(h('p', { class: 'cfg-aviso', role: 'alert' }, `No se pudo actualizar: ${falloUso}`));
    const actualizar = boton('Actualizar', () => consultarUso(true), { clase: 'cfg-btn-ghost' });
    actualizar.disabled = consultandoUso;
    cuerpo.push(fila(consultandoUso ? 'Consultando tu plan…' : textoActualizado(uso), uso?.fuente === 'respuesta' ? 'Es el último dato que llegó junto con una respuesta de Claude.' : 'Son los límites de tu cuenta, los mismos que muestra /usage en Claude Code. Consultarlos no gasta cuota.', actualizar));
    if (uso?.extra) {
      cuerpo.push(fila('Uso extra', uso.extra.activo
        ? `Activado: si llegás a un límite, podés seguir con cobro aparte.${uso.extra.usado === null ? '' : ` Llevás usado el ${Math.round(uso.extra.usado * 100)}% de tu tope mensual.`}`
        : 'Desactivado: al llegar a un límite, Claude se detiene hasta que se restablezca.'));
    }
  }
  cuerpo.push(tituloGrupo('Uso que cubrimos por ti'));
  cuerpo.push(h('p', { class: 'cfg-parrafo' }, 'Claude Code no le informa estos saldos a Clawst, así que no se muestran números: se ven en tu cuenta.'));
  const verUso = () => boton('Ver', () => abrirUrl('https://claude.ai/settings/usage'), { clase: 'cfg-btn-ghost' });
  cuerpo.push(fila('Crédito de Claude Duet y límite de 24 horas', 'Cuánto queda y cuándo se restablece.', verUso()));
  cuerpo.push(fila('Restablecimientos de límite', 'Si Anthropic te dio alguno.', verUso()));
  cuerpo.push(fila('Créditos de uso', 'Comprar créditos y elegir si querés seguir al llegar a un límite.', verUso()));
  cuerpo.push(fila('Ver uso completo en claude.ai', 'Consultá los créditos, el consumo y los restablecimientos de tu cuenta.', boton('Abrir en claude.ai', () => abrirUrl('https://claude.ai/settings/usage'), { clase: 'cfg-btn-ghost' })));
  return cuerpo;
}

// Las fuentes instaladas se piden al abrir la lista: el sistema exige que sea por una acción de la persona.
let fuentes = [];
async function listarFuentes() {
  if (!fuentes.length && window.queryLocalFonts) fuentes = [...new Set((await window.queryLocalFonts()).map(({ family }) => family))];
  return fuentes;
}
const conFuentes = (campo) => conSugerencias(campo, 'Ver las fuentes instaladas', listarFuentes, { fuentes: true });

function filaFuenteInterfaz() {
  const actual = data.ajustes.fuenteInterfaz ?? 'predeterminada';
  const instalada = /^instalada:(.+)$/.exec(actual)?.[1] ?? '';
  return [
    fila('Fuente de la interfaz', 'Atkinson y OpenDyslexic facilitan la lectura.', selector([...FUENTES, ...(instalada ? [[actual, instalada]] : [])], actual, (valor) => cambiar({ fuenteInterfaz: valor }), { etiqueta: 'Fuente de la interfaz' })),
    fila('Otra fuente instalada', 'Escribí el nombre o elegila de la lista. Vacío vuelve a la predeterminada.', conFuentes(h('input', {
      class: 'cfg-input', type: 'text', value: instalada, maxLength: 60, spellcheck: false, ariaLabel: 'Otra fuente instalada',
      onchange: (evento) => cambiar({ fuenteInterfaz: evento.target.value.trim() ? `instalada:${evento.target.value.trim()}` : 'predeterminada' }),
    }))),
  ];
}

const MUESTRAS = [
  ['js', "// Saluda a cada persona\nfunction saludar(nombre) {\n  const veces = 3;\n  return `Hola, ${nombre}`.repeat(veces);\n}"],
  ['diff', '-  const veces = 2;\n+  const veces = 3;\n   return saludo;'],
];

/* ---------- Fondo de pantalla y estilo de letra ---------- */

let fondosPropios = null;
async function cargarFondos() {
  fondosPropios = (await attempt('fondo:ver')) ?? [];
  if (seccionActual === 'apariencia') renderPane();
}

// Control deslizante: se ve mientras se arrastra y se guarda al soltar.
function deslizador(clave, titulo, descripcion, { min, max, paso = 1, unidad, previa }) {
  const valor = data.ajustes[clave];
  const cifra = h('output', { class: 'cfg-cifra' }, `${valor}${unidad}`);
  return fila(titulo, descripcion, h('span', { class: 'cfg-desliza' },
    h('input', { type: 'range', min, max, step: paso, value: valor, ariaLabel: titulo,
      oninput: ({ target }) => { cifra.textContent = `${target.value}${unidad}`; previa(`${target.value}${unidad}`); },
      onchange: ({ target }) => cambiar({ [clave]: Number(target.value) }) }), cifra));
}

function bloqueFondo() {
  const { ajustes } = data;
  const actual = ajustes.fondo ?? 'ninguno';
  if (!fondosPropios) { fondosPropios = []; cargarFondos(); }
  const ficha = (id, nombre, muestra, { movil, propio } = {}) => h('button', { class: 'fondo-ficha', 'aria-pressed': String(actual === id), onclick: () => cambiar({ fondo: id }) },
    muestra, movil && h('span', { class: 'fondo-movil', title: 'Con movimiento' }, icon('play')), h('span', { class: 'clip', 'data-propio': propio ? '' : null }, nombre));
  const esPropio = actual.startsWith('propio:');
  return [
    tituloGrupo('Fondo de pantalla'),
    h('div', { class: 'fondo-lista', role: 'group', 'aria-label': 'Fondo de pantalla' },
      ficha('ninguno', 'Ninguno', h('span', { class: 'fondo-muestra' })),
      ...FONDOS.map(([id, nombre, movil]) => ficha(id, nombre, muestraFondo(id), { movil })),
      ...fondosPropios.map((uno) => h('div', { class: 'fondo-propio' },
        ficha(`propio:${uno.id}`, uno.nombre, muestraPropia(uno), { movil: seMueve(uno.id), propio: true }),
        iconButton('cerrar', `Quitar ${uno.nombre}`, async () => {
          if (!(await confirmDialog('¿Quitar este fondo?', 'Se borra la copia que guardó Clawst. Tu archivo original no se toca.', 'Quitar'))) return;
          await attempt('fondo:quitar', uno.id);
          await refresh();
          await cargarFondos();
        }, 'fondo-quitar'))),
      h('button', { class: 'fondo-ficha', onclick: async () => {
        const elegido = await attempt('fondo:agregar');
        if (!elegido || elegido.cancelado) return;
        await refresh();
        await cargarFondos();
      } }, h('span', { class: 'fondo-muestra fondo-elegir' }, icon('mas')), h('span', { class: 'clip' }, 'Elegir archivo…'))),
    h('p', { class: 'cfg-row-desc fondo-nota' }, 'Imagen, GIF o video (PNG, JPG, WebP, AVIF, GIF, MP4 o WebM). Clawst guarda una copia en esta computadora.'),
    ...(actual === 'ninguno' ? [] : [
      seMueve(actual) && fila('Movimiento del fondo', ajustes.reducirMovimiento ? 'Está quieto porque Movimiento está en Reducido.' : 'Apagado, el fondo queda quieto. También se pausa si la ventana está oculta.',
        conmutador(ajustes.fondoMovimiento !== false, (valor) => cambiar({ fondoMovimiento: valor }), 'Movimiento del fondo')),
      deslizador('fondoVelo', 'Atenuar el fondo', 'Más alto, más fácil de leer.', { min: 0, max: 90, paso: 5, unidad: '%', previa: (valor) => previaFondo('--velo', valor) }),
      deslizador('fondoDesenfoque', 'Desenfocar el fondo', null, { min: 0, max: 30, unidad: 'px', previa: (valor) => previaFondo('--desenfoque', valor) }),
      esPropio && filaLista('fondoAjuste', 'Ajuste del fondo', 'Cómo entra tu archivo en la ventana.', [['cubrir', 'Cubrir la ventana'], ['contener', 'Entero'], ...(/\.(mp4|webm)$/.test(actual) ? [] : [['mosaico', 'Repetido']])]),
    ]),
  ];
}

// El Claude chiquito del inicio de Code: se lo viste y se prueba acá mismo.
const ropasAbiertas = new Set(['miniGorro']);
function bloqueMini() {
  const { ajustes } = data;
  const probador = miniClaude({ ropa: ajustes, cada: 0, titulo: t('Tocalo') });
  const azar = (lista) => lista[Math.floor(Math.random() * lista.length)];
  const TINTES = ['#c0353f', '#3f7fd1', '#2f9e6b', '#8a5fd1', '#e08a2e', '#d1609a', '#e0b02e'];
  // De cada lugar, más o menos la mitad de las veces queda sin nada: si no, es un árbol de Navidad.
  const alAzar = () => cambiar({
    ...Object.fromEntries(ROPERO.map(([clave, , prendas]) => [clave, Math.random() < 0.5 ? 'ninguno' : azar(Object.keys(prendas))])),
    ...Object.fromEntries(ROPERO.filter(([, , , color]) => color).map(([, , , color]) => [color, azar(TINTES)])),
    miniColor: azar(CUERPOS),
  });
  const ficha = (ropa, nombre, puesta, alElegir, id) => h('button', { class: 'fondo-ficha mini-ficha', 'data-prenda': id, 'aria-pressed': String(puesta), onclick: alElegir }, muestraMini({ miniColor: ajustes.miniColor, ...ropa }), h('span', { class: 'clip' }, nombre));
  const grupo = (clave, titulo, resumen, contenido) => h('details', { class: 'mini-grupo', open: ropasAbiertas.has(clave), ontoggle: ({ target }) => { if (target.open) ropasAbiertas.add(clave); else ropasAbiertas.delete(clave); } },
    h('summary', {}, h('span', {}, titulo), h('small', {}, resumen), icon('abajo')), contenido);
  const conjuntoPuesto = (ropa) => Object.entries({ ...SIN_ROPA, ...ropa }).every(([clave, valor]) => (ajustes[clave] ?? 'ninguno') === valor);
  return [
    tituloGrupo('Claude chiquito'),
    filaAjuste('miniVisible', 'Mostrar al Claude chiquito', 'Está en el inicio de Code, parado sobre el cuadro de escribir. Si lo tocás, te contesta.'),
    ...(ajustes.miniVisible === false ? [] : [
      h('div', { class: 'mini-probador' }, h('div', { class: 'mini-tarima' }, probador.elemento),
        h('div', { class: 'mini-gestos', role: 'group', 'aria-label': 'Ver qué hace' }, Object.entries(GESTOS).map(([id, [nombre]]) => boton(nombre, () => probador.hacer(id), { clase: 'cfg-btn-ghost' })))),
      h('div', { class: 'cfg-acciones mini-acciones' }, boton('Vestirlo al azar', alAzar), boton('Sacarle todo', () => cambiar({ ...SIN_ROPA, miniColor: CUERPOS[0] }), { clase: 'cfg-btn-ghost' })),
      grupo('conjuntos', 'Conjuntos armados', CONJUNTOS.find(([, ropa]) => conjuntoPuesto(ropa))?.[0] ?? '', h('div', { class: 'fondo-lista', role: 'group', 'aria-label': 'Conjuntos armados' }, CONJUNTOS.map(([nombre, ropa]) => ficha(ropa, nombre, conjuntoPuesto(ropa), () => cambiar({ ...SIN_ROPA, ...ropa }))))),
      ...ROPERO.map(([clave, titulo, prendas, claveColor]) => {
        const actual = ajustes[clave] ?? 'ninguno';
        const ropa = (id) => ({ ...(claveColor && { [claveColor]: ajustes[claveColor] }), [clave]: id });
        return grupo(clave, titulo, prendas[actual]?.[0] ?? 'Nada', [
          h('div', { class: 'fondo-lista', role: 'group', 'aria-label': titulo }, ficha({}, 'Nada', actual === 'ninguno', () => cambiar({ [clave]: 'ninguno' }), 'ninguno'),
            ...Object.entries(prendas).map(([id, [nombre]]) => ficha(ropa(id), nombre, actual === id, () => cambiar({ [clave]: id }), id))),
          claveColor && CON_COLOR.has(actual) && fila('Color de la prenda', null, botonColor('Color de la prenda', colorDe(ajustes, claveColor), {
            alMover: (hex) => probador.vestir({ ...ajustes, [claveColor]: hex }), alElegir: (hex) => cambiar({ [claveColor]: hex }) })),
        ]);
      }),
      fila('Color del cuerpo', null, h('span', { class: 'cfg-color' }, (ajustes.miniColor ?? CUERPOS[0]) !== CUERPOS[0] && boton('El de siempre', () => cambiar({ miniColor: CUERPOS[0] })),
        botonColor('Color del cuerpo', ajustes.miniColor ?? CUERPOS[0], { alMover: (hex) => probador.vestir({ ...ajustes, miniColor: hex }), alElegir: (hex) => cambiar({ miniColor: hex }) }))),
      fila('Nombre', 'Aparece al dejar el mouse encima.', h('input', { class: 'cfg-input', type: 'text', value: ajustes.miniNombre ?? '', maxLength: 24, spellcheck: false, ariaLabel: 'Nombre', placeholder: 'p. ej. Clawst', onchange: ({ target }) => cambiar({ miniNombre: target.value.trim() }) })),
      filaLista('miniTamano', 'Tamaño', null, [['chico', 'Chico'], ['normal', 'Normal'], ['grande', 'Grande'], ['enorme', 'Enorme']]),
      filaLista('miniLado', 'Dónde se para', null, [['izquierda', 'Izquierda'], ['centro', 'Centro'], ['derecha', 'Derecha']]),
      filaLista('miniRitmo', 'Ritmo', 'Qué tan rápido se mueve.', [['tranquilo', 'Tranquilo'], ['normal', 'Normal'], ['rapido', 'Rápido']]),
      filaAjuste('miniSolo', 'Que haga cosas solo', 'Cada tanto usa la computadora, saluda, baila o se duerme. Apagado, se mueve solo si lo tocás.'),
    ]),
  ];
}

function botonColor(titulo, valor, acciones) {
  const muestra = h('span', { class: 'color-muestra' });
  muestra.style.background = valor;
  const abrir = h('button', { class: 'color-boton', 'aria-haspopup': 'dialog', ariaLabel: titulo, onclick: () => elegirColor(abrir, { valor, titulo, ...acciones }) }, muestra, h('span', { 'data-propio': '' }, valor.toUpperCase()));
  return abrir;
}

function bloqueLetra() {
  const { ajustes } = data;
  const igual = (cambios) => Object.entries({ ...LETRA_BASE, ...cambios }).every(([clave, valor]) => (ajustes[clave] ?? LETRA_BASE[clave]) === valor);
  const color = ajustes.colorLetra || (document.documentElement.dataset.tema === 'light' ? '#1f1f1f' : '#ededed');
  return [
    tituloGrupo('Letra'),
    h('div', { class: 'letra-lista', role: 'group', 'aria-label': 'Estilos de letra' }, LETRAS.map(([id, nombre, cambios]) => h('button', {
      class: `letra-ficha letra-${id}`, 'aria-pressed': String(igual(cambios)), onclick: () => cambiar({ ...LETRA_BASE, ...cambios }),
    }, h('span', { class: 'letra-muestra', 'aria-hidden': 'true', 'data-propio': '' }, 'Aa ñ 123'), h('span', {}, nombre)))),
    filaFuenteInterfaz(),
    filaLista('fuenteRespuestas', 'Fuente de las respuestas', 'La letra de los mensajes de Claude.', [['interfaz', 'Coincidir con la interfaz'], ['serif', 'Con serifa'], ...FUENTES.slice(1)]),
    deslizador('tamanoLetra', 'Tamaño de los mensajes', 'Para agrandar toda la ventana usá Zoom.', { min: 12, max: 24, unidad: 'px', previa: (valor) => document.documentElement.style.setProperty('--letra-mensaje', valor) }),
    fila('Espacio entre letras', null, selector([['-2', 'Apretado'], ['0', 'Normal'], ['2', 'Amplio'], ['5', 'Más amplio'], ['10', 'Muy amplio']], String(ajustes.espaciadoLetra ?? 0), (valor) => cambiar({ espaciadoLetra: Number(valor) }), { etiqueta: 'Espacio entre letras' })),
    fila('Espacio entre líneas', null, selector([['1.4', 'Apretado'], ['1.6', 'Normal'], ['1.8', 'Amplio'], ['2', 'Muy amplio']], String(ajustes.interlineado ?? 1.6), (valor) => cambiar({ interlineado: Number(valor) }), { etiqueta: 'Espacio entre líneas' })),
    fila('Color de la letra', ajustes.colorLetra ? null : 'Ahora usa el color del tema.', h('span', { class: 'cfg-color' },
      ajustes.colorLetra && boton('Usar el del tema', () => cambiar({ colorLetra: '' })),
      botonColor('Color de la letra', color, { alMover: (hex) => { if (hex !== color || ajustes.colorLetra) document.documentElement.style.setProperty('--texto', hex); }, alElegir: (hex) => cambiar({ colorLetra: hex }) }))),
    filaAjuste('sombraLetra', 'Sombra en la letra', 'Ayuda a leer sobre un fondo de pantalla.'),
  ];
}

function paneApariencia() {
  const ajustes = data.ajustes;
  return [
    tituloSeccion('General'),
    fila('Tema', null, segmentado(
      [['system', 'Sistema', ICONOS.monitor], ['light', 'Claro', ICONOS.sol], ['dark', 'Oscuro', ICONOS.luna]],
      ajustes.tema ?? 'dark', (valor) => cambiar({ tema: valor }), { iconos: true, etiqueta: 'Tema' },
    )),
    fila('Ancho de la conversación', 'El ancho máximo que pueden tener la conversación y el campo de mensaje.', selector(
      [['estrecho', 'Estrecho'], ['estandar', 'Mediano'], ['ancho', 'Ancho']],
      ajustes.anchoConversacion ?? 'estrecho', (valor) => cambiar({ anchoConversacion: valor }), { etiqueta: 'Ancho de la conversación' },
    )),
    fila('Zoom', 'Tamaño de toda la interfaz. Los atajos Ctrl + y Ctrl - lo ajustan temporalmente.', selector(
      [['0.9', '90%'], ['1', '100%'], ['1.1', '110%'], ['1.25', '125%']],
      String(ajustes.zoomInterfaz ?? 1), (valor) => cambiar({ zoomInterfaz: Number(valor) }), { etiqueta: 'Zoom' },
    )),
    ...bloqueFondo(),
    ...(distribuible() ? [] : bloqueMini()),
    ...bloqueLetra(),
    tituloGrupo('Código'),
    fila('Fuente de código', 'Nombre de una fuente instalada en esta computadora. Vacío usa Consolas.', conFuentes(h('input', {
      class: 'cfg-input', type: 'text', value: ajustes.fuenteCodigo ?? '', maxLength: 60, spellcheck: false, placeholder: 'Consolas', ariaLabel: 'Fuente de código',
      onchange: (evento) => cambiar({ fuenteCodigo: evento.target.value }),
    }))),
    fila('Tamaño de fuente del código', null, selector([10, 11, 12, 13, 14, 16, 18, 20].map((n) => [String(n), `${n} px`]), String(ajustes.tamanoCodigo ?? 12), (valor) => cambiar({ tamanoCodigo: Number(valor) }), { etiqueta: 'Tamaño de fuente del código' })),
    fila('Tema de código claro', 'Se usa con el tema claro.', selector(TEMAS_CODIGO.claro, ajustes.temaCodigoClaro ?? 'claude', (valor) => cambiar({ temaCodigoClaro: valor }), { etiqueta: 'Tema de código claro' })),
    fila('Tema de código oscuro', 'Se usa con el tema oscuro.', selector(TEMAS_CODIGO.oscuro, ajustes.temaCodigoOscuro ?? 'claude', (valor) => cambiar({ temaCodigoOscuro: valor }), { etiqueta: 'Tema de código oscuro' })),
    h('div', { class: 'cfg-muestra', 'data-propio': '' }, ...MUESTRAS.map(([lenguaje, texto]) => h('div', { class: 'code' }, h('pre', {}, h('code', {}, colorear(texto, lenguaje)))))),
    tituloGrupo('Accesibilidad'),
    filaLista('contraste', 'Contraste', 'Aumentado oscurece o aclara los textos secundarios y los bordes.', [['sistema', 'Automático'], ['aumentado', 'Aumentado']]),
    fila('Movimiento', 'Reduce las animaciones y transiciones de la interfaz.', selector(
      [['sistema', 'Automático'], ['reducido', 'Reducido']],
      ajustes.reducirMovimiento ? 'reducido' : 'sistema', (valor) => cambiar({ reducirMovimiento: valor === 'reducido' }), { etiqueta: 'Movimiento' },
    )),
    fila('Mensajes emergentes', 'Elegí si los avisos breves se cierran solos o esperan un clic.', selector(
      [['auto', 'Cerrar automáticamente'], ['manual', 'En pantalla']],
      ajustes.avisosAuto === false ? 'manual' : 'auto', (valor) => cambiar({ avisosAuto: valor === 'auto' }), { etiqueta: 'Mensajes emergentes' },
    )),
    filaAjuste('conversacionesDinamicas', 'Conversaciones dinámicas', 'Dibuja solo los mensajes que se ven, para que los chats largos sean fluidos. Desactivalo si usás un lector de pantalla.'),
    filaAjuste('bajarAlEnviar', 'Desplazarse al final al enviar', 'Al mandar un mensaje, la conversación baja hasta la respuesta.'),
    filaAjuste('atajosTecla', 'Atajos de una sola tecla', 'Escribir en cualquier lugar empieza un mensaje y «/» abre la búsqueda.'),
  ];
}

const PEDIDO_MEMORIA = 'Escribí en una lista todo lo que recordás de mí: preferencias, trabajo, proyectos, personas y cómo me gusta que me respondas. No inventes nada y no incluyas contraseñas ni datos de pago.';

function paneTuClaude() {
  const { ajustes, memoria } = data;
  const recuerdos = h('textarea', { id: 'cfg-recuerdos', class: 'cfg-textarea', rows: 4, value: ajustes.recuerdos ?? '', maxLength: 20_000, spellcheck: false, ariaLabel: 'Recuerdos que agregaste', placeholder: 'p. ej. trabajo con Electron y prefiero ejemplos cortos' });
  const instrucciones = h('textarea', {
    class: 'cfg-textarea', rows: 5, value: ajustes.instruccionesPersonales ?? '', spellcheck: false,
    ariaLabel: 'Instrucciones para Claude', placeholder: 'p. ej. mantener las explicaciones breves y precisas',
  });
  const guardar = boton('Guardar', async () => {
    const resultado = await cambiar({ instruccionesPersonales: instrucciones.value });
    if (resultado !== undefined) toast('Instrucciones guardadas.');
  });
  return [
    tituloSeccion('Instrucciones'),
    bloque(
      'Instrucciones para Claude',
      distribuible() ? 'Claude tendrá en cuenta estas instrucciones en todos los chats de Clawst. Se guardan solo en esta computadora.' : 'Claude tendrá en cuenta estas instrucciones en todos los chats de Clawst (API y suscripción). Se guardan solo en esta computadora y no modifican tu cuenta de claude.ai ni la configuración de Claude Code.',
      h('div', { class: 'cfg-campo-fila' }, instrucciones, guardar),
    ),
    tituloGrupo('Memoria'),
    filaAjuste('buscarChats', 'Buscar y consultar chats', 'Claude puede buscar en los chats guardados en esta computadora cuando le sirva para responder. Los de incógnito no se incluyen.'),
    bloque('Recuerdos que agregaste', 'Lo que quieras que Claude sepa de vos en los chats. También podés pegar acá la memoria de otro asistente. En incógnito no se usa.',
      h('div', { class: 'cfg-campo-fila' }, recuerdos, boton('Guardar', async () => { if (await cambiar({ recuerdos: recuerdos.value }) !== undefined) toast('Recuerdos guardados.'); })),
      h('div', { class: 'cfg-acciones' }, boton('Generar a partir de mis chats', async (evento) => {
        const pedido = evento.currentTarget;
        pedido.disabled = true;
        toast('Claude está leyendo tus chats…');
        const resultado = await attempt('memoria:generar');
        pedido.disabled = false;
        // La lectura tarda: la ventana pudo redibujarse mientras tanto.
        const campo = document.querySelector('#cfg-recuerdos');
        if (!resultado || !campo) return;
        campo.value = resultado.texto;
        campo.focus();
        toast(`Propuesta hecha con ${resultado.chats} chats. Revisala y tocá Guardar.`);
      }, { clase: 'cfg-btn-ghost' }), boton('Copiar el pedido para otro asistente', () => copyText(t(PEDIDO_MEMORIA)).then(() => toast('Copiado: pegalo en el otro asistente y traé acá su respuesta.')), { clase: 'cfg-btn-ghost' }))),
    filaAjuste('memoriaSensible', 'Incluir temas sensibles al generar', 'Salud, creencias y temas parecidos. Generar manda a Claude lo que escribiste en hasta 60 chats y gasta uso.'),
    filaAjuste('usarMemoria', 'Usar la memoria en los chats', memoria && !distribuible() ? 'Claude tiene en cuenta los recuerdos que agregaste y lo que trajiste de claude.ai: lo principal va siempre y el resto lo consulta cuando viene al caso. En incógnito no se usa.' : 'Claude tiene en cuenta los recuerdos que agregaste. En incógnito no se usa.'),
    memoria && fila(`${memoria.cantidad} recuerdos`, `Son del ${new Date(memoria.fecha).toLocaleDateString(locale(), { dateStyle: 'long' })}. claude.ai no los comparte en vivo: para traer los nuevos, exportá tus datos otra vez e importalos en Privacidad.`,
      h('div', { class: 'cfg-acciones' }, boton('Ver recuerdos', () => { dialog.close(); navigate('proyecto', memoria.proyecto); }), boton('Actualizar', () => irASeccion('privacidad'), { clase: 'cfg-btn-ghost' }))),
    memoria && fila('Exportar memoria', 'Guarda tus recuerdos en un archivo de texto (Markdown) donde elijas.', boton('Exportar', async () => {
      if (await attempt('memoria:exportar')) toast('Memoria exportada.');
    }, { clase: 'cfg-btn-ghost' })),
    !memoria && !distribuible() && fila('Traer tu memoria de Claude', 'Exportá tus datos en claude.ai (Configuración → Privacidad) e importalos en Clawst. Después, Claude los tiene en cuenta en tus chats.', boton('Importar', () => irASeccion('privacidad'))),
  ];
}

// Estilos propios para los artefactos: colores, letras, tono. El elegido viaja con cada chat.
function filasDiseno() {
  const { sistemasDiseno = [], sistemaDiseno = '' } = data.ajustes;
  const editar = async (uno) => {
    const valores = await formDialog(uno ? 'Editar sistema de diseño' : 'Agregar sistema de diseño', [
      { name: 'nombre', label: 'Nombre', value: uno?.nombre, required: true, placeholder: 'p. ej. Mi marca' },
      { name: 'texto', label: 'Colores, letras, espacios y tono', value: uno?.texto, long: true, required: true, placeholder: 'p. ej. Fondo crema #FAF6EF, títulos en Georgia, botones redondeados color terracota' },
    ], 'Guardar');
    if (!valores?.nombre?.trim() || !valores.texto?.trim()) return;
    const id = uno?.id ?? crypto.randomUUID();
    const nuevo = { id, nombre: valores.nombre, texto: valores.texto };
    await cambiar({ sistemasDiseno: uno ? sistemasDiseno.map((otro) => (otro.id === id ? nuevo : otro)) : [...sistemasDiseno, nuevo], sistemaDiseno: uno ? sistemaDiseno : id });
  };
  return [
    fila('Al crear artefactos', 'Claude sigue el sistema elegido en páginas, presentaciones y diseños.', h('div', { class: 'cfg-acciones' },
      sistemasDiseno.length > 0 && selector([['', 'Ninguno'], ...sistemasDiseno.map(({ id, nombre }) => [id, nombre])], sistemaDiseno, (valor) => cambiar({ sistemaDiseno: valor }), { etiqueta: 'Sistema de diseño' }),
      boton('Agregar', () => editar()))),
    ...sistemasDiseno.map((uno) => fila(h('div', { class: 'cfg-row-titulo', 'data-propio': '' }, uno.nombre), null, h('div', { class: 'cfg-acciones' },
      boton('Editar', () => editar(uno), { clase: 'cfg-btn-ghost' }),
      boton('Quitar', () => cambiar({ sistemasDiseno: sistemasDiseno.filter(({ id }) => id !== uno.id), ...(sistemaDiseno === uno.id && { sistemaDiseno: '' }) }), { clase: 'cfg-btn-ghost' })))),
  ];
}

function paneCapacidades() {
  const ajustes = data.ajustes;
  const porSuscripcion = data.suscripcion?.activa && (ajustes.modoAcceso ?? 'auto') !== 'api';
  const filaPlugin = (id, titulo, descripcion) => fila(titulo, descripcion, conmutador(Boolean(ajustes.plugins[id]), (valor) => cambiar({ plugins: { [id]: valor } }), titulo));
  return [
    tituloSeccion('Capacidades'),
    filaPlugin('artefactos', 'Gráficos y diagramas en el chat', 'Crea páginas, diagramas y visualizaciones que se abren al lado del chat y quedan en Tu biblioteca.'),
    filaPlugin('web', 'Buscar en la web', 'Busca información actual y cita las fuentes.'),
    filaPlugin('leer', 'Leer páginas', 'Abre los enlaces del chat y lee su contenido.'),
    filaPlugin('codigo', 'Ejecutar código', porSuscripcion
      ? 'Cálculos y análisis con un intérprete JavaScript aislado (sin archivos ni red), incluido en tu suscripción.'
      : 'Cálculos y análisis de datos en el sandbox de código de Anthropic.'),
    tituloGrupo('Voz'),
    fila('Leer las respuestas en voz alta', 'Usa las voces instaladas en Windows.', conmutador(Boolean(ajustes.leerRespuestas), (valor) => cambiar({ leerRespuestas: valor }), 'Leer las respuestas en voz alta')),
    fila('Voz', 'Las que tiene Windows. Se agregan en Configuración de Windows → Hora e idioma → Voz.', selector([['', 'Automática'], ...speechSynthesis.getVoices().map(({ name, lang }) => [name, `${name} (${lang})`])], ajustes.vozLectura ?? '', (valor) => cambiar({ vozLectura: valor }), { etiqueta: 'Voz' })),
    fila('Velocidad', null, h('div', { class: 'cfg-acciones' }, selector([['0.75', '0,75×'], ['1', '1×'], ['1.25', '1,25×'], ['1.5', '1,5×'], ['2', '2×']], String(ajustes.velocidadVoz ?? 1), (valor) => cambiar({ velocidadVoz: Number(valor) }), { etiqueta: 'Velocidad' }),
      boton('Probar', () => speak(t('Hola, así suena esta voz.')), { clase: 'cfg-btn-ghost' }))),
    fila('Dictado', 'Usa el reconocimiento de voz de Windows. Se abre con el micrófono del mensaje o con un atajo.', boton('Elegir atajo', () => irASeccion('aplicacion'), { clase: 'cfg-btn-ghost' })),
    fila('Micrófono y altavoces', 'El dictado y la lectura usan los que están elegidos en Windows.', boton('Abrir Windows', () => attempt('sistema:abrir', { que: 'sonido' }), { clase: 'cfg-btn-ghost' })),
    filaAjuste('aprobarPorVoz', 'Aprobar por voz', 'Cualquier persona cerca de ti, o el sonido de un sitio web, un video u otra aplicación, podría pedirle a Claude que actúe o que diga que sí por ti. Vale por una vez, y no sirve para credenciales ni para controlar la computadora o el navegador.'),
    tituloGrupo('Credenciales'),
    fila('Credenciales', 'Guarda las credenciales que necesita cada sitio. Se cifran en esta computadora y solo se agregan a lo que apruebes en ese sitio.', boton('Administrar', () => abrirCredenciales())),
    tituloGrupo('Sistemas de diseño'),
    ...filasDiseno(),
    tituloGrupo('Conectores'),
    fila('Servidores MCP', 'Las herramientas de tus conectores se ofrecen en el chat y piden permiso la primera vez.', boton('Administrar', () => irASeccion('plugins'))),
    !distribuible() && filaAjuste('chromeChat', 'Claude en Chrome', porSuscripcion
      ? 'Claude puede usar tu navegador desde el chat. Pide permiso antes de hacer algo en una página. Suma contexto a cada mensaje.'
      : 'Necesita que el chat use tu suscripción: se elige en Cuenta.'),
  ];
}

function paneNotificaciones() {
  return [
    tituloSeccion('Notificaciones'),
    h('p', { class: 'cfg-parrafo' }, 'Avisan cuando no estás mirando Clawst. Al tocarlas se abre el chat o la sesión.'),
    tituloGrupo('En esta computadora'),
    filaLista('avisoPermiso', 'Solicitudes de permiso', 'Claude necesita tu aprobación para usar una herramienta.', NIVELES),
    !distribuible() && filaLista('avisoPregunta', 'Preguntas', 'Claude Code te pide en una terminal que elijas entre opciones.', NIVELES),
    filaLista('avisoCompletada', 'Tarea completada', 'Cuando Claude termina de responder en un chat.', NIVELES),
    filaLista('avisoCode', 'Actualizaciones de sesiones de Code', 'Cuando una sesión de Code termina su trabajo.', NIVELES),
    filaLista('avisoProgramada', 'Tareas programadas', 'Cuando una tarea programada termina o falla.', NIVELES),
    filaLista('sonidoAviso', 'Sonido de notificación', 'Se reproduce cuando aparece una notificación.', [['sistema', 'Sonido del sistema'], ['ninguno', 'Ninguno']]),
    filaAjuste('llamarAtencion', 'Llamar la atención en las notificaciones', 'Hace parpadear el icono de la barra de tareas cuando Claude necesita tu atención.'),
    fila('Probar', 'Muestra un aviso de ejemplo. Si no aparece, revisá No molestar y los permisos de Clawst en Windows.', boton('Mostrar un aviso', async () => {
      const como = await attempt('sistema:avisar-prueba');
      if (como === 'no') toast('«Tarea completada» está desactivado, así que no se muestra ningún aviso.');
      if (como === 'insignia') toast('Estás en horas de silencio: por ahora no se muestran banners.');
    }, { clase: 'cfg-btn-ghost' })),
    fila('Horas de silencio', ajustesSilencio(), boton('Configurar', () => irASeccion('bienestar'), { clase: 'cfg-btn-ghost' })),
    !distribuible() && fila('Correo y teléfono', 'Los avisos por correo y en el teléfono los manda claude.ai desde la nube: se eligen en tu cuenta.', boton('Abrir en claude.ai', () => abrirUrl('https://claude.ai/settings/notifications'), { clase: 'cfg-btn-ghost' })),
  ];
}

const ajustesSilencio = () => (data.ajustes.silencioActivo
  ? `Sin banners de ${data.ajustes.silencioDesde} a ${data.ajustes.silencioHasta}.`
  : 'Desactivadas.');

function panePrivacidad() {
  const importacion = data.importacionClaude ?? {};
  const ultimoExport = importacion.ultimoExport;
  const ultimoLocal = importacion.ultimoLocal;
  const manifiesto = importacion.manifiesto;
  const textoUltimoExport = (() => {
    if (!ultimoExport) return '';
    if (ultimoExport.tipo === 'export-lote') {
      const partes = [];
      if (ultimoExport.conversacionesNuevas) partes.push(`${ultimoExport.conversacionesNuevas} conversaciones nuevas`);
      if (ultimoExport.proyectosNuevos) partes.push(`${ultimoExport.proyectosNuevos} proyectos`);
      if (ultimoExport.disenoChats) partes.push(`${ultimoExport.disenoChats} chats de diseño`);
      if (ultimoExport.nubeSesiones) partes.push(`${ultimoExport.nubeSesiones} sesiones de Claude Code en la nube`);
      if (ultimoExport.memoriasDocumentos) partes.push(`${ultimoExport.memoriasDocumentos} archivos de memoria`);
      if (ultimoExport.artefactos) partes.push(`${ultimoExport.artefactos} artefactos publicados`);
      return `Último export importado: ${ultimoExport.archivos} archivos${partes.length ? ` · ${partes.join(', ')}` : ''} · ${timeAgo(ultimoExport.fecha)}.`;
    }
    if (ultimoExport.tipo !== 'export') return '';
    const extras = [];
    if (ultimoExport.diseno?.chatsNuevos) extras.push(`${ultimoExport.diseno.chatsNuevos} chats de diseño`);
    if (ultimoExport.nube?.sesionesNuevas) extras.push(`${ultimoExport.nube.sesionesNuevas} sesiones de Claude Code en la nube`);
    if (ultimoExport.memorias?.documentos) extras.push(`${ultimoExport.memorias.documentos} archivos de memoria`);
    if (ultimoExport.artefactos?.artefactos) extras.push(`${ultimoExport.artefactos.artefactos} artefactos publicados`);
    return `Último export importado: «${ultimoExport.archivo}» · ${ultimoExport.conversaciones ?? 0} conversaciones (${ultimoExport.conversacionesNuevas ?? 0} nuevas), ${ultimoExport.proyectos ?? 0} proyectos, ${ultimoExport.mensajes ?? 0} mensajes${extras.length ? `, ${extras.join(', ')}` : ''} · ${timeAgo(ultimoExport.fecha)}.`;
  })();
  const textoManifiesto = manifiesto
    ? `Manifiesto de export: ${manifiesto.total} archivos · ${manifiesto.faltantes?.length ? `faltan ${manifiesto.faltantes.length} por descargar (${manifiesto.faltantes.join(', ')})` : 'todos descargados'} · ${timeAgo(manifiesto.fecha)}.`
    : '';
  const importarDeDescargas = async () => {
    const resultado = await attempt('claude:importar', {});
    if (resultado) {
      await refresh();
      toast(resumenImportacion(resultado) || 'No había nada nuevo para importar.');
      renderPane();
    }
  };
  const elegirZip = async () => {
    const resultado = await attempt('claude:importar', { elegir: true });
    if (resultado && !resultado.cancelado) {
      await refresh();
      toast(resumenImportacion(resultado) || 'No había nada nuevo para importar.');
      renderPane();
    }
  };
  const importarLocal = async () => {
    const resultado = await attempt('claude:importar-local');
    if (resultado) {
      await refresh();
      toast(resumenImportacion(resultado) || 'No había datos locales nuevos para importar.');
      renderPane();
    }
  };
  return [
    tituloSeccion('Privacidad'),
    h('p', { class: 'cfg-parrafo' }, 'Clawst funciona en esta computadora: tus chats, proyectos, adjuntos, conectores y sesiones se guardan localmente. Las peticiones a Claude se envían a la API de Anthropic o a Claude Code según el método de acceso.'),
    h('div', { class: 'cfg-enlaces' }, enlace('Centro de privacidad', 'https://privacy.anthropic.com/'), enlace('Política de privacidad', 'https://www.anthropic.com/legal/privacy')),
    tituloGrupo('Datos de Claude'),
    fila('Traer todo de Claude', 'Busca lo que haya en esta computadora y lo importa de una vez.', boton('Abrir', () => abrirBienvenida().catch((error) => toast(error.message)))),
    fila(
      'Conversaciones, proyectos, memoria y más',
      'Importá el export oficial (en Claude: Configuración → Privacidad → Exportar datos). Claude entrega un manifiesto JSON con enlaces a ZIP por categoría (conversaciones, proyectos, memorias, chats de diseño, artefactos, Claude Code en la nube…). Descargá esos ZIP desde el navegador donde tengas sesión en claude.ai y dejalos en Descargas: Clawst detecta el manifiesto y los ZIP, importa lo que puede mostrar y archiva el crudo. También podés elegir el manifiesto o un ZIP a mano.',
      h('div', { class: 'cfg-acciones' }, boton('Elegir ZIP o manifiesto…', elegirZip), boton('Buscar en Descargas', importarDeDescargas, { clase: 'cfg-btn-ghost' })),
    ),
    textoManifiesto && h('p', { class: 'cfg-parrafo' }, textoManifiesto),
    textoUltimoExport && h('p', { class: 'cfg-parrafo' }, textoUltimoExport),
    fila(
      'Datos locales de Claude Code',
      'Las sesiones de Claude Code que falten (con su historial), los títulos de Claude Desktop, los conectores MCP locales y las instrucciones de ~/.claude/CLAUDE.md.',
      boton('Importar ahora', importarLocal, { clase: 'cfg-btn-ghost' }),
    ),
    fila('Importar lo nuevo automáticamente', 'Al iniciar trae lo local que falte, y revisa Descargas por si aparece un export.',
      conmutador(importacion.automatico !== false, async (valor) => { if (await attempt('claude:automatico', valor) !== undefined) await refresh(); renderPane(); }, 'Importar lo nuevo automáticamente')),
    ultimoLocal && h('p', { class: 'cfg-parrafo' },
      `Última importación local: ${ultimoLocal.sesiones ?? 0} sesiones nuevas, ${ultimoLocal.titulos ?? 0} títulos aplicados, ${ultimoLocal.conectores?.length ?? 0} conectores añadidos · ${timeAgo(ultimoLocal.fecha)}.` +
      (ultimoLocal.remotosOmitidos?.length ? ` Conectores remotos HTTP no importables al cliente local: ${ultimoLocal.remotosOmitidos.join(', ')}.` : '')),
    !distribuible() && h('details', { class: 'cfg-detalle' }, h('summary', {}, 'Cómo usa tus datos Clawst'),
      h('p', {}, 'Lo que escribís, los archivos que adjuntás y lo que Claude lee con una herramienta se mandan a Anthropic para responder. Con tu suscripción pasan por Claude Code; con clave, por la API.'),
      h('p', {}, 'Un conector recibe lo que Claude le pide. Las valoraciones y los comentarios que escribís en Clawst no se envían a nadie.'),
      h('p', {}, 'Clawst no manda estadísticas propias. Claude Code, que trae adentro, puede enviar las suyas a Anthropic. Si tus chats sirven para entrenar modelos se decide en tu cuenta.')),
    !distribuible() && fila('Entrenamiento, ubicación y cookies', 'Son preferencias de tu cuenta de Anthropic.', boton('Abrir en claude.ai', () => abrirUrl('https://claude.ai/settings/privacy'), { clase: 'cfg-btn-ghost' })),
    !distribuible() && fila('Contenido compartido y guardado en Anthropic', 'Chats, artefactos y sesiones de Code compartidos, archivos subidos y borrado de sesiones guardadas en sus servidores.', boton('Abrir en claude.ai', () => abrirUrl('https://claude.ai/settings/privacy'), { clase: 'cfg-btn-ghost' })),
    filaAjuste('modoTransmision', 'Modo de transmisión', 'Tapa tu correo, el ID de instalación y el nombre de tu cuenta al compartir pantalla. No tapa lo que escribas en los chats.'),
    tituloGrupo('Tus datos'),
    fila('Exportar datos', 'Guarda en un ZIP tus chats, proyectos, artefactos, adjuntos, tareas y sesiones de Code. Sin claves ni sesiones de conectores.', boton('Exportar', async () => {
      const resultado = await attempt('sistema:exportar-datos');
      if (resultado?.ruta) toast(`Datos guardados en ${resultado.ruta}`);
    }, { clase: 'cfg-btn-ghost' })),
    fila('Carpeta de datos', 'Contiene chats, adjuntos, proyectos, conectores, tareas y sesiones de código.', boton('Abrir carpeta', () => accionSistema('datos'))),
    fila('Exportaciones crudas de Claude', 'Los ZIP y manifiestos originales, incluidas las categorías que Clawst no muestra (metadatos de cuenta, facturación, reflexiones…).', boton('Abrir export archivado', () => accionSistema('export'), { clase: 'cfg-btn-ghost' })),
    fila('Registros', 'Ayudan a diagnosticar problemas de la aplicación.', boton('Abrir registros', () => accionSistema('registros'), { clase: 'cfg-btn-ghost' })),
    fila('Informe de diagnóstico', 'Genera un archivo de texto con versiones, rutas y ajustes (sin claves).', boton('Generar', async () => {
      const resultado = await attempt('sistema:diagnostico');
      if (resultado?.ruta) toast(`Informe guardado en ${resultado.ruta}`);
    }, { clase: 'cfg-btn-ghost' })),
  ];
}

async function verInforme() {
  const informe = await attempt('chats:informe');
  if (!informe) return;
  const dato = (cuanto, que) => h('div', { class: 'informe-dato' }, h('b', {}, String(cuanto)), h('span', {}, que));
  const mayor = Math.max(...informe.momentos, 1);
  showDialog(createDialog('Tu informe', [
    h('p', { class: 'dialog-text' }, 'Últimos 30 días, con lo guardado en esta computadora, también lo importado. No incluye los chats de incógnito.'),
    h('div', { class: 'informe-datos' }, dato(informe.chats, 'chats'), dato(informe.mensajes, 'mensajes tuyos'), dato(informe.dias, 'días con chats'), dato(informe.sesiones, 'sesiones de Code'), dato(informe.artefactos, 'artefactos')),
    h('h3', {}, 'Cuándo empezás tus chats'),
    h('div', { class: 'informe-momentos' }, ['Madrugada', 'Mañana', 'Tarde', 'Noche'].flatMap((nombre, i) => [h('span', {}, nombre), h('progress', { max: mayor, value: informe.momentos[i], 'aria-label': nombre }), h('span', {}, String(informe.momentos[i]))])),
    ...(informe.proyectos.length > 0 ? [h('h3', {}, 'Proyectos con más chats')] : []),
    ...informe.proyectos.map(({ nombre, cuantos }) => h('p', { class: 'dialog-text' }, h('span', { 'data-propio': '' }, nombre), ` · ${cuantos}`)),
  ], { className: 'informe-dialog' }));
}

function paneBienestar() {
  const ajustes = data.ajustes;
  return [
    tituloSeccion('Bienestar'),
    tituloGrupo('Tiempo y concentración'),
    fila('Recordatorios para tomar un descanso', 'Clawst te muestra un aviso suave para hacer una pausa. Podés cambiarlo o desactivarlo cuando quieras.', selector(
      [['0', 'Ninguno'], ['15', 'Cada 15 minutos'], ['30', 'Cada 30 minutos'], ['45', 'Cada 45 minutos'], ['60', 'Cada 60 minutos'], ['90', 'Cada 90 minutos'], ['120', 'Cada 2 horas'], ['180', 'Cada 3 horas']],
      String(ajustes.descansoCadaMin ?? 0), (valor) => cambiar({ descansoCadaMin: Number(valor) }), { caja: true, etiqueta: 'Recordatorios para tomar un descanso' },
    )),
    filaAjuste('silencioActivo', 'Horas de silencio', 'En ese horario Clawst no muestra banners ni reproduce sonidos: solo queda la insignia.'),
    ajustes.silencioActivo && fila('Horario', 'Si termina antes de lo que empieza, sigue hasta el día siguiente.', h('span', { class: 'cfg-horas' },
      h('input', { class: 'cfg-input', type: 'time', value: ajustes.silencioDesde, ariaLabel: 'Desde', onchange: (evento) => cambiar({ silencioDesde: evento.target.value }) }),
      h('span', {}, 'a'),
      h('input', { class: 'cfg-input', type: 'time', value: ajustes.silencioHasta, ariaLabel: 'Hasta', onchange: (evento) => cambiar({ silencioHasta: evento.target.value }) }))),
    ajustes.silencioActivo && fila('Días', null, h('div', { class: 'cfg-dias', role: 'group', 'aria-label': 'Días' }, DIAS.map(([dia, letra, nombre]) => {
      const elegido = ajustes.silencioDias.includes(dia);
      return h('button', {
        type: 'button', class: elegido ? 'sel' : '', title: nombre, 'aria-label': nombre, 'aria-pressed': String(elegido),
        onclick: () => cambiar({ silencioDias: elegido ? ajustes.silencioDias.filter((otro) => otro !== dia) : [...ajustes.silencioDias, dia] }),
      }, letra);
    }))),
    h('p', { class: 'cfg-parrafo' }, 'Los recordatorios se muestran mientras Clawst esté abierto.'),
    tituloGrupo('Reflexión'),
    fila('Tu informe', 'Cómo usaste Clawst en los últimos 30 días. Se calcula en esta computadora.', boton('Ver', verInforme, { clase: 'cfg-btn-ghost' })),
  ];
}

function pintarListaPlugins(contenedor) {
  const servidores = (data.conectores ?? []).filter((servidor) => {
    const texto = normalizar(`${servidor.nombre} ${servidor.comando ?? ''} ${(servidor.argumentos ?? []).join(' ')} ${servidor.url ?? ''} ${(servidor.herramientas ?? []).map((t) => t.nombre).join(' ')}`);
    return !normalizar(filtroPlugins).trim() || texto.includes(normalizar(filtroPlugins).trim());
  });
  if (servidores.length === 0) {
    contenedor.replaceChildren(h('p', { class: 'cfg-parrafo' }, (data.conectores ?? []).length === 0
      ? 'No hay conectores configurados. Agregá uno remoto con su dirección o un servidor local en mcp.json.'
      : 'Ningún conector coincide con el filtro.'));
    return;
  }
  contenedor.replaceChildren(...servidores.map((servidor) => h(
    'div',
    { class: 'cfg-plugin' },
    h('div', { class: 'cfg-plugin-icono' }, svgIcono(ICONOS.plugins)),
    h('div', { class: 'cfg-plugin-info' },
      h('div', { class: 'cfg-plugin-cabecera' },
        h('b', { 'data-propio': '' }, servidor.nombre),
        h('span', { class: `cfg-chip estado-${servidor.estado}` }, ESTADOS_CONECTOR[servidor.estado] ?? servidor.estado),
      ),
      h('small', { class: 'cfg-plugin-desc' }, `${servidor.url ? `Conector remoto ${servidor.transporte === 'sse' ? 'SSE' : 'HTTP'} · ${servidor.url}` : `Servidor MCP local · ${[servidor.comando, ...(servidor.argumentos ?? [])].join(' ')}`} · ${servidor.herramientas?.length ?? 0} herramienta${servidor.herramientas?.length === 1 ? '' : 's'}`),
      servidor.error && h('p', { class: 'form-error' }, servidor.error),
      (servidor.herramientas?.length ?? 0) > 0 && h('div', { class: 'cfg-plugin-tools' }, servidor.herramientas.map((tool) => h('span', { class: 'cfg-chip', title: tool.descripcion || tool.nombre, 'data-propio': '' }, tool.nombre))),
    ),
    h('div', { class: 'cfg-acciones' }, accionesConector(servidor)),
  )));
}

function panePlugins() {
  const servidores = data.conectores ?? [];
  const herramientas = servidores.reduce((total, servidor) => total + (servidor.herramientas?.length ?? 0), 0);
  const campo = h('input', {
    class: 'cfg-input cfg-buscar-plugins', type: 'search', value: filtroPlugins, placeholder: 'Filtra tus plugins',
    spellcheck: false, ariaLabel: 'Filtra tus plugins',
    oninput: (evento) => { filtroPlugins = evento.target.value; pintarListaPlugins(lista); },
  });
  const lista = h('div', { class: 'cfg-plugins-lista' });
  pintarListaPlugins(lista);
  return [
    tituloSeccion('Plugins'),
    h('div', { class: 'cfg-plugins-top' }, campo, boton('Agregar conector', () => agregarConector()), boton('Editar configuración', () => editarMcp(), { clase: 'cfg-btn-ghost' }), boton('Abrir mcp.json', () => accionSistema('mcp'), { clase: 'cfg-btn-ghost', title: 'Abrir mcp.json' })),
    tituloGrupo(`Tus plugins · ${servidores.length} conector${servidores.length === 1 ? '' : 'es'} · ${herramientas} herramienta${herramientas === 1 ? '' : 's'}`),
    lista,
    h('p', { class: 'cfg-parrafo' }, 'Los conectores se inician con Clawst. Si uno pide iniciar sesión, se abre tu navegador y la sesión queda cifrada en esta computadora. Sus herramientas se ofrecen a Claude en el chat y piden permiso la primera vez; los permisos recordados se administran en la página Plugins de la barra lateral.'),
  ];
}

// Lo que hay que preguntarle a la computadora: se consulta una vez al abrir la sección.
let equipo = null;
async function consultarEquipo() {
  if (equipo) return;
  equipo = {};
  const [sandbox, chrome] = await Promise.all([attempt('codigo:sandbox'), distribuible() ? null : attempt('codigo:chrome')]);
  equipo = { sandbox, chrome };
  if (seccionActual === 'code' && dialog?.open) renderPane();
}

// Lista corta que se edita agregando y quitando de a uno.
function filaListaTexto(clave, titulo, descripcion, ejemplo) {
  const valores = data.codigo?.preferencias?.[clave] ?? [];
  const campo = h('input', { class: 'cfg-input', type: 'text', placeholder: ejemplo, spellcheck: false, 'aria-label': titulo });
  const agregar = async () => {
    const nuevo = campo.value.trim();
    if (!nuevo) return;
    const guardadas = await cambiarCodigo({ [clave]: [...valores, nuevo] });
    if (guardadas && guardadas[clave].length === valores.length) toast('Ese valor no es válido o ya estaba en la lista.');
  };
  campo.addEventListener('keydown', (evento) => { if (evento.key === 'Enter') { evento.preventDefault(); agregar(); } });
  return bloque(titulo, descripcion,
    valores.length > 0 && h('div', { class: 'cfg-lista' }, valores.map((valor) => h('span', { class: 'cfg-chip cfg-quitable' }, h('span', { 'data-propio': '' }, valor),
      h('button', { type: 'button', title: 'Quitar', 'aria-label': 'Quitar', onclick: () => cambiarCodigo({ [clave]: valores.filter((otro) => otro !== valor) }) }, svgIcono(ICONOS.cerrar))))),
    h('div', { class: 'cfg-acciones' }, campo, boton('Agregar', agregar, { clase: 'cfg-btn-ghost' })));
}

function campoTexto(clave, etiqueta, ejemplo) {
  const actual = data.codigo?.preferencias?.[clave] ?? '';
  const campo = h('input', { class: 'cfg-input', type: 'text', value: actual, placeholder: ejemplo, spellcheck: false, 'aria-label': etiqueta });
  const guardar = () => { if (campo.value.trim() !== actual) cambiarCodigo({ [clave]: campo.value.trim() }); };
  campo.addEventListener('blur', guardar);
  campo.addEventListener('keydown', (evento) => { if (evento.key === 'Enter') { evento.preventDefault(); campo.blur(); } });
  return campo;
}

function filasAislamiento(prefs, filaCodigo) {
  const estado = equipo?.sandbox;
  const falta = estado && !estado.disponible;
  const motivo = falta ? `Claude Code no lo ofrece en esta computadora${estado.motivos.length ? ` (${estado.motivos.join(' ')})` : ''}.` : '';
  const sandbox = conmutador(Boolean(prefs.sandbox), (valor) => cambiarCodigo({ sandbox: valor }), 'Sandbox de comandos');
  // Si no está disponible solo se puede apagar: prenderlo haría fallar cada sesión.
  sandbox.disabled = !prefs.sandbox && !estado?.disponible;
  return [
    tituloGrupo('Aislamiento'),
    filaCodigo('soloCarpeta', 'Limitar los archivos a la carpeta de trabajo', 'Claude no puede leer ni escribir archivos fuera de la carpeta de la sesión, y pregunta si un comando nombra otra. No aísla los programas que ejecuta.'),
    fila('Sandbox de comandos', motivo || (estado ? 'Los comandos corren aislados: escriben solo en la carpeta y piden permiso para usar la red.' : 'Comprobando si está disponible…'), sandbox),
    prefs.sandbox && filaCodigo('sandboxEstricto', 'Sandbox estricto', 'Los comandos nunca pueden salir del sandbox, ni con tu permiso.'),
  ];
}

function filasChrome(filaCodigo) {
  const estado = equipo?.chrome;
  const texto = !estado ? 'Buscando la extensión…'
    : !estado.instalada ? 'Falta la extensión oficial de Claude en Chrome, Edge o Brave.'
      : estado.vieja ? 'La extensión está desactualizada. Actualizala desde el navegador.'
        : `Extensión instalada en ${estado.navegadores.join(', ')}. El navegador tiene que estar abierto.`;
  return [
    tituloGrupo('Claude en Chrome'),
    filaCodigo('chrome', 'Usar Claude en Chrome', 'Claude maneja tu navegador con tus sesiones iniciadas. Los permisos por sitio se eligen en la extensión. Suma contexto a cada mensaje.'),
    fila('Extensión', texto, estado && !estado.instalada ? boton('Instalar la extensión', () => abrirUrl(estado.enlace), { clase: 'cfg-btn-ghost' }) : null),
  ];
}

// Las carpetas que se pueden abrir desde claude.ai/code o el teléfono, con las opciones de cada una.
function filaCarpetasRemotas() {
  const lista = data.remoto?.prefs?.carpetas ?? [];
  const igual = (a, b) => a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase();
  const conocidas = (data.codigo?.carpetas ?? []).filter((una) => !una.startsWith('ssh://') && !lista.some(({ carpeta }) => igual(carpeta, una)));
  const guardar = async (carpetas) => { if (await attempt('remoto:preferencias', { carpetas })) { await refresh(); renderPane(); } };
  const cambiarUna = (cual, cambios) => guardar(lista.map((una) => (una === cual ? { ...una, ...cambios } : una)));
  const agregar = (carpeta) => guardar([...lista, { carpeta, arbol: false, capacidad: 32 }]);
  const buscar = async () => { const carpeta = await attempt('sistema:elegir-carpeta'); if (carpeta) await agregar(carpeta); };
  const filaCarpeta = (una) => {
    const servidor = (data.remoto?.servidores ?? []).find((otro) => igual(otro.carpeta, una.carpeta));
    const activo = Boolean(servidor?.activo);
    const estado = activo ? { conectado: 'Conectada', reconectando: 'Reconectando…', deteniendo: 'Deteniendo…' }[servidor.estado] ?? 'Conectando…'
      : !una.existe ? 'Esa carpeta ya no existe.' : !una.confiada ? 'Falta confiar en ella: abrí «claude» ahí una vez y aceptá.' : servidor?.error ?? 'Sin conectar';
    const arbol = conmutador(una.arbol, (valor) => cambiarUna(una, { arbol: valor }), 'Worktree');
    const maximo = h('input', { class: 'cfg-input', type: 'number', min: 1, max: 32, value: una.capacidad, disabled: activo, 'aria-label': 'Máximo de sesiones', onchange: (evento) => cambiarUna(una, { capacidad: Number(evento.target.value) }) });
    arbol.disabled = activo;
    const accion = boton(activo ? 'Detener' : 'Conectar', async () => {
      await attempt(activo ? 'remoto:detener' : 'remoto:iniciar', activo ? servidor.pid : { carpeta: una.carpeta, deLista: true });
      await refresh();
      renderPane();
    }, { clase: 'cfg-btn-ghost' });
    accion.disabled = servidor?.estado === 'deteniendo' || (!activo && (!una.existe || !una.confiada));
    const quitar = boton('Quitar', () => guardar(lista.filter((otra) => otra !== una)), { clase: 'cfg-btn-ghost' });
    quitar.disabled = activo;
    return h('tr', { class: activo ? 'activa' : null },
      h('td', {}, h('b', { 'data-propio': '', title: una.carpeta }, una.carpeta.split(/[\\/]/).filter(Boolean).at(-1) ?? una.carpeta), h('small', { role: 'status' }, estado)),
      h('td', {}, arbol), h('td', {}, maximo), h('td', {}, h('div', { class: 'cfg-acciones' }, accion, quitar)));
  };
  return bloque('Carpetas', 'Mientras estén conectadas y Clawst siga abierto, podés empezar sesiones en ellas desde claude.ai/code o el teléfono.',
    h('p', { class: 'cfg-row-desc' }, `${lista.length} de ${lista.length + conocidas.length} en la lista`),
    lista.length > 0 && h('table', { class: 'cfg-tabla cfg-carpetas' },
      h('thead', {}, h('tr', {}, ...['Carpeta', 'Worktree', 'Máximo de sesiones', ''].map((titulo) => h('th', {}, titulo)))),
      h('tbody', {}, ...lista.map(filaCarpeta))),
    h('div', { class: 'cfg-acciones' }, boton('Agregar carpeta', (evento) => (conocidas.length ? openMenu(evento.currentTarget, [
      ...conocidas.slice(0, 15).map((carpeta) => ({ label: carpeta, propio: true, icon: 'carpeta', action: () => agregar(carpeta) })),
      'hr', { label: 'Elegir otra carpeta…', icon: 'mas', action: buscar },
    ]) : buscar()))));
}

let servidoresVistos = '';
// El estado de los servidores cambia solo: se redibuja si se lo está mirando.
window.rusty.alAvanceRemoto(({ servidores }) => {
  const visto = JSON.stringify(servidores.map(({ pid, estado, error }) => [pid, estado, error]));
  if (visto === servidoresVistos) return;
  servidoresVistos = visto;
  if (dialog?.open && dialog.querySelector('.cfg-carpetas')) refresh().then(renderPane);
});

function paneCode() {
  consultarEquipo();
  const prefs = data.codigo?.preferencias ?? { modelo: '', esfuerzo: '', permisos: 'auto' };
  const filaCodigo = (clave, titulo, descripcion) => fila(titulo, descripcion, conmutador(Boolean(prefs[clave]), (valor) => cambiarCodigo({ [clave]: valor }), titulo));
  const modelos = [['', 'Predeterminado de Claude Code'], ...data.modelos.map(({ id, nombre }) => [id, nombre])];
  const esfuerzos = [['', 'Predeterminado'], ...data.esfuerzos.map(({ id, nombre }) => [id, nombre])];
  return [
    tituloSeccion('Tu configuración'),
    fila(h('div', { class: 'cfg-row-titulo' }, 'Instrucciones personales ', h('span', { class: 'cfg-badge' }, 'Solo local')), 'Se aplican a las sesiones de Code de Clawst desde el próximo mensaje. Las de tus terminales usan ~/.claude/CLAUDE.md.', boton('Editar', async () => {
      const valores = await formDialog('Instrucciones personales', [{ name: 'instrucciones', label: 'Para todas las sesiones de Code de Clawst', value: prefs.instrucciones ?? '', long: true }], 'Guardar');
      if (valores) { await cambiarCodigo({ instrucciones: valores.instrucciones }); toast('Instrucciones guardadas.'); }
    })),
    fila('Importar desde otro editor', 'Trae la letra, el tema, los atajos y los conectores de VS Code, Cursor, Windsurf o VSCodium.', boton('Abrir', () => abrirImportarEditor(() => renderPane()))),
    fila(h('div', { class: 'cfg-row-titulo' }, 'Sesiones de Claude Code ', h('span', { class: 'cfg-badge' }, 'Solo local')), 'Se guardan en la carpeta de datos de Clawst y se ejecutan con la CLI local.', boton('Importar sesiones', async () => {
      const resultado = await attempt('codigo:importar');
      if (resultado) {
        await refresh();
        toast(resultado.importadas ? `Importé ${resultado.importadas} ${resultado.importadas === 1 ? 'sesión' : 'sesiones'} de Claude Code.` : 'No encontré sesiones nuevas de Claude Code para importar.');
        renderPane();
      }
    }, { clase: 'cfg-btn-ghost' })),
    tituloGrupo('Claude Code'),
    fila('Modelo predeterminado', 'Se usa en las sesiones nuevas del modo Código.', selector(modelos, prefs.modelo ?? '', (valor) => cambiarCodigo({ modelo: valor }), { caja: true, etiqueta: 'Modelo predeterminado' })),
    fila('Esfuerzo', 'Controla cuánto razona el modelo antes de responder.', selector(esfuerzos, prefs.esfuerzo ?? '', (valor) => cambiarCodigo({ esfuerzo: valor }), { caja: true, etiqueta: 'Esfuerzo' })),
    fila('Permisos', 'Cómo actúa Claude Code cuando una acción necesita autorización.', selector(MODOS_CODIGO.filter(([id]) => id !== 'bypassPermissions' || prefs.permitirOmision), prefs.permisos ?? 'auto', (valor) => cambiarCodigo({ permisos: valor }), { caja: true, etiqueta: 'Permisos' })),
    filaCodigo('permitirOmision', 'Permitir el modo de omisión de permisos', 'Agrega «Sin permisos», que ejecuta todo sin confirmar. Usalo solo en carpetas de confianza.'),
    fila('Estilo de salida', 'Cómo escribe Claude Code en las sesiones de Clawst.', selector(
      [['', 'El de Claude Code'], ...(data.codigo?.estilos ?? []).map((id) => [id, { default: 'Predeterminado', Explanatory: 'Explicativo', Learning: 'Aprendizaje' }[id] ?? id])],
      prefs.estilo ?? '', (valor) => cambiarCodigo({ estilo: valor }), { caja: true, etiqueta: 'Estilo de salida' },
    )),
    filaCodigo('memoria', 'Memoria automática', 'Claude guarda y consulta apuntes de cada proyecto.'),
    filaCodigo('sugerencias', 'Sugerencias de prompts', 'Al terminar, propone el próximo mensaje. Se acepta con Tab.'),
    filaCodigo('resumen', 'Resumen y próximos pasos', 'Claude cierra cada tarea con un resumen breve y los pasos que siguen.'),
    filaCodigo('flujos', 'Flujos de trabajo dinámicos', 'Permite que Claude coordine varios agentes en una misma tarea.'),
    fila('Cuando pedís una tarea no relacionada', 'Si el pedido no tiene que ver con lo que se venía haciendo en la sesión.', selector([['seguir', 'Seguir en la misma sesión'], ['preguntar', 'Preguntarme']], prefs.otroTema ?? 'seguir', (valor) => cambiarCodigo({ otroTema: valor }), { caja: true, etiqueta: 'Cuando pedís una tarea no relacionada' })),
    filaCodigo('cambiarModelo', 'Cambiar de modelo cuando se marque un mensaje', 'Si se desactiva, la sesión se detiene en lugar de seguir con otro modelo.'),
    ...filasAislamiento(prefs, filaCodigo),
    tituloGrupo('Worktrees'),
    filaCodigo('arbol', 'Usar un worktree en las sesiones nuevas', 'Cada sesión trabaja en una copia aparte del repositorio, con su propia rama. También se elige al empezar, en «Local».'),
    fila('Prefijo de rama', 'Va delante del nombre de las ramas que crea Clawst.', campoTexto('ramaPrefijo', 'Prefijo de rama', 'sin prefijo')),
    fila('Ubicación de los worktrees', 'Vacía: dentro del proyecto, en .claude/worktrees.', h('div', { class: 'cfg-acciones' }, campoTexto('arbolUbicacion', 'Ubicación de los worktrees', '.claude/worktrees'),
      boton('Elegir', async () => { const carpeta = await attempt('sistema:elegir-carpeta'); if (carpeta) cambiarCodigo({ arbolUbicacion: carpeta }); }, { clase: 'cfg-btn-ghost' }))),
    h('p', { class: 'cfg-parrafo' }, 'Para copiar archivos que Git ignora, como .env, nombralos en un archivo .worktreeinclude del proyecto. Al archivar la sesión el worktree se quita, salvo que tenga cambios sin confirmar.'),
    tituloGrupo('Pull requests'),
    h('p', { class: 'cfg-parrafo' }, 'Usan la CLI de GitHub (gh) con tu cuenta. Lo automático vale solo para sesiones con worktree.'),
    filaCodigo('prAuto', 'Crear pull requests automáticamente', 'Cuando Claude termina, Clawst confirma los cambios, sube la rama y abre el pull request, o suma los cambios al que ya existe.'),
    filaCodigo('prCorregir', 'Corregir las comprobaciones que fallen', 'Claude lee el registro de lo que falló, lo corrige y Clawst sube el arreglo. Hasta tres intentos por pull request.'),
    filaCodigo('prUnir', 'Unir cuando esté listo', 'Pide a GitHub que una el pull request cuando pasen las comprobaciones y revisiones. El repositorio tiene que permitir la unión automática.'),
    filaCodigo('prArchivar', 'Archivar la sesión al unir o cerrar el pull request', null),
    tituloGrupo('Sesiones'),
    fila('Vista de transcripción predeterminada', 'Qué se ve de cada respuesta.', selector(
      [['normal', 'Normal'], ['enfoque', 'Enfoque'], ['pensamiento', 'Pensamiento'], ['detallada', 'Detallada']], prefs.vista ?? 'normal',
      (valor) => cambiarCodigo({ vista: valor }), { caja: true, etiqueta: 'Vista de transcripción predeterminada' },
    )),
    fila('Archivar sesiones inactivas', 'Las archiva si pasan ese tiempo sin actividad. Nunca las fijadas ni las que están en marcha.', selector(
      [['0', 'Nunca'], ['7', 'Después de 7 días'], ['14', 'Después de 14 días'], ['30', 'Después de 30 días'], ['90', 'Después de 90 días']], String(prefs.archivarDias ?? 0),
      (valor) => cambiarCodigo({ archivarDias: Number(valor) }), { caja: true, etiqueta: 'Archivar sesiones inactivas' },
    )),
    filaAjuste('activaTrabajando', 'Mantener la computadora activa mientras Claude trabaja', 'Si cerrás la tapa, la computadora se suspende igual.'),
    data.ajustes.activaTrabajando && filaAjuste('activaConBateria', 'Mantener activa con batería', 'Si se desactiva, solo se aplica con el cargador conectado.'),
    tituloGrupo('Navegador del panel'),
    filaCodigo('navegadorClaude', 'Claude puede usar el navegador del panel', 'Para probar páginas y leer sitios. Pregunta por cada sitio nuevo; localhost no necesita permiso.'),
    prefs.navegadorClaude && filaListaTexto('sitiosPermitidos', 'Sitios permitidos', 'Claude los usa sin preguntar, con sus subdominios.', 'ejemplo.com'),
    filaCodigo('enlacesDentro', 'Abrir los enlaces en el navegador integrado', 'Los enlaces de las respuestas de Code se abren en el panel.'),
    filaCodigo('abrirArchivos', 'Abrir automáticamente los archivos que escribe Claude', 'Al terminar, el panel muestra el último archivo que escribió.'),
    fila('Conservar cookies', 'Cuánto duran los inicios de sesión del navegador integrado.', selector(
      [['salir', 'Hasta salir'], ['compartidas', 'Compartidas entre sesiones'], ['sesion', 'Por sesión']], prefs.cookies ?? 'salir',
      (valor) => cambiarCodigo({ cookies: valor }), { caja: true, etiqueta: 'Conservar cookies' },
    )),
    ...(distribuible() ? [] : filasChrome(filaCodigo)),
    tituloGrupo('Uso de la computadora'),
    data.codigo?.computadora
      ? filaCodigo('computadora', 'Claude puede usar esta computadora', 'Ve la pantalla y maneja con el mouse y el teclado las aplicaciones que apruebes en cada sesión. Esc lo detiene. No le des acceso a aplicaciones con datos sensibles.')
      : fila('Uso de la computadora', 'Por ahora solo funciona en Windows.'),
    prefs.computadora && h('p', { class: 'cfg-parrafo' }, 'En los navegadores solo mira. En terminales y editores de código hace clic, pero no escribe. Las ventanas sin aprobar salen tapadas en lo que ve Claude.'),
    prefs.computadora && filaListaTexto('appsDenegadas', 'Aplicaciones bloqueadas', 'Claude no puede pedirlas. Escribí el nombre del programa.', 'spotify'),
    tituloGrupo('Más'),
    fila('Archivo de configuración', 'El settings.json de Claude Code, que comparten todas tus terminales.', boton('Abrir settings.json', () => accionSistema('settings-code'), { clase: 'cfg-btn-ghost' })),
    fila('Tema y fuente de código', null, boton('Abrir Apariencia', () => irASeccion('apariencia'), { clase: 'cfg-btn-ghost' })),
    fila('Inicios de sesión de Claude Code', null, boton('Abrir Cuenta', () => irASeccion('cuenta'), { clase: 'cfg-btn-ghost' })),
    ...(distribuible() ? [] : [tituloGrupo('Remote Control'), filaCarpetasRemotas()]),
    !distribuible() && fila('Conectar las sesiones nuevas a Remote Control', 'Cada «claude» que abras en una terminal se va a poder seguir desde otros dispositivos. Cambia la configuración de Claude Code.', conmutador(
      Boolean(data.codigo?.remotoInicio), async (valor) => { await attempt('codigo:configuracion', { remotoInicio: valor }); await refresh(); renderPane(); }, 'Conectar las sesiones nuevas a Remote Control',
    )),
    !distribuible() && fila('Ver las respuestas de tus terminales mientras se escriben', 'Van apareciendo por renglones, sin esperar a que terminen. Agrega un aviso a la configuración de Claude Code, que le pasa el texto a Clawst dentro de esta computadora.', conmutador(
      Boolean(data.codigo?.respuestaEnVivo), async (valor) => { await attempt('codigo:configuracion', { respuestaEnVivo: valor }); await refresh(); renderPane(); }, 'Ver las respuestas de tus terminales mientras se escriben',
    )),
    !distribuible() && fila('Control remoto de Claude Code', 'Iniciá un servidor y seguí sesiones desde claude.ai/code o la app móvil.', boton('Abrir Control remoto', () => { dialog.close(); openRemote({ carpeta: data.codigo?.carpetas?.[0] ?? '' }); })),
  ];
}

const TEXTO_ACTUALIZACION = {
  'sin-revisar': () => 'Todavía no se buscaron versiones nuevas.',
  buscando: () => 'Buscando…',
  bajando: ({ version }) => `Bajando la versión ${version}…`,
  demorada: ({ version }) => `Hay una versión ${version}. Se baja cuando dejes la conexión de uso medido, o en 12 horas.`,
  'al-dia': ({ revisado }) => `Tenés la última versión. Revisado ${timeAgo(revisado)}.`,
  lista: ({ version }) => `La versión ${version} está lista para instalar.`,
  error: ({ error }) => error,
};

function filasActualizacion() {
  const estado = data.actualizacion ?? {};
  if (!estado.disponible) {
    return [fila('Actualizaciones', 'Esta copia corre desde el código fuente, así que no se actualiza sola. El instalador se arma con npm run instalador.')];
  }
  const ocupada = ['buscando', 'bajando'].includes(estado.fase);
  const buscar = boton('Buscar actualizaciones', () => attempt('actualizar:buscar'), { clase: 'cfg-btn-ghost' });
  buscar.disabled = ocupada;
  return [
    fila('Actualizaciones', TEXTO_ACTUALIZACION[estado.fase]?.(estado) ?? '', estado.fase === 'lista'
      ? boton('Reiniciar e instalar', () => attempt('actualizar:instalar')) : buscar),
    estado.fase === 'lista' && estado.novedades && h('p', { class: 'cfg-parrafo' }, estado.novedades),
    filaAjuste('actualizarSolo', 'Buscar actualizaciones automáticamente', 'Al abrir Clawst y cada seis horas. Nunca se instala sin que lo pidas.'),
    fila('Origen de las actualizaciones', estado.origen || 'Sin definir.', h('div', { class: 'cfg-acciones' },
      boton('Elegir carpeta', async () => { if (await attempt('actualizar:origen')) { await refresh(); renderPane(); } }, { clase: 'cfg-btn-ghost' }),
      data.ajustes.origenActualizaciones && boton('Restablecer', () => cambiar({ origenActualizaciones: '' }), { clase: 'cfg-btn-ghost' }))),
    filaAjuste('pausarMedida', 'Pausar descargas en conexiones de uso medido', 'En redes con datos limitados, las actualizaciones se retrasan hasta 12 horas.'),
  ];
}

function paneAplicacion() {
  const ajustes = data.ajustes;
  const campoAtajo = (clave, etiqueta, quitado) => {
    const guardar = async (valor) => {
      if (valor === (data.ajustes[clave] ?? '')) return;
      if ((await attempt('ajustes:cambiar', { [clave]: valor })) === undefined) return;
      await refresh();
      sistema = (await attempt('sistema:info')) ?? sistema;
      toast(valor ? `Atajo guardado: ${valor}` : quitado);
      renderPane();
    };
    const campo = h('input', { class: 'cfg-input cfg-tecla', type: 'text', value: ajustes[clave] ?? '', placeholder: 'Sin atajo', spellcheck: false, ariaLabel: etiqueta });
    campo.addEventListener('keydown', (evento) => { if (evento.key === 'Enter') { evento.preventDefault(); campo.blur(); } });
    campo.addEventListener('blur', () => guardar(campo.value.trim()));
    return h('span', { class: 'cfg-key-group' }, campo, h('button', {
      class: 'cfg-key-clear', type: 'button', title: 'Borrar atajo', ariaLabel: 'Borrar atajo', onclick: () => guardar(''),
    }, svgIcono(ICONOS.cerrar, 'cfg-ico')));
  };

  const accionesRegistro = h('div', { class: 'cfg-acciones' },
    boton('Generar diagnóstico', async () => {
      const resultado = await attempt('sistema:diagnostico');
      if (resultado?.ruta) toast(`Informe guardado en ${resultado.ruta}`);
    }, { clase: 'cfg-btn' }),
    boton('Abrir registros', () => accionSistema('registros'), { clase: 'cfg-btn-ghost' }),
  );

  return [
    tituloSeccion('Aplicación de escritorio'),
    fila('Versión de la aplicación de escritorio', null, h('span', { class: 'cfg-valor' }, data.version ?? sistema.version ?? '')),
    ...filasActualizacion(),
    tituloGrupo('Inicio y segundo plano'),
    fila('Ejecutar al inicio', 'Inicia Clawst cuando entrás a Windows, sin abrir la ventana: queda en la bandeja y detecta las terminales con «claude».', conmutador(
      Boolean(sistema.inicio?.activo), async (valor) => { await attempt('ajustes:cambiar', { ejecutarAlInicio: valor }); sistema = (await attempt('sistema:info')) ?? sistema; renderPane(); }, 'Ejecutar al inicio',
    )),
    sistema.inicio?.bloqueado && h('p', { class: 'cfg-aviso' }, 'Windows lo tiene desactivado. Habilitá Clawst en Administrador de tareas → Aplicaciones de arranque.'),
    fila('Mantener Clawst en ejecución en la bandeja del sistema', 'Al cerrar la ventana, Clawst sigue abierto en la bandeja y podés volver desde su icono.', conmutador(Boolean(ajustes.cerrarABandeja), (valor) => cambiar({ cerrarABandeja: valor }), 'Mantener Clawst en la bandeja')),
    filaAjuste('mantenerActiva', 'Mantener la computadora activa', 'Evita que se suspenda por inactividad mientras Clawst esté abierto, para que corran las tareas programadas. Si cerrás la tapa, se suspende igual.'),
    tituloGrupo('Atajos'),
    fila('Atajo de teclado de la Entrada Rápida', 'Abre Clawst rápidamente desde cualquier lugar.', campoAtajo('atajoRapido', 'Atajo de teclado de la Entrada Rápida', 'Ventana rápida sin atajo global.')),
    sistema.atajoError && h('p', { class: 'cfg-aviso' }, `${sistema.atajoError} Podés usar la ventana rápida desde la bandeja o elegir otro atajo.`),
    fila('Atajo de dictado', 'Trae Clawst al frente y empieza a dictar un mensaje con el reconocimiento de voz de Windows.', campoAtajo('atajoDictado', 'Atajo de dictado', 'Dictado sin atajo global.')),
    sistema.dictadoError && h('p', { class: 'cfg-aviso' }, sistema.dictadoError),
    fila('Atajos de teclado', null, boton('Administrar', () => irASeccion('atajos'), { clase: 'cfg-btn-ghost' })),
    tituloGrupo('Descargas'),
    filaAjuste('preguntarDescarga', 'Preguntar dónde guardar las descargas', 'Si se desactiva, van a tu carpeta Descargas. Si el nombre ya existe, se pregunta igual.'),
    tituloGrupo('Solución de problemas'),
    fila('Aceleración de hardware', 'Si la cambiás, Clawst se reinicia. Desactivarla puede ayudar si la interfaz se ve mal.', conmutador(Boolean(ajustes.aceleracionHardware), async (valor) => {
      const resultado = await attempt('sistema:aceleracion', { activar: valor });
      if (resultado !== undefined && resultado !== null) return;
    }, 'Aceleración de hardware')),
    fila('Espacio que usa Clawst en esta computadora', 'Chats, adjuntos, conectores y sesiones locales.', boton('Abrir carpeta de datos', () => accionSistema('datos'), { clase: 'cfg-btn-ghost' })),
    fila('Diagnóstico y registros', 'Versiones, rutas y ajustes para solucionar problemas (sin claves).', accionesRegistro),
    fila('Reiniciar Clawst', 'Cierra y vuelve a abrir la aplicación.', boton('Reiniciar', async () => { await attempt('sistema:reiniciar'); }, { clase: 'cfg-btn-ghost' })),
  ];
}

const PANES = {
  cuenta: paneCuenta,
  facturacion: paneFacturacion,
  uso: paneUso,
  apariencia: paneApariencia,
  tuclaude: paneTuClaude,
  capacidades: paneCapacidades,
  notificaciones: paneNotificaciones,
  privacidad: panePrivacidad,
  bienestar: paneBienestar,
  plugins: panePlugins,
  code: paneCode,
  aplicacion: paneAplicacion,
  atajos: () => paneAtajos({ volver: () => irASeccion('aplicacion'), conmutador, redibujar: renderPane }),
};

/* ---------- Navegación y ventana ---------- */

function renderNav() {
  if (!navLista) return;
  const consulta = normalizar(buscador?.value.trim() ?? '');
  const visibles = SECCIONES.filter((seccion) => !(distribuible() && ['facturacion', 'uso'].includes(seccion.id))).filter((seccion) => !consulta || normalizar(`${seccion.label} ${t(seccion.label)} ${seccion.palabras} ${EN_INGLES[seccion.id] ?? ''}`).includes(consulta));
  const nodos = [];
  const enNav = seccionActual === 'atajos' ? 'aplicacion' : seccionActual;
  let grupoAnterior = null;
  for (const seccion of visibles) {
    if (grupoAnterior !== null && seccion.grupo !== grupoAnterior) nodos.push(h('li', { class: 'cfg-nav-sep', role: 'separator' }));
    grupoAnterior = seccion.grupo;
    nodos.push(h(
      'li',
      {},
      h(
        'button',
        {
          class: `cfg-nav-item${seccion.id === enNav ? ' activo' : ''}`, type: 'button',
          'aria-current': seccion.id === enNav ? 'page' : null, onclick: () => irASeccion(seccion.id),
        },
        svgIcono(ICONOS[seccion.id]),
        h('span', {}, seccion.label),
      ),
    ));
  }
  if (visibles.length === 0) nodos.push(h('li', { class: 'cfg-nav-vacio' }, 'Sin resultados'));
  navLista.replaceChildren(...nodos);
}

let seccionPintada = null;
let seccionDesde = 0;
function renderPane() {
  if (!paneEl || !dialog?.open) return;
  const constructor = PANES[seccionActual] ?? PANES.cuenta;
  try {
    const contenido = constructor();
    const pintar = () => paneEl.replaceChildren(...contenido.flat().filter((nodo) => nodo !== null && nodo !== undefined && nodo !== false));
    if (seccionPintada === seccionActual) conControles(paneEl, pintar);
    else { pintar(); seccionPintada = seccionActual; seccionDesde = performance.now(); }
    llenar(paneEl, seccionDesde);
  } catch (error) {
    paneEl.replaceChildren(h('p', { class: 'form-error' }, `No se pudo mostrar esta sección: ${error.message}`));
  }
}

function irASeccion(id) {
  if (!PANES[id]) return;
  const otra = id !== seccionActual;
  seccionActual = id;
  conMarca(navLista, '.activo', renderNav);
  renderPane();
  if (otra) enFila(paneEl.children, { y: 6, cada: 18, tope: 10, duracion: 200 });
  if (paneEl) paneEl.scrollTop = 0;
  if (id === 'uso') consultarUso(false);
}

function asegurarEscucha() {
  if (escuchaDatos) return;
  escuchaDatos = true;
  onData(() => {
    if (!dialog?.open) return;
    const activo = document.activeElement;
    const escribiendo = paneEl?.contains(activo) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activo?.tagName);
    if (escribiendo) return;
    renderPane();
  });
}

function construirDialogo() {
  navLista = h('ul', { class: 'cfg-nav-lista' });
  paneEl = h('section', { class: 'cfg-pane', tabindex: '-1', 'aria-label': 'Contenido de configuración' });
  buscador = h('input', {
    class: 'cfg-buscar', type: 'text', placeholder: 'Buscar', ariaLabel: 'Buscar configuración', spellcheck: false, autocomplete: 'off',
  });
  buscador.addEventListener('input', renderNav);
  buscador.addEventListener('keydown', (evento) => {
    if (evento.key !== 'Enter') return;
    evento.preventDefault();
    const primero = navLista.querySelector('.cfg-nav-item');
    if (primero) primero.click();
  });
  const lateral = h(
    'aside',
    { class: 'cfg-lateral' },
    h('label', { class: 'cfg-buscar-caja' }, svgIcono('<circle cx="8.500" cy="8.500" r="4.700"/><path d="M12.200 12.200 16 16"/>', 'cfg-ico'), buscador),
    navLista,
  );
  dialog = h(
    'dialog',
    { class: 'dialog cfg-dialog settings-dialog', closedby: 'any', ariaLabel: 'Configuración' },
    h('header', { class: 'cfg-cabecera' }, h('h2', {}, 'Configuración'), iconButton('cerrar', 'Cerrar', () => dialog.close())),
    h('div', { class: 'cfg-cuerpo' }, lateral, paneEl),
  );
  const esta = dialog;
  dialog.addEventListener('close', () => {
    esta.inert = true;
    setTimeout(() => esta.remove(), salida());
    dialog = null;
    paneEl = null;
    navLista = null;
    seccionPintada = null;
    buscador = null;
    razon = null;
  });
  document.body.append(dialog);
  showDialog(dialog);
  renderNav();
  irASeccion(seccionActual);
  setTimeout(() => { if (buscador) buscador.focus({ preventScroll: true }); }, 30);
}

export function openSettings(reason, seccion) {
  if (dialog?.isConnected) {
    if (seccion && PANES[seccion]) irASeccion(seccion);
    return;
  }
  razon = typeof reason === 'string' && reason.trim() ? reason.trim() : null;
  let inicial = seccion && PANES[seccion] ? seccion : 'cuenta';
  if (razon && !seccion) inicial = 'cuenta';
  seccionActual = inicial;
  filtroPlugins = '';
  asegurarEscucha();
  request('sistema:info').then((info) => {
    sistema = info ?? sistema;
    if (dialog?.open && (seccionActual === 'aplicacion' || seccionActual === 'cuenta')) {
      const activo = document.activeElement;
      const escribiendo = paneEl?.contains(activo) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activo?.tagName);
      if (!escribiendo) renderPane();
    }
  }).catch(() => {});
  construirDialogo();
}
