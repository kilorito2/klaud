// Lo que la app guarda en el disco: chats, proyectos, artefactos, adjuntos y ajustes.
// Todo queda en la carpeta de datos del usuario (datos/), en archivos JSON.
const { app, nativeImage, safeStorage } = require('electron');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const atajos = require('./atajos');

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
  // Cuenta y apariencia
  apodo: '',
  trabajo: '',
  idioma: 'es',
  fuenteInterfaz: 'predeterminada',
  fuenteRespuestas: 'interfaz',
  contraste: 'sistema',
  conversacionesDinamicas: true,
  bajarAlEnviar: true,
  atajosTecla: true,
  atajos: {}, // Solo los que la persona cambió (atajos.js)
  enterNuevaLinea: false,
  fuenteCodigo: '',
  tamanoCodigo: 12,
  temaCodigoClaro: 'claude',
  temaCodigoOscuro: 'claude',
  tamanoLetra: 15, // de los mensajes, en px
  espaciadoLetra: 0, // en centésimas de eme
  interlineado: 1.6,
  sombraLetra: false,
  colorLetra: '', // vacío: el del tema
  fondo: 'ninguno', // uno de los de renderer/fondo.js o «propio:archivo»
  fondoMovimiento: true,
  fondoVelo: 60, // % que tapa el color del tema, para que se lea
  fondoDesenfoque: 0,
  fondoAjuste: 'cubrir',
  miniVisible: true, // el Claude chiquito del inicio de Code
  miniSolo: true, // hace cosas sin que lo toquen
  miniGorro: 'ninguno', // la ropa está en renderer/mini.js
  miniAnteojos: 'ninguno',
  miniCara: 'ninguno',
  miniBufanda: 'ninguno',
  miniTraje: 'ninguno',
  miniMano: 'ninguno',
  miniZapatos: 'ninguno',
  miniEspalda: 'ninguno',
  miniAmigo: 'ninguno',
  miniEfecto: 'ninguno',
  miniColor: '#d97757',
  miniColorGorro: '#c0353f',
  miniColorBufanda: '#3f7fd1',
  miniColorMano: '#e0434f',
  miniColorZapatos: '#3f7fd1',
  miniColorEspalda: '#2f9e6b',
  miniNombre: '',
  miniTamano: 'normal',
  miniLado: 'derecha',
  miniRitmo: 'normal',
  vozLectura: '', // nombre de una voz de Windows; vacío: la primera del idioma
  velocidadVoz: 1,
  aprobarPorVoz: false,
  memoriaSensible: false, // al generar recuerdos, incluir salud, creencias y temas parecidos
  modoTransmision: false,
  sistemasDiseno: [], // { id, nombre, texto }
  sistemaDiseno: '', // el que se usa al crear artefactos
  recuerdos: '', // lo que la persona agregó a mano para que Claude lo tenga en cuenta
  buscarChats: true,
  usarMemoria: true,
  chromeChat: false, // Claude en Chrome dentro de los chats (con la suscripción)
  chatConectores: [], // conectores de la cuenta que se usan en los chats, por nombre
  chatSkills: [], // Skills que se usan en los chats, por id
  permisoChat: 'manual', // 'auto': lo que solo lee se usa sin preguntar
  recientesOcultos: [], // artefactos quitados de la portada
  duetVista: 'cuenta', // 'cuenta': el de claude.ai; 'local': el de esta computadora
  // Notificaciones de Windows
  avisoPermiso: 'banner',
  avisoPregunta: 'banner',
  avisoCompletada: 'banner',
  avisoCode: 'banner',
  avisoProgramada: 'banner',
  sonidoAviso: 'sistema',
  llamarAtencion: false,
  silencioActivo: false,
  silencioDesde: '22:00',
  silencioHasta: '07:00',
  silencioDias: [0, 1, 2, 3, 4, 5, 6],
  // Aplicación. `null` = todavía no se eligió: lo decide main.js según cómo se instaló.
  ejecutarAlInicio: null,
  atajoDictado: '',
  mantenerActiva: false,
  activaTrabajando: true,
  activaConBateria: true,
  pausarMedida: true,
  preguntarDescarga: true,
  actualizarSolo: true,
  origenActualizaciones: '',
  plantillasFijas: [],
};

const AVISOS = ['banner', 'insignia', 'no'];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const FUENTES = ['predeterminada', 'sistema', 'atkinson', 'dislexia', 'bloques', 'consola', 'mano'];
// Qué valores acepta cada ajuste. Lo que no pasa la regla se ignora y queda como estaba.
const una = (opciones) => (valor) => (opciones.includes(valor) ? valor : undefined);
const color = (valor) => (/^#[0-9a-f]{6}$/i.test(valor) ? valor : undefined);
const entre = (desde, hasta) => (valor) => (Number.isInteger(valor) && valor >= desde && valor <= hasta ? valor : undefined);
const logico = (valor) => (typeof valor === 'boolean' ? valor : undefined);
const texto = (largo) => (valor) => (typeof valor === 'string' ? valor.trim().slice(0, largo) : undefined);
const hora = (valor) => (HORA.test(valor) ? valor : undefined);
const REGLAS = {
  apodo: texto(60),
  trabajo: texto(60),
  idioma: una(['es', 'en']),
  // Una de las de siempre, o «instalada:Nombre»: va dentro de una regla CSS, así que solo nombres comunes.
  fuenteInterfaz: (valor) => (FUENTES.includes(valor) || /^instalada:[\p{L}\p{N} ._-]{1,60}$/u.test(valor) ? valor : undefined),
  fuenteRespuestas: una(['interfaz', 'serif', ...FUENTES.slice(1)]),
  contraste: una(['sistema', 'aumentado']),
  // Va dentro de una regla CSS: solo nombres de fuente comunes.
  fuenteCodigo: (valor) => (typeof valor === 'string' && /^[\p{L}\p{N} ._-]{0,60}$/u.test(valor.trim()) ? valor.trim() : undefined),
  tamanoCodigo: (valor) => (Number.isInteger(Number(valor)) && valor >= 10 && valor <= 20 ? Number(valor) : undefined),
  avisoPermiso: una(AVISOS),
  avisoPregunta: una(AVISOS),
  avisoCompletada: una(AVISOS),
  avisoCode: una(AVISOS),
  temaCodigoClaro: una(['claude', 'github', 'solarized', 'ninguno']),
  temaCodigoOscuro: una(['claude', 'github', 'monokai', 'ninguno']),
  tamanoLetra: entre(12, 24),
  espaciadoLetra: una([-2, 0, 2, 5, 10]),
  interlineado: una([1.4, 1.6, 1.8, 2]),
  colorLetra: (valor) => (valor === '' || /^#[0-9a-f]{6}$/i.test(valor) ? valor : undefined),
  fondo: (valor) => (/^(ninguno|bloques|aurora|estrellas|lluvia|atardecer|oceano|bosque|noche|propio:[a-z0-9-]{1,80}\.(png|jpe?g|webp|avif|gif|mp4|webm))$/.test(valor) ? valor : undefined),
  fondoVelo: entre(0, 90),
  fondoDesenfoque: entre(0, 30),
  fondoAjuste: una(['cubrir', 'contener', 'mosaico']),
  miniGorro: una(['ninguno', 'lana', 'gorra', 'copa', 'vaquero', 'fiesta', 'corona', 'navidad', 'mago', 'chef', 'pirata', 'vikingo', 'boina', 'graduado', 'auriculares', 'gato', 'conejo', 'diablo', 'aureola', 'flor', 'cresta', 'planta']),
  miniAnteojos: una(['ninguno', 'sol', 'lectura', 'redondos', 'tresd', 'corazones', 'monoculo', 'ninja', 'parche']),
  miniCara: una(['ninguno', 'bigote', 'barba', 'cachetes', 'sonrisa', 'nariz', 'barbijo']),
  miniBufanda: una(['ninguno', 'lisa', 'rayada', 'corbata', 'cadena', 'panuelo', 'medalla', 'mono']),
  miniTraje: una(['ninguno', 'etiqueta', 'capa', 'rayas', 'overol', 'futbol', 'medico', 'astronauta', 'ninja', 'hawaiana', 'campera']),
  miniMano: una(['ninguno', 'cafe', 'globo', 'espada', 'varita', 'ramo', 'bandera', 'guitarra', 'pizza', 'mate']),
  miniZapatos: una(['ninguno', 'zapatillas', 'botas', 'medias', 'patines']),
  miniEspalda: una(['ninguno', 'alas', 'murcielago', 'mochila', 'cohete', 'caparazon']),
  miniAmigo: una(['ninguno', 'pollito', 'gatito', 'perrito', 'fantasma', 'limo', 'robot', 'cactus']),
  miniEfecto: una(['ninguno', 'brillos', 'corazones', 'notas', 'nieve', 'fuego']),
  miniColor: color,
  miniColorGorro: color,
  miniColorBufanda: color,
  miniColorMano: color,
  miniColorZapatos: color,
  miniColorEspalda: color,
  miniNombre: texto(24),
  miniTamano: una(['chico', 'normal', 'grande', 'enorme']),
  miniLado: una(['izquierda', 'centro', 'derecha']),
  miniRitmo: una(['tranquilo', 'normal', 'rapido']),
  vozLectura: texto(120),
  velocidadVoz: (valor) => ([0.75, 1, 1.25, 1.5, 2].includes(Number(valor)) ? Number(valor) : undefined),
  recuerdos: texto(20_000),
  sistemaDiseno: texto(60),
  sistemasDiseno: (valor) => (Array.isArray(valor)
    ? valor.filter((uno) => uno && typeof uno.id === 'string' && typeof uno.nombre === 'string' && typeof uno.texto === 'string' && uno.nombre.trim() && uno.texto.trim())
      .slice(0, 20).map(({ id, nombre, texto: detalle }) => ({ id: id.slice(0, 60), nombre: nombre.trim().slice(0, 60), texto: detalle.trim().slice(0, 12_000) }))
    : undefined),
  avisoProgramada: una(AVISOS),
  sonidoAviso: una(['sistema', 'ninguno']),
  silencioDesde: hora,
  silencioHasta: hora,
  silencioDias: (valor) => (Array.isArray(valor) ? [0, 1, 2, 3, 4, 5, 6].filter((dia) => valor.includes(dia)) : undefined),
  atajoDictado: texto(60),
  origenActualizaciones: texto(500),
  permisoChat: una(['manual', 'auto']),
  plantillasFijas: (valor) => (Array.isArray(valor) ? [...new Set(valor.filter((id) => typeof id === 'string'))].slice(0, 20) : undefined),
};
for (const clave of ['chatConectores', 'chatSkills', 'recientesOcultos']) {
  REGLAS[clave] = (valor) => (Array.isArray(valor) ? [...new Set(valor.filter((id) => typeof id === 'string' && id.length <= 200))].slice(0, 60) : undefined);
}
for (const clave of ['miniVisible', 'miniSolo', 'sombraLetra', 'fondoMovimiento', 'conversacionesDinamicas', 'bajarAlEnviar', 'atajosTecla', 'buscarChats', 'usarMemoria', 'memoriaSensible', 'modoTransmision', 'aprobarPorVoz', 'chromeChat', 'llamarAtencion', 'silencioActivo',
  'ejecutarAlInicio', 'mantenerActiva', 'enterNuevaLinea', 'activaTrabajando', 'activaConBateria', 'pausarMedida', 'preguntarDescarga', 'actualizarSolo']) REGLAS[clave] = logico;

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
  ajustes.atajos = atajos.limpiar(guardados.atajos);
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
  const guardados = fs.readdirSync(ruta('adjuntos'));
  if (guardados.length === 0) return;
  // Las sesiones de Code los nombran en sus archivos. Si alguna no se puede leer, no se borra nada.
  try {
    const sesiones = fs.existsSync(ruta('codigo')) ? fs.readdirSync(ruta('codigo')) : [];
    for (const nombre of sesiones) {
      const texto = fs.readFileSync(ruta('codigo', nombre), 'utf8');
      if (!/"(?:adjuntos|imagenes)"/.test(texto)) continue;
      for (const { adjuntos = [], bloques = [] } of JSON.parse(texto).mensajes ?? []) {
        for (const { id } of [...adjuntos, ...bloques.flatMap((bloque) => bloque.resultado?.imagenes ?? [])]) enUso.add(id);
      }
    }
  } catch { return; }
  for (const nombre of guardados) {
    // «id.png» es la copia con extensión que lee Claude Code en una terminal.
    if (!enUso.has(nombre.replace(/\.\w+$/, ''))) fs.rmSync(ruta('adjuntos', nombre), { force: true });
  }
}

/* ---------- Ajustes ---------- */

// Lo que se eligió en la ventana del instalador. Se usa una sola vez, y solo lo que esa ventana ofrece.
function tomarEleccion() {
  const archivo = path.join(app.getPath('userData'), 'eleccion-instalador.json');
  if (!fs.existsSync(archivo)) return null;
  const elegido = leer(archivo, {});
  fs.rmSync(archivo, { force: true });
  const valido = Object.entries(elegido ?? {}).filter(([clave]) => /^mini[A-Z]/.test(clave) || ['fondo', 'ejecutarAlInicio'].includes(clave));
  return valido.length ? Object.fromEntries(valido) : null;
}

const guardarAjustes = () => escribir(ruta('ajustes.json'), ajustes);

function cambiarAjustes(cambios) {
  // Primero lo que puede rechazarse: si un atajo choca con otro, no cambia nada.
  if (cambios.atajos !== undefined) {
    const nuevos = cambios.atajos === null ? {} : atajos.combinar(ajustes.atajos, cambios.atajos);
    const globales = [ajustes.atajoRapido, ajustes.atajoDictado].map(atajos.normalizar).filter(Boolean);
    const choca = Object.keys(cambios.atajos ?? {}).map((id) => nuevos[id]).find((tecla) => tecla && globales.includes(tecla));
    if (choca) throw new Error(`${choca} ya abre Klaud desde cualquier lugar. Elegí otro.`);
    cambios = { ...cambios, atajos: nuevos };
  }
  const antes = { ...ajustes, plugins: { ...ajustes.plugins }, mcpPermisos: { ...ajustes.mcpPermisos } };
  for (const clave of ['modelo', 'esfuerzo', 'herramientas', 'tema', 'atajoRapido']) {
    if (typeof cambios[clave] === 'string') ajustes[clave] = cambios[clave];
  }
  if (typeof cambios.modoAcceso === 'string' && ['auto', 'suscripcion', 'api'].includes(cambios.modoAcceso)) {
    ajustes.modoAcceso = cambios.modoAcceso;
  }
  if (['cuenta', 'local'].includes(cambios.duetVista)) ajustes.duetVista = cambios.duetVista;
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
  if (cambios.atajos) ajustes.atajos = cambios.atajos;
  for (const [clave, regla] of Object.entries(REGLAS)) {
    if (!Object.hasOwn(cambios, clave)) continue;
    const valor = regla(cambios[clave]);
    if (valor !== undefined) ajustes[clave] = valor;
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

// `permitir`: true, 'nunca' o false (vuelve a preguntar).
function permitirHerramienta(clave, permitir = true) {
  if (permitir) ajustes.mcpPermisos[clave] = permitir === 'nunca' ? 'nunca' : true;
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

// Otros secretos (sesiones de los conectores), con el mismo cifrado y en un archivo aparte.
async function guardarSecreto(nombre, valor) {
  const guardados = leer(ruta('secretos.json'), {});
  if (valor === null) delete guardados[nombre];
  else {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('Windows no permite cifrar la sesión en este equipo, así que no la guardé.');
    const cifrado = (await safeStorage.encryptStringAsync(JSON.stringify(valor))).toString('base64');
    // Se vuelve a leer: otro conector pudo guardar el suyo mientras se cifraba.
    Object.assign(guardados, leer(ruta('secretos.json'), {}));
    guardados[nombre] = cifrado;
  }
  escribir(ruta('secretos.json'), guardados);
}

async function leerSecreto(nombre) {
  const cifrado = leer(ruta('secretos.json'), {})[nombre];
  if (!cifrado) return null;
  try {
    return JSON.parse((await safeStorage.decryptStringAsync(Buffer.from(cifrado, 'base64'))).result);
  } catch {
    return null;
  }
}

// Perfil local: nombre de usuario, presentación, foto y artefactos elegidos.
const perfilVacio = { usuario: '', presentacion: '', foto: null, artefactos: [], creado: null };
const verPerfil = () => ({ ...perfilVacio, ...leer(ruta('perfil.json'), {}) });
function guardarPerfil(cambios) {
  const perfil = verPerfil();
  if (typeof cambios.usuario === 'string') {
    const usuario = cambios.usuario.trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{1,29}$/.test(usuario)) throw new Error('El usuario lleva entre 2 y 30 letras, números, puntos o guiones.');
    perfil.usuario = usuario;
  }
  if (cambios.deCuenta === true) perfil.deCuenta = true;
  if (typeof cambios.presentacion === 'string') perfil.presentacion = cambios.presentacion.trim().slice(0, 300);
  if (Array.isArray(cambios.artefactos)) perfil.artefactos = cambios.artefactos.filter((id) => artefactos.has(id));
  if (cambios.foto === null) perfil.foto = null;
  if (Buffer.isBuffer(cambios.foto)) {
    const imagen = nativeImage.createFromBuffer(cambios.foto);
    if (imagen.isEmpty()) throw new Error('No pude leer esa imagen. Probá con un PNG o JPG.');
    const { width, height } = imagen.getSize();
    const lado = Math.min(width, height);
    const recorte = imagen.crop({ x: Math.floor((width - lado) / 2), y: Math.floor((height - lado) / 2), width: lado, height: lado });
    perfil.foto = `data:image/png;base64,${recorte.resize({ width: 256, height: 256, quality: 'best' }).toPNG().toString('base64')}`;
  }
  if (perfil.usuario && !perfil.creado) perfil.creado = Date.now();
  escribir(ruta('perfil.json'), perfil);
  return perfil;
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

function crearChat({ titulo, proyecto = null, temporal = false, automatico = false }) {
  const ahora = Date.now();
  const chat = { id: randomUUID(), titulo, proyecto, temporal, fijado: false, ...(automatico && { automatico }), creado: ahora, modificado: ahora, mensajes: [] };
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
  if (typeof cambios.icono === 'string' && /^[a-z0-9-]{0,30}$/.test(cambios.icono)) proyecto.icono = cambios.icono;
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

const VERSIONES = 30;
const PESO_VERSIONES = 4_000_000;
const idArtefacto = (chat, identificador) => `${chat.id}:${identificador}`;

// Agrega una versión. Las más viejas se van cuando son muchas o pesan demasiado.
function anotarVersion(artefacto, version) {
  const versiones = [...(artefacto.versiones ?? [{ titulo: artefacto.titulo, contenido: artefacto.contenido, modificado: artefacto.modificado }]).filter(({ contenido }) => contenido !== undefined), version];
  let peso = 0;
  const desde = versiones.findLastIndex((v) => { peso += v.contenido.length; return peso > PESO_VERSIONES; });
  return versiones.slice(Math.max(versiones.length - VERSIONES, Math.min(desde + 1, versiones.length - 1)));
}

// En un mismo chat, repetir el identificador agrega una versión en vez de duplicar el artefacto.
function guardarArtefacto(chat, { identificador, titulo, tipo, lenguaje, contenido }) {
  if (chat.temporal) return null;
  const id = idArtefacto(chat, identificador);
  const previo = artefactos.get(id);
  const modificado = Date.now();
  const version = { titulo, contenido, modificado };
  const versiones = previo
    ? (previo.contenido === contenido ? anotarVersion({ ...previo, versiones: previo.versiones?.slice(0, -1) ?? [] }, version) : anotarVersion(previo, version))
    : [version];
  const artefacto = { id, chat: chat.id, titulo, tipo, lenguaje, contenido, modificado, versiones };
  artefactos.set(id, artefacto);
  guardarArtefactos();
  return artefacto;
}

// La persona corrigió el código a mano o volvió a una versión anterior.
function cambiarArtefacto(id, { titulo, contenido }) {
  const previo = artefactos.get(id);
  if (!previo) throw new Error('Ese artefacto ya no está en tu biblioteca.');
  const nuevo = { ...previo, titulo: typeof titulo === 'string' && titulo.trim() ? titulo.trim().slice(0, 200) : previo.titulo };
  if (typeof contenido === 'string' && contenido !== previo.contenido) {
    if (!contenido.trim()) throw new Error('El artefacto no puede quedar vacío.');
    nuevo.contenido = contenido;
    nuevo.modificado = Date.now();
    nuevo.versiones = anotarVersion(previo, { titulo: nuevo.titulo, contenido, modificado: nuevo.modificado, propia: true });
  }
  artefactos.set(id, nuevo);
  guardarArtefactos();
  return nuevo;
}

function eliminarArtefacto(id) {
  if (!artefactos.delete(id)) return;
  guardarArtefactos();
  fs.rmSync(rutaGuardado(id), { force: true });
}

// Lo que un artefacto guarda para sí mismo (localStorage y window.storage).
const PESO_GUARDADO = 5_000_000;
const rutaGuardado = (id) => ruta('artefactos-datos', `${createHash('sha1').update(String(id)).digest('hex')}.json`);
const leerGuardado = (id) => (artefactos.has(id) ? leer(rutaGuardado(id), null) : null);

function escribirGuardado(id, valor) {
  if (!artefactos.has(id)) return;
  const limpio = { local: { ...valor?.local }, datos: { ...valor?.datos } };
  if (JSON.stringify(limpio).length > PESO_GUARDADO) throw new Error('El artefacto quiere guardar más de 5 MB: no se guardó.');
  fs.mkdirSync(ruta('artefactos-datos'), { recursive: true });
  escribir(rutaGuardado(id), limpio);
}

// Artefactos de claude.ai que vinieron en el export. Cada uno se agrega una sola vez: si después se
// elimina de la biblioteca, no vuelve a aparecer.
function recuperarArtefactos(recorrer) {
  const archivo = ruta('artefactos-recuperados.json');
  const vistos = leer(archivo, {}); // id del artefacto → cuántas versiones tenía
  let agregados = 0;
  for (const chat of chats.values()) {
    if (chat.origen !== 'claude-export') continue;
    for (const [identificador, lista] of recorrer(chat.mensajes).versiones) {
      const id = idArtefacto(chat, identificador);
      const antes = vistos[id] ?? 0;
      const previo = artefactos.get(id);
      // Un export más nuevo puede traer más versiones. Lo que la persona cambió en Klaud no se pisa.
      const crecio = previo && lista.length > antes && previo.contenido === lista[antes - 1]?.contenido;
      if (antes > 0 ? !crecio : previo) continue;
      vistos[id] = lista.length;
      const { titulo, tipo, lenguaje, contenido } = lista.at(-1);
      artefactos.set(id, {
        id, chat: chat.id, titulo, tipo, lenguaje, contenido, modificado: chat.modificado,
        versiones: lista.slice(-VERSIONES).map((v) => ({ titulo: v.titulo, contenido: v.contenido, modificado: chat.modificado })),
      });
      agregados += 1;
    }
  }
  if (agregados > 0) guardarArtefactos();
  escribir(archivo, vistos);
  return agregados;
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

// Otra copia del mismo archivo, para que borrar un chat no deje sin adjuntos a su bifurcación.
function copiarAdjunto(adjunto) {
  const copia = { ...adjunto, id: randomUUID() };
  try { fs.copyFileSync(rutaAdjunto(adjunto), rutaAdjunto(copia)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return copia;
}

const leerAdjunto = (adjunto) => fs.readFileSync(rutaAdjunto(adjunto));
function eliminarAdjunto(adjunto) {
  const archivo = rutaAdjunto(adjunto);
  for (const extension of ['', '.png', '.jpg', '.gif', '.webp', '.pdf', '.txt']) fs.rmSync(`${archivo}${extension}`, { force: true });
}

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

// Un mcp.json con un error de formato se lee como vacío; escribir encima borraría los conectores.
function configMcpEditable() {
  try {
    if (fs.existsSync(rutaMcp())) JSON.parse(fs.readFileSync(rutaMcp(), 'utf8'));
  } catch {
    throw new Error('mcp.json tiene un error de formato. Corregilo antes de cambiar los conectores.');
  }
  return leerConfigMcp();
}

// Agrega un conector remoto a mcp.json sin tocar los demás.
function agregarConector({ nombre, url }) {
  nombre = String(nombre ?? '').trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,40}$/u.test(nombre)) throw new Error('Poné un nombre con letras, números, espacios, puntos o guiones.');
  let direccion;
  try { direccion = new URL(String(url ?? '').trim()); } catch { throw new Error('La dirección no es válida.'); }
  const local = ['localhost', '127.0.0.1'].includes(direccion.hostname);
  if (direccion.protocol !== 'https:' && !(local && direccion.protocol === 'http:')) throw new Error('La dirección tiene que empezar con https://.');
  const config = configMcpEditable();
  if (config.mcpServers[nombre]) throw new Error('Ya hay un conector con ese nombre.');
  config.mcpServers[nombre] = { type: 'http', url: direccion.href };
  guardarConfigMcp(JSON.stringify(config));
  return leerConfigMcp();
}

// Apagado, un conector no se usa en los chats ni en Code, pero conserva su configuración.
function alternarConector({ nombre, activo }) {
  const config = configMcpEditable();
  if (!Object.hasOwn(config.mcpServers, nombre)) throw new Error('Ese conector ya no existe.');
  if (activo) delete config.mcpServers[nombre].disabled;
  else config.mcpServers[nombre].disabled = true;
  guardarConfigMcp(JSON.stringify(config));
  return leerConfigMcp();
}

function quitarConector(nombre) {
  const config = configMcpEditable();
  if (!config.mcpServers[nombre]) throw new Error('Ese conector ya no existe.');
  delete config.mcpServers[nombre];
  guardarConfigMcp(JSON.stringify(config));
  return leerConfigMcp();
}

module.exports = {
  agregarConector, alternarConector, quitarConector,
  guardarSecreto, leerSecreto, verPerfil, guardarPerfil,
  iniciar, chats, proyectos, artefactos, rutaDatos,
  verAjustes, cambiarAjustes, tomarEleccion, guardarClave, leerClave, alCambiarAjustes, permitirHerramienta, revocarPermisos,
  leerConfigMcp, guardarConfigMcp, configMcpEditable, rutaMcp,
  crearChat, guardarChat, eliminarChat, restaurarChat,
  importarProyectoOficial, importarChatOficial,
  guardarProyecto, eliminarProyecto, guardarArtefacto, eliminarArtefacto,
  cambiarArtefacto, idArtefacto, leerGuardado, escribirGuardado, recuperarArtefactos,
  guardarAdjunto, copiarAdjunto, leerAdjunto, eliminarAdjunto, rutaAdjunto, leerCarpeta,
};
