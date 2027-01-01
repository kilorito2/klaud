// Fondo de pantalla propio: se copia a la carpeta de datos (así no se pierde si se borra el original)
// y se sirve con fondo://propio/<archivo>, sin darle a la ventana acceso al resto del disco.
const { app, dialog, protocol } = require('electron');
const { createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const datos = require('./datos');
const idioma = require('./idioma');

const TIPOS = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm' };
const MAXIMO = 300 * 1024 * 1024;
const NOMBRE = /^[a-z0-9-]{1,80}\.(png|jpe?g|webp|avif|gif|mp4|webm)$/;
const carpeta = () => path.join(app.getPath('userData'), 'fondos');

function rango(pedido, total) {
  const pide = /^bytes=(\d*)-(\d*)$/.exec(pedido ?? '');
  if (!pide || (!pide[1] && !pide[2])) return null;
  const desde = pide[1] ? Number(pide[1]) : Math.max(0, total - Number(pide[2]));
  const hasta = pide[1] && pide[2] ? Math.min(Number(pide[2]), total - 1) : total - 1;
  return desde <= hasta ? { desde, hasta } : { invalido: true };
}

// Un video en bucle vuelve a pedir el principio: hace falta responder por partes.
async function servir(pedido) {
  const { hostname, pathname } = new URL(pedido.url);
  const nombre = pathname.slice(1);
  if (hostname !== 'propio' || !NOMBRE.test(nombre)) return new Response(null, { status: 404 });
  const archivo = path.join(carpeta(), nombre);
  const total = (await fs.stat(archivo).catch(() => null))?.size;
  if (!total) return new Response(null, { status: 404 });
  const headers = { 'content-type': TIPOS[path.extname(nombre).slice(1)], 'accept-ranges': 'bytes', 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' };
  const parte = rango(pedido.headers.get('range'), total);
  if (parte?.invalido) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${total}` } });
  const { desde, hasta } = parte ?? { desde: 0, hasta: total - 1 };
  headers['content-length'] = String(hasta - desde + 1);
  if (parte) headers['content-range'] = `bytes ${desde}-${hasta}/${total}`;
  return new Response(Readable.toWeb(createReadStream(archivo, { start: desde, end: hasta, highWaterMark: 1024 * 1024 })), { status: parte ? 206 : 200, headers });
}

const iniciar = () => protocol.handle('fondo', servir);

async function ver() {
  const nombres = (await fs.readdir(carpeta()).catch(() => [])).filter((nombre) => NOMBRE.test(nombre));
  return nombres.sort().map((id) => ({ id, nombre: id.replace(/^[a-z0-9]+-/, '').replace(/\.\w+$/, '').replaceAll('-', ' '), video: /\.(mp4|webm)$/.test(id) }));
}

async function agregar(win) {
  let archivo = app.isPackaged ? null : process.env.RUSTY_FONDO_ARCHIVO;
  if (!archivo) {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: idioma.t('Elegir un fondo'), properties: ['openFile'], filters: [{ name: idioma.t('Imágenes y videos'), extensions: Object.keys(TIPOS) }],
    });
    if (canceled) return { cancelado: true };
    [archivo] = filePaths;
  }
  const extension = path.extname(archivo).slice(1).toLowerCase();
  if (!TIPOS[extension]) throw new Error('Elegí una imagen (PNG, JPG, WebP, AVIF o GIF) o un video (MP4 o WebM).');
  if ((await fs.stat(archivo)).size > MAXIMO) throw new Error('Ese archivo pesa más de 300 MB.');
  const corto = path.basename(archivo, path.extname(archivo)).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'fondo';
  const id = `${Date.now().toString(36)}-${corto}.${extension}`;
  await fs.mkdir(carpeta(), { recursive: true });
  await fs.copyFile(archivo, path.join(carpeta(), id));
  datos.cambiarAjustes({ fondo: `propio:${id}` });
  return { id };
}

// Borra solo la copia de Clawst; el archivo original no se toca.
async function quitar(id) {
  if (!NOMBRE.test(String(id))) throw new Error('Ese fondo no existe.');
  if (datos.verAjustes().fondo === `propio:${id}`) datos.cambiarAjustes({ fondo: 'ninguno' });
  await fs.rm(path.join(carpeta(), id), { force: true });
}

module.exports = { iniciar, ver, agregar, quitar, rango };
