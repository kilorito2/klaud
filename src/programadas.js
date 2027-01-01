// Tareas programadas locales: mientras la app esté abierta, a la hora indicada
// crean un chat nuevo y envían el pedido como si lo hubieras escrito vos.
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const REPETICIONES = new Set(['no', 'hora', 'diaria', 'habiles', 'semanal', 'mensual']);
const MAX_HORARIOS = 10;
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

// La próxima vez de un horario, sin contar las que ya pasaron. Se suma por calendario para que el
// cambio de hora no corra la tarea.
function siguienteDe({ cuando, repetir }, desde) {
  if (repetir === 'no') return cuando > desde ? cuando : null;
  const fecha = new Date(cuando);
  const dia = fecha.getDate();
  for (let paso = 0; fecha.getTime() <= desde || (repetir === 'habiles' && [0, 6].includes(fecha.getDay())); paso += 1) {
    if (repetir === 'hora') { fecha.setTime(fecha.getTime() + Math.max(1, Math.ceil((desde - fecha.getTime()) / 3_600_000)) * 3_600_000); continue; }
    if (repetir === 'mensual') {
      // El 31 pasa al último día de los meses más cortos.
      fecha.setDate(1);
      fecha.setMonth(fecha.getMonth() + 1);
      fecha.setDate(Math.min(dia, new Date(fecha.getFullYear(), fecha.getMonth() + 1, 0).getDate()));
    } else fecha.setDate(fecha.getDate() + (repetir === 'semanal' ? 7 : 1));
  }
  return fecha.getTime();
}

const horariosDe = (tarea) => (tarea.horarios?.length ? tarea.horarios : [{ cuando: tarea.cuando ?? tarea.proxima, repetir: tarea.repetir }]).filter(({ cuando }) => Number.isFinite(cuando));

function siguiente(tarea, desde = Date.now()) {
  const proximas = horariosDe(tarea).map((horario) => siguienteDe(horario, desde)).filter((una) => una !== null);
  return proximas.length ? Math.min(...proximas) : null;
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
      modo: tarea.modo,
      modelo: tarea.modelo,
      sinConectores: tarea.sinConectores,
      manual,
    });
    if (resultado?.faltaClave) throw new Error('No hay acceso a Claude: inicia sesión en Claude Code o guarda una clave de API.');
    tarea.ultimoError = null;
    tarea.ultima = Date.now();
    tarea.ultimoChat = resultado?.chatId ?? null;
    // Una tarea de una sola vez se cumple también si se la ejecuta a mano antes de hora.
    const unica = horariosDe(tarea).length === 1 && tarea.repetir === 'no';
    tarea.proxima = unica ? null : siguiente(tarea);
    if (!tarea.proxima) tarea.activa = false;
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

function guardar({ id, nombre, texto, cuando, repetir = 'no', horarios, proyecto = null, activa = true, avisar = true, modo = 'manual', modelo = '', sinConectores = [] }) {
  nombre = String(nombre ?? '').trim();
  texto = String(texto ?? '').trim();
  if (!nombre) throw new Error('Ponle un nombre a la tarea.');
  if (!texto) throw new Error('Escribe el pedido que se va a enviar.');
  const pedidos = Array.isArray(horarios) && horarios.length ? horarios : [{ cuando, repetir }];
  if (pedidos.length > MAX_HORARIOS) throw new Error(`Una tarea puede tener hasta ${MAX_HORARIOS} horarios.`);
  const limpios = pedidos.map((horario) => {
    const fecha = typeof horario?.cuando === 'number' ? horario.cuando : Date.parse(horario?.cuando);
    if (!Number.isFinite(fecha)) throw new Error('La fecha y hora no son válidas.');
    const cada = horario.repetir ?? 'no';
    if (!REPETICIONES.has(cada)) throw new Error('La repetición no es válida.');
    return { cuando: fecha, repetir: cada };
  });
  let tarea = id ? tareas.get(id) : null;
  if (id && !tarea) throw new Error('Esa tarea ya no existe.');
  if (!tarea) {
    tarea = { id: randomUUID(), creado: Date.now(), ultima: null, ultimoChat: null, ultimoError: null, proxima: null };
    tareas.set(tarea.id, tarea);
  }
  tarea.nombre = nombre.slice(0, 120);
  tarea.texto = texto.slice(0, 20_000);
  tarea.horarios = limpios;
  // El primero queda también suelto: así lo leen la biblioteca y las versiones anteriores.
  tarea.cuando = limpios[0].cuando;
  tarea.repetir = limpios[0].repetir;
  // Una fecha que ya pasó se cumple enseguida, como antes.
  tarea.proxima = Math.min(...limpios.map((horario) => (horario.repetir === 'habiles' ? siguienteDe(horario, horario.cuando - 1) : horario.cuando)));
  tarea.modo = modo === 'auto' ? 'auto' : 'manual';
  tarea.modelo = typeof modelo === 'string' ? modelo.slice(0, 80) : '';
  tarea.sinConectores = (Array.isArray(sinConectores) ? sinConectores : []).filter((nombre) => typeof nombre === 'string').slice(0, 60);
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
    tarea.proxima = siguiente(tarea) ?? Date.now();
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

// Con «Crear con Claude», el chat puede dejar la tarea hecha.
const HERRAMIENTAS = [{
  name: 'crear_tarea_programada',
  description: 'Crea una tarea programada en Clawst: a cada hora indicada se abre un chat nuevo y se envía el pedido. Úsala solo cuando el usuario confirmó el pedido y los horarios.',
  input_schema: {
    type: 'object',
    properties: {
      nombre: { type: 'string', description: 'Nombre corto' },
      pedido: { type: 'string', description: 'El pedido completo, escrito para que se entienda sin esta conversación' },
      horarios: {
        type: 'array', description: 'Uno o más horarios',
        items: {
          type: 'object',
          properties: {
            cuando: { type: 'string', description: 'Primera fecha y hora local, como 2027-01-15T09:30' },
            repetir: { type: 'string', enum: [...REPETICIONES], description: 'no (una vez), hora, diaria, habiles (lunes a viernes), semanal o mensual' },
          },
          required: ['cuando', 'repetir'],
        },
      },
    },
    required: ['nombre', 'pedido', 'horarios'],
  },
  atender({ nombre, pedido, horarios }) {
    const tarea = guardar({ nombre, texto: pedido, horarios });
    avisarCambio();
    return `Tarea «${tarea.nombre}» creada. Próxima ejecución: ${new Date(tarea.proxima).toLocaleString('es')}. Corre solo con Clawst abierto o en la bandeja, y se cambia en Programadas.`;
  },
}];
const ASISTENTE = () => `El usuario quiere crear una tarea programada con tu ayuda. Ahora es ${new Date().toLocaleString('es', { dateStyle: 'full', timeStyle: 'short' })}. Pregunta de a una cosa qué quiere que hagas y cuándo; propón el pedido ya redactado y los horarios, y cuando los confirme créala con crear_tarea_programada.`;

module.exports = { HERRAMIENTAS, ASISTENTE, siguienteDe, iniciar, listar, guardar, eliminar, alternar, ejecutarAhora, anotarResultado, cerrar };
