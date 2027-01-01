// Terminales en vivo: cuando alguien escribe `claude` en cualquier terminal, la sesión aparece
// en Clawst, se sigue en tiempo real (leyendo la transcripción que escribe Claude Code) y se
// maneja desde acá: lo que se envía se teclea en esa misma terminal, no en una copia.
const adjuntosCode = require('./adjuntos-code');
const codigo = require('./codigo');
const remoto = require('./remoto');
const { escribirEnConsola } = require('./terminal');

const RITMO = 1000;
// sessionId → { pid, id (sesión de Clawst), firma, proxima }
const vivas = new Map();
let alAbrir = () => {};
let avisarCambio = () => {};
let alAvisar = () => {};
// Quien está en la terminal contesta enseguida: solo se avisa si la espera o el trabajo se alargan.
const ESPERA_AVISO = Number(process.env.RUSTY_ESPERA_AVISO) || 15_000;
const TRABAJO_LARGO = 60_000;
let reloj = null;
let cola = Promise.resolve();

// Además de libre, ocupada o esperando, Claude Code informa otros estados, como tener algo corriendo en
// segundo plano: ahí también se puede escribir. Solo lo impide una pregunta abierta.
const pregunta = ({ estado, esperando }) => estado === 'waiting' || Boolean(esperando);

const registradas = () => remoto.leerSesiones().filter((s) => s.interactiva && s.entrypoint === 'cli' && s.sessionId && s.lista);

function revisarAvisos(viva, { estado, esperando, nombre }) {
  if (viva.estado !== estado) {
    if (viva.estado === 'busy' && !['busy', 'waiting'].includes(estado) && Date.now() - viva.desde > TRABAJO_LARGO) {
      alAvisar({ clase: 'completada', titulo: `Terminó en la terminal: ${nombre ?? 'Claude Code'}`, cuerpo: 'Claude está esperando tu próximo mensaje.', destino: { sesionId: viva.id } });
    }
    Object.assign(viva, { estado, desde: Date.now(), avisada: false });
  }
  if (estado !== 'waiting' || viva.avisada || Date.now() - viva.desde < ESPERA_AVISO) return;
  viva.avisada = true;
  const permiso = esperando === 'permission prompt';
  alAvisar({
    clase: permiso ? 'permiso' : 'pregunta', titulo: permiso ? 'Claude pide permiso en una terminal' : 'Claude te hizo una pregunta en una terminal',
    cuerpo: nombre ?? 'Claude Code', destino: { sesionId: viva.id },
  });
}

function revisar({ inicial = false } = {}) {
  const presentes = new Map(registradas().map((s) => [s.sessionId, s]));
  let cambio = false;
  for (const [sessionId, viva] of vivas) {
    if (presentes.get(sessionId)?.pid === viva.pid) continue;
    vivas.delete(sessionId);
    codigo.soltarViva(viva.id);
    cambio = true;
  }
  for (const [sessionId, s] of presentes) {
    let viva = vivas.get(sessionId);
    if (!viva) {
      viva = { pid: s.pid, id: codigo.vincularViva(s), firma: '', proxima: 0 };
      vivas.set(sessionId, viva);
      // Las que ya estaban abiertas al iniciar Clawst solo se listan.
      if (!inicial && remoto.ver().prefs.abrirTerminales) alAbrir(viva.id);
      cambio = true;
    }
    const firma = JSON.stringify([s.estado, s.esperando, s.url, s.nombre, codigo.sinNube(viva.id)]);
    const otroEstado = firma !== viva.firma;
    if (!otroEstado && Date.now() < viva.proxima) continue;
    const inicio = Date.now();
    revisarAvisos(viva, s);
    viva.firma = firma;
    codigo.actualizarViva(viva.id, s, otroEstado);
    // Una transcripción enorme tarda en leerse: se espacia para no ocupar a la app.
    viva.proxima = Date.now() + Math.max(RITMO, (Date.now() - inicio) * 10);
    cambio ||= otroEstado;
  }
  if (cambio) avisarCambio();
}

function buscar(id) {
  const [sessionId, viva] = [...vivas].find(([, v]) => v.id === id) ?? [];
  // Se vuelve a leer el registro: el estado pudo cambiar desde la última revisión.
  const actual = viva && registradas().find((s) => s.sessionId === sessionId && s.pid === viva.pid);
  if (!actual) throw new Error('Esa terminal ya se cerró. Volvé a enviar el mensaje para seguir la conversación en Clawst.');
  return actual;
}

const tiene = (id) => [...vivas.values()].some((viva) => viva.id === id);

// De a una escritura por vez, para que dos mensajes no se mezclen. `accion` valida justo antes.
function enTurno(accion) {
  const resultado = cola.then(accion);
  cola = resultado.catch(() => {});
  return resultado;
}

function enviar({ id, texto, adjuntos }) {
  adjuntos = adjuntosCode.validos(adjuntos);
  // Sin caracteres de control: podrían funcionar como teclas dentro de la terminal.
  // eslint-disable-next-line no-control-regex
  const limpio = String(texto ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').trim();
  if (!limpio && adjuntos.length === 0) throw new Error('El mensaje está vacío.');
  return enTurno(async () => {
    const actual = buscar(id);
    // Con un permiso o un menú abierto, el texto elegiría una opción en vez de ser un mensaje.
    if (pregunta(actual)) throw new Error('Esa terminal espera una respuesta (un permiso, una pregunta o un menú). Respondela primero.');
    await escribirEnConsola(actual.pid, { texto: adjuntosCode.paraTerminal(limpio, adjuntos), tecla: 'enter', apartar: true });
    const enCola = actual.estado === 'busy';
    if (enCola) codigo.anotarEspera(id, { texto: limpio, adjuntos });
    return { sesion: codigo.abrir(id), enCola };
  });
}

// Los comandos con los que Claude Code cambia lo mismo en la terminal.
function comandosDe({ modelo, esfuerzo, ultracode, compactar }) {
  if (typeof modelo === 'string' && /^claude-[\w.-]{2,60}$/.test(modelo)) return [`/model ${modelo}`];
  if (codigo.ESFUERZOS.has(esfuerzo)) return [`/effort ${esfuerzo}`];
  if (typeof ultracode === 'boolean') return [`/effort ultracode${ultracode ? '' : ' off'}`];
  if (codigo.TAMANIOS.includes(compactar)) return [`/autocompact ${compactar ? `${compactar / 1000}k` : 'auto'}`];
  return [];
}

function ajustar({ id, ...cambios }) {
  const [comando] = comandosDe(cambios);
  if (!comando) throw new Error('Ese cambio no se puede hacer en una terminal.');
  return enTurno(async () => {
    const actual = buscar(id);
    if (actual.estado === 'busy' || pregunta(actual)) throw new Error('La terminal está ocupada. Probá cuando termine.');
    await escribirEnConsola(actual.pid, { texto: comando, tecla: 'enter', apartar: true });
    if (!comando.startsWith('/model')) return true;
    // Con la conversación empezada, `/model` pide confirmar: ya se eligió en Clawst.
    for (let i = 0; i < 10; i += 1) {
      await new Promise((listo) => { setTimeout(listo, 250); });
      const { estado, esperando } = buscar(id);
      if (estado !== 'waiting') continue;
      if (esperando === 'dialog open') await escribirEnConsola(actual.pid, { tecla: 'enter' });
      break;
    }
    return true;
  });
}

function detener(id) {
  return enTurno(async () => {
    const actual = buscar(id);
    if (actual.estado === 'busy') await escribirEnConsola(actual.pid, { tecla: 'esc' });
  });
}

// Responde el permiso que se está mostrando; si ya es otro, no hace nada.
function responder({ id, herramienta, permitir }) {
  return enTurno(async () => {
    const actual = buscar(id);
    codigo.actualizarViva(id, actual, true);
    if (codigo.abrir(id).viva?.permiso?.id !== herramienta) throw new Error('Ese permiso ya no está pendiente.');
    await escribirEnConsola(actual.pid, { tecla: permitir === true ? 'enter' : 'esc' });
  });
}

function iniciar(opciones) {
  alAbrir = opciones.alAbrir ?? alAbrir;
  avisarCambio = opciones.avisarCambio ?? avisarCambio;
  alAvisar = opciones.alAvisar ?? alAvisar;
  const pasada = (datos) => { try { revisar(datos); } catch (error) { console.error('[Terminales en vivo]', error); } };
  pasada({ inicial: true });
  clearInterval(reloj);
  reloj = setInterval(pasada, RITMO);
  reloj.unref();
}

const cerrar = () => clearInterval(reloj);

module.exports = { iniciar, cerrar, tiene, pregunta, comandosDe, ajustar, enviar, detener, responder, revisar };
