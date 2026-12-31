// Uso del plan de Claude. Dos fuentes, ambas oficiales de Claude Code:
//  - «consulta»: lo mismo que muestra `/usage`, pedido al SDK sin enviar ningún mensaje;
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
    throw new Error('Tu acceso actual a Claude Code no tiene límites de plan para mostrar.');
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

// Al cerrar sesión, los límites guardados ya no son de quien use la app después.
function limpiar() {
  if (cache) publicar(null);
}

function ver() {
  return cache ? JSON.parse(JSON.stringify(cache)) : null;
}

module.exports = { iniciar, registrar, registrarConsulta, limpiar, ver };
