// Archivos que acompañan un mensaje de Code. A una sesión de Rusty viajan dentro del mensaje; a una
// terminal abierta solo se le puede teclear, así que se escribe una mención «@"ruta"» y Claude Code
// lee el archivo de esta computadora.
const fs = require('node:fs');
const path = require('node:path');
const { bloqueAdjunto } = require('./claude');
const datos = require('./datos');

const MAXIMO = 20;
const EXTENSIONES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const TIPOS = Object.fromEntries(Object.entries(EXTENSIONES).map(([tipo, extension]) => [extension, tipo]));
const MENCION = /^@"([^"\n]+[\\/]([0-9a-f-]{36})\.([a-z]{3,4}))"[ \t]*\n?/gm;

function validos(lista) {
  if (!Array.isArray(lista) || lista.length === 0) return [];
  if (lista.length > MAXIMO) throw new Error(`Se pueden mandar hasta ${MAXIMO} archivos por mensaje.`);
  return lista.map(({ id, nombre, clase, tipo, bytes }) => {
    if (!fs.existsSync(datos.rutaAdjunto({ id: String(id) }))) throw new Error(`El archivo «${nombre}» ya no está disponible. Volvé a agregarlo.`);
    return { id, nombre: String(nombre), clase, tipo, bytes };
  });
}

// Lo que recibe Claude Code: texto solo o, con archivos, bloques de contenido.
const contenido = (texto, adjuntos) => (adjuntos.length === 0 ? texto
  : [...adjuntos.map(bloqueAdjunto), ...(texto ? [{ type: 'text', text: texto }] : [])]);

// La mención necesita la extensión: se deja al lado una copia que se limpia junto con el original.
function paraTerminal(texto, adjuntos) {
  if (adjuntos.length === 0) return texto;
  const menciones = adjuntos.map((adjunto) => {
    const original = datos.rutaAdjunto(adjunto);
    const copia = `${original}.${EXTENSIONES[adjunto.tipo] ?? 'txt'}`;
    fs.copyFileSync(original, copia);
    return `@"${copia}"`;
  });
  // Siempre termina en texto: una mención al final dejaría abierta la lista de archivos.
  return `${menciones.join('\n')}\n${texto || (adjuntos.length === 1 ? 'Mirá el archivo adjunto.' : 'Mirá los archivos adjuntos.')}`;
}

// Al leer la transcripción, esas menciones vuelven a verse como los archivos que eran.
function deTerminal(texto) {
  if (!texto.startsWith('@"')) return { texto };
  const carpeta = path.resolve(datos.rutaDatos('adjuntos')).toLowerCase();
  const adjuntos = [];
  const resto = texto.replace(MENCION, (todo, ruta, id, extension) => {
    if (path.dirname(path.resolve(ruta)).toLowerCase() !== carpeta) return todo;
    const tipo = TIPOS[extension] ?? 'text/plain';
    const clase = tipo.startsWith('image/') ? 'imagen' : extension === 'pdf' ? 'pdf' : 'texto';
    adjuntos.push({ id, nombre: `${clase === 'imagen' ? 'imagen' : 'archivo'}.${extension}`, clase, tipo });
    return '';
  });
  return adjuntos.length ? { texto: resto.trim(), adjuntos } : { texto };
}

module.exports = { validos, contenido, paraTerminal, deTerminal };
