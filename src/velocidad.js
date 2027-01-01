// Cuántos tokens por segundo escribe Claude. Los tokens son los que informa Anthropic al cerrar
// cada mensaje; solo mientras escribe se estiman, por la cantidad de letras, y se marca como estimado.
const VENTANA = 3000; // lo que se mira hacia atrás para el valor «ahora»
const MINIMO = 300; // con menos tiempo que esto el promedio no dice nada
let letrasPorToken = 3.6; // se va ajustando con las respuestas reales

// Ritmo de las últimas letras que llegaron: [{ t, letras }], con las letras de cada llegada.
function estimar(llegadas) {
  const ultima = llegadas.at(-1);
  const recientes = llegadas.filter(({ t }) => ultima.t - t <= VENTANA);
  const ms = recientes.length > 1 ? ultima.t - recientes[0].t : 0;
  if (ms < MINIMO) return undefined;
  // Lo que trajo la primera se escribió antes de ese rato.
  const letras = recientes.slice(1).reduce((suma, una) => suma + una.letras, 0);
  return letras / letrasPorToken / (ms / 1000);
}

const sumar = (velocidad, tokens, ms) => ({ tokens: (velocidad?.tokens ?? 0) + tokens, ms: (velocidad?.ms ?? 0) + ms });

// Recibe los eventos de una respuesta a medida que llegan y deja el resultado en `turno.velocidad`.
function medidor(turno, ahora = Date.now) {
  let desde = null;
  let tokens = 0;
  let llegadas = [];
  let penso = false;
  let letras = 0; // de este mensaje
  return (evento) => {
    const { type: tipo, delta } = evento ?? {};
    if (tipo === 'message_start') {
      [desde, tokens, llegadas, penso, letras] = [ahora(), 0, [], false, 0];
    } else if (tipo === 'content_block_start') {
      penso ||= evento.content_block?.type === 'thinking' || evento.content_block?.type === 'redacted_thinking';
    } else if (tipo === 'content_block_delta') {
      // Del razonamiento llega solo un resumen: sus letras no dicen a qué ritmo va.
      const nuevas = (delta?.text ?? delta?.partial_json ?? '').length;
      if (!nuevas) return;
      letras += nuevas;
      llegadas = [...llegadas.filter(({ t }) => ahora() - t <= VENTANA), { t: ahora(), letras: nuevas }];
      const ritmo = estimar(llegadas);
      if (ritmo) turno.velocidad = { ...turno.velocidad, ahora: ritmo };
    } else if (tipo === 'message_delta') {
      tokens = evento.usage?.output_tokens ?? tokens;
    } else if (tipo === 'message_stop') {
      const ms = ahora() - desde;
      if (tokens > 50 && !penso && letras > 0) letrasPorToken = Math.min(6, Math.max(2, letrasPorToken * 0.7 + (letras / tokens) * 0.3));
      if (desde !== null && tokens > 0 && ms >= MINIMO) turno.velocidad = sumar(turno.velocidad, tokens, ms);
      else if (turno.velocidad) delete turno.velocidad.ahora;
      desde = null;
    }
  };
}

// Lo mismo desde la transcripción de una terminal: tokens exactos, y el tiempo desde lo anterior
// que se anotó hasta que terminó el mensaje. Incluye la espera, que ahí no figura aparte.
function lector() {
  let previa = null;
  let mensaje = null; // { id, desde }
  let turno = null;
  let base;
  return (objeto, destino) => {
    const hora = Date.parse(objeto.timestamp);
    if (!Number.isFinite(hora)) return;
    const { id, usage } = objeto.message ?? {};
    if (destino) {
      if (turno !== destino) { turno = destino; base = undefined; mensaje = null; }
      if (!mensaje || mensaje.id !== id) { mensaje = { id, desde: previa }; base = destino.velocidad; }
      const ms = mensaje.desde === null ? 0 : hora - mensaje.desde;
      if (usage?.output_tokens > 0 && ms >= MINIMO) destino.velocidad = { ...sumar(base, usage.output_tokens, ms), conEspera: true };
    }
    previa = hora;
  };
}

module.exports = { medidor, lector, estimar };
