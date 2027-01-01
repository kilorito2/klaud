// Tareas programadas locales: mientras la app esté abierta, a la hora indicada
// crean un chat nuevo y envían el pedido como si lo hubieras escrito vos.
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const REPETICIONES = new Set(['no', 'diaria', 'semanal', 'mensual']);
const REVISION_MS = 15_000;
const REINTENTO_MS = 5 * 60_000;

let archivo = null;
let ejecutarPedido = null;
let avisarCambio = () => {};
let avisar = () => {};
let alFallar = () => {};
let reloj = null;
const tareas = new Map();

function leer() {
  try {
    return JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') fs.renameSync(archivo, `${archivo}.danado`);
    return [];
  }
}

function escribir() {
  const temporal = `${archivo}.tmp`;
  const limpias = [...tareas.values()].map(({ _ejecutando, ...resto }) => resto);
  fs.writeFileSync(temporal, JSON.stringify(limpias));
  fs.renameSync(temporal, archivo);
}

function siguiente(tarea, desde = Date.now()) {
  const fecha = new Date(desde);
  if (tarea.repetir === 'diaria') {
    let proxima = tarea.proxima + 24 * 60 * 60 * 1000;
    while (proxima <= desde) proxima += 24 * 60 * 60 * 1000;
    return proxima;
  }
  if (tarea.repetir === 'semanal') {
    let proxima = tarea.proxima + 7 * 24 * 60 * 60 * 1000;
    while (proxima <= desde) proxima += 7 * 24 * 60 * 60 * 1000;
    return proxima;
  }
  if (tarea.repetir === 'mensual') {
    let proxima = new Date(tarea.proxima);
    do {
      proxima = new Date(proxima);
      proxima.setMonth(proxima.getMonth() + 1);
    } while (proxima.getTime() <= desde);
    return proxima.getTime();
  }
  return null;
}

async function correr(tarea, { manual = false } = {}) {
  if (tarea._ejecutando) return;
  tarea._ejecutando = true;
  tarea.ultimoIntento = Date.now();
  try {
    const resultado = await ejecutarPedido({
      id: tarea.id,
      nombre: tarea.nombre,
      texto: tarea.texto,
      proyecto: tarea.proyecto,
      avisar: tarea.avisar,
      manual,
    });
    if (resultado?.faltaClave) throw new Error('No hay acceso a Claude: inicia sesión en Claude Code o guarda una clave de API.');
    tarea.ultimoError = null;
    tarea.ultima = Date.now();
    tarea.ultimoChat = resultado?.chatId ?? null;
    tarea.proxima = tarea.repetir === 'no' ? null : siguiente(tarea);
    if (tarea.repetir === 'no') tarea.activa = false;
  } catch (error) {
    // Se reintenta cada pocos minutos: solo se avisa la primera vez que aparece cada problema.
    if (tarea.ultimoError !== error.message) alFallar(tarea, error.message);
    tarea.ultimoError = error.message;
    // Si falló (sin clave, sin red…), se reintenta más tarde sin perder la tarea.
    tarea.proxima = Math.max(tarea.proxima ?? Date.now(), Date.now() + REINTENTO_MS);
  } finally {
    tarea._ejecutando = false;
    escribir();
    avisarCambio();
    if (manual) avisar('orden', 'avisar', tarea.ultimoError ? `La tarea «${tarea.nombre}» falló: ${tarea.ultimoError}` : `La tarea «${tarea.nombre}» se ejecutó.`);
  }
}

// La respuesta llega después de enviado el pedido: acá se anota si terminó mal.
function anotarResultado(id, error) {
  const tarea = tareas.get(id);
  if (!tarea) return;
  tarea.ultimoError = error ?? null;
  escribir();
}

function revisar() {
  const ahora = Date.now();
  for (const tarea of tareas.values()) {
    if (!tarea.activa || tarea._ejecutando) continue;
    if (typeof tarea.proxima === 'number' && tarea.proxima <= ahora) correr(tarea);
  }
}

function iniciar({ ruta, ejecutar, avisarCambio: cambio, avisar: mostrar, alFallar: fallo }) {
  archivo = path.join(ruta, 'programadas.json');
  ejecutarPedido = ejecutar;
  avisarCambio = cambio;
  avisar = mostrar;
  alFallar = fallo ?? alFallar;
  for (const tarea of leer()) {
    if (!tarea?.id) continue;
    tarea.repetir = REPETICIONES.has(tarea.repetir) ? tarea.repetir : 'no';
    tarea.activa = tarea.activa !== false;
    tareas.set(tarea.id, tarea);
  }
  clearInterval(reloj);
  reloj = setInterval(revisar, REVISION_MS);
  // Las tareas vencidas mientras la app estaba cerrada se ejecutan una vez al abrir.
  setTimeout(revisar, 2500);
}

function listar() {
  return [...tareas.values()]
    .map(({ _ejecutando, ...resto }) => ({ ...resto }))
    .sort((a, b) => Number(b.activa) - Number(a.activa) || (a.proxima ?? Infinity) - (b.proxima ?? Infinity));
}

function guardar({ id, nombre, texto, cuando, repetir = 'no', proyecto = null, activa = true, avisar = true }) {
  nombre = String(nombre ?? '').trim();
  texto = String(texto ?? '').trim();
  if (!nombre) throw new Error('Ponle un nombre a la tarea.');
  if (!texto) throw new Error('Escribe el pedido que se va a enviar.');
  const fecha = typeof cuando === 'number' ? cuando : Date.parse(cuando);
  if (!Number.isFinite(fecha)) throw new Error('La fecha y hora no son válidas.');
  if (!REPETICIONES.has(repetir)) throw new Error('La repetición no es válida.');
  let tarea = id ? tareas.get(id) : null;
  if (id && !tarea) throw new Error('Esa tarea ya no existe.');
  if (!tarea) {
    tarea = { id: randomUUID(), creado: Date.now(), ultima: null, ultimoChat: null, ultimoError: null, proxima: null };
    tareas.set(tarea.id, tarea);
  }
  tarea.nombre = nombre.slice(0, 120);
  tarea.texto = texto.slice(0, 20_000);
  tarea.cuando = fecha;
  tarea.proxima = fecha;
  tarea.repetir = repetir;
  tarea.proyecto = proyecto ?? null;
  tarea.activa = Boolean(activa);
  tarea.avisar = avisar !== false;
  tarea.modificado = Date.now();
  tarea.ultimoError = null;
  escribir();
  return { ...tarea };
}

function eliminar(id) {
  if (tareas.delete(id)) escribir();
}

function alternar(id, activa) {
  const tarea = tareas.get(id);
  if (!tarea) throw new Error('Esa tarea ya no existe.');
  tarea.activa = Boolean(activa);
  if (tarea.activa && !tarea.proxima) {
    tarea.proxima = tarea.repetir === 'no' ? Date.now() : siguiente(tarea);
  }
  escribir();
  return { ...tarea };
}

function ejecutarAhora(id) {
  const tarea = tareas.get(id);
  if (!tarea) throw new Error('Esa tarea ya no existe.');
  tarea.activa = true;
  escribir();
  correr(tarea, { manual: true });
}

function cerrar() {
  clearInterval(reloj);
}

module.exports = { iniciar, listar, guardar, eliminar, alternar, ejecutarAhora, anotarResultado, cerrar };
