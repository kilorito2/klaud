// Logos de plugins y conectores: la imagen de su dueño en GitHub o el ícono de su sitio. Se bajan una
// vez, quedan en la carpeta de datos y se sirven con logo://dueno/<usuario> o logo://sitio/<dominio>.
// Solo sale ese nombre público: ni qué está instalado ni nada de la persona.
const { app, net, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const DUENO = /^[a-z\d](?:[a-z\d-]{0,38})$/;
const SITIO = /^(?=.{4,120}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,24}$/;
const MAXIMO = 1024 * 1024;
const VIGENCIA = 30 * 24 * 60 * 60_000;
const ESPERA = 10_000;
const PRUEBA = app.isPackaged ? null : process.env.RUSTY_LOGOS_URL;

const carpeta = () => path.join(app.getPath('userData'), 'logos');
const pedidos = new Map(); // archivo → promesa, para no bajar dos veces lo mismo
const sinLogo = new Map(); // archivo → cuándo falló

// Se mira el contenido y no lo que dice el servidor: muchos sitios contestan una página en vez del ícono.
function tipoDe(datos) {
  const empieza = (...bytes) => bytes.every((byte, i) => datos[i] === byte);
  if (empieza(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (empieza(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (empieza(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (empieza(0, 0, 1, 0)) return 'image/x-icon';
  if (datos.subarray(0, 4).toString('latin1') === 'RIFF' && datos.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]{0,500}?-->\s*)?<svg[\s>]/i.test(datos.subarray(0, 1000).toString('utf8'))) return 'image/svg+xml';
  return null;
}

// mcp.linear.app → linear.app. Con terminaciones de dos partes (com.ar, co.uk) se conservan tres.
function dominio(host) {
  const partes = host.split('.');
  const largo = partes.length > 2 && partes.at(-1).length === 2 && /^(com?|org|net|gov|gob|edu|ac)$/.test(partes.at(-2)) ? 3 : 2;
  return partes.slice(-largo).join('.');
}

const direcciones = (clase, nombre) => {
  if (PRUEBA) return [`${PRUEBA}/${clase}/${nombre}`];
  if (clase === 'dueno') return [`https://github.com/${nombre}.png?size=96`];
  return [...new Set([dominio(nombre), nombre])].flatMap((host) => [`https://${host}/apple-touch-icon.png`, `https://${host}/favicon.ico`]);
};

async function traer(url, maximo = MAXIMO) {
  const respuesta = await net.fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(ESPERA) }).catch(() => null);
  if (!respuesta?.ok || Number(respuesta.headers.get('content-length')) > maximo) return null;
  const datos = Buffer.from(await respuesta.arrayBuffer().catch(() => new ArrayBuffer(0)));
  return datos.length <= maximo ? { datos, url: respuesta.url || url } : null;
}

// Hay sitios que no tienen el ícono en el lugar de siempre y lo dicen en su portada.
function iconosDe(html, base) {
  return [...html.matchAll(/<link\b[^>]*>/gi)].flatMap(([etiqueta]) => {
    const atributo = (cual) => new RegExp(`\\s${cual}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(etiqueta)?.slice(1).find(Boolean);
    if (!/\bicon\b|apple-touch-icon/i.test(atributo('rel') ?? '')) return [];
    try {
      const url = new URL((atributo('href') ?? '').replaceAll('&amp;', '&'), base);
      return url.protocol === 'https:' && SITIO.test(url.hostname) ? [url.href] : [];
    } catch { return []; }
  }).slice(0, 4);
}

async function* candidatos(clase, nombre) {
  yield* direcciones(clase, nombre);
  if (clase !== 'sitio' || PRUEBA) return;
  const portada = await traer(`https://${dominio(nombre)}/`, 4 * MAXIMO);
  if (portada) yield* iconosDe(portada.datos.toString('utf8'), portada.url);
}

async function bajar(clase, nombre, archivo) {
  for await (const url of candidatos(clase, nombre)) {
    const datos = (await traer(url))?.datos;
    if (!datos || !tipoDe(datos)) continue;
    await fs.mkdir(carpeta(), { recursive: true });
    await fs.writeFile(archivo, datos);
    return datos;
  }
  return null;
}

async function buscar(clase, nombre) {
  const archivo = path.join(carpeta(), `${clase}-${nombre}`);
  const guardado = await fs.readFile(archivo).catch(() => null);
  if (guardado && Date.now() - (await fs.stat(archivo)).mtimeMs < VIGENCIA) return guardado;
  if (Date.now() - (sinLogo.get(archivo) ?? 0) < 10 * 60_000) return guardado;
  if (!pedidos.has(archivo)) pedidos.set(archivo, bajar(clase, nombre, archivo).finally(() => pedidos.delete(archivo)));
  const nuevo = await pedidos.get(archivo);
  if (!nuevo) sinLogo.set(archivo, Date.now());
  return nuevo ?? guardado; // Sin conexión sirve el de antes.
}

async function servir(pedido) {
  const { hostname, pathname } = new URL(pedido.url);
  const nombre = pathname.slice(1).toLowerCase();
  const vale = { dueno: DUENO, sitio: SITIO }[hostname]?.test(nombre);
  const datos = vale ? await buscar(hostname, nombre).catch(() => null) : null;
  if (!datos) return new Response(null, { status: 204 }); // Queda la inicial.
  return new Response(datos, { headers: { 'content-type': tipoDe(datos) ?? 'application/octet-stream', 'cache-control': 'max-age=86400', 'x-content-type-options': 'nosniff' } });
}

/* ---------- De quién es cada plugin ---------- */

// Los que Anthropic publica en su repositorio en nombre de otros.
const AJENOS = {
  asana: 'asana', context7: 'upstash', discord: 'discord', firebase: 'firebase', github: 'github', gitlab: 'gitlabhq', imessage: 'apple', 'laravel-boost': 'laravel',
  linear: 'linear', playwright: 'microsoft', serena: 'oraios', telegram: 'telegramdesktop', terraform: 'hashicorp',
};
const enGitHub = (url) => /^(?:https:\/\/github\.com\/|git@github\.com:)([\w-]+)\//i.exec(url ?? '')?.[1] ?? /^([\w-]+)\/[\w.-]+$/.exec(url ?? '')?.[1];
const host = (url) => { try { const { protocol: p, hostname } = new URL(url); return p === 'https:' && SITIO.test(hostname) ? hostname : null; } catch { return null; } };

// Marcas cuyo plugin no dice de qué repositorio sale, o cuyo sitio no entrega el ícono.
const MARCAS = { vercel: 'vercel', unity: 'unity-technologies' };

function logoDePlugin({ nombre, autor = '', fuente, sitio, delMarketplace }) {
  if (MARCAS[nombre] && autor.toLowerCase().startsWith(nombre)) return `logo://dueno/${MARCAS[nombre]}`;
  const camino = typeof fuente === 'string' ? fuente : fuente?.path;
  const dueno = (enGitHub(fuente?.url ?? fuente?.repo) ?? enGitHub(sitio) ?? '').toLowerCase();
  if ((!dueno || dueno === 'anthropics') && /external_plugins/.test(`${camino} ${sitio}`) && AJENOS[nombre]) return `logo://dueno/${AJENOS[nombre]}`;
  if (DUENO.test(dueno)) return `logo://dueno/${dueno}`;
  if (host(sitio)) return `logo://sitio/${host(sitio)}`;
  const marketplace = (enGitHub(delMarketplace) ?? '').toLowerCase();
  return DUENO.test(marketplace) ? `logo://dueno/${marketplace}` : null;
}

const iniciar = () => protocol.handle('logo', servir);

module.exports = { iniciar, logoDePlugin, dominio, tipoDe, iconosDe };
