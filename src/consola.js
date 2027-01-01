'use strict';
// Terminal del panel de Code: un cmd que queda abierto por cada sesión, conectado por tuberías.
// Conserva la carpeta y las variables, muestra la salida a medida que llega y deja contestar a los
// programas que preguntan. No es una terminal completa: los que dibujan en pantalla (vim, top)
// necesitan una consola de verdad.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TOPE_TEXTO = 200_000; // caracteres que se recuerdan por terminal
const TOPE_BLOQUES = 200;
const MAX_ABIERTAS = 8;
// El indicador lleva la carpeta entre dos caracteres que ningún programa escribe.
const LISTO = /\x1e([^\x1f]*)\x1f/;
const CODIGOS = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)|[\x07\x1b]/g;

const abiertas = new Map(); // id → { proceso, carpeta, bloques, ocupada, crudo, espera }
let avisar = () => {};
const conectar = (fn) => { avisar = fn; };

const verUna = ({ carpeta, bloques, ocupada }) => ({ carpeta, bloques, ocupada });

function contar(id, una) {
  una.espera ??= setTimeout(() => {
    una.espera = null;
    if (abiertas.get(id) === una) avisar(id, verUna(una));
  }, 40);
}

// Un programa que reescribe su línea (una barra de avance) deja solo lo último.
const conRetornos = (texto) => texto.replace(/\r+\n/g, '\n').replace(/[^\n]*\r(?!\n)(?=[^\n])/g, '');

function escribirSalida(una, texto) {
  if (!texto) return;
  const limpio = texto.replace(CODIGOS, '');
  // cls
  if (limpio.includes('\f')) { una.bloques = []; return escribirSalida(una, limpio.slice(limpio.lastIndexOf('\f') + 1)); }
  let ultimo = una.bloques.at(-1);
  if (!ultimo) una.bloques.push(ultimo = { comando: null, carpeta: una.carpeta, texto: '' });
  ultimo.texto = conRetornos(ultimo.texto + limpio).slice(-TOPE_TEXTO);
}

function recibir(id, una, trozo) {
  una.crudo += trozo;
  // cmd repite lo que se le escribió: esa línea ya se muestra como comando.
  if (una.eco) {
    const fin = una.crudo.indexOf('\n');
    if (fin < 0) return;
    una.crudo = una.crudo.slice(fin + 1);
    una.eco = false;
  }
  const marca = LISTO.exec(una.crudo);
  if (marca) {
    escribirSalida(una, una.crudo.slice(0, marca.index));
    una.crudo = una.crudo.slice(marca.index + marca[0].length);
    una.carpeta = marca[1] || una.carpeta;
    una.ocupada = false;
    una.arrancando = false;
    const ultimo = una.bloques.at(-1);
    if (ultimo) ultimo.texto = ultimo.texto.replace(/\s+$/, '');
    if (una.cola.length) mandar(id, una, una.cola.shift());
  } else {
    // El comienzo de una marca puede llegar partido: se guarda hasta tener el resto.
    const corte = una.crudo.indexOf('\x1e');
    escribirSalida(una, corte < 0 ? una.crudo : una.crudo.slice(0, corte));
    una.crudo = corte < 0 ? '' : una.crudo.slice(corte);
  }
  contar(id, una);
}

function abrir(id, carpeta) {
  const previa = abiertas.get(id);
  if (previa?.proceso) return previa;
  if (!previa && abiertas.size >= MAX_ABIERTAS) {
    const libre = [...abiertas].find(([, otra]) => !otra.ocupada);
    if (!libre) throw new Error('Hay demasiadas terminales trabajando. Detené alguna.');
    cerrar(libre[0]);
  }
  const donde = [previa?.carpeta, carpeta].find((una) => una && fs.existsSync(una));
  if (!donde) throw new Error('Esa carpeta ya no existe.');
  const una = previa ?? { bloques: [] };
  Object.assign(una, { carpeta: path.resolve(donde), ocupada: true, arrancando: true, crudo: '', cola: [], eco: false });
  const windows = process.platform === 'win32';
  const env = { ...process.env, PROMPT: '\x1e$P\x1f', PS1: '\x1e$PWD\x1f' };
  delete env.ELECTRON_RUN_AS_NODE;
  const proceso = windows
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/D', '/K', 'chcp 65001>nul'], { cwd: una.carpeta, env, windowsHide: true, windowsVerbatimArguments: true })
    : spawn('/bin/sh', ['-i'], { cwd: una.carpeta, env, detached: true });
  una.proceso = proceso;
  for (const canal of [proceso.stdout, proceso.stderr]) {
    canal.setEncoding('utf8');
    canal.on('data', (trozo) => { if (una.proceso === proceso) recibir(id, una, trozo); });
  }
  proceso.stdin.on('error', () => {});
  const termino = (error) => {
    if (una.proceso !== proceso) return;
    Object.assign(una, { proceso: null, ocupada: false, crudo: '', cola: [] });
    if (error) escribirSalida(una, `${error.message}\n`);
    contar(id, una);
  };
  proceso.on('error', termino);
  proceso.on('exit', () => termino());
  abiertas.set(id, una);
  return una;
}

const temporal = path.join(os.tmpdir(), `rusty-terminal-${process.pid}.cmd`);

function mandar(id, una, comando) {
  una.bloques.push({ comando, carpeta: una.carpeta, texto: '' });
  una.bloques = una.bloques.slice(-TOPE_BLOQUES);
  Object.assign(una, { ocupada: true, eco: process.platform === 'win32' });
  let linea = comando;
  // cmd no lee bien los acentos por una tubería, pero sí desde un archivo.
  if (process.platform === 'win32' && /[^\x20-\x7e]/.test(comando)) {
    fs.writeFileSync(temporal, `@${comando}\r\n`);
    linea = `call "${temporal}"`;
  }
  una.proceso.stdin.write(`${linea}\n`);
  contar(id, una);
}

// Con un comando en marcha, lo que se escribe le llega a ese programa.
function escribir(id, carpeta, texto) {
  const linea = String(texto ?? '').replace(/[\r\n\x00-\x08\x1a-\x1f]+/g, ' ').slice(0, 8000);
  const una = abrir(id, carpeta);
  const enMarcha = una.ocupada && !una.arrancando;
  if (!una.ocupada) { if (linea.trim()) mandar(id, una, linea); }
  else if (enMarcha) { escribirSalida(una, `${linea}\n`); una.proceso.stdin.write(`${linea}\n`); contar(id, una); }
  else if (linea.trim()) una.cola.push(linea);
  return verUna(una);
}

function matar(proceso) {
  if (!proceso?.pid) return Promise.resolve();
  return new Promise((listo) => {
    if (process.platform === 'win32') execFile('taskkill', ['/PID', String(proceso.pid), '/T', '/F'], { windowsHide: true }, () => listo());
    else { try { process.kill(-proceso.pid, 'SIGKILL'); } catch { /* ya terminó */ } listo(); }
  });
}

// Corta lo que esté corriendo, con todo lo que haya abierto. La próxima línea arranca otra en la misma carpeta.
async function detener(id) {
  const una = abiertas.get(id);
  if (!una?.proceso) return una ? verUna(una) : null;
  const { proceso } = una;
  una.proceso = null;
  await matar(proceso);
  Object.assign(una, { ocupada: false, crudo: '', cola: [], eco: false });
  escribirSalida(una, '\n^C\n');
  contar(id, una);
  return verUna(una);
}

function cerrar(id) {
  const una = abiertas.get(id);
  if (!una) return Promise.resolve();
  abiertas.delete(id);
  clearTimeout(una.espera);
  const { proceso } = una;
  una.proceso = null;
  return matar(proceso);
}

async function cerrarTodo() {
  await Promise.all([...abiertas.keys()].map(cerrar));
  fs.rmSync(temporal, { force: true });
}

function atender({ id, carpeta, accion, texto } = {}) {
  if (typeof id !== 'string' || !id || id.length > 400) throw new Error('Falta la sesión de la terminal.');
  if (accion === 'escribir') return escribir(id, carpeta, texto);
  if (accion === 'detener') return detener(id);
  if (accion === 'limpiar') { const una = abiertas.get(id); if (una) una.bloques = una.ocupada ? una.bloques.slice(-1) : []; return una ? verUna(una) : null; }
  if (accion === 'ver') return verUna(abrir(id, carpeta));
  throw new Error('La terminal no conoce ese pedido.');
}

module.exports = { conectar, atender, cerrar, cerrarTodo };
