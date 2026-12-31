// Configuración: ventana de dos paneles (navegación + sección) con la misma estructura
// y lenguaje visual que Claude Desktop. Cada control está conectado a una función real.
import { attempt, data, navigate, onData, refresh, request } from './store.js';
import { editarMcp } from './pages.js';
import { openRemote } from './remote.js';
import { actualizarUso, filaUsoAjustes, planBonito, textoActualizado, ventanasUso } from './usage.js';
import { h, icon, iconButton, showDialog, timeAgo, toast } from './ui.js';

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
  { id: 'cuenta', label: 'Cuenta', grupo: 1, palabras: 'perfil nombre acceso suscripcion clave api iniciar sesion comprobar id instalacion anthropic' },
  { id: 'facturacion', label: 'Facturación', grupo: 1, palabras: 'plan pro factura pago suscripcion api consola' },
  { id: 'uso', label: 'Uso', grupo: 1, palabras: 'limites uso plan 5 horas semanal sesion actual todos los modelos creditos' },
  { id: 'apariencia', label: 'Apariencia', grupo: 2, palabras: 'tema claro oscuro sistema ancho conversacion accesibilidad movimiento reducir' },
  { id: 'tuclaude', label: 'Tu Claude', grupo: 2, palabras: 'instrucciones personales memoria chats personalizacion' },
  { id: 'capacidades', label: 'Capacidades', grupo: 2, palabras: 'artefactos graficos diagramas busqueda web leer paginas ejecutar codigo plugins voz leer respuestas dictado' },
  { id: 'notificaciones', label: 'Notificaciones', grupo: 2, palabras: 'avisos notificaciones tareas programadas ventana rapida' },
  { id: 'privacidad', label: 'Privacidad', grupo: 2, palabras: 'datos carpeta registros diagnostico privacidad' },
  { id: 'bienestar', label: 'Bienestar', grupo: 2, palabras: 'descanso recordatorio pausa bienestar' },
  { id: 'plugins', label: 'Plugins', grupo: 3, palabras: 'conectores mcp servidores herramientas mcp.json' },
  { id: 'code', label: 'Code', grupo: 3, palabras: 'claude code modelo esfuerzo permisos control remoto importar sesiones' },
  { id: 'aplicacion', label: 'Aplicación de escritorio', grupo: 4, palabras: 'version atajo entrada rapida bandeja aceleracion hardware diagnostico registros reiniciar atajos teclado' },
];

const MODOS_CODIGO = [
  ['auto', 'Automático'], ['acceptEdits', 'Aceptar ediciones'], ['plan', 'Solo planificar'],
  ['manual', 'Preguntar'], ['dontAsk', 'No preguntar'], ['bypassPermissions', 'Sin permisos'],
];
const ESTADOS_CONECTOR = { lista: 'Conectado', iniciando: 'Iniciando…', error: 'Error', detenido: 'Desactivado' };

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
        ? `El archivo «${resultado.archivo}» se archivó en Rusty (${resultado.categorias.join(', ')}).`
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
      ? `Claude exportó un manifiesto con ${resultado.total} archivos. Faltan descargar ${faltan}: abrí los enlaces del export en tu navegador y dejalos en Descargas; Rusty los importa solos.`
      : `El manifiesto de export de Claude ya tiene sus ${resultado.total} archivos en Descargas; Rusty los está importando.`;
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

/* ---------- Secciones ---------- */

function paneCuenta() {
  const ajustes = data.ajustes;
  const sub = data.suscripcion ?? { disponible: false, activa: false };
  const usuario = sistema.usuario || 'usuario';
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
        info.email && h('span', {}, info.email),
        info.vence && h('small', {}, `Sesión válida hasta ${new Date(info.vence).toLocaleDateString('es', { dateStyle: 'long' })}.`),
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
    fila('Nombre completo', 'Así te llamamos en Rusty. Se guarda solo en esta computadora.', nombre),
    fila('Saludarte por tu nombre en esta aplicación', 'Si lo desactivás, el saludo de inicio no usa tu nombre.', conmutador(ajustes.saludarPorNombre !== false, (valor) => cambiar({ saludarPorNombre: valor }), 'Saludarte por tu nombre en esta aplicación')),
    tituloGrupo('Acceso a Claude'),
    h('div', { class: 'cfg-status-block' }, estado, h('div', { class: 'cfg-acciones' }, comprobar, iniciarSesion)),
    h('p', { class: 'cfg-parrafo' }, 'La suscripción usa el SDK oficial de Claude Agent con tu sesión de Claude Code (plan Pro o Max). La clave de la API es opcional y solo se usa si elegís esa vía o si la suscripción no está disponible en modo Automático.'),
    fila('Método de acceso', 'Automático usa la suscripción si está activa; si no, la clave de la API.', selector(
      [['auto', 'Automático (suscripción primero)'], ['suscripcion', 'Solo suscripción de Claude'], ['api', 'Solo clave de la API']],
      ajustes.modoAcceso ?? 'auto', (valor) => cambiar({ modoAcceso: valor }), { caja: true, etiqueta: 'Método de acceso' },
    )),
    bloque(
      'Clave de la API (alternativa)',
      'Se guarda cifrada con tu cuenta de Windows y nunca llega a la interfaz. El plan Pro no incluye el uso de la API: se paga aparte en platform.claude.com.',
      h('div', { class: 'cfg-campo-fila' }, clave, guardarClave, quitarClave || null),
      mensajeClave,
    ),
    tituloGrupo('Instalación'),
    fila('ID de la instalación', h('code', { class: 'cfg-code' }, ajustes.idInstalacion ?? ''), boton('Copiar', copiarId, { clase: 'cfg-btn-ghost', title: 'Copiar ID de instalación' })),
    fila('Cuenta de Anthropic', 'Gestioná tu cuenta, la seguridad, los dispositivos y la facturación en claude.ai.', boton('Abrir en claude.ai', () => abrirUrl('https://claude.ai/settings/account'))),
  ];
}

function paneFacturacion() {
  const ajustes = data.ajustes;
  const sub = data.suscripcion ?? {};
  const plan = sub.activa ? `Claude ${planBonito(sub.plan)}` : null;
  const vence = sub.vence ? new Date(sub.vence).toLocaleDateString('es', { dateStyle: 'long' }) : null;
  return [
    h('div', { class: 'cfg-plan-box' },
      svgIcono(ICONOS.plan, 'cfg-plan-ico'),
      h('div', {}, h('b', {}, plan ?? 'Sin suscripción activa'), h('span', {}, sub.activa ? (sub.metodo === 'claude.ai' ? 'Suscripción de Claude' : `Método: ${sub.metodo}`) : (ajustes.tieneClave ? 'Clave de la API' : 'Iniciá sesión en Cuenta'))),
    ),
    tituloSeccion('Facturación'),
    fila('Suscripción de Claude', sub.activa ? 'La suscripción se gestiona en claude.ai o en la app móvil; Rusty la usa a través de Claude Code.' : 'No hay una suscripción activa detectada en Claude Code.', boton('Administrar en claude.ai', () => abrirUrl('https://claude.ai/settings/billing'))),
    fila('Sesión de Claude Code', vence ? `Válida hasta el ${vence}.` : 'Sin una sesión de claude.ai detectada.', boton('Abrir Cuenta', () => irASeccion('cuenta'), { clase: 'cfg-btn-ghost' })),
    tituloGrupo('Consumo de la API'),
    fila('Clave de la API de Anthropic', 'Si elegís la clave de API como método de acceso, el consumo se factura y se consulta en la consola de Anthropic.', boton('Abrir consola', () => abrirUrl('https://console.anthropic.com/settings/billing'))),
    h('p', { class: 'cfg-parrafo' }, 'Rusty no guarda datos de pago ni puede modificar tu suscripción: los cobros y las facturas se administran en claude.ai o en la tienda desde la que te suscribiste.'),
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
    cuerpo.push(fila(consultandoUso ? 'Consultando tu plan…' : textoActualizado(uso), 'Son los límites de tu cuenta, los mismos que muestra /usage en Claude Code. Consultarlos no gasta cuota.', actualizar));
    if (uso?.extra) {
      cuerpo.push(fila('Uso extra', uso.extra.activo
        ? `Activado: si llegás a un límite, podés seguir con cobro aparte.${uso.extra.usado === null ? '' : ` Llevás usado el ${Math.round(uso.extra.usado * 100)}% de tu tope mensual.`}`
        : 'Desactivado: al llegar a un límite, Claude se detiene hasta que se restablezca.'));
    }
  }
  cuerpo.push(tituloGrupo('Uso que cubrimos por ti'));
  cuerpo.push(h('p', { class: 'cfg-parrafo' }, 'Los créditos promocionales, el crédito de Claude Duet y los restablecimientos de límite se gestionan en tu cuenta de claude.ai; Rusty no recibe esos saldos a través de Claude Code.'));
  cuerpo.push(fila('Ver uso completo en claude.ai', 'Consultá los créditos, el consumo y los restablecimientos de tu cuenta.', boton('Abrir en claude.ai', () => abrirUrl('https://claude.ai/settings/usage'), { clase: 'cfg-btn-ghost' })));
  return cuerpo;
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
      [['estrecho', 'Estrecho'], ['estandar', 'Estándar'], ['ancho', 'Ancho']],
      ajustes.anchoConversacion ?? 'estrecho', (valor) => cambiar({ anchoConversacion: valor }), { etiqueta: 'Ancho de la conversación' },
    )),
    fila('Zoom', 'Tamaño de toda la interfaz. Los atajos Ctrl + y Ctrl - lo ajustan temporalmente.', selector(
      [['0.9', '90%'], ['1', '100%'], ['1.1', '110%'], ['1.25', '125%']],
      String(ajustes.zoomInterfaz ?? 1), (valor) => cambiar({ zoomInterfaz: Number(valor) }), { etiqueta: 'Zoom' },
    )),
    tituloGrupo('Accesibilidad'),
    fila('Movimiento', 'Reduce las animaciones y transiciones de la interfaz.', selector(
      [['sistema', 'Sistema'], ['reducido', 'Reducir']],
      ajustes.reducirMovimiento ? 'reducido' : 'sistema', (valor) => cambiar({ reducirMovimiento: valor === 'reducido' }), { etiqueta: 'Movimiento' },
    )),
    fila('Mensajes emergentes', 'Elegí si los avisos breves se cierran solos o esperan un clic.', selector(
      [['auto', 'Cerrar automáticamente'], ['manual', 'Mantener hasta hacer clic']],
      ajustes.avisosAuto === false ? 'manual' : 'auto', (valor) => cambiar({ avisosAuto: valor === 'auto' }), { etiqueta: 'Mensajes emergentes' },
    )),
  ];
}

function paneTuClaude() {
  const ajustes = data.ajustes;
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
      'Claude tendrá en cuenta estas instrucciones en todos los chats de Rusty (API y suscripción). Se guardan solo en esta computadora y no modifican tu cuenta de claude.ai ni la configuración de Claude Code.',
      h('div', { class: 'cfg-campo-fila' }, instrucciones, guardar),
    ),
    tituloGrupo('Memoria'),
    fila('Buscar y consultar chats', 'Rusty no sincroniza la memoria ni el historial de búsqueda de claude.ai. Si querés contexto entre chats, usá estas instrucciones o los archivos de un proyecto.', boton('Más información', () => abrirUrl('https://support.claude.com/articles/11817273-using-claude-s-chat-search-and-memory-to-build-on-previous-context'), { clase: 'cfg-btn-ghost' })),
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
    fila('Dictado', 'Electron no trae reconocimiento de voz: presioná Windows + H para dictar en el cuadro de texto.'),
    tituloGrupo('Conectores'),
    fila('Servidores MCP', 'Las herramientas de tus servidores locales se ofrecen en el chat y piden permiso la primera vez.', boton('Administrar', () => irASeccion('plugins'))),
  ];
}

function paneNotificaciones() {
  return [
    tituloSeccion('Notificaciones'),
    tituloGrupo('En esta computadora'),
    fila('Notificaciones push', 'Rusty es una aplicación local: no envía notificaciones push, correos electrónicos ni avisos de Anthropic. Las respuestas, los permisos y las tareas se ven dentro de la app.'),
    fila('Tareas programadas', 'Se ejecutan mientras Rusty está abierto. El resultado queda en un chat nuevo titulado «⏰ …».', boton('Abrir Programadas', () => { dialog.close(); navigate('programadas'); }, { clase: 'cfg-btn-ghost' })),
    fila('Ventana rápida', 'Se abre con el atajo global y se oculta al perder el foco.', boton('Abrir ventana rápida', async () => { await attempt('ventana:rapida'); }, { clase: 'cfg-btn-ghost' })),
  ];
}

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
    h('p', { class: 'cfg-parrafo' }, 'Rusty funciona en esta computadora: tus chats, proyectos, adjuntos, conectores y sesiones se guardan localmente. Las peticiones a Claude se envían a la API de Anthropic o a Claude Code según el método de acceso.'),
    h('div', { class: 'cfg-enlaces' }, enlace('Centro de privacidad', 'https://privacy.anthropic.com/'), enlace('Política de privacidad', 'https://www.anthropic.com/legal/privacy')),
    tituloGrupo('Datos de Claude'),
    fila(
      'Conversaciones, proyectos, memoria y más',
      'Importá el export oficial (en Claude: Configuración → Privacidad → Exportar datos). Claude entrega un manifiesto JSON con enlaces a ZIP por categoría (conversaciones, proyectos, memorias, chats de diseño, artefactos, Claude Code en la nube…). Descargá esos ZIP desde el navegador donde tengas sesión en claude.ai y dejalos en Descargas: Rusty detecta el manifiesto y los ZIP, importa lo que puede mostrar y archiva el crudo. También podés elegir el manifiesto o un ZIP a mano.',
      h('div', { class: 'cfg-acciones' }, boton('Elegir ZIP o manifiesto…', elegirZip), boton('Buscar en Descargas', importarDeDescargas, { clase: 'cfg-btn-ghost' })),
    ),
    textoManifiesto && h('p', { class: 'cfg-parrafo' }, textoManifiesto),
    textoUltimoExport && h('p', { class: 'cfg-parrafo' }, textoUltimoExport),
    fila(
      'Datos locales de Claude Code',
      'Al iniciar se importan automáticamente todas las sesiones de Claude Code que falten (con su historial), los títulos de Claude Desktop, los conectores MCP locales y las instrucciones de ~/.claude/CLAUDE.md.',
      boton('Importar ahora', importarLocal, { clase: 'cfg-btn-ghost' }),
    ),
    ultimoLocal && h('p', { class: 'cfg-parrafo' },
      `Última importación local: ${ultimoLocal.sesiones ?? 0} sesiones nuevas, ${ultimoLocal.titulos ?? 0} títulos aplicados, ${ultimoLocal.conectores?.length ?? 0} conectores añadidos · ${timeAgo(ultimoLocal.fecha)}.` +
      (ultimoLocal.remotosOmitidos?.length ? ` Conectores remotos HTTP no importables al cliente local: ${ultimoLocal.remotosOmitidos.join(', ')}.` : '')),
    tituloGrupo('Tus datos'),
    fila('Carpeta de datos', 'Contiene chats, adjuntos, proyectos, conectores, tareas y sesiones de código.', boton('Abrir carpeta', () => accionSistema('datos'))),
    fila('Exportaciones crudas de Claude', 'Los ZIP y manifiestos originales, incluidas las categorías que Rusty no muestra (metadatos de cuenta, facturación, reflexiones…).', boton('Abrir export archivado', () => accionSistema('export'), { clase: 'cfg-btn-ghost' })),
    fila('Registros', 'Ayudan a diagnosticar problemas de la aplicación.', boton('Abrir registros', () => accionSistema('registros'), { clase: 'cfg-btn-ghost' })),
    fila('Informe de diagnóstico', 'Genera un archivo de texto con versiones, rutas y ajustes (sin claves).', boton('Generar', async () => {
      const resultado = await attempt('sistema:diagnostico');
      if (resultado?.ruta) toast(`Informe guardado en ${resultado.ruta}`);
    }, { clase: 'cfg-btn-ghost' })),
  ];
}

function paneBienestar() {
  const ajustes = data.ajustes;
  return [
    tituloSeccion('Bienestar'),
    tituloGrupo('Tiempo y concentración'),
    fila('Recordatorios para tomar un descanso', 'Rusty te muestra un aviso suave para hacer una pausa. Podés cambiarlo o desactivarlo cuando quieras.', selector(
      [['0', 'Ninguno'], ['30', 'Cada 30 minutos'], ['60', 'Cada 60 minutos'], ['90', 'Cada 90 minutos']],
      String(ajustes.descansoCadaMin ?? 0), (valor) => cambiar({ descansoCadaMin: Number(valor) }), { caja: true, etiqueta: 'Recordatorios para tomar un descanso' },
    )),
    h('p', { class: 'cfg-parrafo' }, 'Los recordatorios se muestran mientras Rusty esté abierto. El informe de bienestar y las horas de silencio de claude.ai no están disponibles en esta copia local.'),
  ];
}

function pintarListaPlugins(contenedor) {
  const servidores = (data.conectores ?? []).filter((servidor) => {
    const texto = normalizar(`${servidor.nombre} ${servidor.comando ?? ''} ${(servidor.argumentos ?? []).join(' ')} ${servidor.url ?? ''} ${(servidor.herramientas ?? []).map((t) => t.nombre).join(' ')}`);
    return !normalizar(filtroPlugins).trim() || texto.includes(normalizar(filtroPlugins).trim());
  });
  if (servidores.length === 0) {
    contenedor.replaceChildren(h('p', { class: 'cfg-parrafo' }, (data.conectores ?? []).length === 0
      ? 'No hay conectores configurados. Agregá servidores locales por stdio en mcp.json con el formato de claude_desktop_config.json.'
      : 'Ningún conector coincide con el filtro.'));
    return;
  }
  contenedor.replaceChildren(...servidores.map((servidor) => h(
    'div',
    { class: 'cfg-plugin' },
    h('div', { class: 'cfg-plugin-icono' }, svgIcono(ICONOS.plugins)),
    h('div', { class: 'cfg-plugin-info' },
      h('div', { class: 'cfg-plugin-cabecera' },
        h('b', {}, servidor.nombre),
        h('span', { class: `cfg-chip estado-${servidor.estado}` }, ESTADOS_CONECTOR[servidor.estado] ?? servidor.estado),
      ),
      h('small', { class: 'cfg-plugin-desc' }, `${servidor.url ? `Conector remoto ${servidor.transporte === 'sse' ? 'SSE' : 'HTTP'} · ${servidor.url}` : `Servidor MCP local · ${[servidor.comando, ...(servidor.argumentos ?? [])].join(' ')}`} · ${servidor.herramientas?.length ?? 0} herramienta${servidor.herramientas?.length === 1 ? '' : 's'}`),
      servidor.error && h('p', { class: 'form-error' }, servidor.error),
      (servidor.herramientas?.length ?? 0) > 0 && h('div', { class: 'cfg-plugin-tools' }, servidor.herramientas.map((tool) => h('span', { class: 'cfg-chip', title: tool.descripcion || tool.nombre }, tool.nombre))),
    ),
    h('div', { class: 'cfg-acciones' }, servidor.estado !== 'detenido' && boton('Reiniciar', async () => {
      await attempt('conectores:reiniciar', servidor.nombre);
      await refresh();
      renderPane();
    }, { clase: 'cfg-btn-ghost' })),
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
    h('div', { class: 'cfg-plugins-top' }, campo, boton('Editar configuración', () => editarMcp()), boton('Abrir mcp.json', () => accionSistema('mcp'), { clase: 'cfg-btn-ghost', title: 'Abrir mcp.json' })),
    tituloGrupo(`Tus plugins · ${servidores.length} conector${servidores.length === 1 ? '' : 'es'} · ${herramientas} herramienta${herramientas === 1 ? '' : 's'}`),
    lista,
    h('p', { class: 'cfg-parrafo' }, 'Los conectores locales por stdio se inician con Rusty. Sus herramientas se ofrecen a Claude en el chat y piden permiso la primera vez; los permisos recordados se administran en la página Plugins de la barra lateral.'),
  ];
}

function paneCode() {
  const prefs = data.codigo?.preferencias ?? { modelo: '', esfuerzo: '', permisos: 'auto' };
  const modelos = [['', 'Predeterminado de Claude Code'], ...data.modelos.map(({ id, nombre }) => [id, nombre])];
  const esfuerzos = [['', 'Predeterminado'], ...data.esfuerzos.map(({ id, nombre }) => [id, nombre])];
  return [
    tituloSeccion('Tu configuración'),
    fila(h('div', { class: 'cfg-row-titulo' }, 'Instrucciones personales ', h('span', { class: 'cfg-badge' }, 'Solo local')), 'Se aplican a los chats de Rusty; se editan en Tu Claude.', boton('Editar', () => irASeccion('tuclaude'))),
    fila(h('div', { class: 'cfg-row-titulo' }, 'Sesiones de Claude Code ', h('span', { class: 'cfg-badge' }, 'Solo local')), 'Se guardan en la carpeta de datos de Rusty y se ejecutan con la CLI local.', boton('Importar sesiones', async () => {
      const resultado = await attempt('codigo:importar');
      if (resultado) {
        await refresh();
        toast(resultado.importadas ? `Importé ${resultado.importadas} sesión${resultado.importadas === 1 ? '' : 'es'} de Claude Code.` : 'No encontré sesiones nuevas de Claude Code para importar.');
        renderPane();
      }
    }, { clase: 'cfg-btn-ghost' })),
    tituloGrupo('Claude Code'),
    fila('Modelo predeterminado', 'Se usa en las sesiones nuevas del modo Código.', selector(modelos, prefs.modelo ?? '', (valor) => cambiarCodigo({ modelo: valor }), { caja: true, etiqueta: 'Modelo predeterminado' })),
    fila('Esfuerzo', 'Controla cuánto razona el modelo antes de responder.', selector(esfuerzos, prefs.esfuerzo ?? '', (valor) => cambiarCodigo({ esfuerzo: valor }), { caja: true, etiqueta: 'Esfuerzo' })),
    fila('Permisos', 'Cómo actúa Claude Code cuando una acción necesita autorización.', selector(MODOS_CODIGO, prefs.permisos ?? 'auto', (valor) => cambiarCodigo({ permisos: valor }), { caja: true, etiqueta: 'Permisos' })),
    fila('Tema y fuente de código', null, boton('Abrir Apariencia', () => irASeccion('apariencia'), { clase: 'cfg-btn-ghost' })),
    fila('Inicios de sesión de Claude Code', null, boton('Abrir Cuenta', () => irASeccion('cuenta'), { clase: 'cfg-btn-ghost' })),
    fila('Control remoto de Claude Code', 'Iniciá un servidor y seguí sesiones desde claude.ai/code o la app móvil.', boton('Abrir Control remoto', () => { dialog.close(); openRemote({ carpeta: data.codigo?.carpetas?.[0] ?? '' }); })),
  ];
}

function paneAplicacion() {
  const ajustes = data.ajustes;
  const atajo = h('input', {
    class: 'cfg-input cfg-tecla', type: 'text', value: ajustes.atajoRapido ?? '', placeholder: 'Sin atajo',
    spellcheck: false, ariaLabel: 'Atajo de teclado de la Entrada Rápida',
  });
  const guardarAtajo = async () => {
    const valor = atajo.value.trim();
    if (valor === (data.ajustes.atajoRapido ?? '')) return;
    const resultado = await attempt('ajustes:cambiar', { atajoRapido: valor });
    if (resultado !== undefined) {
      await refresh();
      const info = await attempt('sistema:info');
      if (info) sistema = info;
      toast(valor ? `Atajo rápido: ${valor}` : 'Ventana rápida sin atajo global.');
      renderPane();
    }
  };
  atajo.addEventListener('keydown', (evento) => { if (evento.key === 'Enter') { evento.preventDefault(); atajo.blur(); } });
  atajo.addEventListener('blur', () => { guardarAtajo(); });
  const borrarAtajo = h('button', {
    class: 'cfg-key-clear', type: 'button', title: 'Borrar atajo', ariaLabel: 'Borrar atajo',
    onclick: async () => {
      const resultado = await attempt('ajustes:cambiar', { atajoRapido: '' });
      if (resultado !== undefined) {
        await refresh();
        const info = await attempt('sistema:info');
        if (info) sistema = info;
        toast('Ventana rápida sin atajo global.');
        renderPane();
      }
    },
  }, svgIcono(ICONOS.cerrar, 'cfg-ico'));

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
    fila('Atajo de teclado de la Entrada Rápida', 'Abre Rusty rápidamente desde cualquier lugar.', h('span', { class: 'cfg-key-group' }, atajo, borrarAtajo)),
    sistema.atajoError && h('p', { class: 'cfg-aviso' }, `${sistema.atajoError} Podés usar la ventana rápida desde la bandeja o elegir otro atajo.`),
    fila('Atajos de teclado', null, boton('Administrar', () => window.dispatchEvent(new CustomEvent('rusty-atajos')), { clase: 'cfg-btn-ghost' })),
    fila('Mantener Rusty en ejecución en la bandeja del sistema', 'Al cerrar la ventana, Rusty sigue abierto en la bandeja y podés volver desde su icono.', conmutador(Boolean(ajustes.cerrarABandeja), (valor) => cambiar({ cerrarABandeja: valor }), 'Mantener Rusty en la bandeja')),
    fila('Aceleración de hardware', 'Si la cambiás, Rusty se reinicia. Desactivarla puede ayudar si la interfaz se ve mal.', conmutador(Boolean(ajustes.aceleracionHardware), async (valor) => {
      const resultado = await attempt('sistema:aceleracion', { activar: valor });
      if (resultado !== undefined && resultado !== null) return;
    }, 'Aceleración de hardware')),
    fila('Espacio que usa Rusty en esta computadora', 'Chats, adjuntos, conectores y sesiones locales.', boton('Abrir carpeta de datos', () => accionSistema('datos'), { clase: 'cfg-btn-ghost' })),
    fila('Diagnóstico y registros', 'Versiones, rutas y ajustes para solucionar problemas (sin claves).', accionesRegistro),
    fila('Reiniciar Rusty', 'Cierra y vuelve a abrir la aplicación.', boton('Reiniciar', async () => { await attempt('sistema:reiniciar'); }, { clase: 'cfg-btn-ghost' })),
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
};

/* ---------- Navegación y ventana ---------- */

function renderNav() {
  if (!navLista) return;
  const consulta = normalizar(buscador?.value.trim() ?? '');
  const visibles = SECCIONES.filter((seccion) => !consulta || normalizar(`${seccion.label} ${seccion.palabras}`).includes(consulta));
  const nodos = [];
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
          class: `cfg-nav-item${seccion.id === seccionActual ? ' activo' : ''}`, type: 'button',
          'aria-current': seccion.id === seccionActual ? 'page' : null, onclick: () => irASeccion(seccion.id),
        },
        svgIcono(ICONOS[seccion.id]),
        h('span', {}, seccion.label),
      ),
    ));
  }
  if (visibles.length === 0) nodos.push(h('li', { class: 'cfg-nav-vacio' }, 'Sin resultados'));
  navLista.replaceChildren(...nodos);
}

function renderPane() {
  if (!paneEl || !dialog?.open) return;
  const constructor = PANES[seccionActual] ?? PANES.cuenta;
  try {
    const contenido = constructor();
    paneEl.replaceChildren(...[].concat(contenido).filter((nodo) => nodo !== null && nodo !== undefined && nodo !== false));
  } catch (error) {
    paneEl.replaceChildren(h('p', { class: 'form-error' }, `No se pudo mostrar esta sección: ${error.message}`));
  }
}

function irASeccion(id) {
  if (!PANES[id]) return;
  seccionActual = id;
  renderNav();
  renderPane();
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
  dialog.addEventListener('close', () => {
    dialog.remove();
    dialog = null;
    paneEl = null;
    navLista = null;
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
