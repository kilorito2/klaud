// Uso del plan de Claude. Tres fuentes, todas oficiales de Claude Code:
//  - «consulta»: lo mismo que muestra `/usage`, pedido al SDK sin enviar ningún mensaje;
//  - «texto»: la salida de `claude -p /usage`, si la consulta del SDK (experimental) deja de andar;
//  - «aviso»: el rate_limit_event que llega junto con cada respuesta.
// Cada ventana guarda cuándo se midió y cuándo se restablece, para que la interfaz nunca
// presente como actual un porcentaje de una ventana que ya terminó.
const fs = require('node:fs');
const path = require('node:path');

const CONOCIDAS = ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet'];

let archivo = null;
let cache = null;
let alCambio = () => {};

const numero = (valor) => (typeof valor === 'number' && Number.isFinite(valor) ? valor : null);

function guardar() {
  if (!archivo) return;
  try {
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    if (cache) fs.writeFileSync(archivo, JSON.stringify(cache), 'utf8');
    else fs.rmSync(archivo, { force: true });
  } catch {
    // Si no se puede escribir, el dato queda igual en memoria hasta cerrar la app.
  }
}

function publicar(nuevo) {
  cache = nuevo;
  guardar();
  alCambio();
}

function iniciar(rutaDatos, { alCambiar } = {}) {
  archivo = path.join(rutaDatos, 'uso.json');
  if (typeof alCambiar === 'function') alCambio = alCambiar;
  try {
    const leido = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    cache = leido && typeof leido === 'object' && leido.ventanas ? leido : null;
  } catch {
    cache = null;
  }
}

// Aviso rate_limit_event. Puede traer todas las ventanas (`unifiedWindows`) o, según el
// contrato público del SDK, solo la que cambió (`rateLimitType` + `utilization`).
function registrar(evento) {
  const info = evento?.rate_limit_info ?? evento?.rateLimitInfo ?? null;
  if (!info || typeof info !== 'object') return false;
  const ahora = Date.now();
  const recibidas = {};
  const unificadas = info.unifiedWindows ?? info.unified_windows ?? {};
  for (const id of CONOCIDAS) {
    const ventana = unificadas[id];
    if (!ventana || typeof ventana !== 'object') continue;
    recibidas[id] = {
      utilization: numero(ventana.utilization), resetsAt: numero(ventana.resetsAt), status: ventana.status ?? null, medido: ahora,
    };
  }
  if (CONOCIDAS.includes(info.rateLimitType) && !recibidas[info.rateLimitType]
    && (numero(info.utilization) !== null || info.status === 'rejected')) {
    recibidas[info.rateLimitType] = {
      utilization: numero(info.utilization), resetsAt: numero(info.resetsAt), status: info.status ?? null, medido: ahora,
    };
  }
  if (Object.keys(recibidas).length === 0) return false;
  publicar({
    ...cache,
    recibido: ahora,
    fuente: 'aviso',
    estado: typeof info.status === 'string' ? info.status : null,
    tipo: typeof info.rateLimitType === 'string' ? info.rateLimitType : null,
    sobreconsumo: info.isUsingOverage === true,
    ventanas: { ...cache?.ventanas, ...recibidas },
  });
  return true;
}

// Respuesta de la consulta `/usage` del SDK: porcentajes de 0 a 100 y fechas ISO.
// Es la foto completa del plan, así que reemplaza todo lo anterior.
function registrarConsulta(respuesta) {
  if (respuesta?.rate_limits_available === false) {
    throw Object.assign(new Error('Tu acceso actual a Claude Code no tiene límites de plan para mostrar.'), { code: 'SIN_LIMITES' });
  }
  const limites = respuesta?.rate_limits;
  if (!limites || typeof limites !== 'object') throw new Error('Claude no devolvió los límites del plan. Probá de nuevo en un rato.');
  const ahora = Date.now();
  const convertir = (ventana, severidad) => {
    if (!ventana || typeof ventana !== 'object') return null;
    const porcentaje = numero(ventana.utilization);
    const reinicio = Date.parse(ventana.resets_at ?? '');
    return {
      utilization: porcentaje === null ? null : porcentaje / 100,
      resetsAt: Number.isFinite(reinicio) ? Math.round(reinicio / 1000) : null,
      status: porcentaje !== null && porcentaje >= 100 ? 'rejected' : severidad && severidad !== 'normal' ? 'allowed_warning' : 'allowed',
      medido: ahora,
    };
  };
  // La gravedad la decide el servidor; si no la informa, no se inventa un umbral propio.
  const severidad = (tipo) => (Array.isArray(limites.limits) ? limites.limits.find((fila) => fila?.kind === tipo)?.severity : null);
  const ventanas = {};
  for (const id of CONOCIDAS) {
    const ventana = convertir(limites[id], severidad({ five_hour: 'session', seven_day: 'weekly_all' }[id]));
    if (ventana) ventanas[id] = ventana;
  }
  const extra = limites.extra_usage;
  publicar({
    recibido: ahora,
    fuente: 'consulta',
    estado: Object.values(ventanas).some(({ status }) => status === 'rejected') ? 'rejected' : 'allowed',
    tipo: null,
    sobreconsumo: false,
    ventanas,
    porModelo: (Array.isArray(limites.model_scoped) ? limites.model_scoped : [])
      .filter((fila) => typeof fila?.display_name === 'string')
      .map((fila) => ({ nombre: fila.display_name, ...convertir(fila) })),
    extra: extra && typeof extra === 'object'
      ? { activo: extra.is_enabled === true, usado: numero(extra.utilization) === null ? null : extra.utilization / 100 }
      : null,
  });
  return ver();
}

/* ---------- Respaldo: el texto de `/usage` ---------- */

// Desfase de una zona horaria en un instante, en milisegundos.
function desfase(zona, instante) {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(instante)).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(partes.year, partes.month - 1, partes.day, partes.hour, partes.minute, partes.second) - Math.floor(instante / 1000) * 1000;
}

const MESES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// «Jan 6, 2027, 5pm (America/Argentina/Buenos_Aires)», «Dec 31, 10:20am (…)» o «3pm (…)» → segundos.
function leerReinicio(texto, ahora) {
  const m = /^(?:([a-z]{3})[a-z]* (\d{1,2}),? (?:(\d{4}),? )?)?(?:at )?(\d{1,2})(?::(\d{2}))? ?(am|pm)(?: \(([^)]+)\))?/i.exec(texto.trim());
  if (!m) return null;
  const [, mes, dia, anio, hora, minuto = '0', turno, zona = 'UTC'] = m;
  try {
    const local = new Date(ahora + desfase(zona, ahora));
    const indice = mes ? MESES.indexOf(mes.toLowerCase()) : local.getUTCMonth();
    if (indice < 0) return null;
    const horas = (Number(hora) % 12) + (turno.toLowerCase() === 'pm' ? 12 : 0);
    const armar = (a, d) => {
      const pared = Date.UTC(a, indice, d, horas, Number(minuto));
      return pared - desfase(zona, pared - desfase(zona, pared));
    };
    let fin = armar(Number(anio ?? local.getUTCFullYear()), Number(dia ?? local.getUTCDate()));
    // Sin año o sin día, el reinicio es siempre el próximo.
    if (!mes && fin <= ahora) fin += 24 * 60 * 60_000;
    else if (mes && !anio && fin < ahora - 24 * 60 * 60_000) fin = armar(local.getUTCFullYear() + 1, Number(dia));
    return Math.round(fin / 1000);
  } catch {
    return null; // Zona horaria desconocida: se muestra el porcentaje sin inventar la hora.
  }
}

// Lee lo que imprime `claude -p /usage`. Si no reconoce ningún límite, no toca lo guardado.
function registrarTexto(texto, ahora = Date.now()) {
  const ventanas = {};
  const porModelo = [];
  for (const linea of String(texto ?? '').split(/\r?\n/)) {
    const m = /^\W*current (session|week)(?: \(([^)]+)\))?:\s*(\d+(?:\.\d+)?)% used(.*)$/i.exec(linea);
    if (!m) continue;
    const [, periodo, alcance = '', porcentaje, resto] = m;
    const reinicio = /resets (.+)$/i.exec(resto);
    const ventana = {
      utilization: Number(porcentaje) / 100,
      resetsAt: reinicio ? leerReinicio(reinicio[1], ahora) : null,
      status: Number(porcentaje) >= 100 ? 'rejected' : 'allowed',
      medido: ahora,
    };
    const nombre = alcance.replace(/ only$/i, '');
    if (/session/i.test(periodo)) ventanas.five_hour = ventana;
    else if (!nombre || /all models/i.test(nombre)) ventanas.seven_day = ventana;
    else if (/^(opus|sonnet)$/i.test(nombre)) ventanas[`seven_day_${nombre.toLowerCase()}`] = ventana;
    else porModelo.push({ nombre, ...ventana });
  }
  if (Object.keys(ventanas).length === 0) throw new Error('Claude Code no informó los límites en un formato conocido.');
  publicar({
    recibido: ahora, fuente: 'texto', tipo: null, sobreconsumo: false, extra: null, ventanas, porModelo,
    estado: Object.values(ventanas).some(({ status }) => status === 'rejected') ? 'rejected' : 'allowed',
  });
  return ver();
}

// Al cerrar sesión, los límites guardados ya no son de quien use la app después.
function limpiar() {
  if (cache) publicar(null);
}

function ver() {
  return cache ? JSON.parse(JSON.stringify(cache)) : null;
}

module.exports = { iniciar, registrar, registrarConsulta, registrarTexto, limpiar, ver };
