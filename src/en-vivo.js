// La respuesta de una terminal mientras se escribe. La transcripción recién la trae cuando está completa;
// el aviso MessageDisplay de Claude Code trae cada tanda de renglones. Ese aviso se agrega a la
// configuración de Claude Code solo si la persona lo activa, y le habla a este servidor, que escucha
// nada más que en esta computadora y pide una clave.
const { randomBytes, timingSafeEqual } = require('node:crypto');
const http = require('node:http');
const { estimar } = require('./velocidad');

const RUTA = '/rusty-en-vivo';
const MAXIMO = 1024 * 1024;

let servidor = null;
let clave = '';
let alLlegar = () => {};

// El aviso de Clawst dentro de settings.json, o null. Los de la persona no se tocan.
const esDeRusty = (gancho) => gancho?.type === 'http' && typeof gancho.url === 'string' && /^http:\/\/127\.0\.0\.1:\d+\/rusty-en-vivo$/.test(gancho.url);
const leer = (ajustes) => (Array.isArray(ajustes?.hooks?.MessageDisplay) ? ajustes.hooks.MessageDisplay : []).flatMap((grupo) => grupo?.hooks ?? []).find(esDeRusty) ?? null;

function quitar(ajustes) {
  const grupos = ajustes.hooks?.MessageDisplay;
  if (!Array.isArray(grupos)) return;
  const quedan = grupos.map((grupo) => (Array.isArray(grupo?.hooks) && grupo.hooks.some(esDeRusty) ? { ...grupo, hooks: grupo.hooks.filter((gancho) => !esDeRusty(gancho)) } : grupo))
    .filter((grupo) => !Array.isArray(grupo?.hooks) || grupo.hooks.length);
  if (quedan.length) ajustes.hooks.MessageDisplay = quedan; else delete ajustes.hooks.MessageDisplay;
  if (!Object.keys(ajustes.hooks).length) delete ajustes.hooks;
}

function poner(ajustes, { puerto, clave: valor }) {
  quitar(ajustes);
  ajustes.hooks ??= {};
  // Con Clawst cerrado la conexión se rechaza al instante y Claude Code sigue como siempre.
  (ajustes.hooks.MessageDisplay ??= []).push({ hooks: [{ type: 'http', url: `http://127.0.0.1:${puerto}${RUTA}`, headers: { 'X-Rusty': valor }, timeout: 2 }] });
}

const coincide = (recibida) => {
  const [a, b] = [Buffer.from(String(recibida ?? '')), Buffer.from(clave)];
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
};

function atender(pedido, respuesta) {
  const contestar = (codigo) => { respuesta.writeHead(codigo, { 'content-type': 'application/json' }); respuesta.end('{}'); };
  if (pedido.method !== 'POST' || pedido.url !== RUTA || !coincide(pedido.headers['x-rusty'])) { pedido.resume(); contestar(404); return; }
  const trozos = [];
  let largo = 0;
  pedido.on('data', (trozo) => { largo += trozo.length; if (largo <= MAXIMO) trozos.push(trozo); });
  pedido.on('end', () => {
    contestar(200); // Claude Code espera esta respuesta para mostrar el texto en la terminal.
    if (largo > MAXIMO) return;
    let aviso;
    try { aviso = JSON.parse(Buffer.concat(trozos).toString('utf8')); } catch { return; }
    // Lo que escribe un subagente no es la respuesta.
    if (aviso?.hook_event_name !== 'MessageDisplay' || aviso.agent_id || typeof aviso.session_id !== 'string' || typeof aviso.delta !== 'string') return;
    try { alLlegar({ sesion: aviso.session_id, mensaje: String(aviso.message_id), indice: Number(aviso.index) || 0, texto: aviso.delta }); } catch (error) { console.error('[En vivo]', error); }
  });
}

const escuchar = (puerto) => new Promise((resolve, reject) => {
  const nuevo = http.createServer(atender);
  nuevo.once('error', reject);
  nuevo.listen(puerto, '127.0.0.1', () => { nuevo.on('error', (error) => console.error('[En vivo]', error.message)); nuevo.unref(); resolve(nuevo); });
});

function cerrar() {
  servidor?.close();
  servidor?.closeAllConnections();
  servidor = null;
}

// Abre el servidor y devuelve cómo llegar a él. Conserva el puerto anterior si sigue libre.
async function abrir(anterior, recibir) {
  cerrar();
  alLlegar = recibir;
  clave = anterior?.headers?.['X-Rusty'] || randomBytes(24).toString('hex');
  const puerto = anterior ? Number(new URL(anterior.url).port) : 0;
  servidor = await escuchar(puerto).catch((error) => { if (puerto) return escuchar(0); throw error; });
  return { puerto: servidor.address().port, clave, mismo: servidor.address().port === puerto };
}

/* ---------- Lo que va llegando ---------- */

const parciales = new Map(); // id de la sesión de Clawst → { mensaje, partes, previos }
const textosDe = (mensajes) => mensajes.flatMap((mensaje) => (mensaje.rol === 'assistant' ? mensaje.bloques.filter((bloque) => bloque.t === 'texto') : []));

function sumar(id, { mensaje, indice, texto }, mensajes) {
  let parcial = parciales.get(id);
  if (parcial?.mensaje !== mensaje) { parcial = { mensaje, partes: [], previos: textosDe(mensajes).length }; parciales.set(id, parcial); }
  parcial.partes[indice] = texto;
  parcial.llegadas = [...(parcial.llegadas ?? []), { t: Date.now(), letras: texto.length }].slice(-40);
}

// El texto que todavía no está en la transcripción; cuando aparece ahí, deja de hacer falta.
function pendiente(id, mensajes) {
  const parcial = parciales.get(id);
  if (!parcial) return null;
  const texto = parcial.partes.join('').trim();
  if (!texto) return null;
  const textos = textosDe(mensajes);
  return textos.length > parcial.previos || textos.at(-1)?.texto.includes(texto) ? null : texto;
}

// Los mensajes con lo que se está escribiendo al final.
function conPendiente(id, mensajes) {
  const texto = pendiente(id, mensajes);
  if (!texto) return mensajes;
  const bloque = { t: 'texto', texto };
  const ultimo = mensajes.at(-1);
  const sigue = ultimo?.rol === 'assistant';
  const ahora = estimar(parciales.get(id).llegadas);
  const velocidad = ahora ? { ...(sigue && ultimo.velocidad), ahora } : sigue ? ultimo.velocidad : undefined;
  return sigue ? [...mensajes.slice(0, -1), { ...ultimo, bloques: [...ultimo.bloques, bloque], velocidad }] : [...mensajes, { rol: 'assistant', bloques: [bloque], fin: null, velocidad }];
}

const olvidar = (id) => parciales.delete(id);

module.exports = { leer, poner, quitar, abrir, cerrar, sumar, conPendiente, olvidar };
