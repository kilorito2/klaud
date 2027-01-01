'use strict';
// Sesiones de Code en otra máquina, por SSH. Usa el `ssh` de Windows con las claves de la persona (la
// carpeta .ssh, su agente o un archivo elegido): Clawst no pide ni guarda contraseñas. En la otra
// máquina (Linux o macOS) tiene que estar Claude Code con su propia sesión iniciada.
// Una carpeta de allá se nombra «ssh://<conexión>/ruta», y así la reconocen las demás partes.
const { app } = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PREFIJO = 'ssh://';
const DESTINO = /^(?:[A-Za-z0-9_][\w.+-]*@)?[A-Za-z0-9][\w.:-]*$/;
const MAX_SALIDA = 16 * 1024 * 1024;
const MAX_CONEXIONES = 50;
const IGNORAR = ['node_modules', '.git', 'dist', 'build', 'out', 'target', 'vendor', '__pycache__', '.next', '.cache', '.idea', '.vscode'];

let conexiones = [];
let guardar = () => {};
const iniciar = ({ guardadas, alGuardar }) => { conexiones = (Array.isArray(guardadas) ? guardadas : []).filter(({ id, destino } = {}) => id && DESTINO.test(destino)); guardar = alGuardar; };

const esRemota = (carpeta) => typeof carpeta === 'string' && carpeta.startsWith(PREFIJO);
const direccion = (id, ruta) => `${PREFIJO}${id}${ruta}`;
function partir(carpeta) {
  const resto = carpeta.slice(PREFIJO.length);
  const corte = resto.indexOf('/');
  const conexion = conexiones.find(({ id }) => id === resto.slice(0, corte));
  if (!conexion) throw new Error('Esa conexión SSH ya no está guardada. Agregala de nuevo desde «Local».');
  return { conexion, ruta: resto.slice(corte) };
}

// Entre comillas simples la otra máquina no interpreta nada.
const citar = (texto) => `'${String(texto).replaceAll("'", "'\\''")}'`;
const citarRuta = (ruta) => (ruta === '~' ? '"$HOME"' : ruta.startsWith('~/') ? `"$HOME"/${citar(ruta.slice(2))}` : citar(ruta));
const RUTAS = 'PATH="$HOME/.local/bin:$HOME/.claude/local:/opt/homebrew/bin:/usr/local/bin:$PATH"; export PATH';
// Cualquiera sea el intérprete de la cuenta, lo corre `sh`.
const conSh = (guion) => `sh -c ${citar(guion)}`;

function programa() {
  // Solo en desarrollo: un `ssh` falso para las pruebas, corrido con Node.
  if (!app?.isPackaged && process.env.RUSTY_SSH_SCRIPT && process.env.RUSTY_SSH_NODE) return { exe: process.env.RUSTY_SSH_NODE, prefijo: [process.env.RUSTY_SSH_SCRIPT] };
  const deWindows = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe');
  return { exe: process.platform === 'win32' && fs.existsSync(deWindows) ? deWindows : 'ssh', prefijo: [] };
}

// `interactiva`: en la terminal, donde la persona puede confirmar la identidad o escribir su contraseña.
function argumentos({ destino, puerto, clave }, comando, { interactiva = false } = {}) {
  return [
    ...(interactiva ? ['-t'] : ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12']),
    '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3',
    ...(puerto ? ['-p', String(puerto)] : []),
    ...(clave ? ['-i', clave, '-o', 'IdentitiesOnly=yes'] : []),
    '--', destino, comando,
  ];
}

function explicar(error, { nombre }) {
  const texto = String(error).trim();
  if (/host key verification failed|no .*host key is known/i.test(texto)) {
    return /REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(texto)
      ? `La identidad de «${nombre}» cambió desde la última vez. Puede ser una reinstalación o alguien haciéndose pasar por ella: confirmalo con quien la administra antes de seguir.`
      : `Todavía no confirmaste la identidad de «${nombre}». Conectate una vez desde la terminal para revisarla y aceptarla.`;
  }
  if (/permission denied|too many authentication failures/i.test(texto)) return `«${nombre}» no aceptó tu clave. Clawst entra con las claves de tu carpeta .ssh, tu agente SSH o el archivo que elijas: no usa contraseñas.`;
  if (/could not resolve/i.test(texto)) return `No se encontró la máquina «${nombre}». Revisá la dirección.`;
  if (/timed out|refused|unreachable|connection (reset|closed)/i.test(texto)) return `No se pudo conectar con «${nombre}». Revisá que esté encendida, el puerto y la red.`;
  return texto.slice(-600) || `Se cortó la conexión con «${nombre}».`;
}

const limpio = () => { const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; return env; };

// Corre un guion de `sh` y espera su resultado. 255 es el código con el que falla el propio ssh.
function correr(conexion, guion, { espera = 30_000 } = {}) {
  const { exe, prefijo } = programa();
  return new Promise((listo, fallo) => {
    const proceso = spawn(exe, [...prefijo, ...argumentos(conexion, conSh(guion))], { env: limpio(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const partes = [];
    let bytes = 0;
    let error = '';
    const reloj = setTimeout(() => { proceso.kill(); fallo(new Error(`«${conexion.nombre}» tardó demasiado en responder.`)); }, espera);
    proceso.stdout.on('data', (parte) => { bytes += parte.length; if (bytes <= MAX_SALIDA) partes.push(parte); });
    proceso.stderr.on('data', (parte) => { error = `${error}${parte}`.slice(-4000); });
    proceso.on('error', (falla) => { clearTimeout(reloj); fallo(new Error(falla.code === 'ENOENT' ? 'No encontré el programa ssh. Se agrega en Windows → Características opcionales → Cliente OpenSSH.' : falla.message)); });
    proceso.on('close', (codigo) => {
      clearTimeout(reloj);
      if (codigo === 255) fallo(new Error(explicar(error, conexion)));
      else listo({ ok: codigo === 0, codigo, salida: Buffer.concat(partes), error: error.trim() });
    });
  });
}

// Claude Code en la otra máquina, conectado como si corriera acá. De esta computadora viajan solo los
// argumentos y el nombre de la app: ni sus variables ni su clave.
function lanzar(conexion, ruta, { args, env, signal }) {
  const { exe, prefijo } = programa();
  const variables = Object.entries(env).filter(([clave, valor]) => valor !== undefined && /^CLAUDE_(CODE_ENTRYPOINT|AGENT_SDK_\w+)$/.test(clave)).map(([clave, valor]) => `${clave}=${citar(valor)}`);
  const claude = conexion.claude || 'claude';
  const guion = [
    RUTAS,
    ...(claude.includes('/') ? [`PATH=${citar(path.posix.dirname(claude))}:"$PATH"`] : []),
    `cd ${citarRuta(ruta)} || { echo ${citar(`La carpeta de trabajo ya no existe en «${conexion.nombre}»: ${ruta}`)} >&2; exit 66; }`,
    `exec env ${[...variables, citar(claude), ...args.map(citar)].join(' ')}`,
  ].join('\n');
  const comando = conSh(guion);
  if (comando.length > 30_000) throw new Error('Las instrucciones son demasiado largas para mandarlas por SSH. Acortá tus instrucciones personales de Code.');
  return spawn(exe, [...prefijo, ...argumentos(conexion, comando)], { env: limpio(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], signal });
}

const linea = (texto, clave) => texto.match(new RegExp(`^${clave}=(.*)$`, 'm'))?.[1].trim() ?? '';

// Comprueba que se pueda entrar, que esté Claude Code y que exista la carpeta.
async function probar(datos) {
  const conexion = validar(datos);
  const { salida, error } = await correr(conexion, [
    RUTAS,
    'c=$(command -v claude) || c=$("${SHELL:-sh}" -lic "command -v claude" 2>/dev/null </dev/null | tail -n 1)',
    'case "$c" in /*) printf "claude=%s\\nversion=%s\\n" "$c" "$(PATH="$(dirname "$c"):$PATH" "$c" --version 2>/dev/null </dev/null | head -n 1)";; esac',
    'printf "sistema=%s\\n" "$(uname -s)"',
    `cd ${citarRuta(conexion.carpeta || '~')} 2>/dev/null && printf "carpeta=%s\\n" "$PWD"`,
    'exit 0',
  ].join('\n'));
  const texto = salida.toString('utf8');
  if (!/^sistema=/m.test(texto)) throw new Error(`«${conexion.nombre}» respondió, pero no tiene un intérprete «sh». Por ahora funcionan las máquinas con Linux o macOS.${error ? ` ${error.slice(-200)}` : ''}`);
  const [claude, version, carpeta] = ['claude', 'version', 'carpeta'].map((clave) => linea(texto, clave));
  return { claude, version, carpeta, sistema: linea(texto, 'sistema') };
}

function validar({ id, nombre, destino, puerto, clave, carpeta }) {
  destino = String(destino ?? '').trim();
  if (!DESTINO.test(destino)) throw new Error('Escribí la dirección como usuario@servidor, o el nombre que tenga en tu archivo .ssh/config.');
  const numero = puerto === '' || puerto === null || puerto === undefined ? null : Number(puerto);
  if (numero !== null && !(Number.isInteger(numero) && numero > 0 && numero < 65536)) throw new Error('El puerto es un número entre 1 y 65535.');
  clave = String(clave ?? '').trim();
  if (clave && !(path.isAbsolute(clave) && fs.existsSync(clave))) throw new Error('No encontré ese archivo de clave.');
  carpeta = String(carpeta ?? '').trim();
  if (carpeta && !/^(\/|~$|~\/)/.test(carpeta)) throw new Error('La carpeta va con su ruta completa, por ejemplo /home/ana/proyecto o ~/proyecto.');
  if (/[\r\n\0]/.test(carpeta)) throw new Error('Esa carpeta no es válida.');
  return { id, nombre: String(nombre ?? '').trim().slice(0, 60) || destino, destino, puerto: numero, clave, carpeta };
}

const ver = () => conexiones.map((una) => ({ ...una }));

async function agregar(datos) {
  const previa = datos.id ? conexiones.find(({ id }) => id === datos.id) : null;
  if (!previa && conexiones.length >= MAX_CONEXIONES) throw new Error('Hay demasiadas conexiones guardadas.');
  const conexion = validar(datos);
  const { claude, version, carpeta, sistema } = await probar(datos);
  if (!claude) throw new Error(`Se pudo entrar a «${conexion.nombre}», pero no encontré Claude Code ahí. Instalalo en esa máquina, iniciá sesión con «claude» y volvé a probar.`);
  if (!carpeta) throw new Error(`Esa carpeta no existe en «${conexion.nombre}».`);
  const nueva = { ...conexion, id: previa?.id ?? randomUUID(), carpeta, claude, version, sistema };
  conexiones = previa ? conexiones.map((una) => (una === previa ? nueva : una)) : [...conexiones, nueva];
  guardar();
  return { ...nueva };
}

function quitar(id) {
  conexiones = conexiones.filter((una) => una.id !== id);
  guardar();
  return ver();
}

// Los nombres del archivo de configuración de SSH, para no volver a escribirlos.
function conocidas() {
  let texto = '';
  try { texto = fs.readFileSync(path.join(os.homedir(), '.ssh', 'config'), 'utf8'); } catch { return []; }
  return [...new Set([...texto.matchAll(/^\s*Host\s+(.+)$/gim)].flatMap(([, nombres]) => nombres.trim().split(/\s+/)).filter((nombre) => DESTINO.test(nombre)))].slice(0, 100);
}

/* ---------- Archivos y Git de la otra máquina ---------- */

async function carpetas({ id, ruta }) {
  const conexion = conexiones.find((una) => una.id === id);
  if (!conexion) throw new Error('Esa conexión SSH ya no está guardada.');
  const { ok, salida } = await correr(conexion, `cd ${citarRuta(String(ruta || '~'))} || exit 1\npwd\nls -1Ap | grep '/$' | grep -v '^\\.' | head -n 300\nexit 0`);
  if (!ok) throw new Error('No se pudo abrir esa carpeta.');
  const [donde, ...hijas] = salida.toString('utf8').split('\n').filter(Boolean);
  return { id, ruta: donde, carpetas: hijas.map((nombre) => nombre.slice(0, -1)) };
}

async function git(carpeta, args) {
  const { conexion, ruta } = partir(carpeta);
  const { ok, codigo, salida, error } = await correr(conexion, `git -C ${citarRuta(ruta)} -c core.quotepath=false -c core.fsmonitor=false ${args.map(citar).join(' ')}`);
  return { ok, codigo, salida: salida.toString('utf8'), error };
}

async function listar(carpeta, maximo) {
  const { conexion, ruta } = partir(carpeta);
  const podar = `\\( ${IGNORAR.map((nombre) => `-name ${citar(nombre)}`).join(' -o ')} \\) -prune`;
  const { ok, salida } = await correr(conexion, `cd ${citarRuta(ruta)} || exit 1\nfind . -maxdepth 5 ${podar} -o -type d -print 2>/dev/null | sed 's/^/d/' | head -n ${maximo}\nfind . -maxdepth 6 ${podar} -o -type f -print 2>/dev/null | sed 's/^/f/' | head -n ${maximo}\nexit 0`);
  if (!ok) throw new Error(`La carpeta de trabajo ya no existe en «${conexion.nombre}»: ${ruta}`);
  const raiz = [];
  const hijos = new Map([['', raiz]]);
  const lineas = salida.toString('utf8').split('\n').filter((una) => una.length > 3).map((una) => [una[0], una.slice(3)]);
  for (const [clase, relativa] of lineas.sort((a, b) => a[1].localeCompare(b[1]))) {
    const corte = relativa.lastIndexOf('/');
    const padre = hijos.get(corte < 0 ? '' : relativa.slice(0, corte));
    if (!padre) continue;
    const nodo = { nombre: relativa.slice(corte + 1), ruta: relativa, tipo: clase === 'd' ? 'carpeta' : 'archivo' };
    if (clase === 'd') { nodo.hijos = []; hijos.set(relativa, nodo.hijos); }
    padre.push(nodo);
  }
  for (const lista of hijos.values()) lista.sort((a, b) => (a.tipo === b.tipo ? a.nombre.localeCompare(b.nombre) : a.tipo === 'carpeta' ? -1 : 1));
  return { raiz: carpeta, arbol: raiz };
}

function dentro(relativa) {
  const limpia = path.posix.normalize(String(relativa ?? ''));
  if (!limpia || limpia.startsWith('/') || limpia === '..' || limpia.startsWith('../') || /[\0\r\n]/.test(limpia)) throw new Error('Esa ruta queda fuera de la carpeta de trabajo.');
  return limpia;
}

async function leer(carpeta, relativa, maximo) {
  const { conexion, ruta } = partir(carpeta);
  const { ok, salida } = await correr(conexion, `cd ${citarRuta(ruta)} && [ -f ${citar(`./${dentro(relativa)}`)} ] && head -c ${maximo + 1} ${citar(`./${dentro(relativa)}`)}`);
  if (!ok) throw new Error('No se pudo leer ese archivo.');
  return salida;
}

async function existe(carpeta) {
  const { conexion, ruta } = partir(carpeta);
  return (await correr(conexion, `[ -d ${citarRuta(ruta)} ]`)).ok;
}

// La terminal del panel: el mismo ssh, pero interactivo y en la carpeta de la sesión.
function terminal(carpeta) {
  const { conexion, ruta } = partir(carpeta);
  const { exe, prefijo } = programa();
  return [exe, [...prefijo, ...argumentos(conexion, conSh(`cd ${citarRuta(ruta)} 2>/dev/null; exec "\${SHELL:-sh}" -l`), { interactiva: true })]];
}
// Para la primera vez, cuando todavía no se guardó: confirmar la identidad de la máquina.
function terminalNueva(datos) {
  const { exe, prefijo } = programa();
  return [exe, [...prefijo, ...argumentos(validar(datos), conSh('exec "${SHELL:-sh}" -l'), { interactiva: true })]];
}

module.exports = { iniciar, ver, agregar, quitar, probar, conocidas, carpetas, esRemota, direccion, partir, lanzar, git, listar, leer, existe, dentro, terminal, terminalNueva, citar, argumentos, DESTINO };
