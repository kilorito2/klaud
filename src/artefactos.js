// Vista previa de los artefactos: cada uno se sirve en su propio origen (artefacto://…),
// aislado de la app y sin acceso a internet.
const { protocol } = require('electron');
const { randomUUID } = require('node:crypto');

const ESQUEMA = 'artefacto';
const MAXIMO = 200;
const POLITICA = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'font-src data:',
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const vistas = new Map();

// Tiene que llamarse antes de que la app esté lista.
function registrarEsquema() {
  protocol.registerSchemesAsPrivileged([{ scheme: ESQUEMA, privileges: { standard: true, secure: true } }]);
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

function crearVista({ tipo, contenido }) {
  const id = randomUUID();
  const html =
    tipo === 'svg'
      ? `<!DOCTYPE html><style>body{margin:0;display:grid;place-items:center;height:100vh}svg{max-width:100%;max-height:100vh}</style>${contenido}`
      : contenido;
  vistas.set(id, String(html));
  if (vistas.size > MAXIMO) vistas.delete(vistas.keys().next().value);
  return `${ESQUEMA}://${id}/`;
}

const esVista = (url) => url.startsWith(`${ESQUEMA}://`) || url === 'about:blank';

module.exports = { registrarEsquema, iniciar, crearVista, esVista };
