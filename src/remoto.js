// Control remoto de Claude Code, para seguir sesiones locales desde claude.ai/code o la app
// móvil. Lee las sesiones que registra cada terminal (vivas.js las muestra y maneja) y puede
// levantar el servidor `claude remote-control`, que vive mientras Clawst esté abierto.
const { powerSaveBlocker } = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const codigo = require('./codigo');

const MODOS = new Set(['same-dir', 'worktree', 'session']);
const PERMISOS = new Set(['auto', 'acceptEdits', 'manual', 'dontAsk', 'plan', 'bypassPermissions']);
const PREFERENCIAS = { nombre: '', modo: 'same-dir', capacidad: 32, permiso: 'auto', despierta: false, abrirTerminales: true, carpetas: [] };
const MAX_CARPETAS = 30;
// Control remoto exige la suscripción: una clave de API o un token limitado en el entorno la
// taparían. Las demás hacen que la CLI se crea lanzada desde otra sesión de Claude Code.
const ENTORNO_LIMPIO = Object.fromEntries([
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_EFFORT', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_BRIDGE_SESSION_ID', 'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_CHILD_NOTES_DIR', 'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_PLUGIN_DIRS', 'CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS',
].map((clave) => [clave, undefined]));
const MAX_LOG = 200;
// Las sesiones abiertas desde una terminal aparecen y desaparecen sin avisar: se revisan solas.
const RITMO_SESIONES = 4000;

let raiz = null;
let avisar = null;
let avisarCambio = null;
let prefs = { ...PREFERENCIAS };
let temporizadorAviso = null;
let vigilancia = null;
let ultimasSesiones = '';
let bloqueoSuspension = null;
// pid del servidor → { pid, id, carpeta, nombre, modo, capacidad, permiso, … }
const servidores = new Map();
const confianzaCache = new Map(); // ruta normalizada → { confiada, revisado }

const normalizar = (ruta) => {
  let texto = path.resolve(String(ruta ?? ''));
  try { texto = fs.realpathSync.native(texto); } catch { /* puede no existir todavía */ }
  return texto.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
};
const base = (ruta) => String(ruta ?? '').split(/[\\/]/).filter(Boolean).at(-1) || ruta || '';
// Quita colores y códigos de control. Los enlaces OSC 8 (ESC ] 8 ; ; URL BEL texto BEL)
// se convierten en su URL visible, porque el CLI muestra ahí el enlace de la sesión.
const limpiarAnsi = (texto) => String(texto)
  .replace(/\u001b\]8;;([^\u0007\u001b]*)(?:\u0007|\u001b\\)/g, (_todo, url) => (url ? ` ${url} ` : ' '))
  .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
  .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
  .replace(/\r/g, ' ');
const vivo = (pid) => {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
};

/* ---------- Configuración y confianza del directorio ---------- */

function rutaArchivo() {
  return path.join(raiz, 'remoto.json');
}

function guardarPrefs() {
  if (!raiz) return;
  try { fs.writeFileSync(rutaArchivo(), JSON.stringify(prefs), 'utf8'); } catch { /* no crítico */ }
}

const limpiarCapacidad = (valor) => Math.max(1, Math.min(32, Math.round(Number(valor)) || 32));
// Las carpetas que la persona deja listas para Remote Control, cada una con sus opciones.
function limpiarCarpetas(lista) {
  const vistas = new Set();
  return lista.filter((una) => typeof una?.carpeta === 'string' && path.isAbsolute(una.carpeta) && !vistas.has(normalizar(una.carpeta)) && vistas.add(normalizar(una.carpeta)))
    .slice(0, MAX_CARPETAS).map(({ carpeta, arbol, capacidad }) => ({ carpeta: path.resolve(carpeta), arbol: arbol === true, capacidad: limpiarCapacidad(capacidad) }));
}

function limpiarPrefs(cambios = {}) {
  if (typeof cambios.nombre === 'string') prefs.nombre = cambios.nombre.trim().slice(0, 60);
  if (MODOS.has(cambios.modo)) prefs.modo = cambios.modo;
  if (Number.isFinite(Number(cambios.capacidad))) prefs.capacidad = Math.max(1, Math.min(32, Math.round(Number(cambios.capacidad))));
  if (PERMISOS.has(cambios.permiso)) prefs.permiso = cambios.permiso;
  if (Array.isArray(cambios.carpetas)) prefs.carpetas = limpiarCarpetas(cambios.carpetas);
  for (const clave of ['despierta', 'abrirTerminales']) if (typeof cambios[clave] === 'boolean') prefs[clave] = cambios[clave];
}

// Claude Code guarda en ~/.claude.json si el directorio ya fue confiado (diálogo del CLI).
function proyectosConfiados() {
  const confiados = new Set();
  try {
    const json = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'));
    for (const [carpeta, valor] of Object.entries(json.projects ?? {})) {
      if (valor?.hasTrustDialogAccepted === true) confiados.add(normalizar(carpeta));
    }
  } catch {
    // Sin archivo o con JSON dañado: se considera no confiado.
  }
  return confiados;
}

function confianza(carpeta) {
  const clave = normalizar(carpeta);
  const memorizada = confianzaCache.get(clave);
  // El archivo puede cambiar mientras el usuario acepta el diálogo en la terminal.
  if (memorizada && Date.now() - memorizada.revisado < 1500) return memorizada.confiada;
  // Igual que la CLI: confiar una carpeta alcanza a todo lo que tiene adentro.
  const confiados = proyectosConfiados();
  let actual = clave;
  while (!confiados.has(actual) && path.posix.dirname(actual) !== actual) actual = path.posix.dirname(actual);
  const confiada = confiados.has(actual);
  confianzaCache.set(clave, { confiada, revisado: Date.now() });
  return confiada;
}

/* ---------- Sesiones remotas activas ---------- */

// Todas las sesiones vivas que registra Claude Code, con control remoto (bridgeSessionId) o sin él.
function leerSesiones() {
  const dir = path.join(os.homedir(), '.claude', 'sessions');
  const salida = [];
  let nombres = [];
  try { nombres = fs.readdirSync(dir).filter((nombre) => nombre.endsWith('.json')); } catch { return salida; }
  // Un archivo anterior al último arranque quedó de un corte: su pid ya puede ser de otro programa.
  const arranque = Date.now() - os.uptime() * 1000;
  for (const nombre of nombres) {
    let info;
    try { info = JSON.parse(fs.readFileSync(path.join(dir, nombre), 'utf8')); } catch { continue; }
    if (!info || !Number.isFinite(info.pid) || !vivo(info.pid)) continue;
    const remota = typeof info.bridgeSessionId === 'string' && info.bridgeSessionId.startsWith('session_');
    if (Number.isFinite(info.startedAt) && info.startedAt < arranque - 60_000) continue;
    salida.push({
      pid: info.pid,
      sessionId: typeof info.sessionId === 'string' ? info.sessionId : null,
      bridgeSessionId: remota ? info.bridgeSessionId : null,
      lista: typeof info.status === 'string', // falta mientras pregunta si se confía en la carpeta
      esperando: typeof info.waitingFor === 'string' ? info.waitingFor : null,
      interactiva: info.kind === 'interactive',
      nombre: (typeof info.name === 'string' && info.name.trim() ? info.name.trim() : base(info.cwd) || 'Sesión de Claude Code'),
      carpeta: typeof info.cwd === 'string' ? info.cwd : '',
      estado: typeof info.status === 'string' ? info.status : 'connected',
      entrypoint: typeof info.entrypoint === 'string' ? info.entrypoint : null,
      iniciada: Number.isFinite(info.startedAt) ? info.startedAt : null,
      url: remota ? `https://claude.ai/code/${info.bridgeSessionId}` : null,
      deRusty: false,
    });
  }
  return salida;
}

function sesionesActivas(todas = leerSesiones()) {
  const sesiones = todas.filter((sesion) => sesion.bridgeSessionId);
  const conocidas = new Set(sesiones.map((sesion) => sesion.bridgeSessionId));
  for (const servidor of servidores.values()) {
    // Un servidor detenido o caído conserva su enlace, pero su sesión ya no está activa.
    if (!servidor.activo || !servidor.bridgeSessionId || conocidas.has(servidor.bridgeSessionId)) continue;
    sesiones.push({
      pid: servidor.pid,
      sessionId: null,
      bridgeSessionId: servidor.bridgeSessionId,
      nombre: servidor.nombre || 'Control remoto',
      carpeta: servidor.carpeta,
      estado: servidor.estado === 'conectado' ? 'connected' : servidor.estado,
      entrypoint: 'remote-control',
      iniciada: servidor.iniciado,
      url: servidor.enlaceSesion,
      deRusty: true,
    });
  }
  // Las sesiones lanzadas por Clawst se marcan también cuando el archivo de estado ya existía.
  for (const sesion of sesiones) {
    if (!sesion.deRusty && [...servidores.values()].some((servidor) => servidor.bridgeSessionId === sesion.bridgeSessionId)) {
      sesion.deRusty = true;
    }
  }
  return sesiones;
}

/* ---------- Estado que ve la interfaz ---------- */

function serializar(servidor) {
  return {
    pid: servidor.pid,
    carpeta: servidor.carpeta,
    nombre: servidor.nombre,
    modo: servidor.modo,
    capacidad: servidor.capacidad,
    permiso: servidor.permiso,
    estado: servidor.estado,
    activo: servidor.activo,
    error: servidor.error,
    enlaceAmbiente: servidor.enlaceAmbiente,
    enlaceSesion: servidor.enlaceSesion,
    environmentId: servidor.environmentId,
    bridgeSessionId: servidor.bridgeSessionId,
    iniciado: servidor.iniciado,
    log: servidor.log.slice(-80),
  };
}

function ver() {
  const todas = leerSesiones();
  return {
    disponible: !codigo.comandoCli().falta,
    prefs: { ...prefs, carpetas: prefs.carpetas.map((una) => ({ ...una, existe: fs.existsSync(una.carpeta), confiada: confianza(una.carpeta) })) },
    servidores: [...servidores.values()].map(serializar),
    sesiones: sesionesActivas(todas),
    // Terminales de Claude Code abiertas que todavía no se pueden seguir desde afuera.
    terminales: todas.filter((sesion) => !sesion.bridgeSessionId && sesion.interactiva),
  };
}

// Si la computadora se suspende, el control remoto se corta. Solo se evita cuando el usuario lo
// eligió y mientras haya una sesión remota viva; la pantalla se puede apagar igual.
function ajustarSuspension() {
  const evitar = prefs.despierta && sesionesActivas().length > 0;
  if (evitar && bloqueoSuspension === null) bloqueoSuspension = powerSaveBlocker?.start('prevent-app-suspension') ?? null;
  else if (!evitar && bloqueoSuspension !== null) {
    powerSaveBlocker.stop(bloqueoSuspension);
    bloqueoSuspension = null;
  }
}

function cambiarPreferencias(cambios) {
  limpiarPrefs(cambios);
  guardarPrefs();
  ajustarSuspension();
  notificarCambio();
  return ver();
}

function notificar() {
  if (temporizadorAviso) return;
  temporizadorAviso = setTimeout(() => {
    temporizadorAviso = null;
    try { avisar?.('remoto:avance', ver()); } catch { /* ventana cerrada */ }
  }, 80);
}

function notificarCambio() {
  ajustarSuspension();
  try { avisar?.('remoto:avance', ver()); } catch { /* ventana cerrada */ }
  try { avisarCambio?.(); } catch { /* ventana cerrada */ }
}

/* ---------- Servidor de Control remoto ---------- */

function argumentos(opciones) {
  const args = ['remote-control'];
  if (opciones.nombre) args.push('--name', opciones.nombre);
  if (opciones.permiso) args.push('--permission-mode', opciones.permiso);
  // La CLI rechaza --continue junto con --spawn o --capacity: reengancha la sesión tal como era.
  if (opciones.continuar) return [...args, '--continue'];
  args.push('--spawn', opciones.modo || 'same-dir');
  if ((opciones.modo || 'same-dir') !== 'session') args.push('--capacity', String(opciones.capacidad ?? 32));
  return args;
}

// Errores conocidos de la CLI, explicados con lo que se puede hacer. El texto original queda
// siempre en el registro del servidor.
function explicarFallo(texto) {
  if (/not trusted/i.test(texto)) return 'Claude Code todavía no confía en esa carpeta. Escribí `claude` en una terminal dentro de esa carpeta y aceptá el diálogo de confianza.';
  if (/full-scope login token|token_scope_limited/i.test(texto)) return 'Tu sesión de Claude Code es limitada y no alcanza para Control remoto. Iniciá sesión de nuevo en Configuración → Cuenta.';
  if (/must be logged in|not logged in|requires claude\.ai subscription|requires a claude\.ai/i.test(texto)) return 'Control remoto necesita tu suscripción de Claude. Iniciá sesión en Configuración → Cuenta.';
  if (/organization does not allow|disabled by your organization/i.test(texto)) return 'Tu organización no permite sesiones de Control remoto.';
  if (/worktree/i.test(texto) && /git/i.test(texto)) return 'El modo de worktrees necesita que la carpeta sea un repositorio de Git.';
  return texto.replace(/^Error:\s*/i, '');
}

function iniciarServidor(payload = {}) {
  const carpeta = path.resolve(String(payload.carpeta ?? ''));
  if (!payload.carpeta || !fs.existsSync(carpeta) || !fs.statSync(carpeta).isDirectory()) throw new Error('Elegí una carpeta de trabajo que exista.');
  const cli = codigo.comandoCli();
  if (cli.falta) throw new Error('No encontré Claude Code. Instalalo y volvé a intentar.');
  if (!confianza(carpeta)) {
    throw new Error('Claude Code todavía no confía en esa carpeta. Escribí `claude` en una terminal dentro de esa carpeta y aceptá el diálogo de confianza una vez.');
  }
  const activo = [...servidores.values()].find((servidor) => servidor.activo && normalizar(servidor.carpeta) === normalizar(carpeta));
  if (activo) throw new Error('Ya hay un servidor de Control remoto activo en esa carpeta.');

  const deLista = payload.deLista === true && prefs.carpetas.find((una) => normalizar(una.carpeta) === normalizar(carpeta));
  // Las opciones de una carpeta de la lista son solo suyas.
  if (!deLista) { limpiarPrefs({ ...payload, carpetas: undefined }); guardarPrefs(); }
  // Quedan solo los servidores activos o detenidos de otras carpetas.
  for (const [pid, servidor] of servidores) {
    if (!servidor.activo && normalizar(servidor.carpeta) === normalizar(carpeta)) servidores.delete(pid);
  }
  // Reconectar es una decisión de cada vez: no se recuerda entre arranques.
  const opciones = { ...prefs, ...(deLista && { nombre: '', modo: deLista.arbol ? 'worktree' : 'same-dir', capacidad: deLista.capacidad }), continuar: payload.continuar === true };
  return lanzar(carpeta, opciones, cli);
}

function lanzar(carpeta, opciones, cli) {
  const args = [...cli.prefijo, ...argumentos(opciones)];
  const servidor = {
    pid: null,
    id: randomUUID(),
    carpeta,
    nombre: opciones.nombre || base(carpeta),
    continuar: opciones.continuar,
    modo: opciones.modo,
    capacidad: opciones.capacidad,
    permiso: opciones.permiso,
    estado: 'iniciando',
    activo: true,
    detenidoPorUsuario: false,
    error: null,
    enlaceAmbiente: null,
    enlaceSesion: null,
    environmentId: null,
    bridgeSessionId: null,
    iniciado: Date.now(),
    log: [],
    proceso: null,
  };

  let proceso;
  try {
    proceso = spawn(cli.exe, args, {
      cwd: carpeta,
      env: { ...process.env, ...ENTORNO_LIMPIO, ...cli.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch (error) {
    servidor.estado = 'error';
    servidor.activo = false;
    servidor.error = `No se pudo iniciar Claude Code: ${error.message}`;
    servidores.set(servidor.id, servidor);
    throw new Error(servidor.error);
  }
  servidor.pid = proceso.pid ?? null;
  servidor.proceso = proceso;
  servidores.set(servidor.pid ?? servidor.id, servidor);

  const procesarLinea = (linea, esError) => {
    const limpia = limpiarAnsi(linea).trim();
    if (!limpia) return;
    servidor.log.push(limpia.length > 1200 ? `${limpia.slice(0, 1200)}…` : limpia);
    if (servidor.log.length > MAX_LOG) servidor.log.splice(0, servidor.log.length - MAX_LOG);
    let cambio = false;

    const serving = limpia.match(/Serving\s+(.+?)\s+·\s+Spawn mode:\s*(.+?)\s+·\s+Max concurrent sessions:\s*(\d+)\s+·\s+Environment ID:\s*(env_[A-Za-z0-9]+)/);
    if (serving) {
      servidor.environmentId = serving[4];
      servidor.modoEfectivo = serving[2];
      cambio = true;
    }
    const ambiente = limpia.match(/https:\/\/claude\.ai\/code\?environment=env_[A-Za-z0-9]+/);
    if (ambiente) {
      servidor.enlaceAmbiente = ambiente[0];
      servidor.environmentId = ambiente[0].split('=').pop();
      cambio = true;
    }
    // Dos formatos observados: "Connected · https://claude.ai/code/session_…" y el de la
    // interfaz de terminal: "·✔︎· Connected · <nombre>" con la URL OSC 8 en la línea siguiente.
    const enlace = limpia.match(/https:\/\/claude\.ai\/code\/(session_[A-Za-z0-9_]+)/);
    if (enlace && servidor.enlaceSesion !== enlace[0]) {
      servidor.enlaceSesion = enlace[0];
      servidor.bridgeSessionId = enlace[1];
      cambio = true;
    }
    if (/\bReconnecting\b/.test(limpia) && servidor.estado === 'conectado') {
      servidor.estado = 'reconectando';
      cambio = true;
    } else if (/\bConnected\s+·|\bReconnected after\b/.test(limpia) && ['iniciando', 'reconectando', 'error'].includes(servidor.estado)) {
      servidor.estado = 'conectado';
      servidor.error = null;
      cambio = true;
    }
    if (esError) {
      if (/^error\b/i.test(limpia) || /workspace not trusted|not logged in|failed|enoent|already served/i.test(limpia)) {
        if (servidor.estado === 'iniciando') {
          servidor.error = servidor.continuar && !/not trusted|logged in|token/i.test(limpia)
            ? `No se pudo reconectar: ${explicarFallo(limpia)} Claude Code solo recuerda la última sesión de cada carpeta durante unas 4 horas; destildá «Reconectar» para crear una nueva.`
            : explicarFallo(limpia);
          servidor.estado = 'error';
          cambio = true;
        }
      }
    }
    if (cambio) notificarCambio();
    else notificar();
  };

  let restos = '';
  let restosErr = '';
  const consumir = (trozo, esError) => {
    let buffer = esError ? restosErr + trozo.toString('utf8') : restos + trozo.toString('utf8');
    buffer = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (;;) {
      const corte = buffer.indexOf('\n');
      if (corte < 0) break;
      const linea = buffer.slice(0, corte);
      buffer = buffer.slice(corte + 1);
      procesarLinea(linea, esError);
    }
    if (esError) restosErr = buffer; else restos = buffer;
  };
  proceso.stdout.on('data', (trozo) => consumir(trozo, false));
  proceso.stderr.on('data', (trozo) => consumir(trozo, true));
  proceso.on('error', (error) => {
    servidor.error = error.code === 'ENOENT'
      ? 'No encontré Claude Code. Instalalo y comprobá que `claude` funcione en una terminal.'
      : `No se pudo iniciar el servidor: ${error.message}`;
    servidor.estado = 'error';
    servidor.activo = false;
    notificarCambio();
  });
  proceso.on('close', (codigoSalida) => {
    if (restos.trim()) procesarLinea(restos, false);
    if (restosErr.trim()) procesarLinea(restosErr, true);
    restos = '';
    restosErr = '';
    const pedido = servidor.detenidoPorUsuario;
    servidor.activo = false;
    if (!pedido && (codigoSalida !== 0 || !servidor.enlaceSesion)) {
      servidor.estado = 'error';
      if (!servidor.error) servidor.error = codigoSalida === 0 && !servidor.enlaceSesion
        ? 'El servidor se cerró sin conectarse. Revisá el registro.'
        : `El servidor se cerró (código ${codigoSalida}).`;
    } else {
      servidor.estado = 'detenido';
    }
    notificarCambio();
  });

  notificarCambio();
  return serializar(servidor);
}

function matar(servidor) {
  if (!servidor?.activo || !servidor.proceso) return;
  servidor.detenidoPorUsuario = true;
  servidor.estado = 'deteniendo';
  const proceso = servidor.proceso;
  servidor.cierre = new Promise((resolve) => { proceso.once('close', resolve); });
  if (process.platform === 'win32') {
    const matarArbol = spawn('taskkill', ['/pid', String(servidor.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    matarArbol.on('error', () => { try { proceso.kill(); } catch { /* ya cerró */ } });
  } else {
    try { proceso.kill('SIGTERM'); } catch { /* ya cerró */ }
    setTimeout(() => { try { proceso.kill('SIGKILL'); } catch { /* ya cerró */ } }, 2500).unref();
  }
  notificarCambio();
}

function detener(pid) {
  const servidor = servidores.get(Number(pid)) ?? servidores.get(pid);
  if (!servidor) throw new Error('Ese servidor ya no está en la lista.');
  matar(servidor);
  return serializar(servidor);
}

/* ---------- Arranque y cierre ---------- */

function iniciar({ rutaDatos, avisar: mostrar, avisarCambio: cambio }) {
  raiz = rutaDatos;
  avisar = mostrar;
  avisarCambio = cambio;
  try {
    const guardadas = JSON.parse(fs.readFileSync(rutaArchivo(), 'utf8'));
    limpiarPrefs(guardadas);
  } catch {
    // Primer uso.
  }
  ultimasSesiones = JSON.stringify(leerSesiones());
  vigilancia = setInterval(revisarSesiones, RITMO_SESIONES);
  vigilancia.unref();
}

function revisarSesiones() {
  const ahora = JSON.stringify(leerSesiones());
  if (ahora === ultimasSesiones) return;
  ultimasSesiones = ahora;
  ajustarSuspension();
  notificar();
}

// Al salir espera a que los servidores terminen: si quedaran vivos, la computadora seguiría
// controlable desde afuera con Clawst cerrado.
async function cerrar() {
  clearInterval(vigilancia);
  const activos = [...servidores.values()].filter((servidor) => servidor.activo);
  for (const servidor of activos) if (!servidor.detenidoPorUsuario) matar(servidor);
  let tope;
  await Promise.race([
    Promise.all(activos.map((servidor) => servidor.cierre)),
    new Promise((resolve) => { tope = setTimeout(resolve, 5000); }),
  ]);
  clearTimeout(tope);
}

module.exports = {
  iniciar, cerrar, ver, confianza, iniciarServidor, detener, cambiarPreferencias, leerSesiones, argumentos, explicarFallo,
};
