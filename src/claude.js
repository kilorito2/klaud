// Conversación con la API de Claude: arma cada pedido, recibe la respuesta en vivo y
// atiende las herramientas.
const { app } = require('electron');
const { Anthropic, APIConnectionError, APIError, APIUserAbortError } = require('@anthropic-ai/sdk');
const datos = require('./datos');

const MODELOS = [
  { id: 'claude-fable-5-2', nombre: 'Fable 5.2', detalle: 'Para los problemas más difíciles' },
  { id: 'claude-opus-5-6', nombre: 'Opus 5.6', detalle: 'Para trabajo largo y complejo' },
  { id: 'claude-sonnet-5-6', nombre: 'Sonnet 5.6', detalle: 'Rápido e inteligente, para todos los días' },
  { id: 'claude-haiku-5-5', nombre: 'Haiku 5.5', detalle: 'El más rápido y económico' },
];
const ESFUERZOS = [
  { id: 'low', nombre: 'Bajo' },
  { id: 'medium', nombre: 'Medio' },
  { id: 'high', nombre: 'Alto' },
  { id: 'xhigh', nombre: 'Extra' },
  { id: 'max', nombre: 'Máximo' },
];

// Vueltas de herramientas por respuesta, para que nunca quede girando sin fin.
const VUELTAS = 12;

const ARTEFACTO = {
  name: 'crear_artefacto',
  description:
    'Muestra un artefacto en un panel al lado del chat y lo guarda en la biblioteca del usuario. Úsalo para contenido ' +
    'completo que se vaya a usar, guardar o editar: páginas y herramientas interactivas, documentos, gráficos SVG o ' +
    'archivos de código largos. No lo uses para respuestas cortas ni fragmentos de ejemplo. Para modificar uno que ya ' +
    'existe, repite su identificador y envía el contenido completo.',
  input_schema: {
    type: 'object',
    properties: {
      identificador: { type: 'string', description: 'Nombre corto y estable, en minúsculas y con guiones' },
      titulo: { type: 'string', description: 'Título breve para mostrar' },
      tipo: {
        type: 'string',
        enum: ['html', 'svg', 'markdown', 'codigo'],
        description:
          'html es una página completa en un solo archivo, con su CSS y JavaScript adentro: no tiene acceso a internet, ' +
          'así que no puede cargar librerías, fuentes ni imágenes externas',
      },
      lenguaje: { type: 'string', description: 'Lenguaje de programación, solo para el tipo codigo' },
      contenido: { type: 'string', description: 'El contenido completo' },
    },
    required: ['identificador', 'titulo', 'tipo', 'contenido'],
  },
};

const BUSCAR_CHATS = {
  name: 'buscar_chats',
  description:
    'Busca en las conversaciones anteriores del usuario guardadas en esta computadora. Úsala cuando el usuario se refiera a ' +
    'algo que ya hablaron o cuando ese contexto ayude a responder. Devuelve título, fecha y fragmentos.',
  input_schema: {
    type: 'object',
    properties: {
      consulta: { type: 'string', description: 'Palabras clave del tema, separadas por espacios. Vacía: los chats más recientes' },
    },
    required: ['consulta'],
  },
};

function crearCliente(apiKey) {
  // La otra dirección es solo para las pruebas, que usan un servidor local.
  const pruebas = app.isPackaged ? undefined : process.env.RUSTY_API_URL;
  return new Anthropic({ apiKey, baseURL: pruebas || 'https://api.anthropic.com' });
}

/* ---------- Armado del pedido ---------- */

function bloqueAdjunto(adjunto) {
  let contenido;
  try {
    contenido = datos.leerAdjunto(adjunto);
  } catch {
    return { type: 'text', text: `[El archivo «${adjunto.nombre}» ya no está disponible]` };
  }
  if (adjunto.clase === 'texto') {
    return {
      type: 'document',
      title: adjunto.nombre,
      source: { type: 'text', media_type: 'text/plain', data: contenido.toString('utf8') },
    };
  }
  const source = { type: 'base64', media_type: adjunto.tipo, data: contenido.toString('base64') };
  return adjunto.clase === 'pdf' ? { type: 'document', title: adjunto.nombre, source } : { type: 'image', source };
}

// Deja una respuesta anterior lista para reenviarla: sin el razonamiento, y sin las
// llamadas a herramientas que quedaron sin resultado porque se cortó a la mitad.
function limpiar(pasos) {
  const respondidas = new Set(pasos.flatMap(({ content }) => content.map((bloque) => bloque.tool_use_id)));
  const sirve = (bloque) => {
    if (bloque.type === 'thinking' || bloque.type === 'redacted_thinking') return false;
    if (bloque.type === 'text') return bloque.text.trim() !== '';
    if (bloque.type === 'tool_use' || bloque.type === 'server_tool_use') return respondidas.has(bloque.id);
    return true;
  };
  return pasos
    .map(({ role, content }) => ({ role, content: content.filter(sirve) }))
    .filter(({ content }) => content.length > 0);
}

function historial(mensajes, proyecto) {
  const salida = mensajes.flatMap((mensaje) => {
    if (mensaje.rol === 'assistant') return limpiar(mensaje.api);
    const content = mensaje.adjuntos.map(bloqueAdjunto);
    if (mensaje.texto) content.push({ type: 'text', text: mensaje.texto });
    return [{ role: 'user', content }];
  });
  if (proyecto?.archivos.length) salida[0].content.unshift(...proyecto.archivos.map(bloqueAdjunto));
  return salida;
}

function instrucciones({ proyecto, herramientas, plugins, instruccionesPersonales, apodo, trabajo }) {
  const fecha = new Date().toLocaleDateString('es', { dateStyle: 'full' });
  const partes = [
    `Eres Claude, el asistente de Anthropic, dentro de una aplicación de escritorio. Hoy es ${fecha}. Responde en el ` +
      'idioma del usuario. Puedes usar Markdown.',
  ];
  if (herramientas === 'web' && plugins.web) partes.push('El usuario pidió que busques en la web antes de responder.');
  if (herramientas !== 'ninguna' && plugins.codigo) {
    partes.push(
      'El usuario no puede descargar los archivos que generes al ejecutar código: entrega el resultado en la respuesta' +
        (plugins.artefactos ? ' o en un artefacto.' : '.'),
    );
  }
  if (proyecto) {
    partes.push(`Esta conversación es parte del proyecto «${proyecto.nombre}». ${proyecto.descripcion}`.trim());
    if (proyecto.instrucciones) {
      partes.push(`Instrucciones del usuario para el proyecto:\n<instrucciones>\n${proyecto.instrucciones}\n</instrucciones>`);
    }
    if (proyecto.archivos.length) partes.push('Los archivos del proyecto están al comienzo de la conversación.');
  }
  if (apodo) partes.push(`El usuario quiere que lo llames «${apodo}».`);
  if (trabajo) partes.push(`Trabajo del usuario: ${trabajo}. Tenelo en cuenta solo si viene al caso.`);
  if (typeof instruccionesPersonales === 'string' && instruccionesPersonales.trim()) {
    partes.push(`Instrucciones personales del usuario (tenelas en cuenta en todas las conversaciones):\n<instrucciones_personales>\n${instruccionesPersonales.trim().slice(0, 12_000)}\n</instrucciones_personales>`);
  }
  return partes.join('\n\n');
}

function listaHerramientas({ herramientas, plugins, conectores, buscarChats }) {
  if (herramientas === 'ninguna') return [];
  const lista = [];
  // Llamadas directas: funcionan igual en todos los modelos y se puede mostrar cada una.
  const allowed_callers = ['direct'];
  if (plugins.web) lista.push({ type: 'web_search_20260318', name: 'web_search', max_uses: 6, allowed_callers });
  if (plugins.leer) {
    lista.push({ type: 'web_fetch_20260318', name: 'web_fetch', max_uses: 6, max_content_tokens: 40000, allowed_callers });
  }
  if (plugins.codigo) lista.push({ type: 'code_execution_20260120', name: 'code_execution' });
  if (plugins.artefactos) lista.push(ARTEFACTO);
  if (buscarChats) lista.push(BUSCAR_CHATS);
  // Herramientas de los conectores MCP configurados (servidores locales por stdio).
  for (const tool of conectores?.herramientas() ?? []) {
    lista.push({
      name: tool.apiNombre,
      description: `${tool.descripcion || tool.nombre} (conector ${tool.servidor})`,
      input_schema: tool.esquema,
    });
  }
  return lista;
}

/* ---------- Respuesta ---------- */

function atenderArtefacto(bloque, alCrearArtefacto) {
  const resultado = { type: 'tool_result', tool_use_id: bloque.id };
  const { identificador, titulo, tipo, contenido } = bloque.input ?? {};
  const completo = [identificador, titulo, contenido].every((valor) => typeof valor === 'string' && valor !== '');
  if (bloque.name !== ARTEFACTO.name || !completo || !ARTEFACTO.input_schema.properties.tipo.enum.includes(tipo)) {
    return { ...resultado, is_error: true, content: 'Faltan datos: revisa identificador, titulo, tipo y contenido.' };
  }
  alCrearArtefacto(bloque.input);
  return { ...resultado, content: 'El artefacto ya se muestra al usuario.' };
}

async function atenderHerramienta(bloque, { alCrearArtefacto, alBuscarChats, conectores, alPedirPermiso, senal }) {
  if (bloque.name === ARTEFACTO.name) return atenderArtefacto(bloque, alCrearArtefacto);
  if (bloque.name === BUSCAR_CHATS.name) return { type: 'tool_result', tool_use_id: bloque.id, content: alBuscarChats(bloque.input?.consulta) };
  const resultado = { type: 'tool_result', tool_use_id: bloque.id };
  const tool = conectores?.buscar(bloque.name);
  if (!tool) return { ...resultado, is_error: true, content: 'Esa herramienta ya no está disponible.' };
  try {
    const decision = await alPedirPermiso({
      clave: tool.clavePermiso, servidor: tool.servidor, herramienta: tool.nombre, entrada: bloque.input ?? {},
    });
    if (senal?.aborted) {
      const error = new Error('El usuario detuvo la respuesta.');
      error.name = 'AbortError';
      throw error;
    }
    if (decision === 'denegar') return { ...resultado, is_error: true, content: 'El usuario no autorizó esta acción.' };
    const llamada = await conectores.llamar(tool.servidor, tool.nombre, bloque.input ?? {}, senal);
    return { ...resultado, content: llamada.contenido, ...(llamada.esError && { is_error: true }) };
  } catch (error) {
    if (senal?.aborted || error?.name === 'AbortError') {
      const cancelado = new Error('El usuario detuvo la respuesta.');
      cancelado.name = 'AbortError';
      throw cancelado;
    }
    return { ...resultado, is_error: true, content: `La herramienta falló: ${error.message}` };
  }
}

// Completa turno.api (los mensajes tal como los maneja la API) mientras llega la respuesta.
async function responder({ clave, chat, turno, proyecto, ajustes, senal, alCambiar, alCrearArtefacto, alBuscarChats, conectores, alPedirPermiso }) {
  const cliente = crearCliente(clave);
  const previos = historial(chat.mensajes.slice(0, chat.mensajes.indexOf(turno)), proyecto);
  let container;

  for (let vuelta = 0; vuelta < VUELTAS; vuelta += 1) {
    const tools = listaHerramientas({ ...ajustes, conectores });
    const messages = [...previos, ...turno.api];
    const paso = { role: 'assistant', content: [] };
    turno.api.push(paso);
    try {
      const stream = cliente.messages.stream(
        {
          model: turno.modelo,
          max_tokens: 64000,
          system: instrucciones({ proyecto, ...ajustes }),
          messages,
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: turno.esfuerzo },
          cache_control: { type: 'ephemeral' },
          ...(tools.length > 0 && { tools }),
          ...(container && { container }),
        },
        { signal: senal },
      );
      stream.on('streamEvent', (_evento, parcial) => {
        paso.content = parcial.content;
        alCambiar();
      });
      const respuesta = await stream.finalMessage();
      paso.content = respuesta.content;
      container = respuesta.container?.id ?? container;

      if (respuesta.stop_reason === 'tool_use') {
        const llamadas = respuesta.content.filter((bloque) => bloque.type === 'tool_use');
        const resultados = [];
        for (const bloque of llamadas) {
          resultados.push(await atenderHerramienta(bloque, { alCrearArtefacto, alBuscarChats, conectores, alPedirPermiso, senal }));
        }
        turno.api.push({ role: 'user', content: resultados });
        alCambiar();
      } else if (respuesta.stop_reason !== 'pause_turn') {
        turno.fin = respuesta.stop_reason;
        return;
      }
    } finally {
      if (paso.content.length === 0) turno.api.splice(turno.api.indexOf(paso), 1);
    }
  }
  turno.fin = 'vueltas';
}

async function ponerTitulo(clave, texto) {
  const respuesta = await crearCliente(clave).messages.create({
    model: 'claude-haiku-5-5',
    max_tokens: 200,
    thinking: { type: 'disabled' },
    output_config: { effort: 'low' },
    system:
      'Escribe un título de 2 a 6 palabras para una conversación que empieza con el mensaje que está entre etiquetas, en ' +
      'el idioma de ese mensaje. No respondas al mensaje: devuelve solo el título, sin comillas ni punto final.',
    messages: [{ role: 'user', content: `<mensaje>\n${texto.slice(0, 2000)}\n</mensaje>` }],
  });
  const titulo = respuesta.content.find((bloque) => bloque.type === 'text')?.text.trim().split('\n')[0];
  return respuesta.stop_reason === 'end_turn' && titulo ? titulo.slice(0, 80) : null;
}

// Pide la lista de modelos, que no tiene costo, para saber si la clave sirve.
const probarClave = (clave) => crearCliente(clave).models.list({ limit: 1 });

// Claude Duet: dos modelos responden a la vez al mismo pedido, para comparar enfoques.
async function dueto({ clave, modeloA, modeloB, texto, esfuerzo, senal }) {
  const cliente = crearCliente(clave);
  const pedir = (modelo) => cliente.messages.create(
    {
      model: modelo,
      max_tokens: 8192,
      system:
        'Eres Claude, el asistente de Anthropic, dentro de una aplicación de escritorio. Responde en el idioma del usuario. ' +
        'Puedes usar Markdown. Estás participando en un "dúo" junto a otro modelo que responde el mismo pedido: da tu mejor ' +
        'respuesta de forma autónoma, sin mencionar al otro modelo salvo que sea útil.',
      messages: [{ role: 'user', content: texto }],
      thinking: { type: 'disabled' },
      ...(esfuerzo && { output_config: { effort: esfuerzo } }),
    },
    { signal: senal },
  );
  const extraer = (resultado) => {
    if (resultado.status !== 'fulfilled') return { ok: false, error: explicarError(resultado.reason) };
    const respuesta = resultado.value;
    const salida = respuesta.content.filter((bloque) => bloque.type === 'text').map((bloque) => bloque.text).join('\n').trim();
    return salida ? { ok: true, texto: salida } : { ok: false, error: 'El modelo no devolvió texto.' };
  };
  const [a, b] = await Promise.allSettled([pedir(modeloA), pedir(modeloB)]);
  return { a: extraer(a), b: extraer(b) };
}

function explicarError(error) {
  if (error instanceof APIConnectionError) return 'No pude conectarme con Claude. Revisa tu conexión a internet.';
  if (!(error instanceof APIError)) return `Algo falló en la app: ${error.message}`;
  const detalle = error.error?.error?.message ?? error.message;
  if (error.status === 402 || /credit balance/i.test(detalle)) {
    return 'Tu cuenta de la API no tiene saldo. Puedes cargarlo en platform.claude.com, en la sección de facturación.';
  }
  if (error.status === 401) return 'La clave de la API no es válida. Cámbiala en Configuración.';
  if (error.status === 403) return `Tu clave no tiene permiso para esto: ${detalle}`;
  if (error.status === 413) return 'El mensaje es demasiado grande. Prueba con menos archivos o más chicos.';
  if (error.status === 429) return 'Llegaste al límite de uso de tu cuenta de la API. Espera un momento y reintenta.';
  if (error.status >= 500) return 'Los servidores de Claude están sobrecargados o con problemas. Reintenta en un momento.';
  return `Claude no aceptó el pedido: ${detalle}`;
}

const fueCancelado = (error) => error instanceof APIUserAbortError || error?.name === 'AbortError' || error?.name === 'APIUserAbortError';

module.exports = {
  MODELOS, ESFUERZOS, ARTEFACTO, BUSCAR_CHATS, instrucciones,
  responder, ponerTitulo, probarClave, explicarError, fueCancelado, dueto,
};
