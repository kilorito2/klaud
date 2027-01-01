// Importación de datos de Claude a Clawst.
//  - Local: sesiones de Claude Code (historial completo + títulos de Claude Desktop), conectores
//    MCP locales e instrucciones de ~/.claude/CLAUDE.md.
//  - Nube: lee el ZIP oficial de «Exportar datos» de Claude (conversations.json, projects.json)
//    y lo convierte a chats y proyectos de Clawst. Busca el ZIP en Descargas y lo importa solo.
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const AdmZip = require('adm-zip');
const datos = require('./datos');
const codigo = require('./codigo');

let raiz = null;
let avisar = null;
let avisarCambio = null;
let estado = null;
let temporizadores = [];
let vigilancia = null;
let migracionEnCurso = null;
let importEnCurso = null;
const cacheZips = new Map();

/* ---------- Utilidades ---------- */

function idDeterminista(prefijo, valor) {
  const hash = createHash('sha256').update(`${prefijo}:${valor}`).digest('hex');
  const variante = (8 + (parseInt(hash[16], 16) & 3)).toString(16);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-${variante}${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function fechaMs(valor) {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor < 1e12 ? valor * 1000 : valor;
  if (typeof valor === 'string') {
    const t = Date.parse(valor);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

const carpetaDescargas = () => process.env.RUSTY_DOWNLOADS_DIR || path.join(os.homedir(), 'Downloads');

function archivoEstado() {
  return path.join(raiz, 'claude-import.json');
}

function leerEstado() {
  try {
    const leido = JSON.parse(fs.readFileSync(archivoEstado(), 'utf8'));
    return { sesionesVistas: [], exports: {}, instruccionesImportadas: false, ultimoLocal: null, ultimoExport: null, ...leido };
  } catch {
    return { sesionesVistas: [], exports: {}, instruccionesImportadas: false, ultimoLocal: null, ultimoExport: null };
  }
}

function guardarEstado() {
  try {
    fs.mkdirSync(raiz, { recursive: true });
    fs.writeFileSync(archivoEstado(), JSON.stringify(estado), 'utf8');
  } catch {
    // No es crítico: se reintenta en la próxima pasada.
  }
}

/* ---------- Datos locales de Claude ---------- */

function carpetaClaudeDesktop() {
  if (process.env.RUSTY_CLAUDE_DESKTOP_DIR && fs.existsSync(process.env.RUSTY_CLAUDE_DESKTOP_DIR)) {
    return process.env.RUSTY_CLAUDE_DESKTOP_DIR;
  }
  const bases = process.platform === 'win32'
    ? [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Claude-Data')]
    : process.platform === 'darwin'
      ? [path.join(os.homedir(), 'Library', 'Application Support', 'Claude')]
      : [path.join(os.homedir(), '.config', 'Claude')];
  for (const base of bases) {
    if (fs.existsSync(path.join(base, 'claude_desktop_config.json'))) return base;
    try {
      for (const entrada of fs.readdirSync(base, { withFileTypes: true })) {
        if (!entrada.isDirectory() || !entrada.name.toLowerCase().startsWith('claude')) continue;
        const candidata = path.join(base, entrada.name);
        if (fs.existsSync(path.join(candidata, 'claude_desktop_config.json'))) return candidata;
      }
    } catch {
      // Esa carpeta no existe en este sistema.
    }
  }
  try {
    const vieja = path.join(process.env.APPDATA || '', 'Claude');
    if (fs.existsSync(path.join(vieja, 'claude_desktop_config.json'))) return vieja;
  } catch {
    // Sin carpeta antigua.
  }
  return null;
}

function leerJson(rutaArchivo, siFalta = null) {
  try {
    return JSON.parse(fs.readFileSync(rutaArchivo, 'utf8'));
  } catch {
    return siFalta;
  }
}

function configuracionClaudeDesktop() {
  const carpeta = carpetaClaudeDesktop();
  return carpeta ? leerJson(path.join(carpeta, 'claude_desktop_config.json'), null) : null;
}

function configuracionClaudeCode() {
  return leerJson(path.join(os.homedir(), '.claude.json'), null);
}

function leerClaudeMd() {
  try {
    return fs.readFileSync(path.join(os.homedir(), '.claude', 'CLAUDE.md'), 'utf8');
  } catch {
    return '';
  }
}

// Títulos de sesiones que la app oficial de Claude Desktop guarda para sus sesiones de Code.
function titulosClaudeCode() {
  const porTiempo = new Map();
  const carpeta = carpetaClaudeDesktop();
  const raizSesiones = carpeta ? path.join(carpeta, 'claude-code-sessions') : null;
  if (!raizSesiones || !fs.existsSync(raizSesiones)) return new Map();
  recorrerFechas(raizSesiones, 1, porTiempo);
  return new Map([...porTiempo.entries()].map(([cliId, { titulo }]) => [cliId, titulo]));
}

function recorrerFechas(carpetaActual, nivel, resultado) {
  let entradas;
  try { entradas = fs.readdirSync(carpetaActual, { withFileTypes: true }); } catch { return; }
  for (const entrada of entradas) {
    const completa = path.join(carpetaActual, entrada.name);
    if (entrada.isDirectory()) {
      if (nivel < 4) recorrerFechas(completa, nivel + 1, resultado);
    } else if (entrada.isFile() && /^local_.*\.json$/i.test(entrada.name)) {
      const meta = leerJson(completa, null);
      const cliId = meta?.cliSessionId;
      const titulo = typeof meta?.title === 'string' ? meta.title.trim() : '';
      if (!cliId || !titulo) continue;
      const cuando = fechaMs(meta.lastActivityAt) ?? 0;
      const previo = resultado.get(cliId);
      if (!previo || cuando >= previo.cuando) resultado.set(cliId, { titulo, cuando });
    }
  }
}

/* ---------- Migración local ---------- */

// Lo que se puede traer. `estado.omitir` guarda lo que la persona no quiso: el arranque no lo importa.
const PARTES = ['sesiones', 'conectores', 'instrucciones', 'export'];
const LOCALES = PARTES.slice(0, 3);
const permitidas = () => PARTES.filter((parte) => !(estado.omitir ?? []).includes(parte));

// Conectores MCP de Claude Desktop y Claude Code (globales y por proyecto).
function conectoresLocales() {
  const cc = configuracionClaudeCode();
  const de = (servidores, fuente) => Object.entries(servidores ?? {}).map(([nombre, config]) => ({ nombre, config, fuente }));
  return [
    ...de(configuracionClaudeDesktop()?.mcpServers, 'Claude Desktop'), ...de(cc?.mcpServers, 'Claude Code'),
    ...Object.values(cc?.projects ?? {}).flatMap((proyecto) => de(proyecto?.mcpServers, 'Claude Code (proyecto)')),
  ];
}

// Qué hay para traer, sin traer nada.
function revisar() {
  const ya = datos.leerConfigMcp().mcpServers ?? {};
  const nuevos = conectoresLocales().filter(({ nombre, config }) => !(nombre in ya) && (typeof config?.command === 'string' || typeof config?.url === 'string'));
  return {
    sesiones: codigo.cuantasPorImportar(new Set(estado.sesionesVistas ?? [])),
    conectores: [...new Set(nuevos.map(({ nombre }) => nombre))],
    instrucciones: Boolean(leerClaudeMd().trim()) && !String(datos.verAjustes().instruccionesPersonales ?? '').trim(),
    export: Boolean(buscarExportEnDescargas()),
  };
}

async function migrarLocal({ auto = true, partes = LOCALES } = {}) {
  if (!estado) estado = leerEstado();
  if (migracionEnCurso) return migracionEnCurso;
  migracionEnCurso = (async () => {
    const resultado = { tipo: 'local', sesiones: 0, titulos: 0, conectores: [], remotosOmitidos: [], instrucciones: false };

    // 1) Sesiones de Claude Code: importa todas las que falten (historial completo) y aplica títulos oficiales.
    if (partes.includes('sesiones')) try {
      const titulos = titulosClaudeCode();
      const vistas = new Set(estado.sesionesVistas ?? []);
      for (const sesion of codigo.verTodo().sesiones) if (sesion.cliId) vistas.add(sesion.cliId);
      const importadas = await codigo.importarTodasCli({ saltar: vistas, titulos });
      resultado.sesiones = importadas.length;
      for (const cliId of importadas) vistas.add(cliId);
      for (const sesion of codigo.verTodo().sesiones) if (sesion.cliId) vistas.add(sesion.cliId);
      resultado.titulos = codigo.aplicarTitulosOficiales(titulos);
      estado.sesionesVistas = [...vistas];
    } catch (error) {
      resultado.errorSesiones = error.message;
    }

    // 2) Conectores MCP locales: Claude Desktop + Claude Code (globales y por proyecto).
    if (partes.includes('conectores')) try {
      const candidatos = conectoresLocales();
      const actual = datos.leerConfigMcp();
      const servidores = { ...(actual.mcpServers ?? {}) };
      const omitidos = new Set();
      let agregados = 0;
      for (const { nombre, config, fuente } of candidatos) {
        if (!config || typeof config !== 'object' || nombre in servidores) continue;
        if (typeof config.command !== 'string' && typeof config.url !== 'string') {
          // Entradas sin comando ni URL: no hay forma de iniciarlas.
          omitidos.add(nombre);
          continue;
        }
        servidores[nombre] = JSON.parse(JSON.stringify(config));
        resultado.conectores.push(`${nombre} (${fuente})`);
        agregados += 1;
      }
      if (agregados > 0) datos.guardarConfigMcp({ mcpServers: servidores });
      resultado.remotosOmitidos = [...omitidos];
    } catch (error) {
      resultado.errorConectores = error.message;
    }

    // 3) Instrucciones personales de Claude Code (solo si Clawst no tiene unas propias).
    if (partes.includes('instrucciones')) try {
      const ajustes = datos.verAjustes();
      if (!estado.instruccionesImportadas && !String(ajustes.instruccionesPersonales ?? '').trim()) {
        const markdown = leerClaudeMd().trim();
        if (markdown) {
          datos.cambiarAjustes({ instruccionesPersonales: markdown.slice(0, 12_000) });
          resultado.instrucciones = true;
        }
      }
      estado.instruccionesImportadas = true;
    } catch (error) {
      resultado.errorInstrucciones = error.message;
    }

    resultado.fecha = Date.now();
    estado.ultimoLocal = resultado;
    guardarEstado();
    const huboCambios = resultado.sesiones > 0 || resultado.titulos > 0 || resultado.conectores.length > 0 || resultado.instrucciones;
    if (huboCambios) {
      try { avisarCambio?.(); } catch { /* nada */ }
      if (auto) { try { avisar?.('claude:importado', resultado); } catch { /* nada */ } }
    }
    return resultado;
  })();
  try {
    return await migracionEnCurso;
  } finally {
    migracionEnCurso = null;
  }
}

/* ---------- Export oficial de Claude (ZIP) ---------- */

function normalizarLista(valor, claves) {
  if (Array.isArray(valor)) return valor;
  if (valor && typeof valor === 'object') {
    for (const clave of claves) if (Array.isArray(valor[clave])) return valor[clave];
    const valores = Object.values(valor).filter((v) => v && typeof v === 'object');
    if (valores.length > 0) return valores;
  }
  return [];
}

function bloquesOficiales(mensaje) {
  const bloques = [];
  const contenido = mensaje.content;
  if (Array.isArray(contenido)) {
    for (const bloque of contenido) {
      if (!bloque || typeof bloque !== 'object') continue;
      if (bloque.type === 'text' && typeof bloque.text === 'string') {
        if (bloque.text) bloques.push({ type: 'text', text: bloque.text });
      } else if (bloque.type === 'thinking' && typeof bloque.thinking === 'string' && bloque.thinking) {
        bloques.push({ type: 'thinking', thinking: bloque.thinking });
      } else if (bloque.type === 'tool_use' || bloque.type === 'server_tool_use') {
        bloques.push({
          type: 'tool_use', id: bloque.id ?? randomUUID(), name: bloque.name ?? 'herramienta',
          input: bloque.input && typeof bloque.input === 'object' ? bloque.input : {},
        });
      } else if (bloque.type === 'tool_result' || (typeof bloque.type === 'string' && bloque.type.endsWith('_tool_result'))) {
        let salida = '';
        if (typeof bloque.content === 'string') salida = bloque.content;
        else if (Array.isArray(bloque.content)) {
          salida = bloque.content.map((parte) => parte?.type === 'text' ? parte.text : `[${parte?.type ?? 'contenido'}]`).join('\n');
        } else if (bloque.content && typeof bloque.content === 'object') {
          salida = [bloque.content.stdout, bloque.content.stderr].filter(Boolean).join('\n') || JSON.stringify(bloque.content).slice(0, 2000);
        }
        bloques.push({
          type: 'tool_result', tool_use_id: bloque.tool_use_id ?? bloque.id ?? '',
          content: String(salida).slice(0, 20_000), ...(bloque.is_error && { is_error: true }),
        });
      } else if (bloque.type === 'image') {
        bloques.push({ type: 'text', text: '[imagen adjunta]' });
      } else if (typeof bloque.text === 'string' && bloque.text.trim()) {
        bloques.push({ type: 'text', text: bloque.text });
      }
    }
  }
  if (bloques.length === 0 && typeof mensaje.text === 'string' && mensaje.text.trim()) {
    bloques.push({ type: 'text', text: mensaje.text });
  }
  return bloques;
}

function textoAdjuntosOficiales(mensaje) {
  const lista = [
    ...(Array.isArray(mensaje.attachments) ? mensaje.attachments : []),
    ...(Array.isArray(mensaje.files) ? mensaje.files : []),
  ];
  const partes = [];
  for (const archivo of lista) {
    if (!archivo || typeof archivo !== 'object') continue;
    const nombre = String(archivo.file_name || archivo.filename || archivo.name || 'archivo').replace(/"/g, '');
    const extraido = archivo.extracted_content ?? archivo.extractedContent ?? (typeof archivo.content === 'string' ? archivo.content : '');
    if (typeof extraido === 'string' && extraido.trim()) {
      partes.push(`<archivo nombre="${nombre}">\n${extraido.slice(0, 6000)}\n</archivo>`);
    } else {
      partes.push(`[Archivo adjunto: ${nombre}]`);
    }
  }
  return partes.join('\n');
}

function convertirMensajesOficiales(lista, modelo) {
  const salida = [];
  let actual = null;
  const cerrar = () => {
    if (actual) {
      actual.fin = 'end_turn';
      salida.push(actual);
      actual = null;
    }
  };
  const nuevoAsistente = () => {
    actual = { rol: 'assistant', modelo: modelo ?? 'claude', esfuerzo: '', api: [], fin: null };
    return actual;
  };
  for (const mensaje of Array.isArray(lista) ? lista : []) {
    if (!mensaje || typeof mensaje !== 'object') continue;
    const esHumano = mensaje.sender === 'human' || mensaje.sender === 'user' || mensaje.role === 'user';
    const bloques = bloquesOficiales(mensaje);
    if (esHumano) {
      const resultados = bloques.filter((bloque) => bloque.type === 'tool_result');
      const resto = bloques.filter((bloque) => bloque.type !== 'tool_result');
      let texto = resto.filter((bloque) => bloque.type === 'text').map((bloque) => bloque.text).join('\n\n').trim();
      const adjuntos = textoAdjuntosOficiales(mensaje);
      if (adjuntos) texto = [texto, adjuntos].filter(Boolean).join('\n\n');
      if (resultados.length > 0) (actual ?? nuevoAsistente()).api.push({ role: 'user', content: resultados });
      if (texto) {
        cerrar();
        salida.push({ rol: 'user', texto, adjuntos: [] });
      }
    } else {
      const resultados = bloques.filter((bloque) => bloque.type === 'tool_result');
      const contenido = bloques.filter((bloque) => bloque.type !== 'tool_result');
      if (resultados.length > 0) (actual ?? nuevoAsistente()).api.push({ role: 'user', content: resultados });
      if (contenido.length > 0) (actual ?? nuevoAsistente()).api.push({ role: 'assistant', content: contenido });
    }
  }
  cerrar();
  return salida;
}

function importarProyectosOficiales(proyectosOficiales) {
  const mapa = new Map();
  let importados = 0;
  let actualizados = 0;
  let existentes = 0;
  let documentos = 0;
  for (const proyecto of proyectosOficiales) {
    if (!proyecto || typeof proyecto !== 'object') continue;
    const uuid = String(proyecto.uuid ?? proyecto.id ?? '').trim();
    if (!uuid) continue;
    const id = idDeterminista('claude-project', uuid);
    mapa.set(uuid, id);
    const existente = datos.proyectos.get(id);
    const cuando = fechaMs(proyecto.updated_at) ?? fechaMs(proyecto.created_at) ?? Date.now();
    if (existente) {
      existentes += 1;
      if (existente.origen !== 'claude-export' || existente.modificado >= cuando) continue;
    }
    const archivos = [];
    for (const documento of Array.isArray(proyecto.docs) ? proyecto.docs : []) {
      const nombre = documento?.filename || documento?.name || 'documento.txt';
      const contenido = typeof documento?.content === 'string' ? documento.content : '';
      if (!contenido || contenido.length > 1_000_000) continue;
      try {
        const adjunto = datos.guardarAdjunto(nombre, Buffer.from(contenido, 'utf8'));
        archivos.push({ ...adjunto, nombre });
        documentos += 1;
      } catch {
        // Documento vacío o en un formato que Clawst no acepta como adjunto.
      }
    }
    datos.importarProyectoOficial({
      id,
      nombre: proyecto.name || proyecto.title || 'Proyecto de Claude',
      descripcion: proyecto.description || '',
      instrucciones: proyecto.prompt_template || proyecto.instructions || '',
      archivos,
      creado: fechaMs(proyecto.created_at) ?? cuando,
      modificado: cuando,
    });
    if (existente) {
      actualizados += 1;
      for (const viejo of existente.archivos ?? []) {
        if (archivos.some((nuevo) => nuevo.id === viejo.id)) continue;
        try { datos.eliminarAdjunto(viejo); } catch { /* ya no estaba */ }
      }
    } else importados += 1;
  }
  return { mapa, importados, actualizados, existentes, documentos };
}

function importarConversacionesOficiales(conversacionesOficiales, mapaProyectos, modeloPorDefecto) {
  let importadas = 0;
  let actualizadas = 0;
  let existentes = 0;
  let mensajes = 0;
  for (const conversacion of conversacionesOficiales) {
    if (!conversacion || typeof conversacion !== 'object') continue;
    const uuid = String(conversacion.uuid ?? conversacion.id ?? '').trim();
    if (!uuid) continue;
    const id = idDeterminista('claude-chat', uuid);
    const existente = datos.chats.get(id);
    const cuando = fechaMs(conversacion.updated_at) ?? fechaMs(conversacion.created_at) ?? Date.now();
    if (existente) {
      existentes += 1;
      if (existente.origen !== 'claude-export' || existente.modificado >= cuando) continue;
    }
    const convertidos = convertirMensajesOficiales(conversacion.chat_messages ?? conversacion.messages ?? [], conversacion.model || modeloPorDefecto);
    const primerTexto = convertidos.find((mensaje) => mensaje.rol === 'user')?.texto ?? '';
    const titulo = String(conversacion.name || conversacion.title || primerTexto || 'Conversación de Claude').replace(/\s+/g, ' ').trim().slice(0, 120);
    const proyectoUuid = conversacion.project_uuid ?? conversacion.project?.uuid ?? conversacion.project_id ?? null;
    datos.importarChatOficial({
      id, titulo,
      proyecto: proyectoUuid ? (mapaProyectos.get(String(proyectoUuid)) ?? null) : null,
      creado: fechaMs(conversacion.created_at) ?? cuando,
      modificado: cuando,
      mensajes: convertidos,
    });
    mensajes += convertidos.length;
    if (existente) actualizadas += 1; else importadas += 1;
  }
  return { importadas, actualizadas, existentes, mensajes };
}

/* ---------- Export oficial en manifiesto: varias categorías en ZIP separados ---------- */

// Prefijos que usa el export actual de Claude (un ZIP por categoría).
const PREFIJOS_EXPORT = ['conversations', 'projects', 'memories', 'feedback', 'reflections', 'design_chats', 'frames', 'claude_code_cloud', 'light_metadata'];

function limpiarNombreZip(nombre) {
  return String(nombre).toLowerCase().replace(/ \(\d+\)(?=\.zip$)/, '');
}

function esZipExport(nombre) {
  const base = limpiarNombreZip(nombre);
  if (!/\.zip$/i.test(base)) return false;
  return PREFIJOS_EXPORT.includes(base.split('-')[0]) || /claude|anthropic|export/i.test(base);
}

// Reconoce el contenido por sus rutas internas; así también sirve con nombres cambiados.
function categoriasDeZip(entradas, archivo) {
  const categorias = new Set();
  const prefijo = limpiarNombreZip(path.basename(archivo)).split('-')[0];
  if (PREFIJOS_EXPORT.includes(prefijo)) categorias.add(prefijo);
  const base = (entrada) => path.basename(entrada.entryName);
  if (entradas.some((e) => /^conversations.*\.json$/i.test(base(e)))) categorias.add('conversations');
  if (entradas.some((e) => /^projects\/[^/]+\.json$/i.test(e.entryName) || /^projects.*\.json$/i.test(base(e)))) categorias.add('projects');
  if (entradas.some((e) => /^memories\/[^/]+\.json$/i.test(e.entryName) || /^memories.*\.json$/i.test(base(e)))) categorias.add('memories');
  if (entradas.some((e) => /^design_chats\/[^/]+\.json$/i.test(e.entryName) || /^design_chats.*\.json$/i.test(base(e)))) categorias.add('design_chats');
  if (entradas.some((e) => /^claude_code_cloud\/[^/]+\.json$/i.test(e.entryName))) categorias.add('claude_code_cloud');
  if (entradas.some((e) => /^artifacts\/artifacts\.json$/i.test(e.entryName))) categorias.add('frames');
  if (entradas.some((e) => /^reflections\/.+\.json$/i.test(e.entryName))) categorias.add('reflections');
  if (entradas.some((e) => /^(users|login_history|billing|payments)\.json$/i.test(base(e)))) categorias.add('light_metadata');
  return categorias;
}

function proyectosDesdeZip(entradas) {
  const lista = [];
  for (const entrada of entradas) {
    const nombre = path.basename(entrada.entryName);
    try {
      if (/^projects\/[^/]+\.json$/i.test(entrada.entryName)) {
        const objeto = leerJsonZip(entrada);
        if (objeto && typeof objeto === 'object' && !Array.isArray(objeto)) lista.push(objeto);
      } else if (/^projects.*\.json$/i.test(nombre)) {
        lista.push(...normalizarLista(leerJsonZip(entrada), ['projects']));
      }
    } catch {
      // Entrada que no es JSON válido.
    }
  }
  return lista;
}

function limpiarArchivosViejos(existente, nuevos) {
  for (const viejo of existente?.archivos ?? []) {
    if (nuevos.some((nuevo) => nuevo.id === viejo.id)) continue;
    try { datos.eliminarAdjunto(viejo); } catch { /* ya no estaba */ }
  }
}

/* ---------- Memorias de Claude ---------- */

function importarMemoriasOficiales(entradas, exportId) {
  let proyectoNuevo = false;
  let proyectoActualizado = false;
  let documentos = 0;
  for (const entrada of entradas) {
    if (!/^memories\/[^/]+\.json$/i.test(entrada.entryName) && !/^memories.*\.json$/i.test(path.basename(entrada.entryName))) continue;
    let memoria;
    try { memoria = leerJsonZip(entrada); } catch { continue; }
    if (!memoria || typeof memoria !== 'object') continue;
    const cuenta = String(memoria.account_uuid || exportId || 'cuenta');
    const id = idDeterminista('claude-memory', cuenta);
    const archivos = [];
    const agregar = (nombre, contenido) => {
      if (typeof contenido !== 'string' || !contenido.trim()) return;
      try {
        const adjunto = datos.guardarAdjunto(nombre, Buffer.from(contenido, 'utf8'));
        archivos.push({ ...adjunto, nombre });
      } catch {
        // Documento demasiado grande o en formato no admitido como adjunto.
      }
    };
    agregar('memoria-conversaciones.md', memoria.conversations_memory);
    let ultima = fechaMs(memoria.updated_at) ?? 0;
    for (const archivo of Array.isArray(memoria.memory_files) ? memoria.memory_files : []) {
      const rutaRel = String(archivo?.path || archivo?.name || 'memoria.md').replace(/^\/+/, '');
      agregar(rutaRel.replace(/\//g, '__') || 'memoria.md', archivo?.content);
      ultima = Math.max(ultima, fechaMs(archivo?.updated_at) ?? 0);
    }
    if (archivos.length === 0) continue;
    documentos += archivos.length;
    const existente = datos.proyectos.get(id);
    const cuando = ultima || Date.now();
    if (existente && existente.origen === 'claude-export' && existente.modificado >= cuando) continue;
    datos.importarProyectoOficial({
      id,
      nombre: 'Memoria de Claude',
      descripcion: 'Memoria de conversaciones y archivos de memoria importados del export oficial de Claude.',
      instrucciones: '',
      archivos,
      creado: existente?.creado ?? cuando,
      modificado: cuando,
    });
    limpiarArchivosViejos(existente, archivos);
    if (existente) proyectoActualizado = true;
    else proyectoNuevo = true;
  }
  return { proyectoNuevo, proyectoActualizado, documentos };
}

/* ---------- Chats de Claude Design ---------- */

function textoBloquesDesign(bloques) {
  if (!Array.isArray(bloques)) return '';
  return bloques
    .map((bloque) => (typeof bloque === 'string' ? bloque : bloque?.type === 'text' && typeof bloque.text === 'string' ? bloque.text : ''))
    .filter(Boolean)
    .join('\n');
}

function convertirMensajesDesign(chat, modelo) {
  const lista = [];
  for (const mensaje of Array.isArray(chat.messages) ? chat.messages : []) {
    const contenido = mensaje?.content;
    let texto = typeof contenido === 'string'
      ? contenido
      : (typeof contenido?.content === 'string' ? contenido.content : textoBloquesDesign(contenido?.contentBlocks));
    texto = String(texto ?? '').trim();
    for (const adjunto of Array.isArray(contenido?.attachments) ? contenido.attachments : []) {
      const nombre = adjunto?.file_name || adjunto?.filename || adjunto?.name || 'archivo';
      texto += `${texto ? '\n\n' : ''}[Archivo adjunto: ${nombre}]`;
    }
    if (!texto) continue;
    lista.push({ sender: mensaje.role === 'user' ? 'human' : 'assistant', text: texto });
  }
  return convertirMensajesOficiales(lista, modelo);
}

function importarDesignChatsOficiales(entradas, modeloPorDefecto) {
  const chats = [];
  for (const entrada of entradas) {
    if (!/^design_chats\/[^/]+\.json$/i.test(entrada.entryName) && !/^design_chats.*\.json$/i.test(path.basename(entrada.entryName))) continue;
    try {
      const contenido = leerJsonZip(entrada);
      // Cada archivo de design_chats/<uuid>.json es un chat completo, no una lista.
      if (Array.isArray(contenido)) chats.push(...contenido);
      else if (contenido && typeof contenido === 'object') chats.push(...(/^design_chats\//i.test(entrada.entryName) ? [contenido] : normalizarLista(contenido, ['design_chats', 'chats'])));
    } catch {
      // Entrada que no es JSON válido.
    }
  }
  const proyectos = new Map();
  for (const chat of chats) {
    const proyecto = chat?.project;
    if (!proyecto?.uuid) continue;
    const uuid = String(proyecto.uuid);
    const cuando = fechaMs(chat.updated_at) ?? fechaMs(chat.created_at) ?? Date.now();
    const previo = proyectos.get(uuid);
    if (previo) previo.modificado = Math.max(previo.modificado, cuando);
    else proyectos.set(uuid, { nombre: String(proyecto.name || 'Proyecto de diseño'), creado: fechaMs(chat.created_at) ?? cuando, modificado: cuando });
  }
  let proyectosNuevos = 0;
  for (const [uuid, info] of proyectos) {
    const id = idDeterminista('claude-design-project', uuid);
    const existente = datos.proyectos.get(id);
    if (existente && existente.origen === 'claude-export' && existente.modificado >= info.modificado) continue;
    datos.importarProyectoOficial({
      id,
      nombre: info.nombre,
      descripcion: 'Proyecto de Claude Design importado del export oficial de Claude.',
      instrucciones: '',
      archivos: existente?.archivos ?? [],
      creado: existente?.creado ?? info.creado,
      modificado: info.modificado,
    });
    if (!existente) proyectosNuevos += 1;
  }
  let chatsNuevos = 0;
  let chatsActualizados = 0;
  let chatsExistentes = 0;
  let mensajes = 0;
  for (const chat of chats) {
    const uuid = String(chat?.uuid ?? chat?.id ?? '').trim();
    if (!uuid) continue;
    const id = idDeterminista('claude-design', uuid);
    const existente = datos.chats.get(id);
    const cuando = fechaMs(chat.updated_at) ?? fechaMs(chat.created_at) ?? Date.now();
    if (existente) {
      chatsExistentes += 1;
      if (existente.origen !== 'claude-export' || existente.modificado >= cuando) continue;
    }
    const convertidos = convertirMensajesDesign(chat, modeloPorDefecto);
    const proyectoId = chat.project?.uuid ? idDeterminista('claude-design-project', String(chat.project.uuid)) : null;
    const proyectoVinculado = proyectoId && datos.proyectos.has(proyectoId) ? proyectoId : null;
    const primerTexto = convertidos.find((mensaje) => mensaje.rol === 'user')?.texto ?? '';
    const tituloBase = String(chat.title ?? '').trim();
    const titulo = !tituloBase || /^chat$/i.test(tituloBase) ? (chat.project?.name || primerTexto || 'Chat de diseño') : tituloBase;
    datos.importarChatOficial({
      id,
      titulo: String(titulo).replace(/\s+/g, ' ').trim().slice(0, 120),
      proyecto: proyectoVinculado,
      creado: fechaMs(chat.created_at) ?? cuando,
      modificado: cuando,
      mensajes: convertidos,
    });
    mensajes += convertidos.length;
    if (existente) chatsActualizados += 1;
    else chatsNuevos += 1;
  }
  return { chatsNuevos, chatsActualizados, chatsExistentes, mensajes, proyectosNuevos };
}

/* ---------- Claude Code en la nube: sesiones, rutinas y agentes ---------- */

function importarClaudeCodeNube(entradas, modeloPorDefecto) {
  const archivos = new Map();
  for (const entrada of entradas) {
    if (!/^claude_code_cloud\/[^/]+\.json$/i.test(entrada.entryName)) continue;
    try { archivos.set(path.basename(entrada.entryName).toLowerCase(), leerJsonZip(entrada)); } catch { /* entrada inválida */ }
  }
  if (archivos.size === 0) return null;
  const lista = (valor) => {
    const crudo = valor?.claude_code_cloud ?? valor;
    return Array.isArray(crudo) ? crudo : [];
  };
  const agentes = lista(archivos.get('agents.json'));
  const rutinas = lista(archivos.get('routines.json'));
  const ejecuciones = lista(archivos.get('routine_runs.json'));
  const filas = lista(archivos.get('session_transcripts.json'));
  const proyectoId = idDeterminista('claude-cloud-project', 'claude-code-cloud');
  let existente = datos.proyectos.get(proyectoId);
  const archivosProyecto = [];
  if (rutinas.length > 0 || agentes.length > 0 || ejecuciones.length > 0) {
    let md = '# Claude Code en la nube\n\nImportado del export oficial de Claude. Las rutinas NO se activaron en Clawst; quedan aquí como referencia.\n\n';
    if (rutinas.length > 0) {
      md += '## Rutinas\n\n';
      for (const rutina of rutinas) {
        md += `### ${rutina.name || 'Rutina'}\n\n- Estado: ${rutina.enabled ? 'activa' : 'pausada'}${rutina.ended_at ? ` (terminada ${rutina.ended_at})` : ''}\n- Programación: ${rutina.schedule?.cron ? `\`${rutina.schedule.cron}\`` : rutina.schedule?.run_once_at ? `una vez, ${rutina.schedule.run_once_at}` : 'sin programación'}\n\n${rutina.prompt ?? (rutina.prompt_withheld ? '(prompt no incluido en el export)' : '(sin prompt)')}\n\n`;
      }
    }
    if (agentes.length > 0) {
      md += '## Agentes\n\n';
      for (const agente of agentes) {
        md += `### ${agente.name || 'Agente'}\n\n${agente.description ?? ''}\n\n${agente.instructions || (agente.instructions_withheld ? '(instrucciones no incluidas en el export)' : '(sin instrucciones)')}\n\n`;
      }
    }
    if (ejecuciones.length > 0) {
      md += `## Ejecuciones de rutinas (${ejecuciones.length})\n\n`;
      for (const ejecucion of ejecuciones) {
        md += `- ${ejecucion.scheduled_for ?? 'sin fecha'} · ${ejecucion.status ?? 'sin estado'}${ejecucion.started_at ? ` · inicio ${ejecucion.started_at}` : ''}${ejecucion.finished_at ? ` · fin ${ejecucion.finished_at}` : ''}${ejecucion.session_id ? ` · sesión ${ejecucion.session_id}` : ''}\n`;
      }
    }
    try {
      const adjunto = datos.guardarAdjunto('claude-code-nube.md', Buffer.from(md, 'utf8'));
      archivosProyecto.push({ ...adjunto, nombre: 'claude-code-nube.md' });
    } catch { /* sin documento */ }
  }
  const documentos = archivosProyecto.length;
  const ahora = Date.now();
  if (!existente || archivosProyecto.length > 0) {
    const previos = existente?.archivos ?? [];
    datos.importarProyectoOficial({
      id: proyectoId,
      nombre: 'Claude Code en la nube',
      descripcion: 'Sesiones, rutinas y agentes de Claude Code en la nube importados del export oficial de Claude.',
      instrucciones: '',
      archivos: archivosProyecto.length > 0 ? archivosProyecto : previos,
      creado: existente?.creado ?? ahora,
      modificado: Math.max(ahora, existente?.modificado ?? 0),
    });
    if (archivosProyecto.length > 0) limpiarArchivosViejos(existente, archivosProyecto);
    existente = datos.proyectos.get(proyectoId);
  }
  // Las filas del export son partes de mensaje: se agrupan por sesión y se convierten como mensajes oficiales.
  const sesiones = new Map();
  for (const fila of filas) {
    if (!fila?.session_id) continue;
    if (!sesiones.has(fila.session_id)) sesiones.set(fila.session_id, []);
    sesiones.get(fila.session_id).push(fila);
  }
  let sesionesNuevas = 0;
  let sesionesActualizadas = 0;
  let mensajes = 0;
  for (const [sessionId, grupo] of sesiones) {
    const id = idDeterminista('claude-cloud-session', String(sessionId));
    const previo = datos.chats.get(id);
    const cuando = Math.max(0, ...grupo.map((fila) => fechaMs(fila.created_at) ?? 0)) || ahora;
    if (previo) {
      if (previo.origen !== 'claude-export' || previo.modificado >= cuando) continue;
    }
    const convertidos = convertirMensajesOficiales(grupo.map((fila) => ({
      sender: fila.role === 'user' ? 'human' : 'assistant',
      content: Array.isArray(fila.content) ? fila.content : undefined,
      text: typeof fila.content === 'string' ? fila.content : undefined,
    })), modeloPorDefecto);
    const titulo = String(grupo.find((fila) => fila.session_title)?.session_title || 'Sesión de Claude Code en la nube').slice(0, 120);
    datos.importarChatOficial({
      id,
      titulo,
      proyecto: proyectoId,
      creado: Math.min(...grupo.map((fila) => fechaMs(fila.created_at) ?? cuando)),
      modificado: cuando,
      mensajes: convertidos,
    });
    mensajes += convertidos.length;
    if (previo) sesionesActualizadas += 1;
    else sesionesNuevas += 1;
  }
  return { sesionesNuevas, sesionesActualizadas, mensajes, documentos, rutinas: rutinas.length, agentes: agentes.length, ejecuciones: ejecuciones.length };
}

/* ---------- Artefactos publicados (frames): solo metadatos y enlaces ---------- */

function importarArtefactosPublicados(entradas, exportId) {
  let lista = [];
  for (const entrada of entradas) {
    if (!/^artifacts\/artifacts\.json$/i.test(entrada.entryName)) continue;
    try {
      const contenido = leerJsonZip(entrada);
      lista = Array.isArray(contenido) ? contenido : (contenido?.artifacts ?? []);
    } catch { /* entrada inválida */ }
  }
  if (lista.length === 0) return { artefactos: 0, proyectoNuevo: false, documentos: 0 };
  const id = idDeterminista('claude-artifacts', 'claude-artifacts');
  let md = `# Artefactos publicados de Claude\n\n${lista.length} artefactos (solo metadatos: título, tipo, enlace y visitas).\n\n`;
  for (const artefacto of lista) {
    md += `- **${artefacto.title || 'Sin título'}** · ${artefacto.type || 'artefacto'}${artefacto.created_at ? ` · ${String(artefacto.created_at).slice(0, 10)}` : ''}${artefacto.view_count != null ? ` · ${artefacto.view_count} visitas` : ''}${artefacto.link ? ` · ${artefacto.link}` : ''}${artefacto.description ? `\n  ${artefacto.description}` : ''}\n`;
  }
  let documentos = 0;
  let nuevo = false;
  try {
    const adjunto = datos.guardarAdjunto('artefactos-publicados.md', Buffer.from(md, 'utf8'));
    const archivos = [{ ...adjunto, nombre: 'artefactos-publicados.md' }];
    const existente = datos.proyectos.get(id);
    datos.importarProyectoOficial({
      id,
      nombre: 'Artefactos publicados de Claude',
      descripcion: 'Lista de los artefactos publicados que devuelve el export oficial de Claude (metadatos y enlaces).',
      instrucciones: '',
      archivos,
      creado: existente?.creado ?? Date.now(),
      modificado: Date.now(),
    });
    limpiarArchivosViejos(existente, archivos);
    documentos = 1;
    nuevo = !existente;
  } catch { /* sin documento */ }
  return { artefactos: lista.length, proyectoNuevo: nuevo, documentos };
}

function leerJsonZip(entrada) {
  const texto = entrada.getData().toString('utf8').replace(/^\uFEFF/, '');
  try {
    return JSON.parse(texto);
  } catch {
    const lineas = texto.split(/\r?\n/).filter((linea) => linea.trim());
    const lista = [];
    for (const linea of lineas) {
      try { lista.push(JSON.parse(linea)); } catch { /* línea parcial */ }
    }
    if (lista.length > 0) return lista;
    throw new Error(`No pude leer ${path.basename(entrada.entryName)}.`);
  }
}

// Copia el ZIP crudo a la carpeta de datos para no perder las categorías que no se muestran en la interfaz.
function archivarExport(ruta, archivo, sesion) {
  try {
    const carpeta = path.join(datos.rutaDatos(), 'claude-export', String(sesion || 'exportes').replace(/[^\w.-]/g, '_'));
    fs.mkdirSync(carpeta, { recursive: true });
    const destino = path.join(carpeta, path.basename(archivo));
    if (!fs.existsSync(destino)) fs.copyFileSync(ruta, destino);
    return destino;
  } catch {
    return null;
  }
}

// { version, created_at, total_files, data_files: [{ category, filename, export_url, part }] }
function leerManifiesto(ruta) {
  const json = leerJson(ruta, null);
  const archivos = Array.isArray(json?.data_files)
    ? json.data_files.filter((f) => f && typeof f.filename === 'string' && typeof f.export_url === 'string')
    : [];
  if (archivos.length === 0) return null;
  const primero = archivos.find((f) => /\/export\/[^/]+\/download\//i.test(f.export_url)) ?? archivos[0];
  const sesion = (primero.export_url.match(/\/export\/([^/]+)\/download\//i) ?? [])[1] ?? null;
  return {
    version: json.version ?? null,
    creado: fechaMs(json.created_at) ?? null,
    total: Number.isFinite(json.total_files) ? json.total_files : archivos.length,
    sesion,
    archivos: archivos.map((f) => ({ category: String(f.category ?? ''), filename: path.basename(String(f.filename)), part: f.part ?? 0, export_url: f.export_url })),
  };
}

function nombresDeCarpeta(carpeta) {
  try { return fs.readdirSync(carpeta); } catch { return []; }
}

// Cuántos archivos del manifiesto ya están en Descargas (o en el archivo) y cuáles faltan.
function infoManifiesto() {
  const ultimo = estado?.ultimoManifiesto;
  if (!ultimo) return null;
  const manifiesto = leerManifiesto(ultimo.ruta);
  if (!manifiesto) return { ...ultimo, faltantes: [] };
  const enDescargas = new Set(nombresDeCarpeta(carpetaDescargas()).map(limpiarNombreZip));
  const enArchivo = new Set(nombresDeCarpeta(path.join(datos.rutaDatos(), 'claude-export', String(manifiesto.sesion || 'exportes').replace(/[^\w.-]/g, '_'))).map(limpiarNombreZip));
  const faltantes = manifiesto.archivos
    .filter((f) => !enDescargas.has(limpiarNombreZip(f.filename)) && !enArchivo.has(limpiarNombreZip(f.filename)))
    .map((f) => f.filename);
  return {
    archivo: ultimo.archivo, ruta: ultimo.ruta, sesion: manifiesto.sesion, total: manifiesto.total,
    creado: manifiesto.creado, fecha: ultimo.fecha, faltantes,
    categorias: manifiesto.archivos.map((f) => f.category),
  };
}

function registrarManifiesto(ruta) {
  const resuelta = path.resolve(String(ruta));
  const stat = fs.statSync(resuelta);
  const clave = `${resuelta.toLowerCase()}|${stat.size}|${Math.round(stat.mtimeMs)}`;
  estado.manifiestos ??= {};
  if (estado.manifiestos[clave]) return { tipo: 'manifiesto', yaRegistrado: true, ...infoManifiesto() };
  const manifiesto = leerManifiesto(resuelta);
  if (!manifiesto) throw new Error('Ese JSON no es un manifiesto de export de Claude (no tiene data_files con export_url).');
  archivarExport(resuelta, path.basename(resuelta), manifiesto.sesion || 'manifiestos');
  estado.manifiestos[clave] = {
    ruta: resuelta, archivo: path.basename(resuelta), sesion: manifiesto.sesion,
    total: manifiesto.total, creado: manifiesto.creado, fecha: Date.now(),
  };
  estado.ultimoManifiesto = estado.manifiestos[clave];
  guardarEstado();
  return { tipo: 'manifiesto', ...infoManifiesto() };
}

function sesionParaArchivo(archivo) {
  const base = limpiarNombreZip(archivo);
  for (const registro of Object.values(estado.manifiestos ?? {})) {
    const manifiesto = leerManifiesto(registro.ruta);
    if (manifiesto?.archivos.some((f) => limpiarNombreZip(f.filename) === base)) return manifiesto.sesion || registro.sesion;
  }
  return null;
}

function totalizarLote(resultados) {
  const suma = (fn) => resultados.reduce((total, r) => total + (Number(fn(r)) || 0), 0);
  return {
    archivos: resultados.length,
    conversacionesNuevas: suma((r) => r.conversacionesNuevas),
    conversacionesActualizadas: suma((r) => r.conversacionesActualizadas),
    proyectosNuevos: suma((r) => r.proyectosNuevos),
    mensajes: suma((r) => r.mensajes),
    documentos: suma((r) => r.documentos),
    disenoChats: suma((r) => r.diseno?.chatsNuevos) + suma((r) => r.diseno?.chatsActualizados),
    nubeSesiones: suma((r) => r.nube?.sesionesNuevas) + suma((r) => r.nube?.sesionesActualizadas),
    memoriasDocumentos: suma((r) => r.memorias?.documentos),
    artefactos: suma((r) => r.artefactos?.artefactos),
  };
}

// Importa un ZIP de una o varias categorías. Es síncrono: el trabajo pesado se hace acá.
function importarZip(ruta, { sesion = null } = {}) {
  if (!estado) estado = leerEstado();
  const stat = fs.statSync(ruta);
  const clave = `${path.resolve(ruta).toLowerCase()}|${stat.size}|${Math.round(stat.mtimeMs)}`;
  if (estado.exports?.[clave]) {
    return { ...estado.exports[clave].resultado, archivo: path.basename(ruta), yaImportado: true };
  }
  let zip;
  try {
    zip = new AdmZip(ruta);
  } catch (error) {
    throw new Error(`No pude abrir el ZIP: ${error.message}`);
  }
  const entradas = zip.getEntries().filter((entrada) => !entrada.isDirectory);
  const categorias = categoriasDeZip(entradas, ruta);
  if (categorias.size === 0) throw new Error('Ese ZIP no parece un export de Claude.');
  const modeloPorDefecto = datos.verAjustes().modelo;
  const resultado = {
    tipo: 'export', archivo: path.basename(ruta), ruta, fecha: Date.now(), categorias: [...categorias],
    conversaciones: 0, conversacionesNuevas: 0, conversacionesActualizadas: 0, conversacionesExistentes: 0,
    proyectos: 0, proyectosNuevos: 0, proyectosExistentes: 0, mensajes: 0, documentos: 0,
  };
  // Proyectos primero: las conversaciones pueden referirlos por uuid.
  let resultadoProyectos = { mapa: new Map(), importados: 0, actualizados: 0, existentes: 0, documentos: 0 };
  if (categorias.has('projects')) {
    resultadoProyectos = importarProyectosOficiales(proyectosDesdeZip(entradas));
    resultado.proyectos = resultadoProyectos.importados + resultadoProyectos.actualizados;
    resultado.proyectosNuevos = resultadoProyectos.importados;
    resultado.proyectosExistentes = resultadoProyectos.existentes;
    resultado.documentos += resultadoProyectos.documentos;
  }
  if (categorias.has('conversations')) {
    const conversaciones = entradas
      .filter((entrada) => /^conversations.*\.json$/i.test(path.basename(entrada.entryName)))
      .flatMap((entrada) => { try { return normalizarLista(leerJsonZip(entrada), ['conversations']); } catch { return []; } });
    const rc = importarConversacionesOficiales(conversaciones, resultadoProyectos.mapa, modeloPorDefecto);
    resultado.conversaciones = rc.importadas + rc.actualizadas;
    resultado.conversacionesNuevas = rc.importadas;
    resultado.conversacionesActualizadas = rc.actualizadas;
    resultado.conversacionesExistentes = rc.existentes;
    resultado.mensajes = rc.mensajes;
  }
  if (categorias.has('memories')) {
    const rm = importarMemoriasOficiales(entradas, sesion || idDeterminista('claude-export', path.basename(ruta)));
    resultado.memorias = rm;
    resultado.documentos += rm.documentos;
  }
  if (categorias.has('design_chats')) {
    resultado.diseno = importarDesignChatsOficiales(entradas, modeloPorDefecto);
  }
  if (categorias.has('claude_code_cloud')) {
    const rn = importarClaudeCodeNube(entradas, modeloPorDefecto);
    if (rn) {
      resultado.nube = rn;
      resultado.documentos += rn.documentos;
    }
  }
  if (categorias.has('frames')) {
    const ra = importarArtefactosPublicados(entradas, sesion || path.basename(ruta));
    resultado.artefactos = ra;
    resultado.documentos += ra.documentos;
  }
  // Las categorías de solo archivo (light_metadata, feedback, reflections y el crudo de todas) se guardan acá.
  const archivado = archivarExport(ruta, path.basename(ruta), sesion || sesionParaArchivo(path.basename(ruta)) || 'exportes');
  if (archivado) resultado.archivado = archivado;
  estado.exports ??= {};
  estado.exports[clave] = { fecha: Date.now(), resultado };
  estado.ultimoExport = resultado;
  guardarEstado();
  const huboCambios = resultado.conversaciones > 0 || resultado.proyectos > 0
    || (resultado.diseno?.chatsNuevos ?? 0) + (resultado.diseno?.chatsActualizados ?? 0) > 0
    || (resultado.nube?.sesionesNuevas ?? 0) + (resultado.nube?.sesionesActualizadas ?? 0) > 0
    || (resultado.memorias?.documentos ?? 0) > 0 || (resultado.artefactos?.documentos ?? 0) > 0;
  if (huboCambios) { try { avisarCambio?.(); } catch { /* nada */ } }
  return resultado;
}

// Procesa manifiestos nuevos y todos los ZIP de export presentes en Descargas.
function importarDescargas({ auto = false } = {}) {
  if (!estado) estado = leerEstado();
  const descargas = carpetaDescargas();
  const nombres = fs.existsSync(descargas) ? nombresDeCarpeta(descargas) : [];
  const manifiestosNuevos = [];
  for (const nombre of nombres) {
    if (!/^manifest.*\.json$/i.test(nombre)) continue;
    const ruta = path.join(descargas, nombre);
    try {
      const stat = fs.statSync(ruta);
      const clave = `${ruta.toLowerCase()}|${stat.size}|${Math.round(stat.mtimeMs)}`;
      if (estado.manifiestos?.[clave]) continue;
      manifiestosNuevos.push(registrarManifiesto(ruta));
    } catch {
      // Un JSON que no es manifiesto de export.
    }
  }
  const esperados = new Set();
  for (const registro of Object.values(estado.manifiestos ?? {})) {
    const manifiesto = leerManifiesto(registro.ruta);
    for (const archivo of manifiesto?.archivos ?? []) esperados.add(limpiarNombreZip(archivo.filename));
  }
  const candidatos = [];
  for (const nombre of nombres) {
    if (!/\.zip$/i.test(nombre)) continue;
    if (!esZipExport(nombre) && !esperados.has(limpiarNombreZip(nombre))) continue;
    try {
      const ruta = path.join(descargas, nombre);
      const stat = fs.statSync(ruta);
      candidatos.push({ ruta, size: stat.size, mtimeMs: stat.mtimeMs });
    } catch {
      // Archivo movido mientras se listaba.
    }
  }
  candidatos.sort((a, b) => a.mtimeMs - b.mtimeMs);
  const resultados = [];
  const errores = [];
  for (const candidato of candidatos) {
    const clave = `${path.resolve(candidato.ruta).toLowerCase()}|${candidato.size}|${Math.round(candidato.mtimeMs)}`;
    if (estado.exports?.[clave]) continue;
    try {
      resultados.push(importarZip(candidato.ruta, { sesion: sesionParaArchivo(path.basename(candidato.ruta)) }));
    } catch (error) {
      if (!/no parece un export/i.test(String(error.message))) errores.push({ archivo: path.basename(candidato.ruta), error: error.message });
    }
  }
  let salida = null;
  if (resultados.length === 1) salida = resultados[0];
  else if (resultados.length > 1) {
    salida = { tipo: 'export-lote', fecha: Date.now(), archivos: resultados, ...totalizarLote(resultados) };
    estado.ultimoExport = salida;
    guardarEstado();
  }
  if (!salida) {
    if (manifiestosNuevos.length > 0) salida = manifiestosNuevos.at(-1);
    else if (errores.length > 0 && !auto) throw new Error(errores[0].error);
    else return null;
  }
  if (auto) { try { avisar?.('claude:importado', salida); } catch { /* nada */ } }
  return salida;
}

// Punto de entrada: un ZIP, un manifiesto JSON o null para procesar todo lo que haya en Descargas.
function importarExport(rutaElegida = null, { auto = false } = {}) {
  if (!estado) estado = leerEstado();
  if (!rutaElegida) return importarDescargas({ auto });
  const ruta = path.resolve(String(rutaElegida));
  if (!fs.existsSync(ruta)) throw new Error('Ese archivo no existe.');
  let salida;
  if (/\.json$/i.test(ruta)) {
    const registro = registrarManifiesto(ruta);
    salida = importarDescargas({ auto: false }) ?? registro;
  } else {
    salida = importarZip(ruta, { sesion: sesionParaArchivo(path.basename(ruta)) });
  }
  if (auto) { try { avisar?.('claude:importado', salida); } catch { /* nada */ } }
  return salida;
}

// Para la interfaz: ¿hay algún manifiesto o ZIP de export pendiente en Descargas?
function buscarExportEnDescargas() {
  const carpeta = carpetaDescargas();
  if (!fs.existsSync(carpeta)) return null;
  const nombres = nombresDeCarpeta(carpeta);
  const manifiesto = nombres.find((nombre) => /^manifest.*\.json$/i.test(nombre));
  if (manifiesto) return { ruta: path.join(carpeta, manifiesto), manifiesto: true };
  const zips = nombres.filter((nombre) => esZipExport(nombre)).sort().reverse().slice(0, 20);
  for (const nombre of zips) {
    const ruta = path.join(carpeta, nombre);
    try {
      const stat = fs.statSync(ruta);
      const clave = `${path.resolve(ruta).toLowerCase()}|${stat.size}|${Math.round(stat.mtimeMs)}`;
      if (estado?.exports?.[clave]) continue;
      const categorias = categoriasDeZip(new AdmZip(ruta).getEntries().filter((e) => !e.isDirectory), ruta);
      if (categorias.size > 0) return { ruta, size: stat.size, mtimeMs: stat.mtimeMs, categorias: [...categorias] };
    } catch {
      // ZIP ilegible o en movimiento.
    }
  }
  return null;
}

async function revisarDescargas() {
  if (!estado) estado = leerEstado();
  return importarDescargas({ auto: true });
}

/* ---------- Arranque y cierre ---------- */

function estadoPublico() {
  if (!estado) return { listo: false, ultimoLocal: null, ultimoExport: null, manifiesto: null };
  return {
    listo: true,
    bienvenida: pendiente(),
    automatico: permitidas().length > 0,
    exportAutomatico: pendiente() || permitidas().includes('export'),
    ultimoLocal: estado.ultimoLocal ?? null,
    ultimoExport: estado.ultimoExport ?? null,
    manifiesto: infoManifiesto(),
    exportsImportados: Object.keys(estado.exports ?? {}).length,
  };
}

function iniciar({ rutaDatos, avisar: mostrar, avisarCambio: cambio }) {
  raiz = rutaDatos;
  avisar = mostrar;
  avisarCambio = cambio;
  const primera = !fs.existsSync(archivoEstado()) && datos.chats.size === 0 && codigo.verTodo().sesiones.length === 0;
  estado = leerEstado();
  if (primera && process.env.RUSTY_SIN_MIGRACION !== '1') {
    estado.bienvenida = 'pendiente';
    guardarEstado();
  }
  arrancar();
}

// La primera vez se pregunta antes de traer nada.
const pendiente = () => estado?.bienvenida === 'pendiente';

// `omitir`: lo que no se quiso traer. Lo demás se sigue importando solo cuando aparece algo nuevo.
function terminarBienvenida({ omitir = [] } = {}) {
  estado.bienvenida = 'hecha';
  estado.omitir = PARTES.filter((parte) => omitir.includes(parte));
  guardarEstado();
  arrancar();
}

function cambiarAutomatico(si) {
  estado.omitir = si ? [] : [...PARTES];
  guardarEstado();
  arrancar();
}

function arrancar() {
  detener();
  if (process.env.RUSTY_SIN_MIGRACION === '1' || pendiente()) return;
  const partes = permitidas();

  // Migración local en segundo plano (no bloquea la ventana).
  const locales = partes.filter((parte) => LOCALES.includes(parte));
  if (locales.length) temporizadores.push(setTimeout(() => {
    migrarLocal({ auto: true, partes: locales }).catch((error) => console.error('[Importar Claude local]', error));
  }, 2500));

  // Vigilancia de Descargas para el export oficial (por defecto cada 15 s).
  if (!partes.includes('export')) return;
  const intervalo = Math.max(1000, Number(process.env.RUSTY_IMPORT_POLL_MS) || 15_000);
  temporizadores.push(setTimeout(() => {
    revisarDescargas().catch(() => {});
    vigilancia = setInterval(() => revisarDescargas().catch(() => {}), intervalo);
  }, 5000));
}

function detener() {
  for (const temporizador of temporizadores) clearTimeout(temporizador);
  temporizadores = [];
  if (vigilancia) clearInterval(vigilancia);
  vigilancia = null;
}

module.exports = {
  iniciar, detener, pendiente, revisar, terminarBienvenida, cambiarAutomatico, estadoPublico, migrarLocal, importarExport, importarDescargas, buscarExportEnDescargas, revisarDescargas,
};
