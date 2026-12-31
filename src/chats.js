// Lo que la interfaz le puede pedir al proceso principal sobre chats, proyectos,
// biblioteca, modo Código, conectores, tareas programadas y ajustes.
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { crearVista } = require('./artefactos');
const claude = require('./claude');
const codigo = require('./codigo');
const datos = require('./datos');
const { Conectores } = require('./mcp');
const programadas = require('./programadas');
const remoto = require('./remoto');
const vivas = require('./vivas');
const importador = require('./claude-import');
const { abrirTerminal } = require('./terminal');
const uso = require('./uso');
const suscripcion = require('./suscripcion');
const avisos = require('./avisos');
const perfil = require('./perfil');
const variante = require('./variante');
const actualizador = require('./actualizador');

// Cada cuánto se manda a la interfaz lo que va llegando.
const RITMO = 50;

// id del chat → { cortar, turno }
const enCurso = new Map();
// Chats eliminados en esta sesión, para "Reabrir sesión cerrada".
const cerrados = [];

const avisar = (canal, ...valores) => {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(canal, ...valores);
  }
};
let alCambiar = () => {};
const avisarCambio = () => {
  avisar('datos:cambio');
  alCambiar();
};

const conectores = new Conectores({ version: app.getVersion() });

/* ---------- Lo que ve la interfaz ---------- */

function verResultado(bloque) {
  const { type, tool_use_id: para, content, is_error } = bloque;
  if (content?.error_code) return { t: 'resultado', para, error: content.error_code };
  if (type === 'web_search_tool_result') {
    return { t: 'resultado', para, enlaces: content.map(({ url, title }) => ({ url, titulo: title || url })) };
  }
  if (type === 'web_fetch_tool_result') {
    return { t: 'resultado', para, enlaces: [{ url: content.url, titulo: content.content?.title || content.url }] };
  }
  if (type === 'tool_result') {
    const salida = typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((parte) => parte?.type === 'text' ? parte.text : parte?.type === 'image' ? '[imagen]' : '').filter(Boolean).join('\n')
        : '';
    return {
      t: 'resultado', para, salida: salida.slice(0, 20000),
      ...(is_error && { error: salida ? salida.slice(0, 200) : 'La herramienta falló' }),
    };
  }
  const salida = [content?.stdout, content?.stderr].filter(Boolean).join('\n').slice(0, 20000);
  return { t: 'resultado', para, salida, error: content?.return_code ? `código ${content.return_code}` : undefined };
}

function verBloque(bloque, listo) {
  if (bloque.type === 'text') {
    const citas = (bloque.citations ?? []).filter(({ url }) => url).map(({ url, title }) => ({ url, titulo: title || url }));
    return { t: 'texto', texto: bloque.text, citas };
  }
  if (bloque.type === 'thinking') return { t: 'pensando', texto: bloque.thinking };
  if (bloque.type === 'server_tool_use') return { t: 'herramienta', id: bloque.id, nombre: bloque.name, entrada: bloque.input ?? {} };
  if (typeof bloque.type === 'string' && bloque.type.endsWith('_tool_result')) return verResultado(bloque);
  if (bloque.type === 'tool_use') {
    if (bloque.name !== 'crear_artefacto') {
      return { t: 'herramienta', id: bloque.id, nombre: bloque.name, entrada: bloque.input ?? {} };
    }
    const { contenido, ...resto } = bloque.input ?? {};
    // El contenido va recién cuando está completo: mientras tanto alcanza con el avance.
    return { t: 'artefacto', ...resto, largo: contenido?.length ?? 0, listo, ...(listo && { contenido }) };
  }
  return null;
}

function verMensaje(mensaje) {
  if (mensaje.rol === 'user') return mensaje;
  const { api, ...resto } = mensaje;
  const atendidas = new Set();
  for (const paso of api) {
    for (const bloque of paso.content ?? []) {
      if (bloque.type === 'tool_result' && !bloque.is_error) atendidas.add(bloque.tool_use_id);
    }
  }
  const bloques = [];
  for (const paso of api) {
    if (paso.role === 'assistant') {
      for (const bloque of paso.content ?? []) {
        const visible = verBloque(bloque, atendidas.has(bloque.id));
        if (visible) bloques.push(visible);
      }
    } else if (paso.role === 'user' && Array.isArray(paso.content)) {
      for (const bloque of paso.content) {
        if (bloque.type === 'tool_result') bloques.push(verResultado(bloque));
      }
    }
  }
  return { ...resto, bloques };
}

const resumen = ({ id, titulo, proyecto, fijado, temporal, modificado }) => ({
  id, titulo, proyecto, fijado, temporal, modificado, enCurso: enCurso.has(id),
});

const verChat = (chat) => ({ ...resumen(chat), mensajes: chat.mensajes.map(verMensaje) });

const recientes = (mapa) => [...mapa.values()].sort((a, b) => b.modificado - a.modificado);

function verTodo() {
  const guardados = recientes(datos.chats).filter(({ temporal }) => !temporal);
  return {
    chats: guardados.map(resumen),
    proyectos: recientes(datos.proyectos),
    artefactos: recientes(datos.artefactos),
    archivos: guardados.flatMap(({ id, titulo, mensajes }) =>
      mensajes.flatMap(({ adjuntos = [] }) => adjuntos.map((adjunto) => ({ ...adjunto, chat: id, tituloChat: titulo }))),
    ),
    ajustes: datos.verAjustes(),
    modelos: claude.MODELOS,
    esfuerzos: claude.ESFUERZOS,
    version: app.getVersion(),
    conectores: conectores.estados(),
    programadas: programadas.listar(),
    codigo: codigo.verTodo(),
    suscripcion: suscripcion.estadoCached(),
    uso: uso.ver(),
    remoto: remoto.ver(),
    importacionClaude: importador.estadoPublico(),
    variante: variante.nombre,
    actualizacion: actualizador.ver(),
    perfil: perfil.ver(),
  };
}

/* ---------- Conversación ---------- */

function obtenerChat(id) {
  const chat = datos.chats.get(id);
  if (!chat) throw new Error('Ese chat ya no existe.');
  return chat;
}

function tituloProvisorio(texto, adjuntos) {
  const linea = (texto || adjuntos[0]?.nombre || 'Chat nuevo').replace(/\s+/g, ' ').trim();
  return linea.length > 48 ? `${linea.slice(0, 47).trimEnd()}…` : linea;
}

function elegirAcceso(ajustes, tieneClave, estado) {
  if (variante.distribuible) return tieneClave ? 'api' : null;
  const modo = ajustes.modoAcceso ?? 'auto';
  if (modo === 'api') return tieneClave ? 'api' : null;
  if (modo === 'suscripcion') return estado.activa ? 'suscripcion' : null;
  // Automático: la suscripción de Claude Code tiene prioridad; si no está activa, la clave.
  if (estado.activa) return 'suscripcion';
  return tieneClave ? 'api' : null;
}

async function resolverAcceso() {
  const ajustes = datos.verAjustes();
  const clave = await datos.leerClave();
  const estado = await suscripcion.asegurarEstado();
  return { ajustes, clave, estado, acceso: elegirAcceso(ajustes, Boolean(clave), estado) };
}

// Agrega un mensaje y pide la respuesta. Con `desde`, reemplaza el chat a partir de ese
// mensaje: así funcionan editar y reintentar.
async function enviar({ id, desde, texto, adjuntos = [], proyecto, temporal, titulo, tarea }) {
  const { clave, ajustes, estado, acceso } = await resolverAcceso();
  if (!acceso) return { faltaClave: true, faltaSuscripcion: !estado.activa, disponibleSuscripcion: estado.disponible };
  texto = String(texto ?? '').trim();
  if (!texto && adjuntos.length === 0) throw new Error('El mensaje está vacío.');

  const nuevo = !id;
  const chat = nuevo
    ? datos.crearChat({ titulo: titulo || tituloProvisorio(texto, adjuntos), proyecto: datos.proyectos.has(proyecto) ? proyecto : null, temporal })
    : obtenerChat(id);
  if (enCurso.has(chat.id)) throw new Error('Espera a que termine la respuesta, o detenla.');

  if (Number.isInteger(desde)) {
    const siguen = new Set(adjuntos.map((adjunto) => adjunto.id));
    for (const mensaje of chat.mensajes.splice(desde)) {
      (mensaje.adjuntos ?? []).filter((adjunto) => !siguen.has(adjunto.id)).forEach((adjunto) => datos.eliminarAdjunto(adjunto));
    }
  }
  const turno = { rol: 'assistant', modelo: ajustes.modelo, esfuerzo: ajustes.esfuerzo, api: [], fin: null };
  chat.mensajes.push({ rol: 'user', texto, adjuntos }, turno);
  chat.modificado = Date.now();
  datos.guardarChat(chat);

  atender({ chat, turno, clave, acceso, ajustes, tituloPara: nuevo && !titulo ? texto : null, tarea });
  return { chat: verChat(chat) };
}

// Pregunta a la interfaz si se puede usar una herramienta de un conector MCP.
const permisosPendientes = new Map(); // id → { resolver, clave }

function pedirPermiso({ chat, clave, servidor, herramienta, entrada, senal }) {
  if (datos.verAjustes().mcpPermisos[clave]) return Promise.resolve('siempre');
  if (senal.aborted) return Promise.resolve('denegar');
  return new Promise((resolve) => {
    const id = randomUUID();
    const terminar = (decision) => {
      if (!permisosPendientes.has(id)) return;
      permisosPendientes.delete(id);
      senal.removeEventListener('abort', alAbortar);
      if (decision === 'siempre') datos.permitirHerramienta(clave, true);
      resolve(decision);
    };
    const alAbortar = () => terminar('denegar');
    senal.addEventListener('abort', alAbortar, { once: true });
    permisosPendientes.set(id, { resolver: terminar, clave });
    avisar('chat:permiso', { id, chatId: chat.id, clave, servidor, herramienta, entrada });
    avisos.notificar({ clase: 'permiso', titulo: 'Claude pide permiso', cuerpo: `Quiere usar ${herramienta} del conector ${servidor}.`, destino: { chatId: chat.id } });
  });
}

async function atender({ chat, turno, clave, acceso, ajustes, tituloPara, tarea }) {
  const cortar = new AbortController();
  enCurso.set(chat.id, { cortar, turno });
  avisarCambio();

  let espera = null;
  const mandar = () => {
    clearTimeout(espera);
    espera = null;
    avisar('chat:avance', chat.id, chat.mensajes.indexOf(turno), verMensaje(turno), enCurso.has(chat.id));
  };
  const alCambiar = () => {
    espera ??= setTimeout(mandar, RITMO);
  };

  if (tituloPara && !chat.temporal) {
    const provisorio = chat.titulo;
    (acceso === 'suscripcion' ? suscripcion.ponerTitulo(tituloPara) : claude.ponerTitulo(clave, tituloPara))
      .then((titulo) => {
        // Si mientras tanto le cambiaron el nombre, gana ese.
        if (!titulo || chat.titulo !== provisorio) return;
        chat.titulo = titulo;
        datos.guardarChat(chat);
        avisarCambio();
      })
      // Sin título nuevo queda el provisorio; si hay un problema, ya lo muestra la respuesta.
      .catch(() => {});
  }

  try {
    const comun = {
      chat, turno, ajustes, alCambiar,
      proyecto: datos.proyectos.get(chat.proyecto),
      senal: cortar.signal,
      conectores,
      alPedirPermiso: (datosPermiso) => pedirPermiso({ chat, ...datosPermiso, senal: cortar.signal }),
      alCrearArtefacto: (artefacto) => datos.guardarArtefacto(chat, artefacto),
      alBuscarChats: (consulta) => buscarEnChats(consulta, chat.id),
    };
    if (acceso === 'suscripcion') await suscripcion.responder(comun);
    else await claude.responder({ ...comun, clave });
  } catch (error) {
    if (claude.fueCancelado(error)) {
      turno.fin = 'detenido';
    } else {
      console.error(error);
      turno.fin = 'error';
      turno.error = acceso === 'suscripcion' ? suscripcion.explicarError(error) : claude.explicarError(error);
    }
  }
  enCurso.delete(chat.id);
  chat.modificado = Date.now();
  datos.guardarChat(chat);
  mandar();
  avisar('chat:permiso-cerrar', chat.id);
  if (tarea) programadas.anotarResultado(tarea.id, turno.error);
  avisarCambio();
  avisarFinal({ chat, turno, tarea });
}

function avisarFinal({ chat, turno, tarea }) {
  if (turno.fin === 'detenido') return;
  const respuesta = textoMensaje(turno).replace(/\s+/g, ' ').trim();
  avisos.notificar({
    clase: tarea ? 'programada' : 'completada',
    titulo: tarea
      ? `${turno.error ? 'Falló la tarea' : 'Tarea programada'}: ${tarea.nombre}`
      : `${turno.error ? 'No se pudo responder' : 'Claude respondió'}${chat.temporal ? '' : `: ${chat.titulo}`}`,
    // En incógnito no se muestra el contenido: queda en el historial de avisos de Windows.
    cuerpo: turno.error ?? (chat.temporal ? 'La respuesta está lista.' : respuesta || 'La respuesta está lista.'),
    destino: { chatId: chat.id },
  });
}

function eliminarChat(id) {
  const chat = datos.chats.get(id);
  if (!chat) return;
  enCurso.get(id)?.cortar.abort();
  // Se conservan los adjuntos mientras el chat se pueda reabrir con Ctrl+Shift+T.
  const copia = JSON.parse(JSON.stringify(chat));
  datos.eliminarChat(id, { conservarAdjuntos: true });
  cerrados.push(copia);
  if (cerrados.length > 8) {
    const viejo = cerrados.shift();
    for (const mensaje of viejo.mensajes) (mensaje.adjuntos ?? []).forEach((adjunto) => datos.eliminarAdjunto(adjunto));
  }
}

function reabrirCerrado() {
  const chat = cerrados.pop();
  if (!chat) throw new Error('No hay sesiones cerradas para reabrir.');
  datos.restaurarChat(chat);
  return verChat(chat);
}

/* ---------- Búsqueda ---------- */

const normalizar = (texto) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function textoMensaje(mensaje) {
  if (mensaje.rol === 'user') return mensaje.texto;
  return mensaje.api
    .filter(({ role }) => role === 'assistant')
    .flatMap(({ content }) => content.filter(({ type }) => type === 'text').map(({ text }) => text))
    .join('');
}

function fragmento(texto, buscado) {
  const plano = texto.replace(/\s+/g, ' ');
  const lugar = normalizar(plano).indexOf(buscado);
  if (lugar < 0) return null;
  const desde = Math.max(0, lugar - 30);
  return `${desde > 0 ? '…' : ''}${plano.slice(desde, lugar + 90)}`;
}

function buscar(consulta) {
  const buscado = normalizar(String(consulta).replace(/\s+/g, ' ').trim());
  if (!buscado) return [];
  const coincide = (texto) => normalizar(texto ?? '').includes(buscado);
  const encontrados = [];
  for (const { id, nombre, descripcion } of recientes(datos.proyectos)) {
    if (coincide(nombre) || coincide(descripcion)) encontrados.push({ clase: 'proyecto', id, titulo: nombre, detalle: descripcion });
  }
  const porContenido = [];
  for (const chat of recientes(datos.chats)) {
    if (chat.temporal) continue;
    if (coincide(chat.titulo)) {
      encontrados.push({ clase: 'chat', id: chat.id, titulo: chat.titulo, detalle: '' });
      continue;
    }
    for (const mensaje of chat.mensajes) {
      const detalle = fragmento(textoMensaje(mensaje), buscado);
      if (detalle === null) continue;
      porContenido.push({ clase: 'chat', id: chat.id, titulo: chat.titulo, detalle });
      break;
    }
  }
  for (const { id, titulo, contenido } of recientes(datos.artefactos)) {
    if (coincide(titulo) || coincide(contenido)) encontrados.push({ clase: 'artefacto', id, titulo, detalle: 'Artefacto' });
  }
  for (const sesion of codigo.verTodo().sesiones) {
    if (coincide(sesion.titulo)) encontrados.push({ clase: 'codigo', id: sesion.id, titulo: sesion.titulo, detalle: 'Sesión de código' });
  }
  for (const tarea of programadas.listar()) {
    if (coincide(tarea.nombre) || coincide(tarea.texto)) encontrados.push({ clase: 'programada', id: tarea.id, titulo: tarea.nombre, detalle: 'Tarea programada' });
  }
  return [...encontrados, ...porContenido].slice(0, 50);
}

// Lo que recibe Claude cuando busca en las conversaciones guardadas. Gana el chat que tiene más
// palabras de la consulta; las de incógnito no se guardan ni aparecen.
function buscarEnChats(consulta, actual) {
  const palabras = [...new Set(normalizar(String(consulta ?? '')).split(/[^\p{L}\p{N}]+/u).filter((palabra) => palabra.length > 2))].slice(0, 12);
  const candidatos = [];
  for (const chat of recientes(datos.chats)) {
    if (chat.temporal || chat.id === actual) continue;
    if (palabras.length === 0) {
      candidatos.push({ chat, puntos: 0, partes: chat.mensajes.slice(0, 2).map((m) => textoMensaje(m).slice(0, 300)) });
      if (candidatos.length === 8) break;
      continue;
    }
    const textos = chat.mensajes.map(textoMensaje);
    const planos = [chat.titulo, ...textos].map(normalizar);
    const halladas = palabras.filter((palabra) => planos.some((texto) => texto.includes(palabra)));
    if (halladas.length === 0) continue;
    const partes = textos
      .map((texto, i) => ({ texto, cuantas: halladas.filter((palabra) => planos[i + 1].includes(palabra)).length }))
      .filter(({ cuantas }) => cuantas > 0)
      .sort((a, b) => b.cuantas - a.cuantas)
      .slice(0, 3)
      .map(({ texto }) => {
        const plano = texto.replace(/\s+/g, ' ');
        const lugar = Math.min(...halladas.map((palabra) => normalizar(plano).indexOf(palabra)).filter((i) => i >= 0));
        return plano.slice(Math.max(0, lugar - 200), lugar + 500);
      });
    candidatos.push({ chat, puntos: halladas.length, partes });
  }
  // El orden es estable: a igual cantidad de palabras queda primero el más reciente.
  const elegidos = candidatos.sort((a, b) => b.puntos - a.puntos).slice(0, 8);
  if (elegidos.length === 0) return 'No hay conversaciones anteriores sobre eso.';
  return elegidos.map(({ chat, partes }) =>
    `# ${chat.titulo} (${new Date(chat.modificado).toLocaleDateString('es', { dateStyle: 'long' })})\n${partes.map((parte) => `- ${parte}`).join('\n')}`,
  ).join('\n\n');
}

/* ---------- Archivos ---------- */

async function importarCarpeta(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Elegir una carpeta', properties: ['openDirectory'] });
  if (canceled) return null;
  const { archivos, omitidos } = datos.leerCarpeta(filePaths[0]);
  if (archivos.length === 0) throw new Error('No encontré archivos de texto en esa carpeta.');
  const proyecto = datos.guardarProyecto({ nombre: path.basename(filePaths[0]), descripcion: `Copia de ${filePaths[0]}`, archivos });
  return { proyecto, omitidos };
}

async function elegirAdjuntos(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Abrir archivo', properties: ['openFile', 'multiSelections'],
  });
  if (canceled) return [];
  const guardados = [];
  for (const archivo of filePaths) {
    const contenido = await fs.readFile(archivo);
    guardados.push(datos.guardarAdjunto(path.basename(archivo), contenido));
  }
  return guardados;
}

async function descargar(win, { titulo, tipo, lenguaje, contenido }) {
  const EXTENSIONES = { javascript: 'js', typescript: 'ts', python: 'py', html: 'html', css: 'css', json: 'json', java: 'java', bash: 'sh', sql: 'sql' };
  const extension = { html: 'html', svg: 'svg', markdown: 'md' }[tipo] ?? EXTENSIONES[lenguaje?.toLowerCase()] ?? 'txt';
  const nombre = titulo.replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'artefacto';
  const carpeta = !app.isPackaged && process.env.RUSTY_GUARDAR_EN ? process.env.RUSTY_GUARDAR_EN : app.getPath('downloads');
  const directo = path.join(carpeta, `${nombre}.${extension}`);
  if (!datos.verAjustes().preguntarDescarga) {
    try {
      // `wx` no pisa un archivo que ya existe: en ese caso se pregunta.
      await fs.writeFile(directo, contenido, { encoding: 'utf8', flag: 'wx' });
      return directo;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  const { canceled, filePath } = await dialog.showSaveDialog(win, { defaultPath: directo });
  if (canceled) return false;
  await fs.writeFile(filePath, contenido, 'utf8');
  return filePath;
}

/* ---------- Tareas programadas ---------- */

async function ejecutarProgramada({ id, nombre, texto, proyecto }) {
  const resultado = await enviar({ texto, proyecto, titulo: `⏰ ${nombre}`.slice(0, 120), tarea: { id, nombre } });
  return { faltaClave: Boolean(resultado.faltaClave), chatId: resultado.chat?.id ?? null };
}

/* ---------- Conexiones ---------- */

// `alAbrirTerminal(id)`: apareció una sesión de Claude Code en una terminal.
async function iniciar({ alAbrirTerminal, alCambiar: cambio } = {}) {
  alCambiar = cambio ?? alCambiar;
  datos.iniciar();
  uso.iniciar(datos.rutaDatos(), { alCambiar: avisarCambio });
  await suscripcion.refrescarEstado();
  conectores.alCambiar(() => avisarCambio());
  codigo.iniciar({
    avisar, avisarCambio, claveApi: datos.leerClave,
    alTerminar: (sesion, turno) => {
      if (turno.fin === 'detenido') return;
      avisos.notificar({
        clase: 'completada', titulo: `${turno.error ? 'Code terminó con un error' : 'Code terminó'}: ${sesion.titulo}`,
        cuerpo: turno.error ?? turno.bloques.findLast(({ t }) => t === 'texto')?.texto ?? 'La tarea está lista.',
        destino: { sesionId: sesion.id },
      });
    },
  });
  programadas.iniciar({ ruta: datos.rutaDatos(), ejecutar: ejecutarProgramada, avisarCambio, avisar, alFallar: (tarea, error) => {
    avisos.notificar({ clase: 'programada', titulo: `Falló la tarea: ${tarea.nombre}`, cuerpo: error });
  } });
  remoto.iniciar({ rutaDatos: datos.rutaDatos(), avisar, avisarCambio });
  // Seguir y manejar terminales usa la sesión de Claude: no va en la edición para distribuir.
  if (!variante.distribuible) vivas.iniciar({ alAbrir: alAbrirTerminal, avisarCambio, alAvisar: avisos.notificar });
  // Importa en segundo plano lo que haya en Claude (local + ZIP del export en Descargas).
  importador.iniciar({
    rutaDatos: datos.rutaDatos(),
    avisar,
    avisarCambio: async () => {
      avisarCambio();
      try { await conectores.aplicar(datos.leerConfigMcp()); } catch (error) { console.error('Conectores:', error); }
    },
  });

  // Los errores vuelven como dato, para que la interfaz muestre solo el mensaje.
  const atenderPedido = (canal, accion, cambia = false) =>
    ipcMain.handle(canal, async (event, valor) => {
      try {
        const resultado = await accion(valor, BrowserWindow.fromWebContents(event.sender));
        if (cambia) avisarCambio();
        return { resultado };
      } catch (error) {
        console.error(`[IPC ${canal}]`, error);
        return { error: error.message };
      }
    });

  // En la edición para distribuir, lo que depende de la suscripción no se puede pedir.
  const soloPersonal = (accion) => (...valores) => {
    if (variante.distribuible) throw new Error('Esta edición de Rusty usa solo la clave de la API de Claude.');
    return accion(...valores);
  };

  atenderPedido('datos:todo', verTodo);
  atenderPedido('datos:buscar', buscar);
  atenderPedido('datos:reabrir', reabrirCerrado, true);
  atenderPedido('ajustes:cambiar', datos.cambiarAjustes, true);
  atenderPedido('ajustes:clave', async (clave) => {
    if (clave) {
      await claude.probarClave(clave).catch((error) => {
        throw new Error(claude.explicarError(error));
      });
    }
    await datos.guardarClave(clave);
  }, true);
  atenderPedido('suscripcion:estado', (forzar) => (forzar ? suscripcion.refrescarEstado() : suscripcion.asegurarEstado()), true);
  atenderPedido('suscripcion:cerrar-sesion', () => suscripcion.cerrarSesion(), true);
  atenderPedido('uso:ver', () => uso.ver());
  atenderPedido('uso:actualizar', (opciones) => suscripcion.actualizarUso(opciones ?? {}));
  atenderPedido('remoto:ver', () => remoto.ver());
  atenderPedido('remoto:iniciar', soloPersonal((opciones) => remoto.iniciarServidor(opciones)), true);
  atenderPedido('remoto:detener', (pid) => remoto.detener(pid), true);
  atenderPedido('remoto:preferencias', (cambios) => remoto.cambiarPreferencias(cambios));
  atenderPedido('remoto:confianza', (carpeta) => ({ carpeta, confiada: remoto.confianza(carpeta) }));
  atenderPedido('codigo:importar-sesion', (valor) => codigo.importarSesionCli(
    typeof valor === 'string' ? valor : valor?.sessionId,
    typeof valor === 'object' && valor ? valor : undefined,
  ), true);
  atenderPedido('claude:importar-local', () => importador.migrarLocal({ auto: false }));
  atenderPedido('claude:importar', async (valor, win) => {
    let ruta = typeof valor?.ruta === 'string' && valor.ruta.trim() ? valor.ruta.trim() : null;
    if (!ruta && valor?.elegir) {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: 'Elegir el export de Claude (ZIP o manifiesto JSON)',
        properties: ['openFile'],
        filters: [{ name: 'Export de Claude (ZIP o manifiesto JSON)', extensions: ['zip', 'json'] }],
      });
      if (canceled) return { cancelado: true };
      ruta = filePaths[0];
    }
    return importador.importarExport(ruta, { auto: false });
  });
  atenderPedido('claude:estado-importacion', () => ({ ...importador.estadoPublico(), exportEnDescargas: Boolean(importador.buscarExportEnDescargas()) }));
  atenderPedido('suscripcion:iniciar-sesion', soloPersonal(async () => {
    const exe = suscripcion.buscarCli();
    if (!exe) throw new Error('No encontré Claude Code. Instálala y vuelve a intentar.');
    if (process.platform !== 'win32') throw new Error(`Abre una terminal y ejecuta: "${exe}" auth login`);
    return abrirTerminal({ exe, args: ['auth', 'login'] });
  }));

  atenderPedido('chat:abrir', (id) => verChat(obtenerChat(id)));
  atenderPedido('chat:enviar', enviar);
  atenderPedido('chat:detener', (id) => enCurso.get(id)?.cortar.abort());
  atenderPedido('chat:cambiar', ({ id, titulo, fijado, proyecto }) => {
    const chat = obtenerChat(id);
    if (typeof titulo === 'string' && titulo.trim()) chat.titulo = titulo.trim().slice(0, 120);
    if (typeof fijado === 'boolean') chat.fijado = fijado;
    if (proyecto !== undefined) chat.proyecto = datos.proyectos.has(proyecto) ? proyecto : null;
    datos.guardarChat(chat);
  }, true);
  atenderPedido('chat:eliminar', eliminarChat, true);
  ipcMain.handle('permiso:responder', (_event, { id, decision }) => {
    const pendiente = permisosPendientes.get(id);
    if (!pendiente) return false;
    pendiente.resolver(['una', 'siempre', 'denegar'].includes(decision) ? decision : 'denegar');
    return true;
  });

  atenderPedido('proyecto:guardar', ({ id, nombre, descripcion, instrucciones }) => {
    if (id && !datos.proyectos.has(id)) throw new Error('Ese proyecto ya no existe.');
    return datos.guardarProyecto({ id, nombre, descripcion, instrucciones });
  }, true);
  atenderPedido('proyecto:eliminar', datos.eliminarProyecto, true);
  atenderPedido('proyecto:carpeta', (_valor, win) => importarCarpeta(win), true);
  atenderPedido('proyecto:archivos', ({ id, agregar = [], quitar }) => {
    const proyecto = datos.proyectos.get(id);
    if (!proyecto) throw new Error('Ese proyecto ya no existe.');
    proyecto.archivos.filter((archivo) => archivo.id === quitar).forEach((archivo) => datos.eliminarAdjunto(archivo));
    datos.guardarProyecto({ id, archivos: [...proyecto.archivos.filter((archivo) => archivo.id !== quitar), ...agregar] });
  }, true);

  atenderPedido('adjunto:guardar', ({ nombre, contenido }) => datos.guardarAdjunto(String(nombre), contenido));
  atenderPedido('adjunto:descartar', (adjunto) => datos.eliminarAdjunto(adjunto));
  atenderPedido('adjunto:imagen', (adjunto) => `data:${adjunto.tipo};base64,${datos.leerAdjunto(adjunto).toString('base64')}`);
  atenderPedido('archivo:elegir', (_valor, win) => elegirAdjuntos(win));

  atenderPedido('artefacto:vista', crearVista);
  atenderPedido('artefacto:descargar', (artefacto, win) => descargar(win, artefacto));
  atenderPedido('artefacto:eliminar', datos.eliminarArtefacto, true);

  /* ---------- Conectores MCP ---------- */
  atenderPedido('conectores:estado', () => conectores.estados());
  atenderPedido('conectores:recargar', () => {
    const config = datos.leerConfigMcp();
    conectores.aplicar(config).catch((error) => console.error('Conectores:', error));
    return conectores.estados();
  });
  atenderPedido('conectores:reiniciar', (nombre) => {
    conectores.reiniciar(nombre).catch((error) => console.error('Conector:', error));
    return conectores.estados();
  });
  atenderPedido('conectores:leer', () => ({
    ruta: datos.rutaMcp(),
    texto: JSON.stringify(datos.leerConfigMcp(), null, 2),
  }));
  atenderPedido('conectores:guardar', (texto) => {
    datos.guardarConfigMcp(texto);
    conectores.aplicar(datos.leerConfigMcp()).catch((error) => console.error('Conectores:', error));
    return conectores.estados();
  }, true);
  atenderPedido('conectores:conectar', (nombre) => conectores.iniciarSesion(nombre), true);
  atenderPedido('conectores:cancelar', (nombre) => conectores.cancelarSesion(nombre));
  atenderPedido('conectores:desconectar', (nombre) => conectores.cerrarSesion(nombre), true);
  atenderPedido('conectores:agregar', async (valor) => {
    const config = datos.agregarConector(valor);
    // Algunos servidores no registran aplicaciones solos: piden un id (y a veces un secreto) de cliente.
    if (valor.clienteId) await conectores.fijarCliente(valor.nombre.trim(), config, { id: valor.clienteId.trim(), secreto: valor.clienteSecreto?.trim() });
    await conectores.aplicar(config);
    return conectores.estados();
  }, true);
  atenderPedido('conectores:quitar', async (nombre) => {
    await conectores.cerrarSesion(nombre).catch(() => {});
    await conectores.aplicar(datos.quitarConector(nombre));
  }, true);
  atenderPedido('conectores:permisos', () => datos.verAjustes().mcpPermisos);
  atenderPedido('conectores:revocar', ({ clave } = {}) => {
    datos.revocarPermisos(clave);
    return datos.verAjustes().mcpPermisos;
  }, true);

  /* ---------- Perfil ---------- */
  atenderPedido('perfil:ver', () => perfil.ver());
  atenderPedido('perfil:guardar', (cambios) => perfil.guardar(cambios), true);
  atenderPedido('perfil:foto', (_valor, win) => perfil.elegirFoto(win), true);
  atenderPedido('perfil:exportar', (_valor, win) => perfil.exportar(win));

  /* ---------- Modo Código ---------- */
  atenderPedido('codigo:todo', () => codigo.verTodo());
  atenderPedido('codigo:abrir', (id) => codigo.abrir(id));
  atenderPedido('codigo:enviar', (valor) => (vivas.tiene(valor?.id) ? vivas.enviar(valor) : codigo.enviar(valor)), true);
  atenderPedido('codigo:responder', (valor) => vivas.responder(valor));
  atenderPedido('codigo:detener', (id) => (vivas.tiene(id) ? vivas.detener(id) : codigo.detener(id)));
  atenderPedido('codigo:eliminar', (id) => codigo.eliminar(id), true);
  atenderPedido('codigo:cambiar', (valor) => codigo.cambiar(valor), true);
  atenderPedido('codigo:carpeta', (_valor, win) => codigo.elegirCarpeta(win), true);
  atenderPedido('codigo:preferencias', (valor) => codigo.cambiarPreferencias(valor), true);
  atenderPedido('codigo:configuracion', (valor) => codigo.configurarCli(valor ?? {}), true);
  atenderPedido('codigo:archivos', (carpeta) => codigo.listarArchivos(carpeta));
  atenderPedido('codigo:leer', ({ carpeta, ruta }) => codigo.leerArchivo(carpeta, ruta));
  atenderPedido('codigo:terminal', ({ carpeta, comando }) => codigo.ejecutarComando(carpeta, comando));
  atenderPedido('codigo:cambios', (carpeta) => codigo.cambiosGit(carpeta));
  atenderPedido('codigo:importar', () => codigo.importarSesionesCli(), true);
  // El avance de una sesión de código llega por 'codigo:avance' (lo reenvía el avisar de arriba).

  /* ---------- Tareas programadas ---------- */
  atenderPedido('programada:guardar', (valor) => programadas.guardar(valor), true);
  atenderPedido('programada:eliminar', (id) => programadas.eliminar(id), true);
  atenderPedido('programada:alternar', ({ id, activa }) => programadas.alternar(id, activa), true);
  atenderPedido('programada:ejecutar', (id) => programadas.ejecutarAhora(id));

  /* ---------- Claude Duet ---------- */
  atenderPedido('dueto:enviar', async ({ modeloA, modeloB, texto }) => {
    const { clave, ajustes, acceso } = await resolverAcceso();
    if (!acceso) return { faltaClave: true };
    texto = String(texto ?? '').trim();
    if (!texto) throw new Error('Escribe el pedido para el dúo.');
    if (!modeloA || !modeloB) throw new Error('Elige los dos modelos.');
    if (acceso === 'suscripcion') return suscripcion.dueto({ modeloA, modeloB, texto, esfuerzo: ajustes.esfuerzo });
    return claude.dueto({ clave, modeloA, modeloB, texto, esfuerzo: ajustes.esfuerzo });
  });

  // Arranque en segundo plano de los conectores configurados.
  conectores.aplicar(datos.leerConfigMcp()).catch((error) => console.error('Conectores:', error));
}

async function cerrar() {
  for (const { cortar } of enCurso.values()) cortar.abort();
  codigo.cerrar();
  importador.detener();
  programadas.cerrar();
  vivas.cerrar();
  await Promise.allSettled([remoto.cerrar(), conectores.cerrar()]);
}

// ¿Hay algo en marcha que se cortaría si la computadora se suspende?
const trabajando = () => enCurso.size > 0 || codigo.trabajando();

module.exports = { iniciar, cerrar, trabajando, preferenciasCodigo: () => codigo.verTodo().preferencias };
