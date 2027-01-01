// Páginas de claude.ai dentro de Klaud. Viven fuera de la pantalla que las muestra, que solo les deja el
// lugar: moverlas en la página las recargaría. Qué direcciones se permiten lo decide src/web-claude.js.
import { attempt, data, onRoute } from './store.js';
import { $, h, iconButton, toast } from './ui.js';

const marcos = $('#web-claude');
const abiertas = new Map(); // ruta → { marco, zona, nota, url, error, ajeno, cargando }
const quedaron = new Map(); // ruta → dirección en la que estaba al cerrarla
let actual = null;
let hasta = 0;

export const hayWebClaude = () => Boolean(data.claudeWeb);

const mide = new ResizeObserver(() => ubicar());
function ubicar() {
  const vista = abiertas.get(actual);
  const seVe = Boolean(vista?.zona.isConnected && vista.zona.offsetWidth && !vista.error);
  marcos.classList.toggle('visible', seVe);
  if (!seVe) { marcos.removeAttribute('style'); return; }
  const caja = vista.zona.getBoundingClientRect();
  const base = marcos.offsetParent.getBoundingClientRect();
  Object.assign(marcos.style, { left: `${caja.left - base.left}px`, top: `${caja.top - base.top}px`, width: `${caja.width}px`, height: `${caja.height}px` });
}
// Mientras la pantalla entra o la barra lateral se desliza, el lugar se mueve.
function seguirlo() {
  const empezado = hasta > performance.now();
  hasta = performance.now() + 700;
  if (empezado) return;
  const cuadro = () => { ubicar(); if (performance.now() < hasta) requestAnimationFrame(cuadro); };
  cuadro();
}
$('#app').addEventListener('transitionrun', (event) => { if (event.target === event.currentTarget && actual) seguirlo(); });
// Al cambiar de pantalla se esconde en el momento, sin esperar al próximo cuadro.
const revisar = () => { if (actual && !abiertas.get(actual)?.zona.isConnected) { abiertas.get(actual).usada = Date.now(); actual = null; } ubicar(); };
onRoute(() => { const vista = abiertas.get(actual); if (vista) vista.usada = Date.now(); queueMicrotask(revisar); });
new MutationObserver(revisar).observe($('#view-page'), { childList: true });

const abrirFuera = (url) => attempt('sistema:abrir', { que: 'url', url });

// La descarga pública no muestra claude.ai adentro: la abre en el navegador, donde ya está la sesión.
export async function abrirEnNavegador(ruta) {
  if (!data.claudeNavegador) return false;
  if ((await attempt('sistema:abrir', { que: 'url', url: `${data.claudeNavegador}${ruta}` })) !== undefined) toast('Se abrió en tu navegador.');
  return true;
}

function pintar(ruta) {
  const vista = abiertas.get(ruta);
  vista.nota.hidden = !vista.ajeno;
  vista.zona.replaceChildren(vista.error
    ? h('div', { class: 'web-aviso' }, h('p', {}, 'No se pudo abrir claude.ai. Fijate si tenés conexión.'), h('small', { 'data-propio': '' }, vista.error),
      h('button', { class: 'btn-light', onclick: () => { vista.error = ''; vista.marco.loadURL(vista.url).catch(() => {}); pintar(ruta); } }, 'Reintentar'))
    : h('p', { class: 'web-aviso', role: 'status' }, 'Abriendo claude.ai…'));
  ubicar();
}

function crear(ruta) {
  const url = quedaron.get(ruta) ?? `${data.claudeWeb}${ruta}`;
  const marco = h('webview', { src: url, partition: 'claude-web' });
  const vista = { marco, url, error: '', ajeno: false, usada: Date.now() };
  const seguir = ({ url: nueva }) => { vista.url = nueva; };
  marco.addEventListener('did-navigate', (evento) => { seguir(evento); vista.ajeno = false; pintar(ruta); });
  marco.addEventListener('did-navigate-in-page', (evento) => { if (evento.isMainFrame) seguir(evento); });
  marco.addEventListener('did-fail-load', ({ isMainFrame, errorCode, errorDescription }) => {
    if (isMainFrame && errorCode !== -3) { vista.error = errorDescription || String(errorCode); pintar(ruta); }
  });
  abiertas.set(ruta, vista);
  marcos.append(marco);
  return vista;
}

// Una página sin usar ocupa cientos de MB. A los cinco minutos se cierra, salvo que tenga algo que se perdería:
// texto escrito, adjuntos, una respuesta en camino, algo abierto adentro o un inicio de sesión a medias.
const SIN_USAR = 5 * 60_000;
const SIN_NADA = `(() => {
  const seVe = (e) => { const c = e.getBoundingClientRect(); return c.width > 200 && c.height > 150; };
  const escrito = [...document.querySelectorAll('textarea, input, [contenteditable="true"], [contenteditable=""]')].some((e) =>
    e.type === 'file' ? e.files.length : /^(hidden|checkbox|radio|button|submit|range|color)$/.test(e.type) ? false : (e.value ?? e.textContent).trim());
  const ocupada = [...document.querySelectorAll('button')].some((b) => /^(stop|detener|cancel|cancelar)/i.test((b.ariaLabel || b.textContent).trim()));
  const adjuntos = document.querySelector('[data-testid*="thumbnail" i], [data-testid*="attachment" i]');
  const adentro = [...document.querySelectorAll('iframe')].some(seVe) || document.querySelector('dialog[open], [aria-modal="true"], [role="dialog"][data-state="open"]');
  const suena = [...document.querySelectorAll('video, audio')].some((m) => !m.paused && !m.muted);
  return !(escrito || ocupada || adjuntos || adentro || suena || /login|oauth|magic|verify/i.test(location.pathname));
})()`;
// En el inicio o en un chat su lugar sigue en la página, pero escondido.
const enUso = (ruta) => ruta === actual && Boolean(abiertas.get(ruta)?.zona.offsetWidth);
export async function cerrarSinUsar(ahora = Date.now()) {
  for (const [ruta, vista] of abiertas) {
    if (enUso(ruta)) { vista.usada = ahora; continue; }
    if (ahora - vista.usada < SIN_USAR) continue;
    const libre = vista.error || await vista.marco.executeJavaScript(SIN_NADA).catch(() => false);
    if (!libre || enUso(ruta) || !abiertas.has(ruta)) continue;
    if (ruta === actual) actual = null;
    vista.marco.remove();
    abiertas.delete(ruta);
    quedaron.set(ruta, vista.url);
  }
}
setInterval(() => { if (abiertas.size) cerrarSinUsar(); }, 60_000);

// El lugar de la página y los botones que la manejan, para poner en el encabezado.
export function paginaClaude(ruta) {
  const vista = abiertas.get(ruta) ?? crear(ruta);
  vista.zona = h('div', { class: 'web-zona' });
  vista.nota = h('p', { class: 'web-nota', role: 'status' }, 'Google y Apple no dejan iniciar sesión dentro de otra aplicación. Elegí «Continuar con correo electrónico» y usá el mismo correo.');
  actual = ruta;
  for (const [otra, { marco }] of abiertas) marco.classList.toggle('actual', otra === ruta);
  pintar(ruta);
  mide.disconnect();
  mide.observe(vista.zona);
  mide.observe(marcos.parentElement);
  requestAnimationFrame(seguirlo);
  return {
    cuerpo: [vista.nota, vista.zona],
    botones: [
      iconButton('flecha-izq', 'Atrás', () => { if (vista.marco.canGoBack()) vista.marco.goBack(); }),
      iconButton('refrescar', 'Volver a cargar', () => vista.marco.reload()),
      iconButton('web', 'Abrir en el navegador', () => abrirFuera(vista.url)),
    ],
  };
}

export function avisoWeb(que) {
  const vista = abiertas.get(actual);
  if (!vista || que !== 'ingreso-ajeno') return;
  vista.ajeno = true;
  pintar(actual);
}
