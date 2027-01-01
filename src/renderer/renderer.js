import { juntarTodas } from './actividad.js';
import { ponerFoco } from './foco.js';
import { avisoWeb } from './web-claude.js';
import './conversation.js';
import './pages.js';
import './chat-list.js';
import './code.js';
import './controles.js';
import { cerrarDividida, ordenDividida } from './dividida.js';
import { closeArtifact, createThumbnail, toggleArtifactPanel } from './artifacts.js';
import { verArtefactos } from './library.js';
import { addAttachments, dictar, importFolder, salirDeIncognito, startDraft } from './composer.js';
import { openDevices } from './devices.js';
import { aplicarFondo } from './fondo.js';
import { cambiarTema } from './movimiento.js';
import { abrirPerfil, pintarFotoLateral, tienePerfil } from './profile.js';
import { newProject } from './projects.js';
import { openSearch } from './search.js';
import { cambiarIdioma, IDIOMAS, openSettings, resumenImportacion } from './configuracion.js';
import { closeFlyout, setSidebarMode } from './sidebar.js';
import { planBonito } from './usage.js';
import { attempt, canGo, data, enPagina, go, navigate, onData, onRoute, openMode, refresh, request, route } from './store.js';
import { $, configurarAvisosAuto, confirmDialog, createDialog, h, icon, openMenu, showDialog, toast } from './ui.js';

// Selector de modo de la barra superior (chat / código).
const modes = document.querySelectorAll('.mode');

for (const button of modes) {
  button.addEventListener('click', () => {
    openMode(button.dataset.mode);
    const field = $(`#prompt-${button.dataset.mode}`);
    if (field) field.focus();
  });
}

// Muestra la pantalla que corresponde.
const backButton = $('#btn-back');
const forwardButton = $('#btn-forward');

onRoute(({ mode, view }) => {
  if (document.body.dataset.modo !== mode) {
    for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    document.body.dataset.modo = mode;
    setSidebarMode(mode);
  }
  $('#view-page').hidden = !enPagina();
  document.body.toggleAttribute('data-pagina', enPagina());
  if (mode === 'chat') {
    $('#view-home').hidden = view !== 'home';
    $('#view-chat').hidden = view !== 'chat';
  }
  backButton.disabled = !canGo(-1);
  forwardButton.disabled = !canGo(1);
});

backButton.addEventListener('click', () => go(-1));
forwardButton.addEventListener('click', () => go(1));

// Artefactos recientes del inicio. Hasta que haya propios se muestran tres ejemplos,
// que dejan escrito el pedido para crear uno parecido.
const SAMPLES = [
  ['Tarjeta de presentación', 'Crea en un artefacto una tarjeta de presentación elegante, en blanco y negro. Pregúntame antes los datos que va a llevar.'],
  ['Paletas de colores', 'Crea en un artefacto un muestrario con diez paletas de colores para fondos de celular, con sus códigos.'],
  ['Calculadora de ganancias', 'Crea en un artefacto una calculadora de ganancias: precio, costo, comisiones y ventas por mes, con el resultado del primer año.'],
];
let homeDrawn = null;
const distribuible = () => data.variante === 'distribuible';

function renderHomeArtifacts() {
  const ocultos = data.ajustes.recientesOcultos ?? [];
  const recent = data.artefactos.filter(({ id }) => !ocultos.includes(id)).slice(0, 3);
  const signature = JSON.stringify(recent);
  if (signature === homeDrawn) return;
  homeDrawn = signature;
  $('#home-artifacts').replaceChildren(
    ...(recent.length
      ? recent.map((artifact) => h('div', { class: 'reciente' }, createThumbnail(artifact, true, true), h('button', {
        class: 'reciente-quitar', title: 'Quitar de recientes', ariaLabel: 'Quitar de recientes', onclick: () => attempt('ajustes:cambiar', { recientesOcultos: [...(data.ajustes.recientesOcultos ?? []), artifact.id].slice(-60) }),
      }, icon('cerrar'))))
      : SAMPLES.map(([name, text], index) =>
          h(
            'button',
            { class: 'artifact sample', title: `Ejemplo: ${name}`, ariaLabel: `Ejemplo: ${name}`, onclick: () => startDraft({ text }) },
            distribuible() ? h('span', { class: 'sample-nombre' }, name) : h('img', { src: `assets/artefacto-${index + 1}.png`, alt: '' }),
          ),
        )),
  );
}

onData(renderHomeArtifacts);
renderHomeArtifacts();
$('#btn-see-all').addEventListener('click', verArtefactos);

const abrirEnlace = (url) => request('sistema:abrir', { que: 'url', url }).catch((error) => toast(error.message));

function abrirComentarios() {
  const area = h('textarea', {
    class: 'comentario-area', rows: 5, placeholder: 'Escribí tu comentario…', ariaLabel: 'Comentario', spellcheck: 'false',
  });
  const dialog = createDialog('Enviar comentarios', [
    h('p', { class: 'dialog-text' }, 'Clawst es una copia local: tu comentario se guarda en un archivo de este equipo; no se envía a ningún servidor.'),
    area,
  ], {
    footer: [
      h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cerrar'),
      h('button', {
        class: 'btn-light',
        type: 'button',
        onclick: async () => {
          const texto = area.value.trim();
          if (!texto) {
            area.focus();
            toast('Escribí un comentario antes de guardarlo.');
            return;
          }
          try {
            const { ruta } = await request('sistema:comentario', texto);
            dialog.close();
            toast(`Comentario guardado en ${ruta}`);
          } catch (error) {
            toast(error.message);
          }
        },
      }, 'Guardar comentario'),
    ],
  });
  showDialog(dialog);
  area.focus();
}

// Cerrar sesión: sale de Claude Code si hay suscripción activa; si no, quita la clave de API.
async function cerrarSesionPerfil() {
  const sub = data.suscripcion ?? {};
  if (sub.activa) {
    const confirmado = await confirmDialog(
      'Cerrar sesión',
      'Se cerrará la sesión de Claude Code en este equipo. Afecta a las terminales que usan la misma cuenta. Después podés volver a iniciar sesión desde Configuración → Cuenta.',
      'Cerrar sesión',
    );
    if (!confirmado) return;
    try {
      await request('suscripcion:cerrar-sesion');
      await refresh();
      toast('Sesión de Claude Code cerrada.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (data.ajustes?.tieneClave) {
    const confirmado = await confirmDialog('Cerrar sesión', 'Se borrará la clave de la API guardada en este equipo.', 'Quitar clave');
    if (!confirmado) return;
    try {
      await request('ajustes:clave', null);
      await refresh();
      toast('Clave de la API eliminada.');
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  toast('No hay ninguna sesión de Claude iniciada.');
}

$('#btn-profile').addEventListener('click', (event) => {
  const lista = data.actualizacion?.fase === 'lista';
  openMenu(event.currentTarget, [
    { header: distribuible() ? nombreVisible() || 'Clawst' : data.suscripcion?.email || 'Iniciá sesión en Claude Code' },
    ...(lista ? [{ label: `Reiniciar para instalar la versión ${data.actualizacion.version}`, icon: 'refrescar', action: () => attempt('actualizar:instalar') }, 'hr'] : []),
    { label: 'Configuración', icon: 'engranaje', shortcut: 'Ctrl+,', action: () => openSettings() },
    { label: tienePerfil() ? 'Ver perfil' : distribuible() ? 'Crear perfil' : 'Crear perfil de Claude', icon: 'usuario-mas', action: abrirPerfil },
    {
      label: 'Idioma',
      icon: 'web',
      submenu: [
        { heading: 'Idioma' },
        ...IDIOMAS.map(([id, label]) => ({ label, checked: (data.ajustes.idioma ?? 'es') === id, action: () => cambiarIdioma(id) })),
        'hr',
        { label: 'Volver', back: true },
      ],
    },
    {
      label: 'Ayuda',
      icon: 'ayuda',
      submenu: [
        { heading: 'Ayuda' },
        distribuible()
          ? { label: 'Documentación de la API', action: () => abrirEnlace('https://platform.claude.com/docs') }
          : { label: 'Centro de ayuda de Claude', action: () => abrirEnlace('https://support.claude.com/es/') },
        { label: 'Documentación de Claude Code', action: () => abrirEnlace('https://docs.claude.com/en/docs/claude-code/overview') },
        { label: 'Atajos de teclado', action: () => mostrarAtajos() },
        { label: 'Ver registro de cambios', action: () => mostrarCambios() },
        'hr',
        { label: 'Acerca de Anthropic', action: () => abrirEnlace('https://www.anthropic.com/company') },
        ...(distribuible() ? [] : [
          { label: 'Claude Academy', action: () => abrirEnlace('https://anthropic.skilljar.com/') },
          { label: 'Tus preferencias de privacidad', detail: 'Se eligen en claude.ai', action: () => abrirEnlace('https://claude.ai/settings/privacy') },
        ]),
        { label: 'Legal', submenu: [
          { label: 'Legal', back: true, icon: 'flecha-izq' },
          { label: 'Términos del servicio', action: () => abrirEnlace('https://www.anthropic.com/legal/consumer-terms') },
          { label: 'Política de uso', action: () => abrirEnlace('https://www.anthropic.com/legal/aup') },
          { label: 'Política de privacidad', action: () => abrirEnlace('https://www.anthropic.com/legal/privacy') },
        ] },
        'hr',
        { label: 'Volver', back: true },
      ],
    },
    { label: 'Enviar comentarios', icon: 'comentarios', action: () => abrirComentarios() },
    'hr',
    ...(distribuible() ? [] : [{ label: 'Ver todos los planes', icon: 'planes', action: () => abrirEnlace('https://claude.ai/upgrade') }]),
    { label: 'Obtén apps y extensiones', icon: 'dispositivos', action: () => openDevices() },
    'hr',
    { label: distribuible() ? 'Quitar la clave de la API' : 'Cerrar sesión', icon: 'salir', action: () => cerrarSesionPerfil() },
  ], { className: 'menu-perfil' });
});

$('#btn-devices')?.addEventListener('click', () => openDevices());

// Usuario del sistema para el saludo.
let usuario = '';
const nombreVisible = () => (data.ajustes.nombrePerfil || '').trim() || usuario;
const saludaPorNombre = () => data.ajustes.saludarPorNombre !== false;
function greeting(hour) {
  if (!saludaPorNombre()) return '¿En qué puedo ayudarte hoy?';
  const nombre = nombreVisible();
  if (hour < 6 || hour >= 22) return 'Es una sesión de improvisación a altas horas de la noche.';
  const saludo = hour < 12 ? 'Buenos días' : hour < 20 ? 'Buenas tardes' : 'Buenas noches';
  return nombre ? `${saludo}, ${nombre}` : saludo;
}
function pintarSaludo() {
  $('#greeting').textContent = greeting(new Date().getHours());
  const codeGreeting = $('#code-greeting');
  if (codeGreeting) codeGreeting.textContent = saludaPorNombre() && nombreVisible() ? `¿Qué sigue, ${nombreVisible()}?` : '¿Qué sigue?';
  const etiqueta = document.querySelector('.profile-name');
  if (etiqueta) etiqueta.textContent = nombreVisible() || 'Tu cuenta';
  pintarFotoLateral();
  const conPlan = data.suscripcion?.activa && data.ajustes.modoAcceso !== 'api' && data.suscripcion.plan;
  $('.profile-plan').textContent = conPlan ? `· ${planBonito(data.suscripcion.plan)}` : data.ajustes.tieneClave ? '· API' : '';
}
pintarSaludo();

// Tema visual: guarda si es claro u oscuro y resuelve "según el sistema".
const esquema = matchMedia('(prefers-color-scheme: dark)');
let temaPuesto = false;
function applyTheme() {
  // El modo incógnito siempre usa el panel oscuro, aunque el tema elegido sea claro.
  if (document.body.classList.contains('temporal')) {
    document.documentElement.dataset.tema = 'dark';
    return;
  }
  const tema = data.ajustes.tema ?? 'dark';
  const resuelto = tema === 'system' ? (esquema.matches ? 'dark' : 'light') : tema === 'light' ? 'light' : 'dark';
  const { dataset } = document.documentElement;
  if (dataset.tema === resuelto) return;
  const poner = () => { dataset.tema = resuelto; };
  if (temaPuesto) cambiarTema(poner); else poner();
  temaPuesto = true;
}

// Recordatorio de descanso opcional (Configuración → Bienestar).
let relojDescanso = null;
function programarDescanso() {
  if (relojDescanso) {
    clearInterval(relojDescanso);
    relojDescanso = null;
  }
  const minutos = Number(data.ajustes.descansoCadaMin) || 0;
  if (minutos <= 0) return;
  relojDescanso = setInterval(() => {
    toast('Ya pasó un rato: es un buen momento para tomarte un descanso.');
  }, minutos * 60_000);
}

// Las fuentes propias traen el alfabeto latino; lo demás sale de las del sistema.
const SISTEMA = "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif";
const FAMILIAS = {
  predeterminada: SISTEMA, sistema: 'system-ui, sans-serif', serif: "'Newsreader', Georgia, serif",
  bloques: `'Clawst Bloques', ${SISTEMA}`, consola: "'Cascadia Mono', Consolas, monospace", mano: "'Segoe Print', 'Comic Sans MS', cursive",
  atkinson: `'Atkinson Hyperlegible Next', ${SISTEMA}`, dislexia: `'OpenDyslexic', ${SISTEMA}`,
};

function aplicarFuentes({ fuenteInterfaz, fuenteRespuestas, fuenteCodigo, tamanoCodigo, tamanoLetra, espaciadoLetra, interlineado, sombraLetra, colorLetra }) {
  const { style } = document.documentElement;
  const instalada = /^instalada:(.+)$/.exec(fuenteInterfaz ?? '')?.[1];
  style.setProperty('--fuente-interfaz', instalada ? `'${instalada}', ${SISTEMA}` : FAMILIAS[fuenteInterfaz] ?? SISTEMA);
  style.setProperty('--fuente-respuestas', FAMILIAS[fuenteRespuestas] ?? 'inherit');
  style.setProperty('--fuente-codigo', `${fuenteCodigo ? `'${fuenteCodigo}', ` : ''}Consolas, 'Cascadia Mono', monospace`);
  style.setProperty('--escala-codigo', String((Number(tamanoCodigo) || 12) / 12));
  style.setProperty('--letra-mensaje', `${tamanoLetra ?? 15}px`);
  style.setProperty('--letra-espacio', espaciadoLetra ? `${espaciadoLetra / 100}em` : 'normal');
  style.setProperty('--letra-linea', String(interlineado ?? 1.6));
  document.documentElement.classList.toggle('letra-sombra', sombraLetra === true);
  if (colorLetra) style.setProperty('--texto', colorLetra);
  else style.removeProperty('--texto');
}

// Apariencia: tema, ancho de la conversación y movimiento reducido.
function aplicarApariencia() {
  applyTheme();
  pintarSaludo();
  const ancho = data.ajustes.anchoConversacion ?? 'estrecho';
  document.body.dataset.ancho = ['estrecho', 'estandar', 'ancho'].includes(ancho) ? ancho : 'estrecho';
  document.body.classList.toggle('movimiento-reducido', Boolean(data.ajustes.reducirMovimiento));
  document.body.classList.toggle('conversacion-dinamica', data.ajustes.conversacionesDinamicas !== false);
  document.documentElement.classList.toggle('modo-transmision', data.ajustes.modoTransmision === true);
  document.documentElement.classList.toggle('mas-contraste', data.ajustes.contraste === 'aumentado');
  aplicarFuentes(data.ajustes);
  aplicarFondo(data.ajustes);
  document.documentElement.dataset.codigoClaro = data.ajustes.temaCodigoClaro ?? 'claude';
  document.documentElement.dataset.codigoOscuro = data.ajustes.temaCodigoOscuro ?? 'claude';
  configurarAvisosAuto(data.ajustes.avisosAuto !== false);
}

let faseActualizacion = data.actualizacion?.fase;
onData(() => {
  aplicarApariencia();
  programarDescanso();
  const { fase, version } = data.actualizacion ?? {};
  if (fase !== faseActualizacion && fase === 'lista') toast(`Clawst ${version} está listo. Instalalo desde el menú de tu cuenta.`);
  faseActualizacion = fase;
});
esquema.addEventListener('change', applyTheme);
window.addEventListener('rusty-tema', applyTheme);
aplicarApariencia();
programarDescanso();

// Botón que muestra u oculta la barra lateral. El deslizamiento está en styles.css.
const sidebarButton = document.querySelector('#btn-sidebar');

function toggleSidebar() {
  closeFlyout();
  const hidden = document.body.classList.toggle('sin-lateral');
  sidebarButton.setAttribute('aria-expanded', String(!hidden));
}

sidebarButton.addEventListener('click', toggleSidebar);

// Botón de panel lateral en la barra superior (modo Código).
$('#btn-panel')?.addEventListener('click', () =>
  window.dispatchEvent(new CustomEvent('code-orden', { detail: { orden: 'panel' } })),
);

// Menú principal (tres rayas). Sus opciones están en src/menu.js.
const menuButton = document.querySelector('#btn-menu');
let menuClosedAt = -Infinity;
let closingMenu = false;

// Un clic en el botón con el menú abierto primero lo cierra: que no lo reabra.
menuButton.addEventListener('pointerdown', () => {
  const open = menuButton.getAttribute('aria-expanded') === 'true';
  closingMenu = open || performance.now() - menuClosedAt < 100;
});

menuButton.addEventListener('click', async () => {
  if (closingMenu) {
    closingMenu = false;
    return;
  }
  const { left, bottom } = menuButton.getBoundingClientRect();
  menuButton.setAttribute('aria-expanded', 'true');
  await window.rusty.abrirMenu({
    x: left,
    y: bottom + 4,
    lateral: !document.body.classList.contains('sin-lateral'),
    modo: route().mode,
    volver: canGo(-1),
    adelante: canGo(1),
    aceleracion: data.ajustes.aceleracionHardware,
    temporal: document.body.classList.contains('temporal'),
  });
  menuButton.setAttribute('aria-expanded', 'false');
  menuClosedAt = performance.now();
});

/* ---------- Buscar dentro de la conversación ---------- */

const findBar = $('#find-bar');
const findInput = $('#find-input');
const findStatus = $('#find-status');

function contarApariciones(texto) {
  const campo = findInput.value.trim().toLowerCase();
  if (!campo) return 0;
  const contenido = ($('#app')?.innerText ?? '').toLowerCase();
  let cuenta = 0;
  let desde = 0;
  for (;;) {
    const lugar = contenido.indexOf(campo, desde);
    if (lugar < 0) return cuenta;
    cuenta += 1;
    desde = lugar + campo.length;
  }
}

function actualizarFindStatus(encontrado) {
  const total = contarApariciones();
  if (!findInput.value.trim()) findStatus.textContent = '';
  else if (total === 0) findStatus.textContent = 'Sin coincidencias';
  else findStatus.textContent = encontrado === false ? 'Sin más resultados' : `${total} coincidencia${total === 1 ? '' : 's'}`;
}

function openFind() {
  findBar.hidden = false;
  findInput.focus();
  findInput.select();
  actualizarFindStatus();
}

function closeFind() {
  findBar.hidden = true;
  findStatus.textContent = '';
  if (document.activeElement === findInput) $('#app')?.focus();
}

function findNext(backwards = false) {
  if (findBar.hidden) return openFind();
  const buscado = findInput.value.trim();
  if (!buscado) return;
  const encontrado = window.find(buscado, false, backwards, true, false, true, false);
  actualizarFindStatus(encontrado);
}

findInput.addEventListener('input', () => actualizarFindStatus());
findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    findNext(event.shiftKey);
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    closeFind();
  }
});
$('#find-next').addEventListener('click', () => findNext(false));
$('#find-prev').addEventListener('click', () => findNext(true));
$('#find-close').addEventListener('click', closeFind);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !findBar.hidden && document.activeElement !== findInput) closeFind();
});

// Esc detiene la respuesta, si no hay nada abierto que cerrar primero.
window.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !findBar.hidden) return;
  if (document.querySelector('dialog[open], :popover-open:not(#toast)') || document.activeElement?.closest('.editing, .code-panel, .artifact-panel')) return;
  const detener = document.querySelector(route().mode === 'code' ? '#code-stop' : '#btn-stop');
  if (detener?.checkVisibility()) { event.preventDefault(); detener.click(); }
});

/* ---------- Moverse sin el mouse ---------- */

// Los chats y sesiones por los que se pasó, del último al primero.
let vistos = [];
let quieto = null;
const abiertoAhora = () => (route().mode === 'code' ? { modo: 'code', id: document.body.dataset.sesion } : route().view === 'chat' ? { modo: 'chat', id: route().id } : {});
const existe = ({ modo, id }) => (modo === 'code' ? data.codigo?.sesiones ?? [] : data.chats).some((otro) => otro.id === id);
function anotarVisto() {
  const actual = abiertoAhora();
  // Mientras se recorre la lista con Ctrl+Tab no se reordena.
  if (!actual.id || quieto) return;
  vistos = [actual, ...vistos.filter(({ id }) => id !== actual.id)].slice(0, 30);
}
const irA = ({ modo, id }) => (modo === 'code' ? window.dispatchEvent(new CustomEvent('code-open', { detail: id })) : navigate('chat', id));
function cambiarReciente(paso) {
  anotarVisto();
  const lista = vistos.filter(existe);
  if (lista.length < 2) return;
  const desde = lista.findIndex(({ id }) => id === abiertoAhora().id);
  clearTimeout(quieto);
  quieto = setTimeout(() => { quieto = null; anotarVisto(); }, 1500);
  irA(lista.at((desde + paso) % lista.length));
}
function cambiarFijado() {
  const lista = [...data.chats.filter(({ fijado }) => fijado).map(({ id }) => ({ modo: 'chat', id })), ...(data.codigo?.sesiones ?? []).filter(({ fijado, archivada }) => fijado && !archivada).map(({ id }) => ({ modo: 'code', id }))];
  if (lista.length === 0) return toast('No hay nada fijado.');
  irA(lista[(lista.findIndex(({ id }) => id === abiertoAhora().id) + 1) % lista.length]);
}
onRoute(anotarVisto);
new MutationObserver(anotarVisto).observe(document.body, { attributeFilter: ['data-sesion'] });

function enfocarArea(paso) {
  const areas = [['#sidebar', 'button, input'], ['#app', 'textarea, input, button'], ['#artifact-panel', 'button'], ['#code-panel', 'button']]
    .map(([area, dentro]) => ({ area: $(area), foco: [...($(area)?.querySelectorAll(dentro) ?? [])].find((el) => el.checkVisibility() && !el.disabled) }))
    .filter(({ area, foco }) => area?.checkVisibility() && foco);
  if (areas.length === 0) return;
  const ahora = areas.findIndex(({ area }) => area.contains(document.activeElement));
  areas.at((ahora + (ahora < 0 && paso < 0 ? 0 : paso)) % areas.length).foco.focus();
}

/* ---------- Atajos de una sola tecla ---------- */

window.addEventListener('keydown', (event) => {
  if (data.ajustes.atajosTecla === false || event.defaultPrevented || event.isComposing) return;
  if (event.ctrlKey || event.altKey || event.metaKey || event.key.length !== 1 || event.key === ' ') return;
  const { activeElement: foco } = document;
  if (foco?.matches('input, textarea, select, iframe, webview, [contenteditable]')) return;
  if (document.querySelector('dialog[open], :popover-open:not(#toast)')) return;
  if (event.key === '/') {
    event.preventDefault();
    openSearch();
    return;
  }
  // La tecla cae en el cuadro de mensaje, que acaba de recibir el foco.
  const campo = $(`#prompt-${route().mode}`);
  if (campo?.checkVisibility()) campo.focus();
});

/* ---------- Diálogos de ayuda ---------- */

const mostrarAtajos = () => openSettings(undefined, 'atajos');

function mostrarCambios() {
  const novedades = [
    ['Terminal completa y sesiones por SSH', 'La terminal de Code ya dibuja programas de pantalla completa, como vim. Y desde «Local» podés agregar una máquina con Linux o macOS para que Claude trabaje ahí.'],
    ['Credenciales y aprobar por voz', 'Guardá la credencial de cada sitio sin que Claude la vea, y respondé los permisos diciendo «sí» o «no». La voz viene apagada.'],
    ...(distribuible() ? [] : [['Grabar una Skill', 'Mostrá cómo hacés una tarea y Claude la escribe como Skill. Elegís qué pasos mandar y la revisás antes de guardarla.']]),
    ['Importar de otro editor', 'Traé la letra, el tema, los atajos y los conectores de VS Code, Cursor, Windsurf o VSCodium.'],
    ['Configuración más completa', 'Temas de color para el código, cualquier fuente instalada, voz y velocidad de lectura, recuerdos propios, sistemas de diseño, modo de transmisión y exportar tus datos.'],
    ['Code y Programadas', 'Terminal que queda abierta, diff de cada archivo, permisos por sesión, tareas con varios horarios y una ficha para cada plugin.'],
    ['Atajos a tu gusto y menús nuevos', 'Escribí en Atajos de teclado cuál querés para cada acción. Los chats y las sesiones se marcan como no leídos, se bifurcan y muestran qué está esperando.'],
    ['Instalador y actualizaciones', 'Clawst ya se instala como cualquier programa, puede iniciarse con Windows en la bandeja y avisa cuando hay una versión nueva. Nunca la instala sin que lo pidas.'],
    ['Avisos de Windows', 'Te avisa cuando Claude pide permiso, hace una pregunta, termina, o cuando corre o falla una tarea programada. Se eligen en Configuración → Notificaciones, con horas de silencio.'],
    ['Conectores con inicio de sesión', 'Los conectores remotos que piden una cuenta se conectan desde tu navegador y la sesión queda cifrada en esta computadora.'],
    ['Perfil, idioma y plantillas', 'Creá tu perfil con foto y artefactos, usá Clawst en español o inglés y fijá plantillas en la barra lateral.'],
    ['Más opciones de Code', 'Memoria, sugerencias, estilo de salida, vista de la transcripción, archivado y un navegador integrado que abre cualquier sitio.'],
    ['Lectura más cómoda', 'Fuentes para la interfaz, las respuestas y el código, más contraste y atajos de una sola tecla.'],
    ['Tus terminales, en vivo', 'Escribí `claude` en cualquier terminal y la sesión se abre sola en Clawst: la seguís en vivo, le escribís, la frenás y le das permisos desde acá, en esa misma terminal.'],
    ['Control remoto de Claude Code', 'El panel muestra las sesiones que están vivas de verdad, avisa si un servidor se corta y puede evitar que la computadora se suspenda.'],
    ['Uso del plan', 'Los límites se consultan en el momento, sin gastar cuota, y dicen cuándo se actualizaron. Un límite que ya se restableció no muestra más su porcentaje viejo.'],
    ['Chat más estable', 'El chat por suscripción ya no carga los conectores de tu cuenta de claude.ai, que lo hacían fallar a veces. Usa solo los que configures en Clawst.'],
    ['Apps y extensiones', 'El botón Dispositivos abre un panel con Claude Duet, Control remoto, la extensión de Chrome, la app móvil y la ventana rápida.'],
    ['Sesiones importadas completas', 'Las sesiones de Claude Code importadas ahora traen todo su historial: mensajes, razonamiento, herramientas y resultados. También se pueden abrir sesiones remotas en Clawst.'],
    ['Conectores MCP en Windows', 'Los conectores configurados con npx, uvx y otros comandos .cmd ahora se inician correctamente en Windows.'],
    ['Acceso por suscripción', 'El chat, los títulos automáticos, Claude Duet y las tareas programadas pueden funcionar con tu suscripción de Claude (plan Pro o Max) usando la sesión de Claude Code y el SDK oficial de Claude Agent, sin gastar clave de API. La clave de la API sigue disponible como alternativa en Configuración → Acceso.'],
    ['Conectores MCP', 'Servidores locales por stdio configurados en mcp.json, con herramientas disponibles para Claude y permisos por herramienta (una vez, siempre o denegar).'],
    ['Modo Código real', 'Sesiones con Claude Code CLI en streaming, carpeta de trabajo, permisos, modelo y esfuerzo, historial persistente e importación de sesiones existentes.'],
    ['Panel de código', 'Archivos del proyecto con visor, cambios de Git, terminal de la carpeta y navegador integrado.'],
    ['Tareas programadas', 'Pedidos que se ejecutan solos a la hora indicada, con repetición diaria, semanal o mensual mientras la app está abierta.'],
    ['Ventana rápida y bandeja', 'Atajo global configurable, ventana flotante para preguntar sin abrir la app y cierre a la bandeja.'],
    ['Claude Duet', 'Un único hilo con tareas compartidas, notas, recordatorios, resumen de la mañana y revisiones. Versión local: funciona con Clawst abierto o en la bandeja.'],
    ['Comparar modelos', 'Dos modelos responden en paralelo al mismo pedido. Está en Apps y extensiones.'],
    ['Más opciones', 'Tema claro/oscuro/sistema, búsqueda en la conversación, reabrir chats cerrados, diagnóstico, atajos nuevos y menú completo.'],
  ];
  const dialog = createDialog(
    'Registro de cambios',
    [
      h('p', { class: 'dialog-text' }, `Versión ${data.actualizacion?.actual ?? ''}`),
      h('p', { class: 'dialog-text' }, distribuible() ? 'Novedades de Clawst.' : 'Novedades de Clawst, basado en la app oficial Claude Desktop 20.10192.1.'),
      h('div', { class: 'changelog' }, ...novedades.map(([titulo, texto]) => h('section', {}, h('h3', {}, titulo), h('p', {}, texto)))),
    ],
    { className: 'changelog-dialog' },
  );
  showDialog(dialog);
}

$('.whats-new')?.addEventListener('click', mostrarCambios);

/* ---------- Órdenes del menú y de la ventana rápida ---------- */

window.rusty.alOrdenar(async (orden, valor) => {
  if (ordenDividida(orden, valor)) return;
  const esCodigo = route().mode === 'code';
  const alCodigo = () => window.dispatchEvent(new CustomEvent('code-orden', { detail: { orden, valor } }));

  if (orden === 'lateral') toggleSidebar();
  else if (orden === 'foco') { ponerFoco(valor); if (valor) juntarTodas(); }
  else if (orden === 'web-claude') avisoWeb(valor);
  else if (orden === 'modo') openMode(valor);
  else if (orden === 'ir') go(valor);
  else if (orden === 'buscar') openSearch();
  else if (orden === 'configuracion') openSettings();
  else if (orden === 'atajos') mostrarAtajos();
  else if (orden === 'reciente') cambiarReciente(valor);
  else if (orden === 'fijado') cambiarFijado();
  else if (orden === 'area') enfocarArea(valor);
  else if (orden === 'otro-modo') openMode(esCodigo ? 'chat' : 'code');
  else if (orden === 'subir') {
    if (esCodigo) alCodigo();
    else $('#file-input').click();
  } else if (orden === 'crear-igual') {
    if (esCodigo) alCodigo();
    else startDraft({ project: data.chats.find((chat) => chat.id === route().id)?.proyecto ?? null });
  } else if (orden === 'mover-principal') {
    const { modo, id } = abiertoAhora();
    if (!id) return toast('Abre un chat o una sesión para moverlos.');
    if (await attempt('ventana:mover-principal', { modo, id }) === false) toast('Ya está en la ventana principal.');
  }
  else if (orden === 'cambios') mostrarCambios();
  else if (orden === 'comentarios') abrirComentarios();
  else if (orden === 'cerrar-division') {
    if (!cerrarDividida()) toast('No hay una vista dividida abierta.');
  } else if (orden === 'chat-lateral') {
    if (esCodigo) alCodigo();
    else toast('El chat lateral está disponible en el modo Código.');
  }
  else if (orden === 'avisar') toast(String(valor ?? ''));
  else if (orden === 'crear') {
    if (esCodigo) window.dispatchEvent(new CustomEvent('code-new'));
    else {
      navigate('home');
      $('#prompt-chat').focus();
    }
  } else if (orden === 'salir-incognito') {
    salirDeIncognito();
  } else if (orden === 'proyecto-nuevo') {
    const project = await newProject();
    if (project) navigate('proyecto', project.id);
  } else if (orden === 'abrir-chat') {
    if (valor) navigate('chat', valor);
  } else if (orden === 'abrir-codigo') {
    if (valor) window.dispatchEvent(new CustomEvent('code-open', { detail: valor }));
  } else if (orden === 'dictar') {
    dictar();
  } else if (orden === 'abrir-archivo') {
    if (esCodigo) return alCodigo();
    const adjuntos = await attempt('archivo:elegir');
    if (adjuntos?.length) {
      navigate('home');
      startDraft();
      addAttachments(adjuntos);
    }
  } else if (orden === 'abrir-carpeta') {
    if (esCodigo) return alCodigo();
    const proyecto = await importFolder();
    if (proyecto) navigate('proyecto', proyecto.id);
  } else if (orden === 'reabrir-cerrado') {
    try {
      const chat = await request('datos:reabrir');
      await refresh();
      navigate('chat', chat.id);
    } catch (error) {
      toast(error.message);
    }
  } else if (orden === 'cerrar-code') {
    if (esCodigo) alCodigo();
    else toast('No hay una sesión de código abierta.');
  } else if (orden === 'buscar-chat') {
    const buscador = enPagina() && document.querySelector('#view-page .library-search input');
    if (buscador) { buscador.focus(); buscador.select(); } else openFind();
  }
  else if (orden === 'buscar-siguiente') findNext(false);
  else if (orden === 'buscar-anterior') findNext(true);
  else if (orden === 'cerrar-panel') { if (esCodigo) alCodigo(); else closeArtifact(); }
  else if (orden === 'panel') {
    if (esCodigo) alCodigo();
    else if (!toggleArtifactPanel()) toast('Abre un artefacto para verlo en el panel lateral.');
  } else if (orden.startsWith('panel-')) {
    if (esCodigo) alCodigo();
    else toast('Estos paneles están disponibles en el modo Código.');
  } else if (orden === 'sesion-anterior' || orden === 'sesion-siguiente') {
    if (esCodigo) return alCodigo();
    const chats = data.chats;
    if (chats.length === 0) return;
    const indice = chats.findIndex((chat) => chat.id === route().id);
    const paso = orden === 'sesion-anterior' ? -1 : 1;
    const siguiente = chats[(indice + paso + chats.length) % chats.length];
    if (siguiente) navigate('chat', siguiente.id);
  } else if (orden === 'ventana-nueva') {
    if (esCodigo) return alCodigo();
    request('ventana:nueva', route().view === 'chat' ? { modo: 'chat', id: route().id } : {});
  } else if (orden === 'terminal-nueva') {
    window.dispatchEvent(new CustomEvent('code-viva', { detail: valor }));
  } else if (orden === 'control-remoto') {
    openMode('code');
    window.dispatchEvent(new CustomEvent('code-orden', { detail: { orden: 'control-remoto' } }));
  } else if (orden === 'uso') {
    openSettings(undefined, 'uso');
  } else if (orden === 'importar-claude') {
    const resultado = await attempt('claude:importar', { elegir: true });
    if (resultado && !resultado.cancelado) {
      await refresh();
      const texto = resumenImportacion(resultado);
      if (texto) toast(texto);
    }
  } else if (orden === 'copiar-id') {
    try {
      const id = await request('sistema:copiar-id');
      toast(`ID de instalación copiado: ${id}`);
    } catch (error) {
      toast(error.message);
    }
  } else if (orden === 'diagnostico') {
    try {
      const { ruta } = await request('sistema:diagnostico');
      toast(`Informe de diagnóstico guardado en ${ruta}`);
    } catch (error) {
      toast(error.message);
    }
  } else if (orden === 'limpiar-cache') {
    await request('sistema:limpiar-cache');
  } else if (orden === 'aceleracion') {
    await request('sistema:aceleracion', { activar: !data.ajustes.aceleracionHardware });
  } else if (orden === 'importar-cli') {
    const resultado = await attempt('codigo:importar');
    if (resultado) {
      await refresh();
      toast(resultado.importadas
        ? `Importé ${resultado.importadas} ${resultado.importadas === 1 ? 'sesión' : 'sesiones'} de Claude Code. Están en el modo Código.`
        : 'No encontré sesiones nuevas de Claude Code para importar.');
    }
  } else if (orden === 'buscar-actualizaciones') {
    openSettings(undefined, 'aplicacion');
    if (data.actualizacion?.disponible) await attempt('actualizar:buscar');
  }
});

/* ---------- Arranque ---------- */

navigate('home');

// Ventanas nuevas abiertas con #chat=<id> o #codigo=<id>.
try {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash.startsWith('chat=')) navigate('chat', hash.slice(5));
  else if (hash === 'code') openMode('code');
  else if (hash.startsWith('codigo=')) window.dispatchEvent(new CustomEvent('code-open', { detail: hash.slice(7) }));
} catch {
  // Hash inválido: se queda en el inicio.
}

// Primera vez: pregunta si traer lo que ya hay de Claude.
if (data.importacionClaude?.bienvenida && !location.hash) import('./bienvenida.js').then(({ abrirBienvenida }) => abrirBienvenida()).catch((error) => toast(error.message));

request('sistema:info').then((info) => {
  if (info?.usuario) {
    usuario = info.usuario;
    pintarSaludo();
  }
}).catch(() => {});

// La ventana de Configuración puede pedir cambiar de sección o abrir los atajos
// sin depender de imports circulares entre módulos del renderer.
window.addEventListener('rusty-config', (evento) => openSettings(undefined, evento.detail?.seccion));

// Importación automática de Claude (migración local o ZIP del export en Descargas).
window.rusty.alImportarClaude(async (resultado) => {
  try { await refresh(); } catch { /* nada */ }
  const texto = resumenImportacion(resultado);
  if (texto) toast(texto);
});
