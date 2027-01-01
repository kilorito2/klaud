'use strict';
// Terminal del panel de Code: una consola de verdad (ConPTY) por sesión. Corre también los programas
// que dibujan en toda la pantalla, como vim o el propio Claude Code. Sigue abierta aunque se cambie
// de vista; la interfaz la dibuja con xterm y acá se guarda lo último que mostró.
const { app } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TOPE = 400_000; // caracteres que se recuerdan por terminal
const MAX_ABIERTAS = 20;
const RITMO = 8;

const abiertas = new Map(); // id → { proceso, carpeta, historial, total, cola, espera, cols, filas }
let avisar = () => {};
const conectar = (fn) => { avisar = fn; };

// Instalada, sus programas quedan fuera del paquete: Windows no puede ejecutarlos adentro.
let pty = null;
const cargar = () => {
  pty ??= require(app?.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'node-pty') : 'node-pty');
  return pty;
};

const medida = (valor, siFalta, tope) => (Number.isInteger(valor) && valor > 1 ? Math.min(valor, tope) : siFalta);
const verUna = ({ proceso, carpeta, historial, total }) => ({ carpeta, historial, total, abierta: Boolean(proceso) });

function vaciar(id, una) {
  clearTimeout(una.espera);
  una.espera = null;
  if (!una.cola) return;
  const datos = una.cola;
  una.cola = '';
  una.total += datos.length;
  una.historial = (una.historial + datos).slice(-TOPE);
  avisar(id, { datos, total: una.total });
}

// `comando`: otro programa en lugar del intérprete de Windows (una conexión SSH).
function abrir(id, { carpeta, cols, filas, comando = null }) {
  const previa = abiertas.get(id);
  if (previa?.proceso) return previa;
  if (!previa && abiertas.size >= MAX_ABIERTAS) throw new Error('Hay demasiadas terminales abiertas. Cerrá alguna desde el menú «…» de su panel.');
  const donde = comando ? os.homedir() : carpeta && path.resolve(carpeta);
  if (!donde || !fs.existsSync(donde)) throw new Error('Esa carpeta ya no existe.');
  const env = { ...process.env, TERM_PROGRAM: 'Clawst', COLORTERM: 'truecolor' };
  // Son de Clawst: un programa hecho con Electron no abriría su ventana.
  for (const clave of Object.keys(env)) if (/^(ELECTRON_RUN_AS_NODE|RUSTY_.*)$/.test(clave)) delete env[clave];
  const una = {
    carpeta: donde, historial: previa?.historial ?? '', total: previa?.total ?? 0, cola: '', espera: null,
    cols: medida(cols, previa?.cols ?? 80, 1000), filas: medida(filas, previa?.filas ?? 24, 500),
  };
  const windows = process.platform === 'win32';
  const [exe, args] = comando ?? (windows ? [process.env.ComSpec || 'cmd.exe', []] : [process.env.SHELL || '/bin/sh', ['-l']]);
  const proceso = cargar().spawn(exe, args, { name: 'xterm-256color', cols: una.cols, rows: una.filas, cwd: donde, env });
  una.proceso = proceso;
  proceso.onData((datos) => {
    if (una.proceso !== proceso) return;
    una.cola += datos;
    una.espera ??= setTimeout(() => vaciar(id, una), RITMO);
  });
  una.fin = new Promise((listo) => {
    proceso.onExit(({ exitCode }) => {
      listo();
      soltar(proceso);
      if (una.proceso !== proceso) return;
      vaciar(id, una);
      una.proceso = null;
      if (abiertas.get(id) === una) avisar(id, { fin: true, codigo: exitCode });
    });
  });
  abiertas.set(id, una);
  return una;
}

// Al terminar el programa, node-pty deja abiertos la consola y el hilo que la leía. Su kill() los
// soltaría, pero además mata por número de proceso, que Windows ya pudo darle a otro programa.
function soltar({ _agent: agente } = {}) {
  if (process.platform !== 'win32') return;
  try {
    agente._ptyNative.kill(agente._pty, false);
    agente._conoutSocketWorker.dispose();
    agente._inSocket.destroy();
  } catch (error) { console.error('[Terminal]', error.message); }
}

// Cierra el intérprete con todo lo que haya abierto.
function matar(una) {
  const { proceso, fin } = una;
  if (!proceso) return Promise.resolve();
  una.proceso = null;
  clearTimeout(una.espera);
  if (process.platform === 'win32') execFile('taskkill', ['/PID', String(proceso.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else proceso.kill('SIGKILL');
  let tope;
  return Promise.race([fin, new Promise((listo) => { tope = setTimeout(listo, 3000); })]).finally(() => clearTimeout(tope));
}

function cerrar(id) {
  const una = abiertas.get(id);
  abiertas.delete(id);
  return una ? matar(una) : Promise.resolve();
}

const cerrarTodo = () => Promise.all([...abiertas.keys()].map(cerrar));

async function atender({ id, carpeta, accion, texto, cols, filas } = {}, { comando = null } = {}) {
  if (typeof id !== 'string' || !id || id.length > 400) throw new Error('Falta la sesión de la terminal.');
  const una = abiertas.get(id);
  if (accion === 'ver') {
    const abierta = abrir(id, { carpeta, cols, filas, comando });
    vaciar(id, abierta);
    return verUna(abierta);
  }
  if (accion === 'teclear') { if (typeof texto === 'string') una?.proceso?.write(texto); return null; }
  if (accion === 'medir') {
    if (!una?.proceso || !Number.isInteger(cols) || !Number.isInteger(filas) || (cols === una.cols && filas === una.filas)) return null;
    Object.assign(una, { cols: medida(cols, una.cols, 1000), filas: medida(filas, una.filas, 500) });
    una.proceso.resize(una.cols, una.filas);
    return null;
  }
  if (accion === 'limpiar') { if (una) una.historial = ''; return null; }
  if (accion === 'cerrar') { await cerrar(id); return null; }
  if (accion === 'reiniciar') {
    await cerrar(id);
    return verUna(abrir(id, { carpeta, cols, filas, comando }));
  }
  throw new Error('La terminal no conoce ese pedido.');
}

module.exports = { conectar, atender, cerrar, cerrarTodo };
