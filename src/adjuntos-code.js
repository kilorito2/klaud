// Archivos que acompañan un mensaje de Code. A una sesión de Clawst viajan dentro del mensaje; a una
// terminal abierta solo se le puede teclear, así que se escribe una mención «@"ruta"» y Claude Code
// lee el archivo de esta computadora.
const { createHash } = require('node:crypto');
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

// Imágenes y PDF pegados en la terminal: la transcripción los trae enteros. Se guardan una sola vez, con un
// nombre que sale de `origen` (el mensaje), porque la transcripción se vuelve a leer a cada rato.
function deBloques(bloques, origen) {
  const adjuntos = [];
  bloques.forEach((bloque, i) => {
    const { type, media_type: tipo, data } = bloque?.source ?? {};
    if (!['image', 'document'].includes(bloque?.type) || type !== 'base64' || !Object.hasOwn(EXTENSIONES, tipo) || typeof data !== 'string') return;
    const id = createHash('sha256').update(`${origen}:${i}`).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5');
    const archivo = datos.rutaAdjunto({ id });
    if (!fs.existsSync(archivo)) fs.writeFileSync(archivo, Buffer.from(data, 'base64'));
    const clase = tipo === 'application/pdf' ? 'pdf' : 'imagen';
    adjuntos.push({ id, nombre: `${clase === 'pdf' ? 'archivo' : 'imagen'}.${EXTENSIONES[tipo]}`, clase, tipo, bytes: fs.statSync(archivo).size });
  });
  return adjuntos;
}

// Un mensaje de la persona tal como está en la transcripción, o null si no trae nada para mostrar.
function mensajeDe(contenido, origen) {
  const bloques = typeof contenido === 'string' ? [{ type: 'text', text: contenido }] : Array.isArray(contenido) ? contenido : [];
  const texto = bloques.filter((bloque) => bloque?.type === 'text' && typeof bloque.text === 'string' && bloque.text.trim()).map((bloque) => bloque.text).join('\n').trim();
  const mensaje = deTerminal(texto);
  const adjuntos = [...deBloques(bloques, origen), ...(mensaje.adjuntos ?? [])];
  return mensaje.texto || adjuntos.length ? { texto: mensaje.texto, ...(adjuntos.length && { adjuntos }) } : null;
}

// Lo que devolvió una herramienta: el texto y, si leyó o sacó imágenes, las imágenes.
function deResultado(contenido, origen) {
  if (typeof contenido === 'string') return { salida: contenido.slice(0, 20_000) };
  const partes = Array.isArray(contenido) ? contenido : [];
  const imagenes = deBloques(partes, origen);
  const salida = partes.filter((parte) => !(imagenes.length && ['image', 'document'].includes(parte?.type))).map((parte) => (parte?.type === 'text' ? parte.text : `[${parte?.type ?? 'contenido'}]`)).join('\n');
  return { salida: salida.slice(0, 20_000), ...(imagenes.length && { imagenes }) };
}

// Todos los archivos guardados de un mensaje. `cambiar` reemplaza cada uno (al copiar la conversación).
const archivosDe = ({ adjuntos, bloques }) => [...(adjuntos ?? []), ...(bloques ?? []).flatMap((bloque) => bloque.resultado?.imagenes ?? [])];
function copiarArchivos(mensaje) {
  if (mensaje.adjuntos) mensaje.adjuntos = mensaje.adjuntos.map(datos.copiarAdjunto);
  for (const { resultado } of mensaje.bloques ?? []) if (resultado?.imagenes) resultado.imagenes = resultado.imagenes.map(datos.copiarAdjunto);
}

module.exports = { deResultado, archivosDe, copiarArchivos, validos, contenido, paraTerminal, deTerminal, mensajeDe };
