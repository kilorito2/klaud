// En qué se va el contexto de una sesión de Code y qué modelos ofrece Claude Code. Los números los
// da Claude Code al abrir una copia de la sesión sin mandarle nada: no gasta cuota ni deja rastro.
const suscripcion = require('./suscripcion');

// Lo que Claude Code se guarda para poder compactar.
const RESERVA = 33_000;
const RITMO_MCP = 500;
const ESPERA_MCP = 8000;

const numero = (valor) => (Number.isFinite(valor) && valor > 0 ? valor : null);

// Con qué tamaño compacta una terminal. Claude Code no se lo informa a otros programas: se toma lo
// elegido en su configuración o, si está en automático, se deduce de la última vez que compactó solo.
function limiteTerminal(ficha, ajustes = {}, otras = []) {
  const elegido = ajustes.modelSettings?.[ficha.modelo]?.autoCompactWindow ?? ajustes.autoCompactWindow;
  if (numero(elegido)) return { limite: elegido, estimado: false };
  const compacto = ficha.compactoCon ?? otras.find((otra) => otra?.modelo === ficha.modelo && otra.compactoCon)?.compactoCon;
  return compacto ? { limite: Math.round((compacto + RESERVA) / 50_000) * 50_000, estimado: true } : { limite: null, estimado: true };
}

// `limite`: el de la terminal, cuando no es el que informó la copia.
function resumir(respuesta, limiteReal = null) {
  const limite = limiteReal ?? respuesta.rawMaxTokens;
  const de = (clase) => respuesta.categories.filter(({ kind, tokens }) => kind === clase && tokens > 0).map(({ id, name, tokens }) => ({ id: id ?? name, nombre: name, tokens }));
  const reserva = de('buffer');
  const total = respuesta.totalTokens;
  const libre = Math.max(0, limite - total - reserva.reduce((suma, { tokens }) => suma + tokens, 0));
  const lista = (cosas, nombre) => (cosas ?? []).map((cosa) => ({ nombre: String(cosa[nombre]), tokens: cosa.tokens ?? 0 })).sort((a, b) => b.tokens - a.tokens);
  const compacto = Date.parse(respuesta.lastCompactedAt ?? '');
  return {
    total, limite,
    usado: de('used').sort((a, b) => b.tokens - a.tokens), reserva, libre, diferido: de('deferred'),
    listas: {
      mcp: lista(respuesta.mcpTools?.filter(({ isLoaded }) => isLoaded !== false), 'name'),
      agentes: lista(respuesta.agents, 'agentType'),
      skills: lista(respuesta.skills?.skillFrontmatter, 'name'),
      diferidas: lista(respuesta.mcpTools?.filter(({ isLoaded }) => isLoaded === false), 'name'),
    },
    automatico: respuesta.isAutoCompactEnabled !== false,
    compactado: Number.isFinite(compacto) ? compacto : null,
  };
}

// `opciones`: las mismas con las que trabaja la sesión.
const consultar = ({ cliId, opciones }) => suscripcion.consultarSinMensaje(async (consulta) => {
  // Los conectores se suman a medida que conectan: se los espera un poco para contarlos.
  for (const hasta = Date.now() + ESPERA_MCP; Date.now() < hasta;) {
    if (!(await consulta.mcpServerStatus()).some(({ status }) => status === 'pending')) break;
    await new Promise((listo) => { setTimeout(listo, RITMO_MCP); });
  }
  return consulta.getContextUsage({ detail: 'full' });
}, {
  tema: 'el contexto', espera: 40_000,
  opciones: { tools: undefined, settingSources: undefined, strictMcpConfig: false, systemPrompt: { type: 'preset', preset: 'claude_code' }, settingsDelivery: 'argv', ...opciones, resume: cliId, forkSession: true, persistSession: false },
});

const HORA = 60 * 60_000;
let modelosVistos = null;

// La misma lista que muestra `/model`; `mas` son los que quedan detrás de «Más modelos».
async function modelos({ entorno = null } = {}) {
  if (modelosVistos && Date.now() - modelosVistos.hora < HORA) return modelosVistos.lista;
  const crudos = await suscripcion.consultarSinMensaje((consulta) => consulta.supportedModels(), {
    tema: 'sus modelos', opciones: { settings: { disableAllHooks: true }, settingsDelivery: 'argv', ...(entorno && { env: entorno }) },
  });
  const lista = crudos.filter(({ value, resolvedModel }) => value !== 'default' && /^claude-/.test(resolvedModel ?? value)).map((modelo) => ({
    id: modelo.resolvedModel ?? modelo.value, nombre: String(modelo.displayName), mas: modelo.overflow === true,
    esfuerzos: modelo.supportsEffort ? modelo.supportedEffortLevels ?? [] : [],
  }));
  if (lista.length) modelosVistos = { hora: Date.now(), lista };
  return lista;
}

module.exports = { RESERVA, limiteTerminal, resumir, consultar, modelos };
