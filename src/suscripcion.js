// Acceso por suscripción de Claude: usa el SDK oficial de Claude Agent (el mismo
// motor de Claude Code) con la sesión de claude.ai iniciada con `claude auth login`.
// No usa la clave de la API de Anthropic: el SDK/CLI maneja el OAuth y el plan.
const { app } = require('electron');
const { execFile, execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const datos = require('./datos');
const apiClaude = require('./claude');
const { nombreApi } = require('./mcp');
const uso = require('./uso');
const velocidad = require('./velocidad');
const variante = require('./variante');

const SERVIDOR_PROPIO = 'rusty_app';
const NOMBRE_ARTEFACTO = `mcp__${SERVIDOR_PROPIO}__crear_artefacto`;
const NOMBRE_EDITAR = `mcp__${SERVIDOR_PROPIO}__editar_artefacto`;
const NOMBRE_CODIGO = `mcp__${SERVIDOR_PROPIO}__ejecutar_codigo`;
const MAX_SALIDA = 20_000;

let cliCache = null;
let estadoCache = { disponible: false, activa: false, revisado: 0, error: 'Todavía no se comprobó Claude Code.' };
let refrescoEnCurso = null;
let sdkPromesa = null;

/* ---------- CLI y estado de la suscripción ---------- */

function buscarCli() {
  if (cliCache !== null) return cliCache;
  let candidato = null;
  if (!app.isPackaged && process.env.RUSTY_CLAUDE_CODE) {
    candidato = process.env.RUSTY_CLAUDE_CODE;
  } else if (!app.isPackaged && process.env.RUSTY_CLAUDE_CODE_SCRIPT) {
    // CLI falsa de las pruebas end-to-end: evita consultar la cuenta real.
    candidato = process.env.RUSTY_CLAUDE_CODE_SCRIPT;
  } else {
    const ruta = process.platform === 'win32'
      ? path.join(os.homedir(), '.local', 'bin', 'claude.exe')
      : path.join(os.homedir(), '.local', 'bin', 'claude');
    if (fs.existsSync(ruta)) candidato = ruta;
    else {
      try {
        const orden = process.platform === 'win32' ? 'where' : 'which';
        const salida = execFileSync(orden, ['claude'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
        const primera = salida.split(/\r?\n/).map((linea) => linea.trim()).find(Boolean);
        if (primera && fs.existsSync(primera)) candidato = primera;
      } catch {
        // No está en el PATH.
      }
    }
  }
  cliCache = candidato && fs.existsSync(candidato) ? candidato : null;
  return cliCache;
}

// Entorno para el SDK: quita variables que facturarían por API en vez de usar la suscripción.
function entorno() {
  const env = { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: `rusty/${app.getVersion()}` };
  for (const clave of [
    'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL',
    'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
    'ANTHROPIC_BEDROCK_BASE_URL', 'ANTHROPIC_VERTEX_BASE_URL', 'ANTHROPIC_FOUNDRY_BASE_URL',
  ]) delete env[clave];
  for (const clave of Object.keys(env)) if (typeof env[clave] !== 'string') delete env[clave];
  return env;
}

function correrCli(args, { timeout = 20_000, cwd, maxBuffer = 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const exe = buscarCli();
    if (!exe) return resolve({ ok: false, stdout: '', stderr: 'No se encontró Claude Code.' });
    const esScript = !app.isPackaged && exe === process.env.RUSTY_CLAUDE_CODE_SCRIPT;
    const comando = esScript ? process.execPath : exe;
    const argumentos = esScript ? [exe, ...args] : args;
    const env = esScript ? { ...entorno(), ELECTRON_RUN_AS_NODE: '1' } : entorno();
    execFile(comando, argumentos, { timeout, cwd, windowsHide: true, env, maxBuffer }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') || error?.message || '' });
    });
  });
}

async function refrescarEstado() {
  if (variante.distribuible) {
    estadoCache = {
      disponible: false, activa: false, plan: null, email: null, metodo: null, vence: null, organizacion: null,
      revisado: Date.now(), error: 'Esta edición usa solo la clave de la API.',
    };
    return estadoCache;
  }
  if (refrescoEnCurso) return refrescoEnCurso;
  refrescoEnCurso = (async () => {
    const exe = buscarCli();
    if (!exe) {
      estadoCache = {
        disponible: false, activa: false, plan: null, email: null, metodo: null, vence: null, organizacion: null,
        revisado: Date.now(), error: 'No encontré Claude Code. Instálala y ejecuta `claude auth login`.',
      };
      return estadoCache;
    }
    const respuesta = await correrCli(['auth', 'status']);
    let info = null;
    const texto = respuesta.stdout.trim();
    const inicio = texto.indexOf('{');
    const fin = texto.lastIndexOf('}');
    if (inicio >= 0 && fin > inicio) {
      try { info = JSON.parse(texto.slice(inicio, fin + 1)); } catch { info = null; }
    }
    const venceMs = info?.loginExpiresAt ? Date.parse(info.loginExpiresAt) : NaN;
    const tokenEntorno = Boolean(process.env.CLAUDE_CODE_OAUTH_TOKEN);
    const activa = Boolean(
      (info?.loggedIn === true
        && (info.authMethod === 'claude.ai' || info.storedClaudeAiLogin === true)
        && (!Number.isFinite(venceMs) || venceMs > Date.now()))
      || (tokenEntorno && (!info || info.loggedIn !== false)),
    );
    estadoCache = {
      disponible: true,
      activa,
      metodo: info?.authMethod ?? (tokenEntorno ? 'token' : null),
      plan: info?.planTier ?? info?.subscriptionType ?? null,
      email: info?.email ?? null,
      organizacion: info?.orgName ?? null,
      vence: info?.loginExpiresAt ?? null,
      revisado: Date.now(),
      error: activa
        ? null
        : (info ? 'Claude Code no tiene una sesión activa de Claude. Ejecuta `claude auth login`.' : (respuesta.stderr.trim() || 'No se pudo consultar el estado de Claude Code.')),
    };
    return estadoCache;
  })();
  try {
    return await refrescoEnCurso;
  } finally {
    refrescoEnCurso = null;
  }
}

// Cierra la sesión de Claude Code que Clawst comparte con las terminales del usuario.
async function cerrarSesion() {
  const respuesta = await correrCli(['auth', 'logout']);
  if (!respuesta.ok) {
    throw new Error((respuesta.stderr || respuesta.stdout || '').trim() || 'No se pudo cerrar la sesión de Claude Code.');
  }
  uso.limpiar();
  await refrescarEstado();
  return estadoCache;
}

async function asegurarEstado({ maxEdad = 30_000 } = {}) {
  if (!estadoCache.revisado || Date.now() - estadoCache.revisado > maxEdad) await refrescarEstado();
  return estadoCache;
}

const estadoCached = () => ({ ...estadoCache });

/* ---------- SDK y utilidades ---------- */

function cargarSdk() {
  if (!sdkPromesa) {
    sdkPromesa = Promise.all([
      import('@anthropic-ai/claude-agent-sdk'),
      import('zod'),
    ]).then(([sdk, moduloZod]) => ({
      ...sdk,
      z: moduloZod.z ?? moduloZod.default?.z ?? moduloZod.default ?? moduloZod,
    }));
  }
  return sdkPromesa;
}

function modeloAlias(modelo) {
  const id = String(modelo ?? '').toLowerCase();
  if (id.includes('fable')) return 'fable';
  if (id.includes('opus')) return 'opus';
  if (id.includes('haiku')) return 'haiku';
  return 'sonnet';
}

function carpetaSandbox() {
  const carpeta = path.join(app.getPath('userData'), 'datos', 'chat-sandbox');
  fs.mkdirSync(carpeta, { recursive: true });
  return carpeta;
}

function nombreVisible(nombre) {
  if (nombre === NOMBRE_ARTEFACTO) return 'crear_artefacto';
  if (nombre === NOMBRE_EDITAR) return 'editar_artefacto';
  if (nombre.startsWith(`mcp__${SERVIDOR_PROPIO}__`) && /__(duet_\w+|leer_memoria|buscar_chats)$/.test(nombre)) return nombre.slice(`mcp__${SERVIDOR_PROPIO}__`.length);
  if (nombre === NOMBRE_CODIGO) return 'code_execution';
  return nombre;
}

function mapearBloque(bloque) {
  if (!bloque || typeof bloque !== 'object') return null;
  if (bloque.type === 'redacted_thinking') return null;
  if (bloque.type === 'tool_use') return { ...bloque, name: nombreVisible(bloque.name) };
  return bloque;
}

function explicarError(error) {
  const mensaje = String(error?.message ?? error ?? 'Error desconocido');
  if (/claude_no_encontrada|No encontré Claude Code|No se encontró Claude Code|ENOENT|No se pudo iniciar/i.test(mensaje)) {
    return 'No encontré Claude Code. Instálala y ejecuta `claude auth login` en una terminal para usar tu suscripción.';
  }
  if (/401|authentication|not logged in|logged out|OAuth|invalid token|Please run \/login|session expired|unauthorized/i.test(mensaje)) {
    return 'Tu sesión de Claude Code no está activa o venció. Ejecuta `claude auth login` en una terminal y vuelve a intentar.';
  }
  if (/usage limit|rate limit|429|too many requests|limit reached|quota|out of extra usage/i.test(mensaje)) {
    return 'Llegaste al límite de uso de tu suscripción de Claude. Espera un momento o revisa tu plan.';
  }
  if (/context window|prompt is too long|too long|context length/i.test(mensaje)) {
    return 'La conversación es demasiado larga para el modelo. Inicia un chat nuevo para seguir.';
  }
  return `No se pudo usar la suscripción de Claude: ${mensaje}`;
}

/* ---------- Intérprete de JavaScript aislado para el chat ---------- */

function ejecutarJs(codigo) {
  const script = `
(function () {
  const __salida = [];
  const __fmt = (valor) => {
    if (typeof valor === 'string') return valor;
    if (typeof valor === 'undefined') return 'undefined';
    if (typeof valor === 'function') return '[función]';
    try { const texto = JSON.stringify(valor); return texto === undefined ? String(valor) : texto; } catch (error) { return String(valor); }
  };
  const __console = {
    log: (...args) => __salida.push(args.map(__fmt).join(' ')),
    info: (...args) => __salida.push(args.map(__fmt).join(' ')),
    warn: (...args) => __salida.push(args.map(__fmt).join(' ')),
    error: (...args) => __salida.push(args.map(__fmt).join(' ')),
  };
  let __resultado;
  (function (console) { __resultado = (function () {\n${String(codigo ?? '')}\n})(); })(__console);
  return JSON.stringify({
    salida: __salida,
    resultado: __resultado === undefined ? null : __fmt(__resultado),
    hayResultado: __resultado !== undefined,
  });
})()`;
  try {
    const contexto = vm.createContext({}, { codeGeneration: { strings: false, wasm: false } });
    const crudo = new vm.Script(script, { filename: 'calculo.js' }).runInContext(contexto, { timeout: 5000 });
    const datosSalida = JSON.parse(String(crudo));
    const partes = [];
    if (datosSalida.salida.length > 0) partes.push(datosSalida.salida.join('\n'));
    if (datosSalida.hayResultado) partes.push(`Resultado: ${datosSalida.resultado}`);
    return (partes.join('\n') || '(sin salida)').slice(0, MAX_SALIDA);
  } catch (error) {
    return `Error al ejecutar el código: ${error.message}`;
  }
}

/* ---------- Herramientas propias (MCP en proceso) y conectores ---------- */

// Del esquema JSON de las herramientas propias (textos, opciones, listas y objetos) al que pide el SDK.
function aZod(z, esquema) {
  const { type, description, items, properties, required = [] } = esquema;
  let salida;
  if (esquema.enum) salida = z.enum(esquema.enum);
  else if (type === 'array') salida = z.array(aZod(z, items));
  else if (type === 'object') salida = z.object(formaZod(z, { properties, required }));
  else salida = z.string();
  return description ? salida.describe(description) : salida;
}
const formaZod = (z, { properties, required = [] }) => Object.fromEntries(
  Object.entries(properties).map(([clave, valor]) => [clave, required.includes(clave) ? aZod(z, valor) : aZod(z, valor).optional()]),
);

function servidorPropio(sdk, { alArtefacto, propias, alBuscarChats, plugins }) {
  const { tool, createSdkMcpServer, z } = sdk;
  const herramientas = [];
  const agregar = ({ name, description, input_schema }, atender) => herramientas.push(tool(name, description, formaZod(z, input_schema), async (entrada) => {
    try {
      return { content: [{ type: 'text', text: await atender(entrada ?? {}) }] };
    } catch (error) {
      return { content: [{ type: 'text', text: error.message }], isError: true };
    }
  }));
  for (const propia of propias) agregar(propia, propia.atender);
  if (plugins.artefactos) {
    for (const definicion of [apiClaude.ARTEFACTO, apiClaude.EDITAR_ARTEFACTO]) agregar(definicion, (entrada) => alArtefacto(definicion.name, entrada));
  }
  if (alBuscarChats) {
    herramientas.push(tool(
      apiClaude.BUSCAR_CHATS.name,
      apiClaude.BUSCAR_CHATS.description,
      { consulta: z.string().describe(apiClaude.BUSCAR_CHATS.input_schema.properties.consulta.description) },
      async ({ consulta }) => ({ content: [{ type: 'text', text: alBuscarChats(consulta) }] }),
    ));
  }
  if (plugins.codigo) {
    herramientas.push(tool(
      'ejecutar_codigo',
      'Ejecuta código JavaScript síncrono en un entorno aislado (sin archivos, red ni procesos) para cálculos y análisis de datos. ' +
        'Usa console.log para mostrar resultados o deja una expresión final como resultado.',
      { codigo: z.string().describe('Código JavaScript síncrono; puede usar console.log y valores de retorno') },
      async ({ codigo }) => ({ content: [{ type: 'text', text: ejecutarJs(codigo) }] }),
    ));
  }
  if (herramientas.length === 0) return null;
  return createSdkMcpServer({ name: SERVIDOR_PROPIO, version: app.getVersion(), tools: herramientas, alwaysLoad: true });
}

// Los conectores con sesión propia pasan por la conexión que ya tiene Clawst: así su token no sale
// de la app (viajaría a la vista en la línea de comandos de Claude Code) y se renueva solo.
async function puenteConectores(conectores, nombres) {
  if (nombres.length === 0) return {};
  const [{ Server }, { ListToolsRequestSchema, CallToolRequestSchema }] = await Promise.all([
    import('@modelcontextprotocol/sdk/server/index.js'), import('@modelcontextprotocol/sdk/types.js'),
  ]);
  const salida = {};
  for (const nombre of nombres) {
    const propias = conectores.herramientas().filter(({ servidor }) => servidor === nombre);
    if (propias.length === 0) continue;
    const instance = new Server({ name: nombre, version: app.getVersion() }, { capabilities: { tools: {} } });
    instance.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: propias.map(({ nombre: name, descripcion, esquema, soloLee = false }) => ({ name, description: descripcion, inputSchema: esquema, annotations: { readOnlyHint: soloLee } })),
    }));
    instance.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
      try {
        const { contenido, esError } = await conectores.llamar(nombre, params.name, params.arguments, signal);
        return {
          isError: esError,
          content: contenido.map((b) => (b.type === 'image' ? { type: 'image', data: b.source.data, mimeType: b.source.media_type } : { type: 'text', text: b.text })),
        };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error.message }] };
      }
    });
    salida[nombre] = { type: 'sdk', name: nombre, instance };
  }
  return salida;
}

function conectoresSdk(excluidos = []) {
  const config = datos.leerConfigMcp().mcpServers ?? {};
  const salida = {};
  for (const [nombre, servidor] of Object.entries(config)) {
    if (servidor.disabled || nombre === SERVIDOR_PROPIO || excluidos.includes(nombre)) continue;
    if (servidor.command) {
      salida[nombre] = {
        type: 'stdio',
        command: servidor.command,
        args: servidor.args ?? [],
        ...(servidor.env && Object.keys(servidor.env).length > 0 ? { env: servidor.env } : {}),
        ...(typeof servidor.cwd === 'string' && servidor.cwd ? { cwd: servidor.cwd } : {}),
      };
    } else if (servidor.url) {
      salida[nombre] = {
        type: servidor.type === 'sse' ? 'sse' : 'http',
        url: servidor.url,
        ...(servidor.headers && Object.keys(servidor.headers).length > 0 ? { headers: servidor.headers } : {}),
      };
    }
  }
  return salida;
}

function catalogoConectores(conectores) {
  const catalogo = new Map();
  for (const tool of conectores?.herramientas() ?? []) {
    const limpiar = (texto) => String(texto).replace(/[^A-Za-z0-9_-]/g, '_');
    const info = { servidor: tool.servidor, herramienta: tool.nombre, clave: tool.clavePermiso };
    for (const nombre of [
      tool.apiNombre,
      nombreApi(tool.servidor, tool.nombre),
      `mcp__${tool.servidor}__${tool.nombre}`,
      `mcp__${limpiar(tool.servidor)}__${limpiar(tool.nombre)}`,
      `mcp__${limpiar(tool.servidor)}__${tool.nombre}`,
    ]) catalogo.set(nombre, info);
  }
  return catalogo;
}

/* ---------- Armar el mensaje para el chat ---------- */

function textoHistorial(mensajes) {
  const piezas = [];
  for (const mensaje of mensajes) {
    if (mensaje.rol === 'user') {
      const adjuntos = (mensaje.adjuntos ?? []).map((a) => `[Adjunto: ${a.nombre} (${a.clase})]`).join(' ');
      const linea = [String(mensaje.texto ?? '').trim(), adjuntos].filter(Boolean).join(' ');
      if (linea) piezas.push(`Usuario: ${linea}`);
    } else {
      const texto = (mensaje.api ?? [])
        .filter((paso) => paso.role === 'assistant')
        .flatMap((paso) => paso.content ?? [])
        .filter((bloque) => bloque.type === 'text')
        .map((bloque) => bloque.text)
        .join('\n')
        .trim();
      if (texto) piezas.push(`Claude: ${texto}`);
    }
  }
  return piezas.join('\n\n');
}

function bloqueAdjuntoTexto(adjunto, limite = 80_000) {
  try {
    const contenido = datos.leerAdjunto(adjunto);
    if (adjunto.clase === 'texto') {
      const texto = contenido.toString('utf8');
      return `<archivo nombre="${adjunto.nombre}">\n${texto.length > limite ? `${texto.slice(0, limite)}\n[…recortado…]` : texto}\n</archivo>`;
    }
  } catch {
    return `[El archivo «${adjunto.nombre}» ya no está disponible]`;
  }
  return null;
}

function construirBloquesUsuario(chat, turno, proyecto) {
  const previos = apiClaude.recortar(chat, turno);
  const usuario = previos.at(-1);
  const anteriores = previos.slice(0, Math.max(0, previos.length - 1));
  const bloques = [];
  const secciones = [];

  if (proyecto?.archivos?.length) {
    let restante = 60_000;
    const partes = [];
    for (const archivo of proyecto.archivos) {
      if (restante <= 0) break;
      const texto = bloqueAdjuntoTexto(archivo, Math.min(restante, 20_000));
      if (!texto) continue;
      partes.push(texto);
      restante -= Math.min(texto.length, restante);
    }
    if (partes.length) secciones.push(`Archivos del proyecto:\n${partes.join('\n')}`);
  }

  let historial = textoHistorial(anteriores);
  const largo = chat.duet ? 30_000 : 80_000;
  if (historial.length > largo) historial = `[…historial recortado…]\n${historial.slice(-largo)}`;
  if (historial) secciones.push(`Historial de la conversación:\n${historial}`);
  if (secciones.length) bloques.push({ type: 'text', text: `<contexto>\n${secciones.join('\n\n')}\n</contexto>` });

  for (const adjunto of usuario?.adjuntos ?? []) {
    if (adjunto.clase === 'texto') {
      const texto = bloqueAdjuntoTexto(adjunto);
      if (texto) bloques.push({ type: 'text', text: texto });
      continue;
    }
    try {
      const contenido = datos.leerAdjunto(adjunto);
      const source = { type: 'base64', media_type: adjunto.tipo, data: contenido.toString('base64') };
      if (adjunto.clase === 'imagen') bloques.push({ type: 'image', source });
      else if (adjunto.clase === 'pdf') bloques.push({ type: 'document', title: adjunto.nombre, source });
    } catch {
      bloques.push({ type: 'text', text: `[El archivo «${adjunto.nombre}» ya no está disponible]` });
    }
  }

  const texto = String(usuario?.texto ?? '').trim();
  bloques.push({
    type: 'text',
    text: texto || (usuario?.adjuntos?.length ? 'El usuario envió archivos adjuntos sin texto. Revísalos y responde.' : '(mensaje vacío)'),
  });
  return bloques;
}

/* ---------- Responder un turno del chat con la suscripción ---------- */

// SOLO_LO_NUESTRO: sin `strictMcpConfig`, Claude Code suma los conectores de la cuenta de
// claude.ai con todas sus herramientas. Con muchos conectores eso superaba el millón de tokens
// por mensaje: gastaba cuota de más y el chat fallaba según cuáles llegaran a conectarse. Por eso
// van solo los que la persona eligió, y Claude busca sus herramientas cuando las necesita.
function herramientasBuiltin(ajustes) {
  if (ajustes.herramientas === 'ninguna') return [];
  const lista = [];
  if (ajustes.plugins.web) lista.push('WebSearch');
  if (ajustes.plugins.leer) lista.push('WebFetch');
  return lista;
}

// Los conectores de la cuenta tardan un momento en conectarse: sin esperar, Claude no los ve en el primer
// mensaje. Si alguno se demora, el mensaje sale igual.
async function esperarConectores(consulta, senal, tope = 10_000) {
  const hasta = Date.now() + tope;
  while (!senal.aborted && Date.now() < hasta) {
    const estados = await consulta.mcpServerStatus().catch(() => []);
    if (!estados.some(({ status }) => status === 'pending')) return;
    await new Promise((resolve) => { setTimeout(resolve, 250); });
  }
}

async function responder({ chat, turno, proyecto, ajustes, senal, alCambiar, alArtefacto, alBuscarChats, conectores, alPedirPermiso, propias: extras = [], extra, elegidos: pedidos }) {
  if (!buscarCli()) {
    const error = new Error('claude_no_encontrada');
    error.code = 'CLI_NO_ENCONTRADA';
    throw error;
  }
  const sdk = await cargarSdk();
  const plugins = ajustes.herramientas === 'ninguna'
    ? { web: false, leer: false, codigo: false, artefactos: false }
    : ajustes.plugins;
  const permitidas = herramientasBuiltin(ajustes);
  const propias = [];
  if (plugins.artefactos) propias.push(NOMBRE_ARTEFACTO, NOMBRE_EDITAR);
  for (const { name } of extras) propias.push(`mcp__${SERVIDOR_PROPIO}__${name}`);
  if (plugins.codigo) propias.push(NOMBRE_CODIGO);
  const elegidos = ajustes.herramientas === 'ninguna' ? null : pedidos;
  const deCuenta = elegidos?.conectores ?? {};
  const skills = elegidos?.skills ?? null;
  if (Object.keys(deCuenta).length) permitidas.push('ToolSearch');
  if (skills) permitidas.push('Skill');
  const allowedTools = [...permitidas, ...propias];
  const servidor = servidorPropio(sdk, { alArtefacto, propias: extras, alBuscarChats: ajustes.buscarChats && ajustes.herramientas !== 'ninguna' ? alBuscarChats : null, plugins });
  const conSesion = conectores?.conSesion() ?? [];
  const externos = ajustes.herramientas === 'ninguna' ? {} : { ...conectoresSdk(conSesion), ...(await puenteConectores(conectores, conSesion)) };
  const conChrome = ajustes.chromeChat && ajustes.herramientas !== 'ninguna' && !variante.distribuible;
  const mcpServers = { ...deCuenta, ...externos, ...(servidor ? { [SERVIDOR_PROPIO]: servidor } : {}) };
  const catalogo = catalogoConectores(conectores);

  const bloques = construirBloquesUsuario(chat, turno, proyecto);
  const mensajeUsuario = {
    type: 'user',
    message: { role: 'user', content: bloques },
    parent_tool_use_id: null,
    uuid: randomUUID(),
    client_composed: true,
  };

  const aborter = new AbortController();
  const alAbortar = () => aborter.abort();
  if (senal.aborted) aborter.abort();
  else senal.addEventListener('abort', alAbortar, { once: true });

  const canUseTool = async (toolName, input, options = {}) => {
    if (toolName.startsWith(`mcp__${SERVIDOR_PROPIO}__`)) return { behavior: 'allow', updatedInput: input ?? {} };
    if (['Skill', 'ToolSearch'].includes(toolName) && permitidas.includes(toolName)) return { behavior: 'allow', updatedInput: input ?? {} };
    // Una Skill puede tener más archivos: se leen los suyos y ninguno más.
    if (toolName === 'Read' && skills?.contiene(input?.file_path)) return { behavior: 'allow', updatedInput: input };
    if (!toolName.startsWith('mcp__')) return { behavior: 'deny', message: 'Esa herramienta no está disponible en el chat.' };
    let info = catalogo.get(toolName);
    if (!info) {
      const servidorNombre = options?.mcpServer?.name;
      const prefijo = `mcp__${String(servidorNombre).replace(/[^A-Za-z0-9_-]/g, '_')}__`;
      const resto = toolName.replace(/^mcp__/, '');
      const [servidorPorNombre, ...restoHerramienta] = resto.split('__');
      const servidor = servidorNombre ?? servidorPorNombre;
      const herramienta = servidorNombre && toolName.startsWith(prefijo)
        ? toolName.slice(prefijo.length)
        : restoHerramienta.join('__');
      if (servidor && herramienta) info = { servidor, herramienta, clave: `${servidor}:${herramienta}` };
    }
    if (!info) return { behavior: 'deny', message: 'Esa herramienta no está disponible.' };
    if (typeof alPedirPermiso !== 'function') return { behavior: 'deny', message: 'No se pueden autorizar herramientas en este contexto.' };
    const decision = await alPedirPermiso({
      clave: info.clave, servidor: info.servidor.replace(/^claude\.ai /, ''), herramienta: info.herramienta, entrada: input ?? {},
    });
    if (senal.aborted) return { behavior: 'deny', message: 'El usuario detuvo la respuesta.' };
    if (decision === 'denegar') return { behavior: 'deny', message: 'El usuario no autorizó esta acción.' };
    if (decision === 'espera') return { behavior: 'deny', message: apiClaude.ESPERA_PERMISO };
    return { behavior: 'allow', updatedInput: input ?? {} };
  };

  const opciones = {
    pathToClaudeCodeExecutable: buscarCli(),
    systemPrompt: apiClaude.instrucciones({
      proyecto, herramientas: ajustes.herramientas, plugins: ajustes.plugins,
      instruccionesPersonales: ajustes.instruccionesPersonales, apodo: ajustes.apodo, trabajo: ajustes.trabajo, extra,
    }),
    tools: skills ? [...permitidas, 'Read'] : permitidas, // `Read` no va en allowedTools: pasa por canUseTool
    allowedTools,
    ...(skills && {
      plugins: [{ type: 'local', path: skills.carpeta, skipMcpDiscovery: true }], skills: skills.nombres,
      settings: { disableSkillShellExecution: true }, settingsDelivery: 'argv',
    }),
    permissionMode: 'default',
    settingSources: [],
    mcpServers,
    strictMcpConfig: true, // ver SOLO_LO_NUESTRO
    // Clawst ya guarda el chat. Sin esto quedaría otra copia en ~/.claude/projects, incluso en
    // incógnito, y el importador la mostraría como una sesión de Código.
    persistSession: false,
    model: modeloAlias(ajustes.modelo),
    ...(ajustes.esfuerzo ? { effort: ajustes.esfuerzo } : {}),
    maxTurns: conChrome ? 60 : chat.duet || skills || Object.keys(deCuenta).length ? 30 : 12, // navegar lleva muchos pasos
    ...(conChrome && { extraArgs: { chrome: null } }),
    includePartialMessages: true,
    cwd: carpetaSandbox(),
    env: entorno(),
    abortController: aborter,
    canUseTool,
  };

  let parcial = [];
  let paso = null;
  let vioResultado = false;
  let resultadoConError = false;

  const nuevoPaso = () => {
    if (!paso) {
      paso = { role: 'assistant', content: [] };
      turno.api.push(paso);
    }
    return paso;
  };
  const medir = velocidad.medidor(turno);
  const visibleParcial = () => parcial.filter(Boolean).map(({ _json, ...resto }) => resto);

  try {
    let consulta = null;
    const entrada = (async function* () {
      if (Object.keys(deCuenta).length) await esperarConectores(consulta, senal);
      yield mensajeUsuario;
    })();
    consulta = sdk.query({ prompt: entrada, options: opciones });
    for await (const evento of consulta) {
      if (senal.aborted) break;
      if (evento.type === 'rate_limit_event') {
        uso.registrar(evento);
        continue;
      }
      if (evento.type === 'stream_event') {
        if (evento.parent_tool_use_id) continue;
        const ev = evento.event ?? {};
        medir(ev);
        if (ev.type === 'message_start') {
          parcial = [];
        } else if (ev.type === 'content_block_start') {
          const cb = ev.content_block ?? {};
          if (cb.type === 'text') parcial[ev.index] = { type: 'text', text: cb.text ?? '' };
          else if (cb.type === 'thinking') parcial[ev.index] = { type: 'thinking', thinking: cb.thinking ?? '' };
          else if (cb.type === 'tool_use') parcial[ev.index] = { type: 'tool_use', id: cb.id, name: nombreVisible(cb.name), input: {}, _json: '' };
          else parcial[ev.index] = null;
          nuevoPaso().content = visibleParcial();
          alCambiar();
        } else if (ev.type === 'content_block_delta') {
          const bloque = parcial[ev.index];
          const delta = ev.delta ?? {};
          if (!bloque) continue;
          if (delta.type === 'text_delta' && bloque.type === 'text') bloque.text += delta.text ?? '';
          else if (delta.type === 'thinking_delta' && bloque.type === 'thinking') bloque.thinking += delta.thinking ?? '';
          else if (delta.type === 'input_json_delta' && bloque.type === 'tool_use') bloque._json += delta.partial_json ?? '';
          if (paso) paso.content = visibleParcial();
          alCambiar();
        } else if (ev.type === 'content_block_stop') {
          const bloque = parcial[ev.index];
          if (bloque?.type === 'tool_use') {
            try { bloque.input = bloque._json ? JSON.parse(bloque._json) : {}; } catch { bloque.input = {}; }
            delete bloque._json;
            if (paso) paso.content = visibleParcial();
            alCambiar();
          }
        }
      } else if (evento.type === 'assistant') {
        if (evento.parent_tool_use_id) continue;
        const contenido = (evento.message?.content ?? []).map(mapearBloque).filter(Boolean);
        if (contenido.length === 0) continue;
        if (paso) {
          paso.content = contenido;
          paso = null;
        } else {
          turno.api.push({ role: 'assistant', content: contenido });
        }
        parcial = [];
        alCambiar();
      } else if (evento.type === 'user') {
        if (evento.parent_tool_use_id) continue;
        const content = evento.message?.content;
        if (!Array.isArray(content)) continue;
        const resultados = content.filter((bloque) => bloque?.type === 'tool_result');
        if (resultados.length > 0) {
          turno.api.push({ role: 'user', content: resultados });
          alCambiar();
        }
      } else if (evento.type === 'result') {
        vioResultado = true;
        const fallo = evento.is_error || evento.subtype !== 'success';
        turno.fin = fallo ? 'error' : 'end_turn';
        if (fallo) {
          resultadoConError = true;
          const subtipos = {
            error_max_turns: 'La suscripción alcanzó el máximo de turnos de herramientas.',
            error_max_budget_usd: 'La suscripción alcanzó el presupuesto máximo de esta consulta.',
            error_during_execution: 'Claude Code no pudo completar la tarea.',
          };
          turno.error = (typeof evento.result === 'string' && evento.result.trim() && explicarError(evento.result.trim()))
            || subtipos[evento.subtype]
            || `La suscripción de Claude terminó con error (${evento.subtype ?? 'desconocido'}).`;
        }
      }
    }
  } catch (error) {
    // Tras un resultado con error, el proceso sale con código 1: ese aviso genérico no puede
    // tapar el motivo real, que ya quedó en turno.error.
    if (!resultadoConError) throw error;
  } finally {
    senal.removeEventListener('abort', alAbortar);
  }

  if (senal.aborted) {
    const error = new Error('El usuario detuvo la respuesta.');
    error.name = 'AbortError';
    throw error;
  }
  if (!vioResultado && !turno.fin) {
    turno.fin = 'error';
    turno.error = 'La suscripción de Claude terminó sin devolver un resultado. Comprueba tu sesión con `claude auth login`.';
  }
}

/* ---------- Límites del plan en vivo ---------- */

const USO_VIGENTE = 60_000;
const ESPERA_USO = 20_000;
let usoEnCurso = null;

// Pide los límites actuales, igual que `/usage`. Abre Claude Code sin enviarle ningún
// mensaje, así que no gasta cuota. Sin `forzar`, reutiliza una consulta de hace menos de un minuto.
async function actualizarUso({ forzar = false } = {}) {
  const previo = uso.ver();
  if (!forzar && ['consulta', 'texto'].includes(previo?.fuente) && Date.now() - previo.recibido < USO_VIGENTE) return previo;
  usoEnCurso ??= consultarUso().finally(() => { usoEnCurso = null; });
  return usoEnCurso;
}

// Anthropic marca la consulta del SDK como experimental. Si falla o desaparece, se usa el comando
// `/usage`, que es público; y si también falla, quedan los avisos que llegan con cada respuesta.
let consultaRota = false;
let textoRoto = false;

async function consultarUso() {
  const estado = await asegurarEstado();
  if (!estado.activa) throw new Error('Iniciá sesión con tu suscripción en Configuración → Cuenta para ver los límites de tu plan.');
  let motivo = null;
  if (!consultaRota) {
    try {
      return await consultarUsoSdk();
    } catch (error) {
      motivo = error;
      console.error('[Uso] La consulta del SDK falló; pruebo con /usage:', error.message);
      if (error.code === 'SIN_CONSULTA') consultaRota = true;
      if (error.code === 'SIN_LIMITES') throw error;
    }
  }
  if (textoRoto) throw motivo ?? new Error('Esta versión de Claude Code no permite consultar los límites del plan.');
  try {
    return await consultarUsoTexto();
  } catch (error) {
    console.error('[Uso] /usage también falló:', error.message);
    throw motivo ?? error;
  }
}

async function consultarUsoTexto() {
  const { ok, stdout, stderr } = await correrCli(
    ['-p', '/usage', '--output-format', 'json', '--strict-mcp-config', '--no-session-persistence', '--setting-sources', ''],
    { timeout: 30_000, cwd: carpetaSandbox() },
  );
  let salida = null;
  try { salida = JSON.parse(stdout); } catch { /* se explica abajo */ }
  if (!ok || !salida) throw new Error(stderr.trim().slice(0, 300) || 'Claude Code no respondió al comando /usage.');
  // Si una versión futura lo tomara como un mensaje común, gastaría cuota: no se repite.
  if (salida.num_turns > 0 || salida.usage?.output_tokens > 0) {
    textoRoto = true;
    throw new Error('Esta versión de Claude Code no reconoce el comando /usage.');
  }
  return uso.registrarTexto(salida.result);
}

// Abre Claude Code sin mandarle ningún mensaje, le hace una consulta y lo cierra: no gasta cuota.
async function consultarSinMensaje(preguntar, { opciones = {}, espera = ESPERA_USO, tema }) {
  const sdk = await cargarSdk();
  const aborter = new AbortController();
  let soltar;
  const abierta = new Promise((resolve) => { soltar = resolve; });
  const consulta = sdk.query({
    prompt: (async function* () { await abierta; })(),
    options: {
      pathToClaudeCodeExecutable: buscarCli(),
      tools: [], mcpServers: {}, strictMcpConfig: true, settingSources: [], persistSession: false,
      cwd: carpetaSandbox(), env: entorno(), abortController: aborter, ...opciones,
    },
  });
  // Hay que leer la salida para que lleguen las respuestas; al cortar, termina con un error esperado.
  let caida = null;
  const lectura = (async () => { for await (const _evento of consulta) { /* no se envió ningún mensaje */ } })()
    .catch((error) => { caida = error; });
  let limite;
  try {
    return await Promise.race([
      preguntar(consulta),
      lectura.then(() => { throw caida ?? new Error(`Claude Code se cerró antes de informar ${tema}.`); }),
      new Promise((_resolve, reject) => {
        limite = setTimeout(() => reject(new Error(`Claude Code tardó demasiado en informar ${tema}.`)), espera);
      }),
    ]);
  } finally {
    clearTimeout(limite);
    soltar();
    aborter.abort();
  }
}

const consultarUsoSdk = () => consultarSinMensaje(async (consulta) => {
  // El SDK marca este método como experimental: si una versión futura lo cambia, se avisa.
  const pedir = consulta.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
  if (typeof pedir !== 'function') throw Object.assign(new Error('Esta versión de Claude Code no permite consultar los límites del plan.'), { code: 'SIN_CONSULTA' });
  return uso.registrarConsulta(await pedir.call(consulta, { skipBehaviors: true }));
}, { tema: 'los límites' });

// Los conectores que la persona agregó en su cuenta de Claude, con su estado. Se conectan de a poco:
// se espera a que terminen, y si alguno tarda se informa como está.
const conectoresCuenta = () => consultarSinMensaje(async (consulta) => {
  const hasta = Date.now() + 12_000;
  for (;;) {
    const lista = (await consulta.mcpServerStatus()).filter(({ scope }) => scope === 'claudeai');
    if (!lista.some(({ status }) => status === 'pending') || Date.now() > hasta) {
      return lista.map(({ name, status, tools, config }) => ({
        nombre: name.replace(/^claude\.ai /, ''), clave: name, estado: status,
        herramientas: (tools ?? []).map((tool) => ({ nombre: tool.name, soloLee: tool.annotations?.readOnly === true })),
        config: config?.type === 'claudeai-proxy' ? { type: config.type, url: config.url, id: config.id } : null,
      }));
    }
    await new Promise((resolve) => { setTimeout(resolve, 700); });
  }
}, { tema: 'tus conectores', espera: 25_000, opciones: { strictMcpConfig: false } });

// Los conectores que traen los plugins activos. Hace falta la configuración de la persona, que dice cuáles
// están activos; sus automatizaciones quedan apagadas.
const CON_PLUGINS = { strictMcpConfig: false, settingSources: ['user'], settings: { disableAllHooks: true }, settingsDelivery: 'argv' };
const PLUGIN = /^plugin:([^:]+):(.+)$/;
const verDePlugin = ({ name, status, tools, error, config }) => {
  const [, plugin, nombre] = PLUGIN.exec(name);
  return { clave: name, plugin, nombre, estado: status, error: error ?? null, lugar: config?.url ?? null, herramientas: (tools ?? []).map((tool) => tool.name) };
};
const esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const conectoresPlugins = () => consultarSinMensaje(async (consulta) => {
  const hasta = Date.now() + 15_000;
  for (;;) {
    const todos = await consulta.mcpServerStatus();
    if (!todos.some(({ status }) => status === 'pending') || Date.now() > hasta) return todos.filter(({ name }) => PLUGIN.test(name)).map(verDePlugin);
    await esperar(700);
  }
}, { tema: 'los conectores de tus plugins', espera: 30_000, opciones: CON_PLUGINS });

// Claude Code arma la dirección, recibe la vuelta del navegador y guarda la sesión él mismo: por acá no
// pasa ninguna clave. Hay que dejarlo abierto hasta que la persona termine.
const ESPERA_INGRESO = 5 * 60_000;
const conectarMcp = (clave, abrir, senal) => consultarSinMensaje(async (consulta) => {
  if (typeof consulta.mcpAuthenticate !== 'function') throw new Error('Esta versión de Claude Code no permite iniciar sesión desde Clawst. Usá /mcp en una terminal.');
  const estado = async () => (await consulta.mcpServerStatus()).find(({ name }) => name === clave);
  const empieza = Date.now();
  while ((await estado())?.status === 'pending' && Date.now() - empieza < 15_000) await esperar(500);
  const antes = await estado();
  if (!antes) throw new Error('Ese conector no está: fijate que su plugin esté activado.');
  if (antes.status === 'connected') return verDePlugin(antes);
  const pedido = await consulta.mcpAuthenticate(clave);
  if (pedido?.authUrl) {
    if (!/^https:\/\//i.test(pedido.authUrl)) throw new Error('El conector pidió abrir una dirección que no es segura.');
    await abrir(pedido.authUrl);
  }
  while (Date.now() - empieza < ESPERA_INGRESO) {
    if (senal.aborted) throw new Error('Cancelaste la conexión.');
    const ahora = await estado();
    if (ahora?.status === 'connected') return verDePlugin(ahora);
    await esperar(1000);
  }
  throw new Error('No llegó la confirmación. Si ya terminaste en el navegador, probá de nuevo.');
}, { tema: 'el inicio de sesión', espera: ESPERA_INGRESO + 20_000, opciones: CON_PLUGINS });

// Las Skills y los comandos que Claude Code ofrece en una carpeta. Lo que trae la carpeta se lee solo si
// la persona ya confía en ella.
const comandosCode = ({ carpeta, confiada }) => consultarSinMensaje((consulta) => consulta.supportedCommands(), {
  tema: 'sus comandos',
  opciones: { cwd: carpeta || carpetaSandbox(), tools: undefined, settingSources: confiada ? undefined : ['user'], settings: { disableAllHooks: true }, settingsDelivery: 'argv' },
});

/* ---------- Consultas simples: título y comparación de modelos ---------- */

// Con imágenes, el pedido va como un mensaje con varias partes.
async function* unMensaje(content) { yield { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null }; }

async function consultaSimple({ prompt, system, modelo, esfuerzo, maxTurns = 1, senal }) {
  if (!buscarCli()) {
    const error = new Error('claude_no_encontrada');
    error.code = 'CLI_NO_ENCONTRADA';
    throw error;
  }
  const sdk = await cargarSdk();
  const aborter = new AbortController();
  const alAbortar = () => aborter.abort();
  if (senal?.aborted) aborter.abort();
  else senal?.addEventListener('abort', alAbortar, { once: true });
  let resultado = null;
  try {
    for await (const evento of sdk.query({
      prompt: Array.isArray(prompt) ? unMensaje(prompt) : prompt,
      options: {
        pathToClaudeCodeExecutable: buscarCli(),
        systemPrompt: system,
        tools: [],
        allowedTools: [],
        permissionMode: 'dontAsk',
        settingSources: [],
        mcpServers: {},
        strictMcpConfig: true,
        persistSession: false,
        model: modeloAlias(modelo),
        ...(esfuerzo ? { effort: esfuerzo } : {}),
        maxTurns,
        includePartialMessages: false,
        cwd: carpetaSandbox(),
        env: entorno(),
        abortController: aborter,
      },
    })) {
      if (evento.type === 'rate_limit_event') {
        uso.registrar(evento);
        continue;
      }
      if (evento.type === 'result') {
        if (evento.subtype === 'success' && !evento.is_error) resultado = typeof evento.result === 'string' ? evento.result : '';
        else throw new Error(typeof evento.result === 'string' && evento.result.trim() ? evento.result : 'La consulta no terminó bien.');
      }
    }
  } finally {
    senal?.removeEventListener('abort', alAbortar);
  }
  if (senal?.aborted) {
    const error = new Error('El usuario detuvo la respuesta.');
    error.name = 'AbortError';
    throw error;
  }
  return resultado ?? '';
}

async function ponerTitulo(texto) {
  const respuesta = await consultaSimple({
    prompt: `<mensaje>\n${texto.slice(0, 2000)}\n</mensaje>`,
    system:
      'Escribe un título de 2 a 6 palabras para una conversación que empieza con el mensaje que está entre etiquetas, en ' +
      'el idioma de ese mensaje. No respondas al mensaje: devuelve solo el título, sin comillas ni punto final.',
    modelo: 'claude-haiku-5-5',
    esfuerzo: 'low',
    maxTurns: 1,
  });
  const titulo = respuesta.trim().split('\n')[0];
  return titulo ? titulo.slice(0, 80) : null;
}

// Una consulta suelta, sin herramientas ni historial: la usan los artefactos.
const preguntar = ({ texto, modelo, senal }) => consultaSimple({
  prompt: texto, system: 'Respondes a una página que te consulta por código. Entrega solo lo que pide, en el formato que pide.', modelo, esfuerzo: 'low', senal,
});

async function dueto({ modeloA, modeloB, texto, esfuerzo, senal }) {
  const pedir = async (modelo) => {
    try {
      const respuesta = await consultaSimple({
        prompt: texto,
        system:
          'Eres Claude, el asistente de Anthropic, dentro de una aplicación de escritorio. Responde en el idioma del usuario. ' +
          'Puedes usar Markdown. Otro modelo responde el mismo pedido para compararlos: da tu mejor ' +
          'respuesta de forma autónoma, sin mencionar al otro modelo salvo que sea útil.',
        modelo,
        esfuerzo,
        maxTurns: 1,
        senal,
      });
      const limpio = respuesta.trim();
      return limpio ? { ok: true, texto: limpio } : { ok: false, error: 'El modelo no devolvió texto.' };
    } catch (error) {
      if (senal?.aborted) throw error;
      return { ok: false, error: explicarError(error) };
    }
  };
  const [a, b] = await Promise.allSettled([pedir(modeloA), pedir(modeloB)]);
  const normal = (resultado) => resultado.status === 'fulfilled'
    ? resultado.value
    : { ok: false, error: explicarError(resultado.reason) };
  return { a: normal(a), b: normal(b) };
}

module.exports = {
  SERVIDOR_PROPIO, NOMBRE_ARTEFACTO, NOMBRE_CODIGO,
  buscarCli, correrCli, conectoresCuenta, conectoresPlugins, conectarMcp, comandosCode, consultarSinMensaje, puenteConectores, cargarSdk, refrescarEstado, asegurarEstado, estadoCached, explicarError, ejecutarJs,
  responder, ponerTitulo, preguntar, dueto, actualizarUso,
  cerrarSesion,
};
