// Actualizaciones de la app instalada. Busca `actualizacion.json` en una carpeta o en una dirección
// https (la que quedó grabada al armar el instalador o la elegida en Configuración), baja el
// instalador, comprueba su huella SHA-512 y lo ejecuta al reiniciar.
const { app } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const datos = require('./datos');
const variante = require('./variante');

const MANIFIESTO = 'actualizacion.json';
const CADA = 6 * 60 * 60_000;
const DEMORA_MEDIDA = 12 * 60 * 60_000;

let estado = { fase: 'sin-revisar', version: null, novedades: '', error: null, revisado: null };
let avisarCambio = () => {};
let preparado = null; // Instalador ya comprobado, listo para ejecutar.
let enCurso = null;
let demoradoDesde = null;
let relojes = [];

// En desarrollo no hay nada que instalar; las pruebas lo habilitan con RUSTY_ACTUALIZAR.
const disponible = () => app.isPackaged || Boolean(process.env.RUSTY_ACTUALIZAR);
const origen = () => datos.verAjustes().origenActualizaciones || variante.origenActualizaciones;
const remoto = (lugar) => /^https?:/i.test(lugar);

function ver() {
  return { ...estado, disponible: disponible(), actual: app.getVersion(), origen: origen(), origenPropio: variante.origenActualizaciones };
}

function cambiar(nuevo) {
  estado = { ...estado, ...nuevo };
  avisarCambio();
}

// 1 si a > b, -1 si a < b, 0 si son iguales. Una versión previa (1.0.0-beta) es menor que la final.
function comparar(a, b) {
  const partir = (v) => /^v?(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(String(v).trim());
  const [x, y] = [partir(a), partir(b)];
  if (!x || !y) throw new Error('El número de versión no es válido.');
  for (let i = 1; i <= 3; i += 1) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) > Number(y[i]) ? 1 : -1;
  if (x[4] === y[4]) return 0;
  if (!x[4] || !y[4]) return x[4] ? -1 : 1;
  return x[4].localeCompare(y[4], 'en', { numeric: true }) > 0 ? 1 : -1;
}

function comprobarOrigen(lugar) {
  if (!lugar) throw new Error('Todavía no hay un lugar donde buscar versiones nuevas. Elegí una carpeta o una dirección https en Configuración → Aplicación de escritorio.');
  if (/^http:/i.test(lugar)) throw new Error('Por seguridad, las actualizaciones solo se bajan de una dirección https o de una carpeta.');
  if (!remoto(lugar) && !path.isAbsolute(lugar)) throw new Error('Escribí la ruta completa de la carpeta o una dirección https.');
}

async function pedir(url) {
  const respuesta = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10 * 60_000) });
  if (!respuesta.ok) throw new Error(`El servidor de actualizaciones respondió ${respuesta.status}.`);
  if (!/^https:/i.test(respuesta.url)) throw new Error('El servidor de actualizaciones redirigió a una dirección que no es segura.');
  return respuesta;
}

const dentro = (lugar, nombre) => (remoto(lugar) ? new URL(encodeURIComponent(nombre), lugar.endsWith('/') ? lugar : `${lugar}/`).href : path.join(lugar, nombre));

async function leerManifiesto(lugar) {
  let texto;
  try {
    texto = remoto(lugar) ? await (await pedir(dentro(lugar, MANIFIESTO))).text() : await fs.promises.readFile(dentro(lugar, MANIFIESTO), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`No encontré ninguna versión publicada en ${lugar}.`);
    throw error;
  }
  const m = JSON.parse(texto);
  // El nombre no puede salir de la carpeta: es un archivo suelto y siempre un .exe.
  if (typeof m.archivo !== 'string' || !/^[\w .()-]+\.exe$/i.test(m.archivo) || !/^[A-Za-z0-9+/]{86}==$/.test(m.sha512 ?? '')) {
    throw new Error('La información de la versión nueva está incompleta.');
  }
  if ((m.variante ?? 'personal') !== variante.nombre) throw new Error('La versión publicada ahí es de otra edición de Clawst.');
  comparar(m.version, '0.0.0');
  return m;
}

async function huella(archivo) {
  const suma = createHash('sha512');
  await pipeline(fs.createReadStream(archivo), suma);
  return suma.digest('base64');
}

// ¿La conexión se paga por uso? Solo se pregunta si hay que bajar algo de internet.
function conexionMedida() {
  if (process.platform !== 'win32') return Promise.resolve(false);
  const guion = '[void][Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime];'
    + '$c=[Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile().GetConnectionCost();'
    + "if($c.NetworkCostType -ne 'Unrestricted' -and $c.NetworkCostType -ne 'Unknown'){'medida'}else{'libre'}";
  return new Promise((resolve) => {
    // Windows PowerShell 5: la 7 ya no puede consultar estas funciones de Windows.
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', guion], { windowsHide: true, timeout: 15_000 },
      (_error, salida) => resolve(String(salida).trim() === 'medida'));
  });
}

async function buscar({ automatico = false } = {}) {
  if (!disponible()) return ver();
  enCurso ??= (async () => {
    const lugar = origen();
    try {
      comprobarOrigen(lugar);
      cambiar({ fase: 'buscando', error: null });
      const m = await leerManifiesto(lugar);
      const revisado = Date.now();
      if (comparar(m.version, app.getVersion()) <= 0) {
        cambiar({ fase: 'al-dia', version: null, revisado });
        return ver();
      }
      const novedades = String(m.novedades ?? '').slice(0, 2000);
      if (automatico && remoto(lugar) && datos.verAjustes().pausarMedida && await conexionMedida()) {
        demoradoDesde ??= Date.now();
        if (Date.now() - demoradoDesde < DEMORA_MEDIDA) {
          cambiar({ fase: 'demorada', version: m.version, novedades, revisado });
          return ver();
        }
      }
      demoradoDesde = null;
      await bajar(lugar, m);
      cambiar({ fase: 'lista', version: m.version, novedades, revisado });
    } catch (error) {
      console.error('[Actualizaciones]', error.message);
      const mensaje = error.name === 'TimeoutError' || error.cause?.code ? 'No se pudo conectar con el lugar de las actualizaciones.' : error.message;
      cambiar({ fase: 'error', error: mensaje, revisado: Date.now() });
    }
    return ver();
  })().finally(() => { enCurso = null; });
  return enCurso;
}

async function bajar(lugar, m) {
  const carpeta = path.join(app.getPath('userData'), 'actualizaciones');
  const destino = path.join(carpeta, m.archivo);
  await fs.promises.mkdir(carpeta, { recursive: true });
  if (!(fs.existsSync(destino) && await huella(destino) === m.sha512)) {
    cambiar({ fase: 'bajando', version: m.version });
    // Los instaladores viejos ya no sirven.
    for (const viejo of await fs.promises.readdir(carpeta)) if (/\.(exe|parte)$/i.test(viejo)) await fs.promises.rm(path.join(carpeta, viejo), { force: true });
    const parcial = `${destino}.parte`;
    const entrada = remoto(lugar) ? Readable.fromWeb((await pedir(dentro(lugar, m.archivo))).body) : fs.createReadStream(dentro(lugar, m.archivo));
    await pipeline(entrada, fs.createWriteStream(parcial));
    if (await huella(parcial) !== m.sha512) {
      await fs.promises.rm(parcial, { force: true });
      throw new Error('El instalador bajado no coincide con el publicado, así que lo descarté.');
    }
    await fs.promises.rename(parcial, destino);
  }
  preparado = { archivo: destino, sha512: m.sha512 };
}

// Ejecuta el instalador en silencio; al terminar, vuelve a abrir Clawst.
async function instalar(salir) {
  if (estado.fase !== 'lista' || !preparado) throw new Error('Todavía no hay una versión nueva lista para instalar.');
  if (await huella(preparado.archivo) !== preparado.sha512) throw new Error('El instalador cambió después de bajarlo, así que no lo ejecuté.');
  if (process.env.RUSTY_ACTUALIZAR === 'simular') return { simulado: preparado.archivo };
  await new Promise((resolve, reject) => {
    const hijo = spawn(preparado.archivo, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' });
    hijo.once('error', reject);
    hijo.once('spawn', () => { hijo.unref(); resolve(); });
  });
  salir();
  return {};
}

function iniciar(opciones) {
  avisarCambio = opciones.avisarCambio;
  if (!app.isPackaged) return;
  const revisar = () => { if (datos.verAjustes().actualizarSolo && origen() && estado.fase !== 'lista') buscar({ automatico: true }); };
  relojes = [setTimeout(revisar, 20_000), setInterval(revisar, CADA)];
}

const cerrar = () => relojes.forEach(clearTimeout);

module.exports = { iniciar, cerrar, ver, buscar, instalar, comparar, conexionMedida };
