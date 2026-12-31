// Lo que la app guarda en el disco: chats, proyectos, artefactos, adjuntos y ajustes.
// Todo queda en la carpeta de datos del usuario (datos/), en archivos JSON.
const { app, nativeImage, safeStorage } = require('electron');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const AJUSTES = {
  modelo: 'claude-sonnet-5-6',
  esfuerzo: 'medium',
  herramientas: 'auto',
  plugins: { web: true, leer: true, codigo: true, artefactos: true },
  tema: 'dark',
  atajoRapido: 'Control+Alt+T',
  cerrarABandeja: true,
  aceleracionHardware: true,
  leerRespuestas: false,
  modoAcceso: 'auto',
  nombrePerfil: '',
  saludarPorNombre: true,
  anchoConversacion: 'estrecho',
  zoomInterfaz: 1,
  reducirMovimiento: false,
  instruccionesPersonales: '',
  descansoCadaMin: 0,
  avisosAuto: true,
  idInstalacion: null,
  mcpPermisos: {},
};

const MB = 1024 * 1024;
const IMAGENES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const LIMITES = { imagen: 20 * MB, pdf: 20 * MB, texto: 2 * MB };
// Lo máximo que se manda por imagen; las más grandes se achican.
const IMAGEN_MAXIMA = { bytes: 3.5 * MB, lado: 2000 };

let raiz;
let ajustes;
let alCambiarAjustesFn = null;
const chats = new Map();
const proyectos = new Map();
const artefactos = new Map();

const ruta = (...partes) => path.join(raiz, ...partes);
const rutaDatos = (...partes) => ruta(...partes);

function alCambiarAjustes(fn) {
  alCambiarAjustesFn = fn;
}

function leer(archivo, siFalta) {
  try {
    return JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } catch (error) {
    // Un archivo dañado se aparta en vez de pisarlo, por si se puede recuperar.
    if (error.code !== 'ENOENT') fs.renameSync(archivo, `${archivo}.danado`);
    return siFalta;
  }
}

// Escribe en un archivo aparte y lo renombra: un corte de luz no deja nada a medias.
function escribir(archivo, datos) {
  const temporal = `${archivo}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(datos));
  fs.renameSync(temporal, archivo);
}

function iniciar() {
  raiz = path.join(app.getPath('userData'), 'datos');
  for (const carpeta of ['chats', 'adjuntos']) fs.mkdirSync(ruta(carpeta), { recursive: true });

  const guardados = leer(ruta('ajustes.json'), {});
  ajustes = { ...AJUSTES, ...guardados, plugins: { ...AJUSTES.plugins, ...guardados.plugins } };
  ajustes.mcpPermisos = { ...(guardados.mcpPermisos ?? {}) };
  if (!ajustes.idInstalacion) ajustes.idInstalacion = randomUUID();
  guardarAjustes();
  asegurarConfigMcp();
  for (const proyecto of leer(ruta('proyectos.json'), [])) proyectos.set(proyecto.id, proyecto);
  for (const artefacto of leer(ruta('artefactos.json'), [])) artefactos.set(artefacto.id, artefacto);
  for (const nombre of fs.readdirSync(ruta('chats'))) {
    if (!nombre.endsWith('.json')) continue;
    const chat = leer(ruta('chats', nombre), null);
    if (chat) chats.set(chat.id, chat);
  }
  limpiarAdjuntos();
}

// Borra los adjuntos que ya no usa nadie: los de chats temporales y los que se
// agregaron a un mensaje que nunca se envió.
function limpiarAdjuntos() {
  // Si hay un archivo dañado, sus adjuntos podrían hacer falta para recuperarlo.
  if ([...fs.readdirSync(raiz), ...fs.readdirSync(ruta('chats'))].some((nombre) => nombre.endsWith('.danado'))) return;
  const enUso = new Set([
    ...[...proyectos.values()].flatMap(({ archivos }) => archivos),
    ...[...chats.values()].flatMap(({ mensajes }) => mensajes.flatMap(({ adjuntos = [] }) => adjuntos)),
  ].map(({ id }) => id));
  for (const nombre of fs.readdirSync(ruta('adjuntos'))) {
    if (!enUso.has(nombre)) fs.rmSync(ruta('adjuntos', nombre), { force: true });
  }
}

/* ---------- Ajustes ---------- */

const guardarAjustes = () => escribir(ruta('ajustes.json'), ajustes);

function cambiarAjustes(cambios) {
  const antes = { ...ajustes, plugins: { ...ajustes.plugins }, mcpPermisos: { ...ajustes.mcpPermisos } };
  for (const clave of ['modelo', 'esfuerzo', 'herramientas', 'tema', 'atajoRapido']) {
    if (typeof cambios[clave] === 'string') ajustes[clave] = cambios[clave];
  }
  if (typeof cambios.modoAcceso === 'string' && ['auto', 'suscripcion', 'api'].includes(cambios.modoAcceso)) {
    ajustes.modoAcceso = cambios.modoAcceso;
  }
  if (typeof cambios.nombrePerfil === 'string') ajustes.nombrePerfil = cambios.nombrePerfil.trim().slice(0, 60);
  if (typeof cambios.instruccionesPersonales === 'string') {
    ajustes.instruccionesPersonales = cambios.instruccionesPersonales.slice(0, 12_000);
  }
  if (typeof cambios.anchoConversacion === 'string' && ['estrecho', 'estandar', 'ancho'].includes(cambios.anchoConversacion)) {
    ajustes.anchoConversacion = cambios.anchoConversacion;
  }
  if (Number.isFinite(Number(cambios.descansoCadaMin))) {
    ajustes.descansoCadaMin = Math.max(0, Math.min(240, Math.round(Number(cambios.descansoCadaMin))));
  }
  if (Number.isFinite(Number(cambios.zoomInterfaz))) {
    const zoom = Math.round(Number(cambios.zoomInterfaz) * 100) / 100;
    if ([0.9, 1, 1.1, 1.25].includes(zoom)) ajustes.zoomInterfaz = zoom;
  }
  for (const clave of ['cerrarABandeja', 'aceleracionHardware', 'leerRespuestas', 'saludarPorNombre', 'reducirMovimiento', 'avisosAuto']) {
    if (typeof cambios[clave] === 'boolean') ajustes[clave] = cambios[clave];
  }
  for (const nombre of Object.keys(AJUSTES.plugins)) {
    if (typeof cambios.plugins?.[nombre] === 'boolean') ajustes.plugins[nombre] = cambios.plugins[nombre];
  }
  guardarAjustes();
  try {
    alCambiarAjustesFn?.(verAjustes(), cambios);
  } catch (error) {
    // Si algo nativo no se pudo aplicar (por ejemplo, el atajo está ocupado), se revierte.
    ajustes = antes;
    guardarAjustes();
    try {
      alCambiarAjustesFn?.(verAjustes(), cambios);
    } catch {
      // El estado anterior ya era el que estaba activo.
    }
    throw error;
  }
}

function permitirHerramienta(clave, permitir = true) {
  if (permitir) ajustes.mcpPermisos[clave] = true;
  else delete ajustes.mcpPermisos[clave];
  guardarAjustes();
}

function revocarPermisos(clave) {
  if (clave) delete ajustes.mcpPermisos[clave];
  else ajustes.mcpPermisos = {};
  guardarAjustes();
}

// La clave se cifra con la cuenta de Windows y nunca llega a la interfaz.
async function guardarClave(clave) {
  if (clave && !(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('Windows no permite cifrar la clave en este equipo, así que no la guardé.');
  }
  ajustes.clave = clave ? (await safeStorage.encryptStringAsync(clave)).toString('base64') : undefined;
  guardarAjustes();
}

async function leerClave() {
  if (!ajustes.clave) return null;
  try {
    return (await safeStorage.decryptStringAsync(Buffer.from(ajustes.clave, 'base64'))).result;
  } catch {
    // Se cifró con otra cuenta de Windows: hay que volver a ponerla.
    return null;
  }
}

const verAjustes = () => {
  const { clave, ...resto } = ajustes;
  return { ...resto, tieneClave: Boolean(clave) };
};

/* ---------- Conectores MCP ---------- */

// Mismo formato que claude_desktop_config.json: { "mcpServers": { "nombre": { "command": "...", "args": [], "env": {} } } }.
const rutaMcp = () => ruta('mcp.json');

function normalizarMcp(config) {
  const servidores = config && typeof config === 'object' && config.mcpServers && typeof config.mcpServers === 'object'
    ? config.mcpServers
    : {};
  const limpio = {};
  for (const [nombre, valor] of Object.entries(servidores)) {
    if (!valor || typeof valor !== 'object') continue;
    const servidor = {};
    if (typeof valor.command === 'string') servidor.command = valor.command;
    if (Array.isArray(valor.args)) servidor.args = valor.args.map(String);
    if (valor.env && typeof valor.env === 'object') servidor.env = Object.fromEntries(Object.entries(valor.env).map(([k, v]) => [k, String(v)]));
    if (typeof valor.disabled === 'boolean') servidor.disabled = valor.disabled;
    if (typeof valor.cwd === 'string') servidor.cwd = valor.cwd;
    if (typeof valor.url === 'string' && /^https?:\/\//i.test(valor.url)) {
      servidor.url = valor.url;
      servidor.type = valor.type === 'sse' ? 'sse' : 'http';
      if (valor.headers && typeof valor.headers === 'object') {
        servidor.headers = Object.fromEntries(Object.entries(valor.headers).map(([k, v]) => [k, String(v)]));
      }
    }
    if (!servidor.command && !servidor.url) continue;
    limpio[nombre] = servidor;
  }
  return { mcpServers: limpio };
}

function asegurarConfigMcp() {
  if (fs.existsSync(rutaMcp())) return;
  // Si existe la configuración de Claude Desktop, se importan sus servidores locales.
  let inicial = { mcpServers: {} };
  try {
    const oficial = path.join(app.getPath('appData'), 'Claude', 'claude_desktop_config.json');
    if (fs.existsSync(oficial)) inicial = normalizarMcp(JSON.parse(fs.readFileSync(oficial, 'utf8')));
  } catch {
    // Sin configuración oficial: se empieza vacío.
  }
  escribir(rutaMcp(), inicial);
}

function leerConfigMcp() {
  try {
    return normalizarMcp(JSON.parse(fs.readFileSync(rutaMcp(), 'utf8')));
  } catch {
    return { mcpServers: {} };
  }
}

function guardarConfigMcp(texto) {
  let objeto;
  try {
    objeto = typeof texto === 'string' ? JSON.parse(texto) : texto;
  } catch (error) {
    throw new Error(`La configuración de conectores no es JSON válido: ${error.message}`);
  }
  const limpio = normalizarMcp(objeto);
  escribir(rutaMcp(), limpio);
  return limpio;
}

/* ---------- Chats ---------- */

function crearChat({ titulo, proyecto = null, temporal = false }) {
  const ahora = Date.now();
  const chat = { id: randomUUID(), titulo, proyecto, temporal, fijado: false, creado: ahora, modificado: ahora, mensajes: [] };
  chats.set(chat.id, chat);
  return chat;
}

// Los chats temporales viven solo en la memoria. Uno ya eliminado no se vuelve a escribir.
function guardarChat(chat) {
  if (!chat.temporal && chats.has(chat.id)) escribir(ruta('chats', `${chat.id}.json`), chat);
}

function eliminarChat(id, { conservarAdjuntos = false } = {}) {
  const chat = chats.get(id);
  if (!chat) return;
  if (!conservarAdjuntos) for (const mensaje of chat.mensajes) (mensaje.adjuntos ?? []).forEach(eliminarAdjunto);
  chats.delete(id);
  fs.rmSync(ruta('chats', `${id}.json`), { force: true });
}

// Devuelve un chat eliminado (mientras la app siga abierta) a la lista y al disco.
function restaurarChat(chat) {
  chats.set(chat.id, chat);
  guardarChat(chat);
  return chat;
}

/* ---------- Proyectos y artefactos ---------- */

const guardarProyectos = () => escribir(ruta('proyectos.json'), [...proyectos.values()]);
const guardarArtefactos = () => escribir(ruta('artefactos.json'), [...artefactos.values()]);

function guardarProyecto({ id, ...cambios }) {
  const ahora = Date.now();
  const proyecto = proyectos.get(id) ?? {
    id: randomUUID(), nombre: 'Proyecto', descripcion: '', instrucciones: '', archivos: [], creado: ahora,
  };
  for (const campo of ['nombre', 'descripcion', 'instrucciones']) {
    if (typeof cambios[campo] === 'string') proyecto[campo] = cambios[campo].trim();
  }
  if (!proyecto.nombre) proyecto.nombre = 'Proyecto';
  if (cambios.archivos) proyecto.archivos = cambios.archivos;
  proyecto.modificado = ahora;
  proyectos.set(proyecto.id, proyecto);
  guardarProyectos();
  return proyecto;
}

// Proyecto y chat importados de Claude (export oficial). Mantienen su id determinista
// para que importar dos veces no los duplique.
function importarProyectoOficial(proyecto) {
  const ahora = Date.now();
  const guardado = {
    id: proyecto.id,
    nombre: String(proyecto.nombre || 'Proyecto de Claude').slice(0, 120),
    descripcion: String(proyecto.descripcion || ''),
    instrucciones: String(proyecto.instrucciones || ''),
    archivos: Array.isArray(proyecto.archivos) ? proyecto.archivos : [],
    creado: Number.isFinite(proyecto.creado) ? proyecto.creado : ahora,
    modificado: Number.isFinite(proyecto.modificado) ? proyecto.modificado : ahora,
    origen: 'claude-export',
  };
  proyectos.set(guardado.id, guardado);
  guardarProyectos();
  return guardado;
}

function importarChatOficial(chat) {
  const guardado = {
    id: chat.id,
    titulo: String(chat.titulo || 'Conversación de Claude').slice(0, 120),
    proyecto: chat.proyecto && proyectos.has(chat.proyecto) ? chat.proyecto : null,
    temporal: false,
    fijado: false,
    creado: Number.isFinite(chat.creado) ? chat.creado : Date.now(),
    modificado: Number.isFinite(chat.modificado) ? chat.modificado : Date.now(),
    mensajes: Array.isArray(chat.mensajes) ? chat.mensajes : [],
    origen: 'claude-export',
  };
  chats.set(guardado.id, guardado);
  escribir(ruta('chats', `${guardado.id}.json`), guardado);
  return guardado;
}

// Los chats del proyecto no se pierden: quedan sueltos.
function eliminarProyecto(id) {
  const proyecto = proyectos.get(id);
  if (!proyecto) return;
  proyecto.archivos.forEach(eliminarAdjunto);
  proyectos.delete(id);
  guardarProyectos();
  for (const chat of chats.values()) {
    if (chat.proyecto !== id) continue;
    chat.proyecto = null;
    guardarChat(chat);
  }
}

// En un mismo chat, repetir el identificador actualiza el artefacto en vez de duplicarlo.
function guardarArtefacto(chat, { identificador, titulo, tipo, lenguaje, contenido }) {
  if (chat.temporal) return;
  const id = `${chat.id}:${identificador}`;
  artefactos.set(id, { id, chat: chat.id, titulo, tipo, lenguaje, contenido, modificado: Date.now() });
  guardarArtefactos();
}

function eliminarArtefacto(id) {
  if (artefactos.delete(id)) guardarArtefactos();
}

/* ---------- Adjuntos ---------- */

const rutaAdjunto = ({ id }) => {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Adjunto no válido.');
  return ruta('adjuntos', id);
};

function clasificar(nombre, datos) {
  const extension = path.extname(nombre).slice(1).toLowerCase();
  if (IMAGENES[extension]) return { clase: 'imagen', tipo: IMAGENES[extension] };
  if (datos.subarray(0, 5).toString('latin1') === '%PDF-') return { clase: 'pdf', tipo: 'application/pdf' };
  try {
    if (!datos.includes(0)) {
      new TextDecoder('utf-8', { fatal: true }).decode(datos);
      return { clase: 'texto', tipo: 'text/plain' };
    }
  } catch {
    // No es texto UTF-8.
  }
  throw new Error(`No puedo leer «${nombre}». Sirven imágenes, PDF y archivos de texto o código.`);
}

function achicarImagen(datos, tipo) {
  const imagen = nativeImage.createFromBuffer(datos);
  const { width, height } = imagen.getSize();
  const lado = Math.max(width, height);
  if (datos.length <= IMAGEN_MAXIMA.bytes && lado <= IMAGEN_MAXIMA.lado) return { datos, tipo };
  if (imagen.isEmpty()) {
    if (datos.length <= IMAGEN_MAXIMA.bytes) return { datos, tipo };
    throw new Error('Esa imagen es demasiado grande y no la puedo achicar. Prueba con un PNG o un JPG.');
  }
  const escala = Math.min(1, IMAGEN_MAXIMA.lado / lado);
  const chica = imagen.resize({ width: Math.round(width * escala), quality: 'best' });
  return { datos: chica.toJPEG(88), tipo: 'image/jpeg' };
}

function guardarAdjunto(nombre, contenido) {
  let datos = Buffer.from(contenido);
  if (datos.length === 0) throw new Error(`«${nombre}» está vacío.`);
  let { clase, tipo } = clasificar(nombre, datos);
  if (datos.length > LIMITES[clase]) {
    throw new Error(`«${nombre}» es demasiado grande (máximo ${LIMITES[clase] / MB} MB).`);
  }
  if (clase === 'imagen') ({ datos, tipo } = achicarImagen(datos, tipo));
  const adjunto = { id: randomUUID(), nombre: path.basename(nombre), clase, tipo, bytes: datos.length };
  fs.writeFileSync(rutaAdjunto(adjunto), datos);
  return adjunto;
}

const leerAdjunto = (adjunto) => fs.readFileSync(rutaAdjunto(adjunto));
const eliminarAdjunto = (adjunto) => fs.rmSync(rutaAdjunto(adjunto), { force: true });

// Los archivos de texto de una carpeta, para armar un proyecto. Omite lo oculto
// (como .env), las dependencias y lo que no sea texto.
function leerCarpeta(carpeta) {
  const OMITIR = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor', '__pycache__', 'package-lock.json']);
  const TOPE = { archivos: 100, bytes: 1 * MB };
  const encontrados = [];
  let bytes = 0;
  let omitidos = 0;
  const recorrer = (actual) => {
    for (const entrada of fs.readdirSync(actual, { withFileTypes: true })) {
      if (entrada.name.startsWith('.') || OMITIR.has(entrada.name)) continue;
      const completa = path.join(actual, entrada.name);
      if (entrada.isDirectory()) recorrer(completa);
      if (!entrada.isFile()) continue;
      const { size } = fs.statSync(completa);
      if (size === 0) continue;
      if (encontrados.length >= TOPE.archivos || size > 200 * 1024 || bytes + size > TOPE.bytes) {
        omitidos += 1;
        continue;
      }
      const datos = fs.readFileSync(completa);
      try {
        if (clasificar(entrada.name, datos).clase !== 'texto') throw new Error('No es texto');
      } catch {
        omitidos += 1;
        continue;
      }
      bytes += size;
      encontrados.push({ nombre: path.relative(carpeta, completa).replaceAll('\\', '/'), datos });
    }
  };
  recorrer(carpeta);
  const archivos = encontrados.map(({ nombre, datos }) => ({ ...guardarAdjunto(nombre, datos), nombre }));
  return { archivos, omitidos };
}

module.exports = {
  iniciar, chats, proyectos, artefactos, rutaDatos,
  verAjustes, cambiarAjustes, guardarClave, leerClave, alCambiarAjustes, permitirHerramienta, revocarPermisos,
  leerConfigMcp, guardarConfigMcp, rutaMcp,
  crearChat, guardarChat, eliminarChat, restaurarChat,
  importarProyectoOficial, importarChatOficial,
  guardarProyecto, eliminarProyecto, guardarArtefacto, eliminarArtefacto,
  guardarAdjunto, leerAdjunto, eliminarAdjunto, leerCarpeta,
};
