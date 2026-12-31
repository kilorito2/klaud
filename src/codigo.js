// Modo Código: sesiones locales que ejecutan Claude Code CLI en una carpeta de
// trabajo, más las herramientas del panel lateral (archivos, terminal, cambios).
const { app, dialog } = require('electron');
const { spawn, execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const uso = require('./uso');
const variante = require('./variante');

const RITMO = 50;
const SALIDA_MAXIMA = 100_000;
const PREFERENCIAS = {
  modelo: '', esfuerzo: '', permisos: 'auto',
  memoria: true, // memoria automática del proyecto
  sugerencias: true, // propone el próximo mensaje
  flujos: true, // flujos de trabajo dinámicos
  cambiarModelo: true, // seguir con otro modelo si se marca un mensaje
  resumen: true, // cerrar con un resumen y próximos pasos
  estilo: '', // estilo de salida; vacío: el de Claude Code
  permitirOmision: false, // ofrecer el modo «Sin permisos»
  vista: 'normal',
  archivarDias: 0,
  abrirArchivos: true, // mostrar en el panel lo que escribe Claude
  enlacesDentro: true, // abrir los enlaces en el navegador del panel
  cookies: 'salir',
};
const ELEGIBLES = { vista: ['normal', 'enfoque', 'pensamiento', 'detallada'], archivarDias: [0, 7, 14, 30, 90], cookies: ['salir', 'compartidas', 'sesion'] };
const RESUMEN = 'Cuando termines una tarea que cambió archivos o ejecutó acciones, cerrá con un resumen de una o dos frases y, si corresponde, hasta tres próximos pasos concretos.';
const DIA = 24 * 60 * 60_000;
const MODOS = new Set(['auto', 'acceptEdits', 'manual', 'dontAsk', 'plan', 'bypassPermissions']);
const IGNORAR = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'target', 'vendor', '__pycache__', '.next', '.cache', '.idea', '.vscode']);
const MAX_ARCHIVOS = 700;

let raiz; // userData/datos
let avisar = () => {};
let avisarCambio = () => {};
let alTerminar = () => {};
let claveApi = async () => null;
let preferencias = { ...PREFERENCIAS };
const carpetas = [];
const sesiones = new Map();
// id → { cortar, turno }
const enCurso = new Map();
// Sesiones abiertas ahora en una terminal: id → { estado, esperando, url }. Las maneja vivas.js.
const vivas = new Map();
// Diálogos en los que «sí» no es una simple aprobación, o que pertenecen a un subagente: se
// contestan en la terminal, donde se ven las opciones.
const SOLO_EN_TERMINAL = new Set(['ExitPlanMode', 'AskUserQuestion', 'Agent', 'Task', 'Workflow']);

const ruta = (...partes) => path.join(raiz, ...partes);
const rutaIndice = () => ruta('codigo.json');
const carpetaSesiones = () => ruta('codigo');

function leerJson(archivo, siFalta) {
  try {
    return JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } catch {
    return siFalta;
  }
}

function escribirJson(archivo, valor) {
  const temporal = `${archivo}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(valor));
  fs.renameSync(temporal, archivo);
}

function guardarIndice() {
  escribirJson(rutaIndice(), { preferencias, carpetas });
}

// Copia serializable de la sesión, sin el avance parcial (solo vive en memoria).
function sesionPlana(sesion) {
  return {
    ...sesion,
    mensajes: sesion.mensajes.map((mensaje) => {
      if (mensaje.rol !== 'assistant') return mensaje;
      const { _parcial, ...resto } = mensaje;
      return resto;
    }),
  };
}

function guardarSesion(sesion) {
  if (!sesiones.has(sesion.id)) return;
  fs.mkdirSync(carpetaSesiones(), { recursive: true });
  escribirJson(ruta('codigo', `${sesion.id}.json`), sesionPlana(sesion));
}

/* ---------- Vistas ---------- */

function bloquesVisibles(turno) {
  const visibles = turno.bloques.map((bloque) => {
    const { _json, ...resto } = bloque;
    return resto;
  });
  if (Array.isArray(turno._parcial)) {
    for (const bloque of turno._parcial) {
      if (!bloque) continue;
      const { _json, ...resto } = bloque;
      if (resto.t === 'texto' || resto.t === 'pensando') {
        if (resto.texto?.trim()) visibles.push(resto);
      } else if (resto.t === 'herramienta') {
        visibles.push({ ...resto, parcial: true });
      }
    }
  }
  return visibles;
}

const resumen = ({ id, titulo, carpeta, modificado, fijado, importada, cliId, archivada }) => ({
  id, titulo, carpeta, modificado, fijado: Boolean(fijado), importada: Boolean(importada), archivada: Boolean(archivada),
  enCurso: enCurso.has(id) || vivas.get(id)?.estado === 'busy', viva: vivas.has(id),
  cliId: cliId ?? null,
});

function verViva(sesion) {
  const viva = vivas.get(sesion.id);
  if (!viva) return null;
  const pendientes = viva.esperando === 'permission prompt'
    ? (sesion.mensajes.at(-1)?.bloques ?? []).filter((b) => b.t === 'herramienta' && !b.resultado)
    : [];
  // Solo se ofrece aprobar cuando se sabe con certeza qué se está aprobando.
  const [unica] = pendientes.length === 1 && !SOLO_EN_TERMINAL.has(pendientes[0].nombre) ? pendientes : [];
  return { ...viva, permiso: unica ? { id: unica.id, nombre: unica.nombre, entrada: unica.entrada } : null };
}

function verSesion(sesion) {
  return {
    ...resumen(sesion),
    viva: verViva(sesion),
    creado: sesion.creado,
    sugerencia: sesion.sugerencia ?? null,
    cliId: sesion.cliId ?? null,
    mensajes: sesion.mensajes.map((mensaje) =>
      mensaje.rol === 'assistant'
        ? {
            rol: 'assistant',
            bloques: bloquesVisibles(mensaje),
            fin: mensaje.fin,
            error: mensaje.error,
            costo: mensaje.costo,
            duracionMs: mensaje.duracionMs,
            turnos: mensaje.turnos,
          }
        : mensaje,
    ),
  };
}

function recientes() {
  return [...sesiones.values()].sort((a, b) => Number(Boolean(b.fijado)) - Number(Boolean(a.fijado)) || b.modificado - a.modificado);
}

function verTodo() {
  return {
    sesiones: recientes().map(resumen),
    preferencias: preferenciasEfectivas(),
    carpetas: [...carpetas],
    estilos: estilosSalida(),
    remotoInicio: leerAjustesCli().remoteControlAtStartup === true,
    disponible: !comandoCli().falta,
  };
}

/* ---------- Inicio y ajustes ---------- */

function iniciar({ avisar: mostrar, avisarCambio: cambio, alTerminar: fin, claveApi: clave }) {
  alTerminar = fin ?? alTerminar;
  claveApi = clave ?? claveApi;
  avisar = mostrar;
  avisarCambio = cambio;
  raiz = path.join(app.getPath('userData'), 'datos');
  fs.mkdirSync(carpetaSesiones(), { recursive: true });
  const indice = leerJson(rutaIndice(), {});
  preferencias = { ...PREFERENCIAS, ...(indice.preferencias ?? {}) };
  if (!MODOS.has(preferencias.permisos)) preferencias.permisos = 'auto';
  // Quien ya usaba «Sin permisos» lo conserva.
  if (preferencias.permisos === 'bypassPermissions') preferencias.permitirOmision = true;
  for (const carpeta of indice.carpetas ?? []) if (typeof carpeta === 'string' && !carpetas.includes(carpeta)) carpetas.push(carpeta);
  for (const nombre of fs.readdirSync(carpetaSesiones())) {
    if (!nombre.endsWith('.json')) continue;
    const sesion = leerJson(ruta('codigo', nombre), null);
    if (!sesion?.id) continue;
    // Terminal que se abrió sin llegar a escribir nada: no hay conversación que conservar.
    if (sesion.soloViva && !sesion.mensajes?.length) {
      fs.rmSync(ruta('codigo', nombre), { force: true });
      continue;
    }
    // Una respuesta que quedó a medias cuando se cerró la app no puede seguir viva.
    for (const mensaje of sesion.mensajes ?? []) {
      if (mensaje.rol === 'assistant' && !mensaje.fin) {
        mensaje.fin = 'error';
        mensaje.error = 'La respuesta se interrumpió al cerrar la aplicación.';
      }
    }
    sesiones.set(sesion.id, sesion);
  }
  // Completa el historial de las sesiones que se importaron con versiones anteriores.
  vincularImportadas();
  archivarInactivas();
  guardarIndice();
}

function cambiarPreferencias(cambios) {
  if (typeof cambios?.modelo === 'string') preferencias.modelo = cambios.modelo.slice(0, 80);
  if (typeof cambios?.esfuerzo === 'string') preferencias.esfuerzo = cambios.esfuerzo.slice(0, 20);
  if (typeof cambios?.permisos === 'string' && MODOS.has(cambios.permisos)) preferencias.permisos = cambios.permisos;
  for (const [clave, inicial] of Object.entries(PREFERENCIAS)) {
    const valor = cambios?.[clave];
    if (typeof inicial === 'boolean' && typeof valor === 'boolean') preferencias[clave] = valor;
    if (ELEGIBLES[clave]?.includes(valor)) preferencias[clave] = valor;
  }
  if (typeof cambios?.estilo === 'string' && (!cambios.estilo || estilosSalida().includes(cambios.estilo))) preferencias.estilo = cambios.estilo;
  // Apagar la opción también saca del modo a quien lo tenía elegido.
  if (!preferencias.permitirOmision && preferencias.permisos === 'bypassPermissions') preferencias.permisos = 'auto';
  if (cambios?.archivarDias) archivarInactivas();
  guardarIndice();
  return { ...preferencias };
}

// Archiva lo que no se tocó en la cantidad de días elegida. Nunca lo fijado ni lo que está activo.
function archivarInactivas() {
  if (!preferencias.archivarDias) return;
  const limite = Date.now() - preferencias.archivarDias * DIA;
  for (const sesion of sesiones.values()) {
    if (sesion.archivada || sesion.fijado || sesion.modificado > limite || enCurso.has(sesion.id) || vivas.has(sesion.id)) continue;
    sesion.archivada = true;
    guardarSesion(sesion);
  }
}

/* ---------- Configuración de Claude Code (~/.claude) ---------- */

const carpetaCli = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const rutaAjustesCli = () => path.join(carpetaCli(), 'settings.json');
const leerAjustesCli = () => {
  const ajustes = leerJson(rutaAjustesCli(), {});
  return ajustes && typeof ajustes === 'object' ? ajustes : {};
};

// Estilos de salida: los que trae Claude Code y los que haya creado el usuario.
function estilosSalida() {
  let propios = [];
  try {
    propios = fs.readdirSync(path.join(carpetaCli(), 'output-styles')).filter((nombre) => nombre.endsWith('.md')).map((nombre) => nombre.slice(0, -3));
  } catch { /* no creó ninguno */ }
  return ['default', 'Explanatory', 'Learning', ...propios];
}

// Cambia una sola clave de settings.json y conserva el resto. Es la configuración de Claude Code,
// así que ante un archivo que no se entiende no se escribe nada.
function configurarCli({ remotoInicio }) {
  const archivo = rutaAjustesCli();
  let actuales = {};
  if (fs.existsSync(archivo)) {
    try { actuales = JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch {
      throw new Error(`No pude leer ${archivo}: tiene un error de formato. Corregilo antes de cambiarlo desde acá.`);
    }
  }
  if (typeof remotoInicio === 'boolean') {
    if (remotoInicio) actuales.remoteControlAtStartup = true;
    else delete actuales.remoteControlAtStartup;
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    const temporal = `${archivo}.rusty.tmp`;
    fs.writeFileSync(temporal, `${JSON.stringify(actuales, null, 2)}\n`);
    fs.renameSync(temporal, archivo);
  }
  return { ruta: archivo, remotoInicio: actuales.remoteControlAtStartup === true };
}

/* ---------- Ejecución de Claude Code CLI ---------- */

// Lo elegido en Configuración → Code, con los nombres de Claude Code. Solo va lo que cambia algo.
function ajustesSesion() {
  return {
    ...(!preferencias.memoria && { autoMemoryEnabled: false }),
    ...(!preferencias.flujos && { disableWorkflows: true }),
    ...(!preferencias.cambiarModelo && { switchModelsOnFlag: false }),
    ...(preferencias.estilo && { outputStyle: preferencias.estilo }),
  };
}

// Solo en desarrollo se puede apuntar a otro ejecutable o a un guion de pruebas.
function comandoCli() {
  if (!app.isPackaged && process.env.RUSTY_CLAUDE_CODE_SCRIPT) {
    return { exe: process.execPath, prefijo: [process.env.RUSTY_CLAUDE_CODE_SCRIPT], env: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  const override = !app.isPackaged ? process.env.RUSTY_CLAUDE_CODE : undefined;
  if (override) return { exe: override, prefijo: [], env: {} };
  const nombre = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const carpetasPath = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const encontrado = [path.join(os.homedir(), '.local', 'bin'), ...carpetasPath]
    .map((carpeta) => path.join(carpeta, nombre))
    .find((candidato) => fs.existsSync(candidato));
  // Sin instalación se deja el nombre suelto: al ejecutarlo da ENOENT y se explica el error.
  return { exe: encontrado ?? nombre, prefijo: [], env: {}, falta: !encontrado };
}

function argumentosCli(sesion, texto) {
  const efectivas = preferenciasEfectivas();
  const args = [
    '--print',
    '--output-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-mode', preferencias.permisos,
  ];
  if (preferencias.permisos !== 'bypassPermissions') args.push('--permission-prompts', 'none');
  if (efectivas.modeloCli) args.push('--model', efectivas.modeloCli);
  if (efectivas.esfuerzoEfectivo) args.push('--effort', efectivas.esfuerzoEfectivo);
  const ajustes = ajustesSesion();
  if (Object.keys(ajustes).length > 0) args.push('--settings', JSON.stringify(ajustes));
  if (preferencias.sugerencias) args.push('--prompt-suggestions', 'true');
  if (preferencias.resumen) args.push('--append-system-prompt', RESUMEN);
  if (sesion.cliId) args.push('--resume', sesion.cliId);
  else args.push('--session-id', sesion.cliNuevo ?? (sesion.cliNuevo = randomUUID()));
  args.push(texto);
  return args;
}

// Modelo y esfuerzo efectivos: lo elegido en Rusty o, si está vacío, lo que use Claude Code
// en ~/.claude/settings.json (`model` puede ser un alias como «opus»; el esfuerzo sale de
// `modelSettings[<modelo>].effortLevel`). Así la portada muestra «Opus 5.6 Extra» como la oficial.
function preferenciasEfectivas() {
  const ajustes = leerAjustesCli();
  const familias = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2' };
  const solicitado = preferencias.modelo || (typeof ajustes.model === 'string' ? ajustes.model : '');
  const clave = String(solicitado || '').toLowerCase();
  const modeloVisible = familias[clave] || clave;
  const ajustesModelo = ajustes.modelSettings && typeof ajustes.modelSettings === 'object'
    ? (ajustes.modelSettings[modeloVisible] || ajustes.modelSettings[clave] || {})
    : {};
  const esfuerzoVisible = preferencias.esfuerzo || (typeof ajustesModelo.effortLevel === 'string' ? ajustesModelo.effortLevel : '');
  return {
    ...preferencias,
    modeloEfectivo: modeloVisible,
    esfuerzoEfectivo: esfuerzoVisible,
    modeloCli: solicitado,
  };
}

const nombreModo = {
  error_max_turns: 'Claude Code llegó al máximo de turnos.',
  error_max_budget_usd: 'Claude Code llegó al presupuesto máximo.',
  error_during_execution: 'Claude Code no pudo completar la tarea.',
};

function procesarEvento(sesion, turno, evento, estado) {
  if (!evento || typeof evento !== 'object') return;
  if (evento.session_id && sesion.cliId !== evento.session_id) {
    sesion.cliId = evento.session_id;
    estado.cambio = true;
  }
  if (evento.type === 'rate_limit_event') {
    uso.registrar(evento);
    return;
  }
  if (evento.type === 'prompt_suggestion') {
    if (typeof evento.suggestion === 'string') sesion.sugerencia = evento.suggestion.trim().slice(0, 500) || null;
    return;
  }
  if (evento.type === 'system' && evento.subtype === 'init') {
    if (Array.isArray(evento.tools)) estado.herramientas = evento.tools;
    if (evento.model) estado.modelo = evento.model;
    return;
  }
  if (evento.type === 'stream_event') {
    if (evento.parent_tool_use_id) return; // Subagentes: no se mezclan con la respuesta principal.
    const ev = evento.event;
    if (!ev) return;
    if (ev.type === 'message_start') {
      turno._parcial = [];
      return;
    }
    if (ev.type === 'content_block_start') {
      const cb = ev.content_block ?? {};
      if (!turno._parcial) turno._parcial = [];
      if (cb.type === 'text') turno._parcial[ev.index] = { t: 'texto', texto: cb.text ?? '' };
      else if (cb.type === 'thinking') turno._parcial[ev.index] = { t: 'pensando', texto: cb.thinking ?? '' };
      else if (cb.type === 'tool_use') turno._parcial[ev.index] = { t: 'herramienta', id: cb.id, nombre: cb.name, entrada: {}, _json: '' };
      return;
    }
    if (ev.type === 'content_block_delta') {
      const bloque = turno._parcial?.[ev.index];
      const delta = ev.delta ?? {};
      if (!bloque) return;
      if (delta.type === 'text_delta' && bloque.t === 'texto') bloque.texto += delta.text ?? '';
      else if (delta.type === 'thinking_delta' && bloque.t === 'pensando') bloque.texto += delta.thinking ?? '';
      else if (delta.type === 'input_json_delta' && bloque.t === 'herramienta') bloque._json += delta.partial_json ?? '';
      return;
    }
    if (ev.type === 'content_block_stop') {
      const bloque = turno._parcial?.[ev.index];
      if (bloque?.t === 'herramienta') {
        try {
          bloque.entrada = bloque._json ? JSON.parse(bloque._json) : {};
        } catch {
          bloque.entrada = {};
        }
        delete bloque._json;
      }
    }
    return;
  }
  if (evento.type === 'assistant') {
    // Mensaje completo y autoritativo: reemplaza la vista parcial.
    turno._parcial = [];
    for (const bloque of evento.message?.content ?? []) {
      if (bloque.type === 'text' && bloque.text?.trim()) turno.bloques.push({ t: 'texto', texto: bloque.text });
      else if (bloque.type === 'thinking' && bloque.thinking) turno.bloques.push({ t: 'pensando', texto: bloque.thinking });
      else if (bloque.type === 'tool_use') turno.bloques.push({ t: 'herramienta', id: bloque.id, nombre: bloque.name, entrada: bloque.input ?? {} });
    }
    return;
  }
  if (evento.type === 'user') {
    const content = evento.message?.content;
    if (!Array.isArray(content)) return;
    for (const bloque of content) {
      if (bloque.type !== 'tool_result') continue;
      const destino = [...turno.bloques, ...(turno._parcial ?? [])].find((b) => b?.t === 'herramienta' && b.id === bloque.tool_use_id);
      if (!destino) continue;
      const texto = typeof bloque.content === 'string'
        ? bloque.content
        : Array.isArray(bloque.content)
          ? bloque.content.map((parte) => parte?.type === 'text' ? parte.text : `[${parte?.type ?? 'contenido'}]`).join('\n')
          : '';
      destino.resultado = {
        salida: texto.slice(0, 20_000),
        ...(bloque.is_error && { error: 'La herramienta falló' }),
      };
    }
    return;
  }
  if (evento.type === 'result') {
    const fallo = evento.is_error || evento.subtype !== 'success';
    turno.fin = fallo ? 'error' : 'listo';
    if (fallo) {
      turno.error = (typeof evento.result === 'string' && evento.result.trim())
        || (typeof evento.error === 'string' && evento.error)
        || nombreModo[evento.subtype]
        || `Claude Code terminó con error (${evento.subtype ?? 'desconocido'}).`;
    }
    if (typeof evento.total_cost_usd === 'number') turno.costo = evento.total_cost_usd;
    if (typeof evento.duration_ms === 'number') turno.duracionMs = evento.duration_ms;
    if (typeof evento.num_turns === 'number') turno.turnos = evento.num_turns;
    delete turno._parcial;
  }
}

async function ejecutar(sesion, turno, texto, cortar) {
  const cli = comandoCli();
  const args = [...cli.prefijo, ...argumentosCli(sesion, texto)];
  const estado = { cambio: false, herramientas: [], modelo: null };
  // La edición para distribuir ejecuta Claude Code con la clave de quien la usa.
  const clave = variante.distribuible ? await claveApi() : null;
  let proceso;
  try {
    proceso = spawn(cli.exe, args, {
      cwd: sesion.carpeta,
      env: { ...process.env, ...cli.env, ...(clave && { ANTHROPIC_API_KEY: clave }) },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
  } catch (error) {
    turno.fin = 'error';
    turno.error = `No se pudo iniciar Claude Code: ${error.message}`;
    enCurso.delete(sesion.id);
    guardarSesion(sesion);
    avisar('codigo:avance', sesion.id, verSesion(sesion), false);
    avisarCambio();
    return undefined;
  }

  return new Promise((resolve) => {
    let stderr = '';
    let restos = '';
    let temporizador = null;
    let terminado = false;
    let vioResultado = false;
    let vioEvento = false;
    const avance = () => {
      temporizador = null;
      avisar('codigo:avance', sesion.id, verSesion(sesion), enCurso.has(sesion.id));
    };
    const programar = () => {
      if (temporizador === null) temporizador = setTimeout(avance, RITMO);
    };
    const cerrar = () => {
      if (terminado) return;
      terminado = true;
      clearTimeout(temporizador);
      turno._parcial = undefined;
      if (!sesion.cliId && sesion.cliNuevo && vioEvento) sesion.cliId = sesion.cliNuevo;
      if (!turno.fin) {
        turno.fin = cortar.signal.aborted ? 'detenido' : 'error';
        if (turno.fin === 'error') {
          turno.error = stderr.trim().slice(-2000)
            || 'Claude Code se cerró sin devolver un resultado. Comprueba que esté instalado e iniciado sesión (`claude`).';
        }
      }
      enCurso.delete(sesion.id);
      sesion.modificado = Date.now();
      guardarSesion(sesion);
      avance();
      avisarCambio();
      if (sesiones.has(sesion.id)) alTerminar(sesion, turno);
      resolve();
    };

    cortar.signal.addEventListener('abort', () => {
      if (proceso.exitCode === null) {
        if (process.platform === 'win32') {
          const matar = spawn('taskkill', ['/pid', String(proceso.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          matar.on('error', () => { try { proceso.kill(); } catch { /* nada */ } });
        } else {
          try { proceso.kill('SIGTERM'); } catch { /* nada */ }
        }
      }
    }, { once: true });

    proceso.stdout.on('data', (trozo) => {
      restos += trozo.toString('utf8');
      for (;;) {
        const corte = restos.indexOf('\n');
        if (corte < 0) break;
        const linea = restos.slice(0, corte).trim();
        restos = restos.slice(corte + 1);
        if (!linea) continue;
        let evento;
        try {
          evento = JSON.parse(linea);
        } catch {
          continue; // Líneas que no son JSON (avisos de inicio, etc.).
        }
        vioEvento = true;
        if (evento.type === 'result') vioResultado = true;
        procesarEvento(sesion, turno, evento, estado);
        programar();
      }
    });
    proceso.stderr.on('data', (trozo) => {
      stderr = `${stderr}${trozo.toString('utf8')}`.slice(-4000);
    });
    proceso.on('error', (error) => {
      turno.fin = 'error';
      turno.error = error.code === 'ENOENT'
        ? 'No encontré Claude Code. Instálalo y comprueba que el comando `claude` funcione en una terminal.'
        : `No se pudo iniciar Claude Code: ${error.message}`;
      cerrar();
    });
    proceso.on('close', (codigo) => {
      if (!vioResultado && codigo !== 0 && !turno.fin) {
        turno.fin = cortar.signal.aborted ? 'detenido' : 'error';
        if (turno.fin === 'error') turno.error = stderr.trim().slice(-2000) || `Claude Code terminó con código ${codigo}.`;
      }
      cerrar();
    });
  });
}

/* ---------- Sesiones ---------- */

function obtener(id) {
  const sesion = sesiones.get(id);
  if (!sesion) throw new Error('Esa sesión ya no existe.');
  return sesion;
}

function abrir(id) {
  const sesion = obtener(id);
  sincronizarTranscripcion(sesion);
  return verSesion(sesion);
}

function tituloProvisorio(texto) {
  const linea = texto.replace(/\s+/g, ' ').trim();
  return linea.length > 48 ? `${linea.slice(0, 47).trimEnd()}…` : linea;
}

async function enviar({ id, texto, carpeta }) {
  texto = String(texto ?? '').trim();
  if (!texto) throw new Error('El mensaje está vacío.');
  let sesion;
  if (id) {
    sesion = obtener(id);
    if (enCurso.has(sesion.id)) throw new Error('Espera a que termine la respuesta, o detenla.');
    if (!fs.existsSync(sesion.carpeta)) throw new Error(`La carpeta de trabajo ya no existe: ${sesion.carpeta}`);
    // Lo que sigue lo escribe Rusty: el historial local pasa a ser la fuente de verdad.
    if (sesion.importada) sesion.importada = false;
  } else {
    let elegida = carpeta || carpetas[0];
    if (!elegida) throw new Error('Elige una carpeta de trabajo para la sesión.');
    elegida = path.resolve(elegida);
    if (!fs.existsSync(elegida) || !fs.statSync(elegida).isDirectory()) throw new Error('La carpeta de trabajo no existe.');
    const ahora = Date.now();
    sesion = {
      id: randomUUID(),
      titulo: tituloProvisorio(texto),
      carpeta: elegida,
      cliId: null,
      cliNuevo: null,
      creado: ahora,
      modificado: ahora,
      fijado: false,
      importada: false,
      mensajes: [],
    };
    sesiones.set(sesion.id, sesion);
    if (!carpetas.includes(elegida)) {
      carpetas.unshift(elegida);
      if (carpetas.length > 10) carpetas.length = 10;
      guardarIndice();
    }
  }

  const turno = { rol: 'assistant', bloques: [], fin: null };
  sesion.sugerencia = null;
  sesion.archivada = false;
  sesion.mensajes.push({ rol: 'user', texto }, turno);
  sesion.modificado = Date.now();
  guardarSesion(sesion);

  const cortar = new AbortController();
  enCurso.set(sesion.id, { cortar, turno });
  avisarCambio();
  // El proceso corre en segundo plano; el renderer recibe avances por 'codigo:avance'.
  setImmediate(() => {
    ejecutar(sesion, turno, texto, cortar).catch((error) => {
      turno.fin = 'error';
      turno.error = `Algo falló en la app: ${error.message}`;
      enCurso.delete(sesion.id);
      guardarSesion(sesion);
      avisar('codigo:avance', sesion.id, verSesion(sesion), false);
      avisarCambio();
    });
  });
  return { sesion: verSesion(sesion) };
}

function detener(id) {
  enCurso.get(id)?.cortar.abort();
}

function eliminar(id) {
  enCurso.get(id)?.cortar.abort();
  sesiones.delete(id);
  fs.rmSync(ruta('codigo', `${id}.json`), { force: true });
}

function cambiar({ id, titulo, fijado, archivada }) {
  const sesion = obtener(id);
  if (typeof titulo === 'string' && titulo.trim()) sesion.titulo = titulo.trim().slice(0, 120);
  if (typeof fijado === 'boolean') sesion.fijado = fijado;
  if (typeof archivada === 'boolean') sesion.archivada = archivada;
  sesion.modificado = Date.now();
  guardarSesion(sesion);
  return verSesion(sesion);
}

async function elegirCarpeta(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Elegir carpeta de trabajo', properties: ['openDirectory'] });
  if (canceled) return null;
  const elegida = path.resolve(filePaths[0]);
  if (!carpetas.includes(elegida)) carpetas.unshift(elegida);
  if (carpetas.length > 10) carpetas.length = 10;
  guardarIndice();
  return elegida;
}

/* ---------- Archivos del espacio de trabajo ---------- */

function dentroDe(carpeta, relativa) {
  const base = path.resolve(carpeta);
  const destino = path.resolve(base, relativa ?? '');
  if (destino !== base && !destino.startsWith(`${base}${path.sep}`)) throw new Error('Esa ruta queda fuera de la carpeta de trabajo.');
  return destino;
}

function listarArchivos(carpeta) {
  const base = path.resolve(carpeta);
  let total = 0;
  const recorrer = (absoluta, relativa, nivel) => {
    let entradas;
    try {
      entradas = fs.readdirSync(absoluta, { withFileTypes: true });
    } catch {
      return [];
    }
    entradas = entradas
      .filter((entrada) => !IGNORAR.has(entrada.name))
      .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    const salida = [];
    for (const entrada of entradas) {
      if (total >= MAX_ARCHIVOS) break;
      total += 1;
      const r = relativa ? `${relativa}/${entrada.name}` : entrada.name;
      if (entrada.isDirectory()) {
        salida.push({ nombre: entrada.name, ruta: r, tipo: 'carpeta', hijos: nivel < 5 ? recorrer(path.join(absoluta, entrada.name), r, nivel + 1) : [] });
      } else if (entrada.isFile()) {
        salida.push({ nombre: entrada.name, ruta: r, tipo: 'archivo' });
      }
    }
    return salida;
  };
  return { raiz: base, arbol: recorrer(base, '', 0) };
}

function leerArchivo(carpeta, relativa) {
  const absoluta = dentroDe(carpeta, relativa);
  const datos = fs.readFileSync(absoluta);
  if (datos.length > 512 * 1024) throw new Error('El archivo pesa más de 512 KB; ábrelo con otro editor.');
  if (datos.includes(0)) throw new Error('Ese archivo parece binario.');
  return { ruta: relativa, contenido: datos.toString('utf8') };
}

function ejecutarComando(carpeta, comando, timeout = 60_000) {
  return new Promise((resolve) => {
    const esWindows = process.platform === 'win32';
    const orden = esWindows ? (process.env.ComSpec || 'cmd.exe') : '/bin/sh';
    const args = esWindows ? ['/d', '/s', '/c', comando] : ['-c', comando];
    execFile(orden, args, { cwd: path.resolve(carpeta), timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (error, stdout, stderr) => {
      const salida = `${stdout ?? ''}${stderr ?? ''}`.slice(-SALIDA_MAXIMA);
      resolve({
        salida,
        codigo: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
        ...(error?.killed && { error: 'El comando tardó demasiado y se detuvo.' }),
      });
    });
  });
}

function cambiosGit(carpeta) {
  const ejecutar = (args) => new Promise((resolve) => {
    execFile('git', ['-C', path.resolve(carpeta), ...args], { windowsHide: true, maxBuffer: 2 * 1024 * 1024, timeout: 15_000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, salida: `${stdout ?? ''}${stderr ?? ''}` });
    });
  });
  return (async () => {
    const estado = await ejecutar(['status', '--short', '--branch']);
    if (!estado.ok) return { disponible: false, salida: '', error: estado.salida.trim() || 'Esta carpeta no es un repositorio de Git.' };
    const diff = await ejecutar(['diff', '--stat']);
    return { disponible: true, estado: estado.salida.trim(), diff: diff.salida.trim() };
  })();
}

/* ---------- Importar sesiones de Claude Code ---------- */

function textoDeContenido(contenido) {
  if (typeof contenido === 'string') return contenido;
  if (Array.isArray(contenido)) return contenido.filter((parte) => parte?.type === 'text').map((parte) => parte.text).join(' ');
  return '';
}

const MAX_TRANSCRIPCION = 16 * 1024 * 1024;
const MAX_MENSAJES_IMPORTADOS = 160;

// Los historiales de Claude Code pueden pesar cientos de MB: se lee el archivo completo
// hasta 16 MB y, si es más grande, solo su cola (descartando la primera línea partida).
function leerColaArchivo(rutaArchivo, maximo = MAX_TRANSCRIPCION) {
  const stat = fs.statSync(rutaArchivo);
  if (stat.size <= maximo) return fs.readFileSync(rutaArchivo, 'utf8');
  const fd = fs.openSync(rutaArchivo, 'r');
  try {
    const buffer = Buffer.alloc(maximo);
    fs.readSync(fd, buffer, 0, maximo, stat.size - maximo);
    const texto = buffer.toString('utf8');
    const corte = texto.indexOf('\n');
    return corte >= 0 ? texto.slice(corte + 1) : texto;
  } finally {
    fs.closeSync(fd);
  }
}

function datosDeArchivoCli(rutaArchivo) {
  let cliId = path.basename(rutaArchivo, '.jsonl');
  let cwd = null;
  let titulo = null;
  try {
    const fd = fs.openSync(rutaArchivo, 'r');
    const buffer = Buffer.alloc(160 * 1024);
    let leidos = 0;
    try {
      leidos = fs.readSync(fd, buffer, 0, buffer.length, 0);
    } finally {
      fs.closeSync(fd);
    }
    for (const linea of buffer.subarray(0, leidos).toString('utf8').split('\n')) {
      if (!linea.trim()) continue;
      let objeto;
      try {
        objeto = JSON.parse(linea);
      } catch {
        continue; // La última línea puede estar cortada.
      }
      if (objeto.sessionId && cliId === path.basename(rutaArchivo, '.jsonl')) cliId = objeto.sessionId;
      if (!cwd && typeof objeto.cwd === 'string') cwd = objeto.cwd;
      if (!titulo && objeto.type === 'user' && !objeto.isMeta) {
        const texto = textoDeContenido(objeto.message?.content).replace(/\s+/g, ' ').trim();
        if (texto) titulo = texto.slice(0, 80);
      }
      if (cwd && titulo) break;
    }
  } catch {
    return null;
  }
  if (!cwd || !fs.existsSync(cwd)) return null;
  return { cliId, cwd, titulo };
}

// Convierte el JSONL de una sesión de Claude Code en los mismos mensajes/bloques que usa
// Rusty: texto, razonamiento, herramientas con su entrada y el resultado de cada una.
function leerTranscripcion(rutaArchivo) {
  let texto;
  try {
    texto = leerColaArchivo(rutaArchivo);
  } catch {
    return [];
  }
  const mensajes = [];
  let assistant = null;
  const cerrar = () => {
    if (assistant) {
      assistant.fin = 'listo';
      mensajes.push(assistant);
      assistant = null;
    }
  };
  const buscarHerramienta = (id) => {
    for (let i = mensajes.length - 1; i >= 0; i -= 1) {
      const mensaje = mensajes[i];
      if (mensaje.rol !== 'assistant') continue;
      const bloque = mensaje.bloques?.find((b) => b.t === 'herramienta' && b.id === id);
      if (bloque) return bloque;
    }
    return assistant?.bloques.find((b) => b.t === 'herramienta' && b.id === id) ?? null;
  };
  for (const linea of texto.split('\n')) {
    if (!linea.trim()) continue;
    let objeto;
    try {
      objeto = JSON.parse(linea);
    } catch {
      continue;
    }
    if (!objeto || (objeto.type !== 'user' && objeto.type !== 'assistant')) continue;
    if (objeto.isMeta) continue;
    const contenido = objeto.message?.content;
    if (objeto.type === 'assistant') {
      const bloques = [];
      for (const bloque of Array.isArray(contenido) ? contenido : []) {
        if (!bloque || typeof bloque !== 'object') continue;
        if (bloque.type === 'text' && typeof bloque.text === 'string' && bloque.text.trim()) {
          bloques.push({ t: 'texto', texto: bloque.text });
        } else if (bloque.type === 'thinking' && typeof bloque.thinking === 'string' && bloque.thinking.trim()) {
          bloques.push({ t: 'pensando', texto: bloque.thinking });
        } else if (bloque.type === 'tool_use' && bloque.id) {
          bloques.push({
            t: 'herramienta', id: bloque.id, nombre: bloque.name ?? 'herramienta',
            entrada: bloque.input && typeof bloque.input === 'object' ? bloque.input : {},
          });
        }
      }
      if (bloques.length === 0) continue;
      if (!assistant) assistant = { rol: 'assistant', bloques: [], fin: 'listo' };
      assistant.bloques.push(...bloques);
      continue;
    }
    if (typeof contenido === 'string') {
      const limpio = contenido.trim();
      if (!limpio) continue;
      cerrar();
      mensajes.push({ rol: 'user', texto: limpio });
      continue;
    }
    if (!Array.isArray(contenido)) continue;
    const resultados = contenido.filter((bloque) => bloque?.type === 'tool_result');
    for (const resultado of resultados) {
      const destino = buscarHerramienta(resultado.tool_use_id);
      if (!destino) continue;
      const salida = typeof resultado.content === 'string'
        ? resultado.content
        : Array.isArray(resultado.content)
          ? resultado.content.map((parte) => parte?.type === 'text' ? parte.text : `[${parte?.type ?? 'contenido'}]`).join('\n')
          : '';
      destino.resultado = {
        salida: salida.slice(0, 20_000),
        ...(resultado.is_error && { error: 'La herramienta falló' }),
      };
    }
    if (resultados.length > 0) continue; // El resultado ya quedó pegado a su herramienta.
    const partesTexto = contenido.filter((bloque) => bloque?.type === 'text' && typeof bloque.text === 'string' && bloque.text.trim());
    if (partesTexto.length === 0) continue;
    const limpio = partesTexto.map((bloque) => bloque.text).join('\n').trim();
    if (!limpio) continue;
    cerrar();
    mensajes.push({ rol: 'user', texto: limpio });
  }
  cerrar();
  return mensajes.slice(-MAX_MENSAJES_IMPORTADOS);
}

function listarArchivosCli(limite = 200) {
  const raizCli = path.join(os.homedir(), '.claude', 'projects');
  if (!fs.existsSync(raizCli)) return [];
  const archivos = [];
  const ignorar = new Set(['subagents', 'memory']);
  const recorrer = (carpeta, nivel) => {
    let entradas;
    try {
      entradas = fs.readdirSync(carpeta, { withFileTypes: true });
    } catch {
      return;
    }
    for (const archivo of entradas) {
      const rutaArchivo = path.join(carpeta, archivo.name);
      if (archivo.isDirectory()) {
        if (nivel < 3 && !ignorar.has(archivo.name)) recorrer(rutaArchivo, nivel + 1);
      } else if (archivo.isFile() && archivo.name.endsWith('.jsonl')) {
        try {
          archivos.push({ ruta: rutaArchivo, mtime: fs.statSync(rutaArchivo).mtimeMs });
        } catch {
          // Archivo que desapareció mientras se listaba.
        }
      }
    }
  };
  for (const proyecto of fs.readdirSync(raizCli, { withFileTypes: true })) {
    if (!proyecto.isDirectory()) continue;
    recorrer(path.join(raizCli, proyecto.name), 1);
  }
  archivos.sort((a, b) => b.mtime - a.mtime);
  return archivos.slice(0, limite);
}

function crearSesionImportada(datos, rutaArchivo, mtime, mensajes = null) {
  const sesion = {
    id: randomUUID(),
    titulo: datos.titulo || 'Sesión de Claude Code',
    carpeta: datos.cwd,
    cliId: datos.cliId,
    creado: Math.round(mtime),
    modificado: Math.round(mtime),
    fijado: false,
    importada: true,
    archivoCli: rutaArchivo ?? null,
    cliMtime: rutaArchivo ? Math.round(mtime) : 0,
    mensajes: mensajes ?? (rutaArchivo ? leerTranscripcion(rutaArchivo) : []),
  };
  sesiones.set(sesion.id, sesion);
  guardarSesion(sesion);
  if (!carpetas.includes(datos.cwd)) carpetas.unshift(datos.cwd);
  return sesion;
}

// Vuelve a leer el JSONL si Claude Code lo actualizó (por ejemplo, desde Remote Control).
function sincronizarTranscripcion(sesion, { forzar = false } = {}) {
  if (!sesion.importada || !sesion.archivoCli || enCurso.has(sesion.id)) return false;
  try {
    const stat = fs.statSync(sesion.archivoCli);
    const mtime = Math.round(stat.mtimeMs);
    if (!forzar && mtime === sesion.cliMtime) return false;
    const mensajes = leerTranscripcion(sesion.archivoCli);
    if (mensajes.length === 0 && sesion.mensajes.length > 0) return false;
    sesion.mensajes = mensajes;
    sesion.cliMtime = mtime;
    sesion.modificado = Math.max(sesion.modificado ?? 0, mtime);
    guardarSesion(sesion);
    return true;
  } catch {
    return false;
  }
}

/* ---------- Sesiones en vivo de una terminal ---------- */

function archivoDeSesion(cliId) {
  const raizCli = path.join(os.homedir(), '.claude', 'projects');
  let proyectos = [];
  try { proyectos = fs.readdirSync(raizCli); } catch { return null; }
  return proyectos.map((proyecto) => path.join(raizCli, proyecto, `${cliId}.jsonl`)).find((archivo) => fs.existsSync(archivo)) ?? null;
}

function vincularViva({ sessionId, carpeta, nombre }) {
  let sesion = [...sesiones.values()].find((s) => s.cliId === sessionId);
  if (!sesion) {
    sesion = crearSesionImportada({ cliId: sessionId, cwd: carpeta, titulo: nombre }, null, Date.now(), []);
    Object.assign(sesion, { soloViva: true, nombreVivo: nombre });
    carpetas.length = Math.min(carpetas.length, 10);
    guardarIndice();
  }
  sesion.archivada = false;
  return sesion.id;
}

function actualizarViva(id, { sessionId, estado, esperando, url, nombre }, forzarAviso = false) {
  const sesion = sesiones.get(id);
  if (!sesion || enCurso.has(id)) return;
  vivas.set(id, { estado, esperando, url });
  // Mientras está en la terminal, la fuente de verdad es la transcripción de Claude Code.
  sesion.importada = true;
  if (!sesion.archivoCli || path.basename(sesion.archivoCli, '.jsonl') !== sessionId) sesion.archivoCli = archivoDeSesion(sessionId);
  // Claude Code va ajustando el nombre; no se pisa uno que haya puesto el usuario.
  if (nombre && sesion.titulo === sesion.nombreVivo && nombre !== sesion.titulo) {
    sesion.titulo = nombre;
    sesion.nombreVivo = nombre;
  }
  if (sincronizarTranscripcion(sesion) || forzarAviso) avisar('codigo:avance', id, verSesion(sesion), verSesion(sesion).enCurso);
}

function soltarViva(id) {
  vivas.delete(id);
  const sesion = sesiones.get(id);
  if (!sesion) return;
  sincronizarTranscripcion(sesion);
  if (sesion.soloViva && sesion.mensajes.length === 0) return eliminar(id);
  delete sesion.soloViva;
  delete sesion.nombreVivo;
  guardarSesion(sesion);
  avisar('codigo:avance', id, verSesion(sesion), false);
}

// Sesiones importadas por versiones anteriores (sin historial): se completan al arrancar.
function vincularImportadas() {
  let archivos = null;
  for (const sesion of sesiones.values()) {
    if (!sesion.importada || sesion.archivoCli || !sesion.cliId) continue;
    archivos ??= listarArchivosCli(400);
    const encontrado = archivos.find(({ ruta: rutaArchivo }) => path.basename(rutaArchivo, '.jsonl') === sesion.cliId);
    if (!encontrado) continue;
    sesion.archivoCli = encontrado.ruta;
    sincronizarTranscripcion(sesion, { forzar: true });
  }
}

// `limite` es cuántas sesiones nuevas se crean en esta pasada; `saltar` permite excluir
// ids que ya se importaron alguna vez (para que una sesión borrada no vuelva a aparecer).
function importarSesionesCli({ limite = 30, archivos: maxArchivos = 120, saltar = null, titulos = null } = {}) {
  const archivos = listarArchivosCli(maxArchivos);
  const yaImportadas = new Set([...sesiones.values()].map((sesion) => sesion.cliId).filter(Boolean));
  if (saltar) for (const cliId of saltar) yaImportadas.add(cliId);
  let importadas = 0;
  let encontradas = 0;
  const cliIds = [];
  for (const { ruta: rutaArchivo, mtime } of archivos) {
    let cliId = path.basename(rutaArchivo, '.jsonl');
    if (yaImportadas.has(cliId)) continue;
    encontradas += 1;
    const datos = datosDeArchivoCli(rutaArchivo);
    if (!datos || yaImportadas.has(datos.cliId)) continue;
    if (limite !== null && importadas >= limite) break;
    const tituloOficial = titulos instanceof Map ? (titulos.get(datos.cliId) ?? titulos.get(cliId)) : null;
    crearSesionImportada(tituloOficial ? { ...datos, titulo: tituloOficial } : datos, rutaArchivo, mtime);
    yaImportadas.add(datos.cliId);
    cliIds.push(datos.cliId);
    importadas += 1;
  }
  if (importadas > 0) {
    carpetas.length = Math.min(carpetas.length, 10);
    guardarIndice();
  }
  return { importadas, encontradas, cliIds };
}

// Aplica los títulos que la app oficial de Claude Desktop guarda para sus sesiones de Code.
function aplicarTitulosOficiales(titulos) {
  if (!(titulos instanceof Map)) return 0;
  let cambiados = 0;
  for (const sesion of sesiones.values()) {
    if (!sesion.cliId) continue;
    const titulo = titulos.get(sesion.cliId);
    if (typeof titulo !== 'string' || !titulo.trim() || sesion.titulo === titulo.trim()) continue;
    sesion.titulo = titulo.trim().slice(0, 120);
    guardarSesion(sesion);
    cambiados += 1;
  }
  return cambiados;
}

// Busca el historial de una sesión concreta: archivo normal del proyecto, archivo anidado
// de Remote Control (<uuid>/remote-control/<uuid>.jsonl) o registro del puente en child-logs.
function buscarArchivosSesionCli(cliId) {
  const proyectos = listarArchivosCli(800)
    .filter(({ ruta: rutaArchivo }) => path.basename(rutaArchivo, '.jsonl') === cliId)
    .map((archivo) => ({ ...archivo, tipo: 'proyecto' }));
  const puentes = [];
  const carpetaPuentes = path.join(os.homedir(), '.claude', 'child-logs');
  let nombres = [];
  try { nombres = fs.readdirSync(carpetaPuentes).filter((n) => n.startsWith('bridge-transcript-') && n.endsWith('.jsonl')); } catch { nombres = []; }
  for (const nombre of nombres) {
    const rutaArchivo = path.join(carpetaPuentes, nombre);
    try {
      const fd = fs.openSync(rutaArchivo, 'r');
      const buffer = Buffer.alloc(64 * 1024);
      let leidos = 0;
      try { leidos = fs.readSync(fd, buffer, 0, buffer.length, 0); } finally { fs.closeSync(fd); }
      if (!buffer.subarray(0, leidos).toString('utf8').includes(`"session_id":"${cliId}"`)) continue;
      puentes.push({ ruta: rutaArchivo, mtime: fs.statSync(rutaArchivo).mtimeMs, tipo: 'puente' });
    } catch {
      // Se ignora un registro que no se puede leer.
    }
  }
  puentes.sort((a, b) => b.mtime - a.mtime);
  return [...proyectos, ...puentes];
}

// Importa (o devuelve, si ya está) una sesión concreta de Claude Code por su id.
// `pistas` permite aportar carpeta y nombre cuando el historial todavía no tiene mensajes
// (por ejemplo, una sesión de Remote Control recién creada).
function importarSesionCli(cliId, pistas = {}) {
  const id = String(cliId ?? '').trim();
  if (!/^[A-Za-z0-9-]{8,80}$/.test(id)) return null;
  const existente = [...sesiones.values()].find((sesion) => sesion.cliId === id);
  if (existente) {
    sincronizarTranscripcion(existente, { forzar: true });
    return existente.id;
  }
  const carpetaPista = typeof pistas?.carpeta === 'string' && fs.existsSync(pistas.carpeta) ? pistas.carpeta : null;
  const nombrePista = typeof pistas?.nombre === 'string' && pistas.nombre.trim() ? pistas.nombre.trim().slice(0, 80) : null;
  const candidatos = buscarArchivosSesionCli(id);
  let elegido = null;
  for (const candidato of candidatos) {
    const mensajes = leerTranscripcion(candidato.ruta);
    if (mensajes.length > 0) {
      elegido = { ...candidato, mensajes };
      break;
    }
  }
  // Si ningún archivo tiene mensajes todavía, se prefiere el registro del puente (se va
  // actualizando) y, si no existe, el archivo anidado del proyecto.
  const archivo = elegido ?? candidatos.find((c) => c.tipo === 'puente') ?? candidatos[0] ?? null;
  const delArchivo = archivo ? datosDeArchivoCli(archivo.ruta) : null;
  const cwd = delArchivo?.cwd ?? carpetaPista;
  if (!cwd || !fs.existsSync(cwd)) return null;
  const datos = { cliId: id, cwd, titulo: delArchivo?.titulo ?? nombrePista ?? 'Sesión de Claude Code' };
  const sesion = crearSesionImportada(
    datos,
    archivo?.ruta ?? null,
    archivo?.mtime ?? Date.now(),
    elegido?.mensajes ?? [],
  );
  carpetas.length = Math.min(carpetas.length, 10);
  guardarIndice();
  return sesion.id;
}

function cerrar() {
  for (const { cortar } of enCurso.values()) cortar.abort();
}

const trabajando = () => enCurso.size > 0 || [...vivas.values()].some(({ estado }) => estado === 'busy');

module.exports = {
  configurarCli, trabajando, ajustesSesion, vincularViva, actualizarViva, soltarViva,
  iniciar, cerrar, verTodo, verSesion, abrir, enviar, detener, eliminar, cambiar,
  elegirCarpeta, cambiarPreferencias, listarArchivos, leerArchivo, ejecutarComando, cambiosGit,
  importarSesionesCli, importarSesionCli, comandoCli,
  aplicarTitulosOficiales,
};
