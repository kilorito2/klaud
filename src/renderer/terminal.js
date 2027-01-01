// Dibuja la terminal del panel de Code con xterm. Cada una sigue armada al cambiar de vista, para que
// un programa de pantalla completa quede como estaba.
import { Terminal } from '../../node_modules/@xterm/xterm/lib/xterm.mjs';
import { FitAddon } from '../../node_modules/@xterm/addon-fit/lib/addon-fit.mjs';
import { attempt } from './store.js';
import { h } from './ui.js';

const armadas = new Map(); // id → { term, ajustar, caja, total, pedir, cerrada }
const MAX_ARMADAS = 20;

// xterm escribe sus estilos en etiquetas <style> y en atributos, que la política de la página no deja
// aplicar. Acá pasan a una hoja de estilos propia, sin abrir esa política para el resto.
function estilosPropios() {
  const hojas = [];
  const crear = Document.prototype.createElement.bind(document);
  const ponerEstilo = (nodo) => {
    nodo.setAttribute = (nombre, valor) => { if (nombre === 'style') nodo.style.cssText = valor; else Element.prototype.setAttribute.call(nodo, nombre, valor); };
    nodo.cloneNode = (hondo) => ponerEstilo(Node.prototype.cloneNode.call(nodo, hondo));
    return nodo;
  };
  const createElement = (etiqueta, ...resto) => {
    if (etiqueta === 'span') return ponerEstilo(crear(etiqueta, ...resto));
    if (etiqueta !== 'style') return crear(etiqueta, ...resto);
    // En su lugar va una etiqueta vacía: lo que se le escribe pasa a la hoja.
    const nodo = crear('template');
    const hoja = new CSSStyleSheet();
    hojas.push(hoja);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, hoja];
    Object.defineProperty(nodo, 'textContent', { get: () => '', set: (texto) => hoja.replaceSync(texto) });
    return nodo;
  };
  return {
    // xterm toma siempre el documento de la página: se le cambia solo mientras se arma.
    abrir: (term, caja) => {
      document.createElement = createElement;
      try { term.open(caja); } finally { delete document.createElement; }
      const letras = term._core?._renderService?._renderer?.value?._rowFactory;
      if (letras?._document) letras._document = { createElement };
    },
    soltar: () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((hoja) => !hojas.includes(hoja)); },
  };
}

const COLORES = {
  oscuro: {
    background: '#141414', foreground: '#d7d7d7', cursor: '#d7d7d7', cursorAccent: '#141414', selectionBackground: '#3d5a80',
    black: '#2b2b2b', red: '#e5716a', green: '#7fb77e', yellow: '#d9b36c', blue: '#6ea8e0', magenta: '#c08ad6', cyan: '#62b8b8', white: '#d7d7d7',
    brightBlack: '#7d7d7d', brightRed: '#f08f88', brightGreen: '#9dd09c', brightYellow: '#eccb8b', brightBlue: '#8fc0f0', brightMagenta: '#d5a6e6', brightCyan: '#84d1d1', brightWhite: '#ffffff',
  },
  claro: {
    background: '#f1f1ee', foreground: '#1f1f1f', cursor: '#1f1f1f', cursorAccent: '#f1f1ee', selectionBackground: '#b9d3f0',
    black: '#1f1f1f', red: '#b3261e', green: '#2e7d32', yellow: '#8a5a00', blue: '#1f5fa8', magenta: '#8036a0', cyan: '#0f6f74', white: '#6b6b6b',
    brightBlack: '#6b6b6b', brightRed: '#c9362d', brightGreen: '#3a8f3e', brightYellow: '#a06a00', brightBlue: '#2b72c4', brightMagenta: '#9747b8', brightCyan: '#178388', brightWhite: '#3a3a3a',
  },
};

function apariencia() {
  const claro = document.documentElement.dataset.tema === 'light';
  const raiz = getComputedStyle(document.documentElement);
  return {
    theme: COLORES[claro ? 'claro' : 'oscuro'],
    // Muchos programas suponen un fondo oscuro: en el tema claro se oscurecen los colores que no se leerían.
    minimumContrastRatio: claro ? 4.5 : 1,
    fontFamily: raiz.getPropertyValue('--fuente-codigo').trim() || 'Consolas, monospace',
    fontSize: Math.round(13 * (Number(raiz.getPropertyValue('--escala-codigo')) || 1)),
  };
}

export function olvidarTerminal(id) {
  const una = armadas.get(id);
  if (!una) return;
  armadas.delete(id);
  una.term.dispose();
  una.estilos.soltar();
  una.caja.remove();
}

function armar(id, { carpeta, conexion, dejarPasar }) {
  const caja = h('div', { class: 'terminal-log', 'data-propio': '' });
  const term = new Terminal({ ...apariencia(), cursorBlink: true, scrollback: 5000, allowProposedApi: false, lineHeight: 1.2 });
  const ajuste = new FitAddon();
  term.loadAddon(ajuste);
  const una = { term, caja, total: 0, listo: false, cerrada: false, estilos: estilosPropios() };
  una.pedir = (accion, extra) => attempt('codigo:terminal', { id, carpeta, conexion, accion, cols: term.cols, filas: term.rows, ...extra });
  una.ajustar = () => {
    if (!caja.isConnected || caja.clientWidth < 40 || caja.clientHeight < 30) return;
    ajuste.fit();
  };
  una.recibir = ({ datos, total, fin, codigo }) => {
    if (fin) {
      una.cerrada = true;
      term.write(`\r\n\x1b[2m${una.textoFin(codigo)}\x1b[0m\r\n`);
      return;
    }
    // Lo que ya vino con el historial no se dibuja otra vez.
    if (!una.listo || total <= una.total) return;
    const nuevos = datos.slice(-(total - una.total));
    una.total = total;
    term.write(nuevos);
  };
  // Al redibujar lo anterior, los programas que preguntaban algo a la terminal ya tienen su respuesta.
  una.cargar = async (accion = 'ver') => {
    una.listo = false;
    const estado = await una.pedir(accion);
    if (!estado) return;
    term.reset();
    una.cerrada = !estado.abierta;
    una.total = estado.total;
    una.callada = true;
    await new Promise((listo) => { term.write(estado.historial, listo); });
    una.callada = false;
    una.listo = true;
  };
  term.onData((texto) => {
    if (una.callada) return;
    if (una.cerrada) { if (texto === '\r') una.cargar('reiniciar'); return; }
    una.pedir('teclear', { texto });
  });
  term.onResize(() => una.pedir('medir'));
  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true;
    if (dejarPasar(event)) return false;
    if (event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'c' && (event.shiftKey || term.hasSelection())) {
      if (term.hasSelection()) navigator.clipboard.writeText(term.getSelection());
      term.clearSelection();
      event.preventDefault();
      event.stopPropagation();
      return false;
    }
    // El navegador pega el texto en xterm: sin esto el programa recibiría además Ctrl+V.
    return !(event.ctrlKey && !event.altKey && event.key.toLowerCase() === 'v');
  });
  return una;
}

// Muestra en `cuerpo` la terminal de `id`. `dejarPasar(event)`: los atajos que siguen siendo de Clawst.
export async function mostrarTerminal(cuerpo, { id, textoFin, ...datos }) {
  let una = armadas.get(id);
  const nueva = !una;
  if (nueva) {
    if (armadas.size >= MAX_ARMADAS) olvidarTerminal(armadas.keys().next().value);
    una = armar(id, datos);
    armadas.set(id, una);
  }
  una.textoFin = textoFin;
  cuerpo.append(una.caja);
  Object.assign(una.term.options, apariencia());
  if (nueva) una.estilos.abrir(una.term, una.caja);
  const mide = new ResizeObserver(() => (una.caja.isConnected ? una.ajustar() : mide.disconnect()));
  mide.observe(una.caja);
  // Las medidas de la letra dependen de los estilos recién copiados.
  await new Promise((listo) => { requestAnimationFrame(() => requestAnimationFrame(listo)); });
  una.ajustar();
  una.term.focus();
  if (nueva) await una.cargar();
  return una;
}

export const limpiarTerminal = (id) => { const una = armadas.get(id); una?.term.clear(); una?.pedir('limpiar'); una?.term.focus(); };
export const reiniciarTerminal = (id) => armadas.get(id)?.cargar('reiniciar');
export async function cerrarTerminal(id) { const una = armadas.get(id); if (una) { await una.pedir('cerrar'); olvidarTerminal(id); } }

window.rusty.alAvanceTerminal((id, avance) => armadas.get(id)?.recibir(avance));
