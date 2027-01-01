// Vista previa de los artefactos: cada uno se sirve en su propio origen (artefacto://…), aislado de
// la app. Sin internet, salvo las librerías públicas de cdnjs, igual que en claude.ai.
const { BrowserWindow, protocol } = require('electron');
const { randomUUID } = require('node:crypto');

const ESQUEMA = 'artefacto';
const MAXIMO = 200;
const CDN = 'https://cdnjs.cloudflare.com';
const POLITICA = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' blob: ${CDN}`,
  `style-src 'unsafe-inline' ${CDN}`,
  'img-src data: blob:',
  'media-src data: blob:',
  `font-src data: ${CDN}`,
  'worker-src blob:',
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const vistas = new Map();

// Tiene que llamarse antes de que la app esté lista.
function registrarEsquema() {
  // Solo se puede llamar una vez: acá van también los del fondo de pantalla (fondo.js) y los logos (logos.js).
  protocol.registerSchemesAsPrivileged([
    { scheme: ESQUEMA, privileges: { standard: true, secure: true } },
    { scheme: 'fondo', privileges: { standard: true, secure: true, stream: true, corsEnabled: true } },
    { scheme: 'logo', privileges: { standard: true, secure: true } },
  ]);
}

function iniciar() {
  protocol.handle(ESQUEMA, (pedido) => {
    const html = vistas.get(new URL(pedido.url).hostname);
    if (html === undefined) return new Response('No encontrado', { status: 404 });
    return new Response(html, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': POLITICA },
    });
  });
}

// Para meter un dato dentro de un <script> sin que pueda cerrarlo.
const enScript = (valor) => JSON.stringify(valor).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/* ---------- Lo que el artefacto le puede pedir a Clawst ---------- */

// Corre dentro del artefacto, antes que su código. Solo manda mensajes: Clawst decide qué hacer.
function puente(datos) {
  const enviar = (tipo, valor, extra) => parent.postMessage({ rusty: 'artefacto', tipo, valor, ...extra }, '*', extra?.pasar);
  const avisarError = (error) => enviar('error', String(error?.stack && error?.message ? `${error.name}: ${error.message}` : error?.message ?? error).slice(0, 2000));
  addEventListener('error', (e) => {
    // Sin una fuente o una imagen la página igual anda; sin una librería, no.
    if (e.target instanceof HTMLScriptElement) avisarError(`No se pudo cargar ${e.target.src}`);
    else if (!(e.target instanceof Node)) avisarError(e.error ?? e.message);
  }, true);
  addEventListener('unhandledrejection', (e) => avisarError(e.reason ?? 'Una promesa falló sin explicación.'));

  // Datos guardados. Un marco aislado no tiene localStorage: este se guarda con el artefacto.
  const guardado = { local: { ...datos?.local }, datos: { ...datos?.datos } };
  let espera = null;
  const guardar = () => {
    clearTimeout(espera);
    espera = setTimeout(() => enviar('datos', guardado), 150);
  };
  const almacen = (caja, alCambiar) => {
    const propios = {
      getItem: (k) => (Object.hasOwn(caja, k) ? caja[k] : null),
      setItem: (k, v) => { caja[String(k)] = String(v); alCambiar(); },
      removeItem: (k) => { delete caja[k]; alCambiar(); },
      clear: () => { for (const k of Object.keys(caja)) delete caja[k]; alCambiar(); },
      key: (i) => Object.keys(caja)[i] ?? null,
    };
    return new Proxy(propios, {
      get: (o, k) => (k === 'length' ? Object.keys(caja).length : Object.hasOwn(o, k) ? o[k] : typeof k === 'string' && Object.hasOwn(caja, k) ? caja[k] : undefined),
      set: (_o, k, v) => { propios.setItem(k, v); return true; },
      deleteProperty: (_o, k) => { propios.removeItem(k); return true; },
      has: (_o, k) => Object.hasOwn(caja, k),
      ownKeys: () => Object.keys(caja),
      getOwnPropertyDescriptor: (_o, k) => (Object.hasOwn(caja, k) ? { value: caja[k], enumerable: true, configurable: true, writable: true } : undefined),
    });
  };
  Object.defineProperty(window, 'localStorage', { configurable: true, value: almacen(guardado.local, guardar) });
  Object.defineProperty(window, 'sessionStorage', { configurable: true, value: almacen({}, () => {}) });
  window.storage = {
    get: async (key) => (Object.hasOwn(guardado.datos, key) ? { key, value: guardado.datos[key], shared: false } : null),
    set: async (key, value) => { guardado.datos[key] = value; guardar(); return { key, value, shared: false }; },
    delete: async (key) => { const deleted = delete guardado.datos[key]; guardar(); return { key, deleted, shared: false }; },
    list: async (prefix = '') => ({ keys: Object.keys(guardado.datos).filter((k) => k.startsWith(prefix)), prefix, shared: false }),
  };

  // Preguntarle a Claude desde el artefacto.
  const pendientes = new Map();
  let cuenta = 0;
  addEventListener('message', ({ source, data }) => {
    if (source !== parent || data?.rusty !== 'respuesta') return;
    const pendiente = pendientes.get(data.id);
    pendientes.delete(data.id);
    if (data.error) pendiente?.reject(new Error(data.error));
    else pendiente?.resolve(data.texto);
  });
  window.claude = {
    complete: (pedido) => new Promise((resolve, reject) => {
      cuenta += 1;
      pendientes.set(cuenta, { resolve, reject });
      enviar('claude', String(pedido), { id: cuenta });
    }),
  };

  // Enlaces y descargas: se piden a Clawst, que le pregunta a la persona.
  const blobs = new Map();
  const crearUrl = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (blob) => { const url = crearUrl(blob); if (blob instanceof Blob) blobs.set(url, blob); return url; };
  const atender = (enlace) => {
    const href = enlace.href || '';
    if (enlace.hasAttribute('download')) {
      const mandar = (contenido) => enviar('descarga', { nombre: enlace.download || 'archivo', contenido }, { pasar: [contenido] });
      if (blobs.has(href)) blobs.get(href).arrayBuffer().then(mandar, avisarError);
      else if (href.startsWith('data:')) {
        const [cabeza, cuerpo = ''] = [href.slice(5, href.indexOf(',')), href.slice(href.indexOf(',') + 1)];
        const crudo = /;base64$/i.test(cabeza) ? atob(decodeURIComponent(cuerpo)) : unescape(encodeURIComponent(decodeURIComponent(cuerpo)));
        mandar(Uint8Array.from(crudo, (c) => c.charCodeAt(0)).buffer);
      } else return false;
      return true;
    }
    if (!/^(https?|mailto):/i.test(href)) return false;
    enviar('enlace', href);
    return true;
  };
  document.addEventListener('click', (e) => {
    const enlace = e.target.closest?.('a[href]');
    if (enlace && !e.defaultPrevented && atender(enlace)) e.preventDefault();
  });
  const tocar = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function click() { if (this.isConnected || !atender(this)) tocar.call(this); };
  window.open = (url) => { if (/^https?:/i.test(url)) enviar('enlace', String(url)); return null; };
}

const etiquetaPuente = (guardado) => `<script>(${puente})(${enScript(guardado ?? null)})</script>`;

// Lo pone lo antes posible sin sacar el documento del modo estándar.
function conPuente(html, guardado) {
  const etiqueta = etiquetaPuente(guardado);
  for (const regla of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const lugar = regla.exec(html);
    if (lugar) return html.slice(0, lugar.index + lugar[0].length) + etiqueta + html.slice(lugar.index + lugar[0].length);
  }
  return `<!DOCTYPE html>${etiqueta}${html}`;
}

/* ---------- React y Mermaid ---------- */

const lib = (ruta) => `${CDN}/ajax/libs/${ruta}`;
const REACT = [lib('react/18.3.1/umd/react.production.min.js'), lib('react-dom/18.3.1/umd/react-dom.production.min.js'), lib('babel-standalone/7.26.4/babel.min.js'), lib('tailwindcss-browser/4.1.13/index.global.min.js')];
// Lo que un componente puede importar: qué archivos trae y con qué nombre queda en la página.
const MODULOS = {
  recharts: { global: 'Recharts', archivos: [lib('prop-types/15.8.1/prop-types.min.js'), lib('recharts/2.15.0/Recharts.min.js')] },
  'lucide-react': { global: 'lucide', archivos: [lib('lucide/1.98.0/lucide.min.js')] },
  lodash: { global: '_', archivos: [lib('lodash.js/4.17.21/lodash.min.js')] },
  d3: { global: 'd3', archivos: [lib('d3/7.9.0/d3.min.js')] },
  three: { global: 'THREE', archivos: [lib('three.js/r128/three.min.js')] },
  papaparse: { global: 'Papa', archivos: [lib('PapaParse/5.4.1/papaparse.min.js')] },
  mathjs: { global: 'math', archivos: [lib('mathjs/13.2.0/math.min.js')] },
  'chart.js': { global: 'Chart', archivos: [lib('Chart.js/4.4.1/chart.umd.min.js')] },
};

// Corre en la página del componente: lo traduce, resuelve sus imports y lo dibuja.
function montarReact(codigo, globales) {
  const h = React.createElement;
  const icono = (nombre) => ({ size = 24, color = 'currentColor', strokeWidth = 2, ...resto }) => h(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: color, strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round', ...resto },
    (window.lucide.icons[nombre] ?? window.lucide.icons[nombre.replace(/^Lucide|Icon$/g, '')] ?? window.lucide.icons.Square ?? []).map(([tag, attrs], key) => h(tag, { ...attrs, key })),
  );
  const cache = {};
  const modulo = (objeto, crear) => new Proxy(objeto, { get: (o, k) => (k === '__esModule' ? true : k in o ? o[k] : typeof k === 'string' ? (o[k] = crear(k)) : undefined) });
  const ETIQUETAS = { Button: 'button', Input: 'input', Textarea: 'textarea', Label: 'label', Table: 'table', TableHeader: 'thead', TableBody: 'tbody', TableRow: 'tr', TableHead: 'th', TableCell: 'td' };
  const pedir = (nombre) => {
    if (nombre === 'react') return React;
    if (nombre === 'react-dom' || nombre === 'react-dom/client') return ReactDOM;
    if (nombre === 'lucide-react') return (cache.iconos ??= modulo({}, icono));
    if (nombre.startsWith('@/components/ui/')) return (cache.ui ??= modulo({}, (k) => ({ variant, size, asChild, ...props }) => h(ETIQUETAS[k] ?? 'div', props)));
    const valor = window[globales[nombre]];
    if (!valor) throw new Error(`El artefacto usa una librería que no se admite: ${nombre}`);
    return valor.__esModule || valor.default ? valor : new Proxy(valor, { get: (o, k) => (k === 'default' ? o : k === '__esModule' ? true : o[k]) });
  };
  const { code } = Babel.transform(codigo, { filename: 'artefacto.tsx', presets: [['env', { modules: 'commonjs', targets: { chrome: '120' } }], 'react', 'typescript'] });
  const salida = { exports: {} };
  new Function('require', 'module', 'exports', 'React', code)(pedir, salida, salida.exports, React);
  const Componente = salida.exports.default ?? Object.values(salida.exports).find((valor) => typeof valor === 'function');
  if (!Componente) throw new Error('El componente no se exporta: falta «export default».');
  ReactDOM.createRoot(document.querySelector('#root')).render(h(Componente));
}

const cargar = (archivos) => archivos.map((src) => `<script crossorigin src="${src}"></script>`).join('');

function paginaReact(codigo, guardado) {
  const pedidos = [...codigo.matchAll(/(?:from|import|require\()\s*['"]([^'"]+)['"]/g)].map(([, nombre]) => nombre);
  const usados = Object.keys(MODULOS).filter((nombre) => pedidos.includes(nombre));
  const globales = Object.fromEntries(usados.map((nombre) => [nombre, MODULOS[nombre].global]));
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${etiquetaPuente(guardado)}<style>body{margin:0;font-family:system-ui,sans-serif}</style>` +
    `${cargar([...REACT, ...usados.flatMap((nombre) => MODULOS[nombre].archivos)])}</head><body><div id="root"></div><script>(${montarReact})(${enScript(codigo)},${enScript(globales)})</script></body></html>`;
}

const paginaMermaid = (codigo, guardado) =>
  `<!DOCTYPE html><html><head><meta charset="utf-8">${etiquetaPuente(guardado)}<style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;box-sizing:border-box}svg{max-width:100%;height:auto}</style>` +
  `${cargar([lib('mermaid/13.0.0/mermaid.min.js')])}</head><body><div id="d"></div><script>mermaid.initialize({startOnLoad:false,securityLevel:'strict'});` +
  `mermaid.render('g',${enScript(codigo)}).then(({svg})=>{document.querySelector('#d').innerHTML=svg})</script></body></html>`;

/* ---------- Vistas ---------- */

function armarPagina({ tipo, contenido, guardado }) {
  const texto = String(contenido ?? '');
  if (tipo === 'svg') return `<!DOCTYPE html><style>body{margin:0;display:grid;place-items:center;height:100vh}svg{max-width:100%;max-height:100vh}</style>${texto}`;
  if (tipo === 'react') return paginaReact(texto, guardado);
  if (tipo === 'mermaid') return paginaMermaid(texto, guardado);
  return conPuente(texto, guardado);
}

function crearVista(artefacto) {
  const id = randomUUID();
  vistas.set(id, armarPagina(artefacto));
  if (vistas.size > MAXIMO) vistas.delete(vistas.keys().next().value);
  return `${ESQUEMA}://${id}/`;
}

// PDF de lo que muestra un artefacto, en una ventana oculta y aislada como el panel.
async function crearPdf(artefacto) {
  const win = new BrowserWindow({ show: false, width: 1000, height: 1300, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    await win.loadURL(crearVista(artefacto));
    // Un momento para que se dibujen los gráficos y las animaciones de entrada.
    await new Promise((listo) => setTimeout(listo, 1200));
    return await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
  } finally {
    win.destroy();
  }
}

const esVista = (url) => url.startsWith(`${ESQUEMA}://`) || url === 'about:blank';

module.exports = { registrarEsquema, iniciar, crearVista, armarPagina, crearPdf, esVista };
