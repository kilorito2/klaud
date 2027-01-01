// Modo Código: sesiones locales que ejecutan Claude Code CLI en una carpeta de
// trabajo, más las herramientas del panel lateral (archivos, terminal, cambios).
const { app, dialog } = require('electron');
const { execFile } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const uso = require('./uso');
const velocidad = require('./velocidad');
const adjuntosCode = require('./adjuntos-code');
const arboles = require('./arboles');
const cambiosTurno = require('./cambios-turno');
const datosRusty = require('./datos');
const computadora = require('./computadora');
const consola = require('./consola');
const credenciales = require('./credenciales');
const grabadora = require('./grabadora');
const contexto = require('./contexto');
const entregas = require('./entregas');
const enVivo = require('./en-vivo');
const motor = require('./motor');
const navegador = require('./navegador');
const ssh = require('./ssh');
const suscripcion = require('./suscripcion');
const idioma = require('./idioma');
const variante = require('./variante');

const RITMO = 50;
const SALIDA_MAXIMA = 100_000;
const PREFERENCIAS = {
  modelo: '', esfuerzo: '', permisos: 'auto',
  memoria: true, // memoria automática del proyecto
  compactar: 0, // tamaño con el que compacta, en tokens; 0: el de Claude Code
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
  arbol: false, // cada sesión nueva en su propio worktree
  arbolUbicacion: '', // vacío: <proyecto>/.claude/worktrees
  ramaPrefijo: variante.distribuible ? 'rusty/' : 'claude/',
  instrucciones: '', // indicaciones de la persona para todas las sesiones de Clawst
  otroTema: 'seguir', // qué hacer si piden algo que no tiene que ver con la sesión
  prAuto: false, // abrir el pull request al terminar
  prCorregir: false, // corregir las comprobaciones que fallen
  prUnir: false, // pedirle a GitHub que lo una cuando esté listo
  prArchivar: false, // archivar la sesión cuando se una o se cierre
  navegadorClaude: true, // Claude puede usar el navegador del panel
  sitiosPermitidos: [],
  chrome: false, // Claude en Chrome (`claude --chrome`)
  computadora: false, // Claude puede controlar aplicaciones de Windows
  appsDenegadas: [],
  sandbox: false,
  sandboxEstricto: false,
  soloCarpeta: false, // no leer ni escribir fuera de la carpeta
};
const TAMANIOS = [0, 200_000, 400_000, 600_000, 1_000_000];
const ESFUERZOS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);
const ELEGIBLES = { otroTema: ['seguir', 'preguntar'], compactar: TAMANIOS, vista: ['normal', 'enfoque', 'pensamiento', 'detallada'], archivarDias: [0, 7, 14, 30, 90], cookies: ['salir', 'compartidas', 'sesion'] };
const RESUMEN = 'Cuando termines una tarea que cambió archivos o ejecutó acciones, cerrá con un resumen de una o dos frases y, si corresponde, hasta tres próximos pasos concretos.';
const OTRO_TEMA = 'Si te piden algo que no tiene relación con lo que se venía haciendo en esta sesión, antes de empezar preguntá en una línea si conviene abrir una sesión nueva o seguir acá.';

// Lo que se suma a las instrucciones de Claude Code según lo elegido en Configuración.
const agregado = (remota = false) => [
  remota && 'Trabajás por SSH en una máquina remota. Las herramientas del navegador (rusty_navegador) corren en la computadora de la persona: ahí «localhost» no es esta máquina.',
  preferencias.resumen && RESUMEN,
  preferencias.otroTema === 'preguntar' && OTRO_TEMA,
  preferencias.instrucciones && `Instrucciones personales del usuario para todas sus sesiones:\n${preferencias.instrucciones}`,
].filter(Boolean).join('\n\n');
const DIA = 24 * 60 * 60_000;
const MODOS = new Set(['auto', 'acceptEdits', 'manual', 'dontAsk', 'plan', 'bypassPermissions']);
const IGNORAR = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'target', 'vendor', '__pycache__', '.next', '.cache', '.idea', '.vscode']);
const MAX_ARCHIVOS = 700;

let raiz; // userData/datos
let avisar = () => {};
let avisarCambio = () => {};
let alTerminar = () => {};
let alPedirPermiso = () => {};
let claveApi = async () => null;
let conectoresRusty = async () => ({});
let preferencias = { ...PREFERENCIAS };
const carpetas = [];
const sesiones = new Map();
// id → { cortar, turno }
const enCurso = new Map();
// Sesiones abiertas ahora en una terminal: id → { estado, esperando, url }. Las maneja vivas.js.
const vivas = new Map();
// Permisos que pide Claude en sesiones de Clawst: id → [{ id, nombre, entrada, clase, recordable, resolver }]
const permisos = new Map();
// Lo que se permitió «en esta sesión»: id → { reglas: Set, carpetas: Set, modo }. No se guarda en disco.
const recordados = new Map();
// Chats laterales: id → { mensajes, cortar }. Tampoco se guardan.
const laterales = new Map();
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
  escribirJson(rutaIndice(), { preferencias, carpetas, conexiones: ssh.ver() });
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

// Lo que se le da a una terminal recién abierta para conectarse a Remote Control.
const ESPERA_NUBE = Number(process.env.RUSTY_ESPERA_NUBE) || 20_000;

const resumen = ({ id, titulo, carpeta, creado, modificado, fijado, importada, cliId, archivada, arbol, pr, noLeido, permisos: modo, proyecto }) => ({
  noLeido: Boolean(noLeido), permisos: modo ?? null, proyecto: datosRusty.proyectos.has(proyecto) ? proyecto : null,
  id, titulo, carpeta, creado: creado ?? modificado, modificado, fijado: Boolean(fijado), importada: Boolean(importada), archivada: Boolean(archivada),
  enCurso: enCurso.has(id) || vivas.get(id)?.estado === 'busy', viva: vivas.has(id), sinNube: sinNube(id),
  cliId: cliId ?? null, esperando: permisos.has(id),
  arbol: arbol ? { rama: arbol.rama, raiz: arbol.raiz, base: arbol.base, quitado: Boolean(arbol.quitado) } : null,
  pr: pr?.numero ? { numero: pr.numero, estado: pr.estado, comprobaciones: pr.comprobaciones } : null,
});

// La terminal sigue abierta pero no está en claude.ai: se cortó, o tenía que conectarse sola y no pudo.
function sinNube(id) {
  const viva = vivas.get(id);
  if (!viva || viva.url) return false;
  return viva.conecto || (Date.now() - viva.desde > ESPERA_NUBE && leerAjustesCli().remoteControlAtStartup === true);
}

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

function verPermiso(id) {
  const cola = permisos.get(id);
  if (!cola?.length) return null;
  const { resolver, ...visible } = cola[0];
  return { ...visible, cuantos: cola.length };
}

// Modelo, esfuerzo y contexto de la última respuesta, con el límite que corresponde a dónde corre.
// Al compactar, Claude Code informa solo lo que quedó de los mensajes (`aprox`): el total se mide aparte.
function verFicha(sesion) {
  if (!sesion.ficha) return null;
  const { aprox, compactoCon, ultracode, ...ficha } = sesion.ficha;
  const medido = medidos.get(sesion.id);
  if (medido && medido.de === ficha.contexto) ficha.contexto = medido.total;
  else if (aprox) ficha.aprox = true;
  if (vivas.has(sesion.id)) {
    const otras = [...sesiones.values()].sort((a, b) => b.modificado - a.modificado).map((otra) => otra.ficha);
    return { ...ficha, ...contexto.limiteTerminal(sesion.ficha, leerAjustesCli(), otras) };
  }
  const limite = Math.min(preferencias.compactar || Infinity, ficha.ventana ?? Infinity);
  return { ...ficha, limite: Number.isFinite(limite) ? limite : null, estimado: false };
}

// Mensajes que Claude todavía no leyó porque está trabajando. De los escritos en la terminal, Claude Code
// anota que están pero no siempre qué dicen; de los mandados desde Clawst el texto ya se sabe.
const porLeer = new Map(); // id → [{ texto, adjuntos, hora }]
const anotarEspera = (id, mensaje) => porLeer.set(id, [...(porLeer.get(id) ?? []), { ...mensaje, hora: Date.now() }]);
function verEspera(sesion) {
  if (vivas.get(sesion.id)?.estado !== 'busy') { porLeer.delete(sesion.id); return []; }
  const cola = sesion.cola ?? [];
  const enviados = porLeer.get(sesion.id) ?? [];
  const leidos = enviados.length ? sesion.mensajes.filter(({ rol, hora }) => rol === 'user' && hora >= enviados[0].hora - 1000).length : 0;
  const conocidos = cola.filter(({ texto }) => texto).map(({ texto }) => ({ texto }));
  const propios = enviados.slice(leidos).filter(({ texto }) => !conocidos.some((uno) => uno.texto === texto)).map(({ texto, adjuntos }) => ({ texto, adjuntos }));
  const sinTexto = cola.length - conocidos.length - propios.length;
  return [...conocidos, ...propios, ...(sinTexto > 0 ? [{ cuantos: sinTexto }] : [])];
}

// Lo que la pantalla ya tiene de cada sesión. Mientras avanza se le manda solo desde el primer mensaje que
// cambió: en una conversación larga, mandarla entera cada vez era casi todo el gasto.
const mandadas = new Map(); // id → { version, firmas, revisada }
const REPASO = 1000;
const firmar = (mensaje) => createHash('sha1').update(JSON.stringify(mensaje)).digest('base64');
function anotar(id, mensajes, { seguido = false } = {}) {
  const previa = mandadas.get(id);
  // Entre repasos solo se miran los últimos: los de más arriba casi nunca cambian.
  const fijos = seguido && previa && Date.now() - previa.revisada < REPASO ? Math.max(0, Math.min(mensajes.length, previa.firmas.length) - 3) : 0;
  const nuevas = mensajes.map((mensaje, i) => (i < fijos ? previa.firmas[i] : firmar(mensaje)));
  let desde = 0;
  while (desde < nuevas.length && nuevas[desde] === previa?.firmas[desde]) desde += 1;
  const igual = previa && desde === nuevas.length && desde === previa.firmas.length;
  const base = previa?.version ?? 0;
  const version = igual ? base : base + 1;
  mandadas.set(id, { version, firmas: nuevas, revisada: fijos ? previa.revisada : Date.now() });
  return { base, version, desde };
}

function verSesion(sesion) {
  const vista = armarVista(sesion);
  return { ...vista, version: anotar(sesion.id, vista.mensajes).version };
}

function armarVista(sesion) {
  return {
    ...resumen(sesion),
    viva: verViva(sesion),
    enEspera: verEspera(sesion),
    permiso: verPermiso(sesion.id),
    pr: sesion.pr ?? null,
    creado: sesion.creado,
    sugerencia: sesion.sugerencia ?? null,
    ficha: verFicha(sesion),
    ultracode: vivas.has(sesion.id) ? sesion.ficha?.ultracode === true : sesion.ultracode === true,
    cliId: sesion.cliId ?? null,
    mensajes: (vivas.has(sesion.id) ? enVivo.conPendiente(sesion.id, sesion.mensajes) : sesion.mensajes).map((mensaje) =>
      mensaje.rol === 'assistant'
        ? {
            rol: 'assistant',
            bloques: bloquesVisibles(mensaje),
            fin: mensaje.fin,
            error: mensaje.error,
            costo: mensaje.costo,
            duracionMs: mensaje.duracionMs,
            turnos: mensaje.turnos,
            velocidad: mensaje.velocidad,
            cambios: cambiosTurno.visibles(mensaje.cambios),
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
    conexiones: ssh.ver(),
    estilos: estilosSalida(),
    remotoInicio: leerAjustesCli().remoteControlAtStartup === true,
    respuestaEnVivo: Boolean(enVivo.leer(leerAjustesCli())),
    disponible: !comandoCli().falta,
    computadora: computadora.DISPONIBLE,
  };
}

/* ---------- Inicio y ajustes ---------- */

function iniciar({ avisar: mostrar, avisarCambio: cambio, alTerminar: fin, alPedirPermiso: pedir, pedirPagina, claveApi: clave, conectoresRusty: puente }) {
  conectoresRusty = puente ?? conectoresRusty;
  alTerminar = fin ?? alTerminar;
  alPedirPermiso = pedir ?? alPedirPermiso;
  claveApi = clave ?? claveApi;
  avisar = mostrar;
  avisarCambio = cambio;
  raiz = path.join(app.getPath('userData'), 'datos');
  fs.mkdirSync(carpetaSesiones(), { recursive: true });
  const indice = leerJson(rutaIndice(), {});
  ssh.iniciar({ guardadas: indice.conexiones, alGuardar: guardarIndice });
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
  navegador.iniciar({
    preferencias: () => preferencias,
    pedirPagina,
    permitirSiempre: (sitio) => { cambiarPreferencias({ sitiosPermitidos: [...preferencias.sitiosPermitidos, sitio] }); avisarCambio(); },
  });
  computadora.iniciar({ preferencias: () => preferencias });
  grabadora.iniciar({ preferencias: () => preferencias });
  entregas.iniciar({
    sesiones: () => [...sesiones.values()], preferencias: () => preferencias, enviar,
    ocupada: (id) => enCurso.has(id) || vivas.has(id),
    guardar: (sesion) => { guardarSesion(sesion); mostrarAvance(sesion); avisarCambio(); },
    archivar: (sesion) => cambiar({ id: sesion.id, archivada: true }),
  });
  archivarInactivas();
  guardarIndice();
  retomarEnVivo().catch((error) => console.error('[En vivo]', error.message));
}

function mostrarAvance(sesion) {
  if (!sesiones.has(sesion.id)) return;
  const { mensajes, ...vista } = armarVista(sesion);
  // Si nadie la abrió, alcanza con avisar cómo está.
  if (!mandadas.has(sesion.id)) { avisar('codigo:avance', sesion.id, { ...vista, desde: 0, cola: [] }, vista.enCurso); return; }
  const marca = anotar(sesion.id, mensajes, { seguido: vista.enCurso });
  avisar('codigo:avance', sesion.id, { ...vista, ...marca, cola: mensajes.slice(marca.desde) }, vista.enCurso);
}

function cambiarPreferencias(cambios) {
  if (typeof cambios?.modelo === 'string') preferencias.modelo = cambios.modelo.slice(0, 80);
  if (typeof cambios?.instrucciones === 'string') preferencias.instrucciones = cambios.instrucciones.trim().slice(0, 8000);
  if (typeof cambios?.esfuerzo === 'string') preferencias.esfuerzo = cambios.esfuerzo.slice(0, 20);
  if (typeof cambios?.permisos === 'string' && MODOS.has(cambios.permisos)) preferencias.permisos = cambios.permisos;
  for (const [clave, inicial] of Object.entries(PREFERENCIAS)) {
    const valor = cambios?.[clave];
    if (typeof inicial === 'boolean' && typeof valor === 'boolean') preferencias[clave] = valor;
    if (ELEGIBLES[clave]?.includes(valor)) preferencias[clave] = valor;
  }
  if (typeof cambios?.estilo === 'string' && (!cambios.estilo || estilosSalida().includes(cambios.estilo))) preferencias.estilo = cambios.estilo;
  if (typeof cambios?.arbolUbicacion === 'string') {
    const ubicacion = cambios.arbolUbicacion.trim().slice(0, 400);
    if (ubicacion && !path.isAbsolute(ubicacion) && !/^~([\\/]|$)/.test(ubicacion)) throw new Error('Escribí la ruta completa de la carpeta, o empezala con ~.');
    preferencias.arbolUbicacion = ubicacion;
  }
  if (typeof cambios?.ramaPrefijo === 'string') preferencias.ramaPrefijo = arboles.limpiarPrefijo(cambios.ramaPrefijo);
  if (Array.isArray(cambios?.sitiosPermitidos)) preferencias.sitiosPermitidos = navegador.normalizarSitios(cambios.sitiosPermitidos);
  if (Array.isArray(cambios?.appsDenegadas)) preferencias.appsDenegadas = [...new Set(cambios.appsDenegadas.map(computadora.nombrePrograma).filter(Boolean))].slice(0, 200);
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
    quitarArbol(sesion).catch((error) => console.error('[Worktree]', error));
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

// Cambia solo lo pedido de settings.json y conserva el resto. Es la configuración de Claude Code,
// así que ante un archivo que no se entiende no se escribe nada.
function cambiarAjustesCli(cambiar) {
  const archivo = rutaAjustesCli();
  let actuales = {};
  if (fs.existsSync(archivo)) {
    try { actuales = JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch {
      throw new Error(`No pude leer ${archivo}: tiene un error de formato. Corregilo antes de cambiarlo desde acá.`);
    }
  }
  const antes = JSON.stringify(actuales);
  cambiar(actuales);
  if (JSON.stringify(actuales) === antes) return actuales;
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const temporal = `${archivo}.rusty.tmp`;
  fs.writeFileSync(temporal, `${JSON.stringify(actuales, null, 2)}\n`);
  fs.renameSync(temporal, archivo);
  return actuales;
}

async function configurarCli({ remotoInicio, respuestaEnVivo }) {
  if (typeof remotoInicio === 'boolean') {
    cambiarAjustesCli((ajustes) => { if (remotoInicio) ajustes.remoteControlAtStartup = true; else delete ajustes.remoteControlAtStartup; });
  }
  if (respuestaEnVivo === true && !variante.distribuible) {
    cambiarAjustesCli(() => {}); // Si el archivo está dañado, avisa antes de abrir nada.
    const acceso = await enVivo.abrir(enVivo.leer(leerAjustesCli()), textoEnVivo);
    cambiarAjustesCli((ajustes) => enVivo.poner(ajustes, acceso));
  } else if (respuestaEnVivo === false) {
    cambiarAjustesCli(enVivo.quitar);
    enVivo.cerrar();
  }
  const ajustes = leerAjustesCli();
  return { ruta: rutaAjustesCli(), remotoInicio: ajustes.remoteControlAtStartup === true, respuestaEnVivo: Boolean(enVivo.leer(ajustes)) };
}

// Lo que Claude está escribiendo en una terminal, renglón por renglón.
function textoEnVivo({ sesion: cliId, ...llegada }) {
  const sesion = [...sesiones.values()].find((una) => una.cliId === cliId && vivas.has(una.id));
  if (!sesion) return;
  if (llegada.indice === 0) sincronizarTranscripcion(sesion); // Lo anterior ya está escrito: no se confunde con esto.
  enVivo.sumar(sesion.id, llegada, sesion.mensajes);
  mostrarAvance(sesion);
}

async function retomarEnVivo() {
  const gancho = variante.distribuible ? null : enVivo.leer(leerAjustesCli());
  if (!gancho) return;
  const acceso = await enVivo.abrir(gancho, textoEnVivo);
  // Otro programa ocupó el puerto mientras Clawst estaba cerrado: se usa otro.
  if (!acceso.mismo) cambiarAjustesCli((ajustes) => enVivo.poner(ajustes, acceso));
}

/* ---------- Ejecución de Claude Code CLI ---------- */

// Lo elegido en Configuración → Code, con los nombres de Claude Code. Solo va lo que cambia algo.
function ajustesSesion(sesion = null) {
  const { compactar } = preferencias;
  const { modeloEfectivo } = compactar ? preferenciasEfectivas() : {};
  return {
    ...(compactar && { autoCompactWindow: compactar }),
    // El de un modelo le gana al general: si la persona tiene uno guardado, taparía al elegido acá.
    ...(modeloEfectivo && { modelSettings: { [modeloEfectivo]: { autoCompactWindow: compactar } } }),
    ...(sesion?.ultracode && { ultracode: true }),
    bashEditDiffEnabled: true, // los archivos que cambia con comandos también se listan al terminar
    ...(!preferencias.memoria && { autoMemoryEnabled: false }),
    ...(!preferencias.flujos && { disableWorkflows: true }),
    ...(!preferencias.cambiarModelo && { switchModelsOnFlag: false }),
    ...(preferencias.estilo && { outputStyle: preferencias.estilo }),
    // Si se pidió aislar y no se puede, la sesión avisa en vez de seguir sin aislamiento.
    ...(preferencias.sandbox && { sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: !preferencias.sandboxEstricto } }),
    ...(preferencias.soloCarpeta && { permissions: { blockWritesOutsideWorkingDirectories: true, blockReadsOutsideWorkingDirectories: true } }),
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

// El de la sesión, si se eligió uno, o el general. «Sin permisos» exige que siga habilitado.
const modoDe = ({ permisos: propio }) => (MODOS.has(propio) && (propio !== 'bypassPermissions' || preferencias.permitirOmision) ? propio : preferencias.permisos);

// Opciones del SDK para un mensaje de la sesión, según Configuración → Code.
function opcionesSesion(sesion, sdk, cortar, deRusty = {}) {
  const { modeloCli, esfuerzoEfectivo } = preferenciasEfectivas();
  const recordado = recordados.get(sesion.id);
  const elegido = modoDe(sesion);
  const modo = elegido === 'manual' ? recordado?.modo ?? 'default' : elegido;
  const ajustes = ajustesSesion(sesion);
  const preguntar = async (pedido) => {
    if (elegido === 'dontAsk') return 'no';
    // «Sin permisos» también vale para los sitios; controlar aplicaciones se pregunta siempre.
    if (elegido === 'bypassPermissions' && pedido.clase === 'sitio') return 'una';
    return pedirPermiso(sesion, pedido);
  };
  const remota = ssh.esRemota(sesion.carpeta);
  const servidores = {};
  if (preferencias.navegadorClaude) servidores[navegador.SERVIDOR] = navegador.servidor({ sdk, z: sdk.z, sesion: sesion.id, preguntar });
  if (credenciales.ver().length && elegido !== 'plan') servidores[credenciales.SERVIDOR] = credenciales.servidor({ sdk, z: sdk.z, senal: cortar.signal, preguntar: ({ clave: _clave, ...pedido }) => preguntar({ clase: 'credencial', ...pedido, nombre: 'una credencial guardada' }) });
  // Por SSH Claude trabaja en otra máquina: no maneja las aplicaciones de esta.
  if (preferencias.computadora && computadora.DISPONIBLE && elegido !== 'plan' && !remota) {
    servidores[computadora.SERVIDOR] = computadora.servidor({ sdk, z: sdk.z, duenio: sesion.id, preguntar, detener: () => cortar.abort() });
  }
  return {
    permissionMode: modo,
    ...(modo === 'bypassPermissions' && { allowDangerouslySkipPermissions: true }),
    ...(modeloCli && { model: modeloCli }),
    ...(esfuerzoEfectivo && { effort: esfuerzoEfectivo }),
    ...(Object.keys(ajustes).length > 0 && { settings: ajustes }),
    ...(preferencias.sugerencias && { promptSuggestions: true }),
    systemPrompt: { type: 'preset', preset: 'claude_code', ...(agregado(remota) && { append: agregado(remota) }) },
    disallowedTools: ['AskUserQuestion'],
    // Las herramientas propias ya piden permiso por sitio o por aplicación.
    allowedTools: [...Object.keys(servidores).map((nombre) => `mcp__${nombre}`), ...(recordado?.reglas ?? [])],
    ...(recordado?.carpetas.size && { additionalDirectories: [...recordado.carpetas] }),
    ...(Object.keys({ ...deRusty, ...servidores }).length > 0 && { mcpServers: { ...deRusty, ...servidores } }),
    ...(preferencias.chrome && !variante.distribuible && !remota && { extraArgs: { chrome: null } }),
    ...(sesion.cliId ? { resume: sesion.cliId, ...(sesion.porBifurcar && { forkSession: true }) } : { sessionId: sesion.cliNuevo ??= randomUUID() }),
    canUseTool: async (nombre, entrada, { suggestions = [], suppressAlwaysAllowRule, mcpServer, signal } = {}) => {
      if (mcpServer?.source === 'sdk' && Object.hasOwn(servidores, mcpServer.name)) return { behavior: 'allow', updatedInput: entrada };
      const reglas = suppressAlwaysAllowRule || nombre === 'ExitPlanMode' ? [] : suggestions.map((regla) => ({ ...regla, destination: 'session' }));
      const decision = await pedirPermiso(sesion, { clase: 'herramienta', nombre, entrada, recordable: reglas.length > 0 }, signal);
      if (decision !== 'una' && decision !== 'siempre') return { behavior: 'deny', message: 'La persona no autorizó esta acción.' };
      if (decision === 'una' || !reglas.length) return { behavior: 'allow', updatedInput: entrada };
      recordar(sesion.id, reglas);
      return { behavior: 'allow', updatedInput: entrada, updatedPermissions: reglas };
    },
  };
}

// Cada mensaje abre Claude Code de nuevo, así que lo permitido «en esta sesión» se vuelve a pasar.
function recordar(id, reglas) {
  if (!recordados.has(id)) recordados.set(id, { reglas: new Set(), carpetas: new Set(), modo: null });
  const guardado = recordados.get(id);
  for (const regla of reglas) {
    if (regla.type === 'addRules' && regla.behavior === 'allow') {
      for (const { toolName, ruleContent } of regla.rules) guardado.reglas.add(ruleContent ? `${toolName}(${ruleContent})` : toolName);
    } else if (regla.type === 'addDirectories') for (const carpeta of regla.directories ?? []) guardado.carpetas.add(carpeta);
    else if (regla.type === 'setMode' && regla.mode === 'acceptEdits') guardado.modo = 'acceptEdits';
  }
}

function pedirPermiso(sesion, { clase, nombre, entrada, recordable = clase === 'sitio' }, senal) {
  if (!enCurso.has(sesion.id) || enCurso.get(sesion.id).cortar.signal.aborted) return Promise.resolve('no');
  return new Promise((resolve) => {
    const pedido = { id: randomUUID(), clase, nombre, entrada, recordable };
    pedido.resolver = (decision) => {
      const cola = (permisos.get(sesion.id) ?? []).filter((otro) => otro !== pedido);
      if (cola.length) permisos.set(sesion.id, cola);
      else permisos.delete(sesion.id);
      resolve(decision);
      mostrarAvance(sesion);
      avisarCambio();
    };
    senal?.addEventListener('abort', () => pedido.resolver('no'), { once: true });
    permisos.set(sesion.id, [...(permisos.get(sesion.id) ?? []), pedido]);
    mostrarAvance(sesion);
    avisarCambio();
    alPedirPermiso(sesion, pedido);
  });
}

function responder({ id, herramienta, permitir, recordar: siempre }) {
  const pedido = permisos.get(id)?.find((p) => p.id === herramienta);
  if (!pedido) throw new Error('Ese pedido de permiso ya no está pendiente.');
  pedido.resolver(!permitir ? 'no' : siempre && pedido.recordable ? 'siempre' : 'una');
}

const negarPendientes = (id) => { for (const pedido of permisos.get(id) ?? []) pedido.resolver('no'); };

// Modelo y esfuerzo efectivos: lo elegido en Clawst o, si está vacío, lo que use Claude Code
// en ~/.claude/settings.json (`model` puede ser un alias como «opus»; el esfuerzo sale de
// `modelSettings[<modelo>].effortLevel`). Así la portada muestra «Opus 5.6 Extra» como la oficial.
const FAMILIAS = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2' };
function preferenciasEfectivas() {
  const ajustes = leerAjustesCli();
  const solicitado = preferencias.modelo || (typeof ajustes.model === 'string' ? ajustes.model : '');
  const clave = String(solicitado || '').toLowerCase();
  const modeloVisible = FAMILIAS[clave] || clave;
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
    delete sesion.porBifurcar;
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
  if (evento.type === 'system' && evento.subtype === 'compact_boundary') {
    turno.bloques.push({ t: 'compactado' });
    const { post_tokens: quedo } = evento.compact_metadata ?? {};
    if (quedo > 0) Object.assign(estado.ficha, { contexto: quedo, aprox: true });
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
    estado.medir ??= velocidad.medidor(turno);
    estado.medir(ev);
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
    if (!evento.parent_tool_use_id) anotarFicha(estado.ficha, evento);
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
    const primero = content.find((bloque) => bloque.type === 'tool_result');
    if (primero) turno.cambios = cambiosTurno.sumarGuardando(turno.cambios, primero.tool_use_id, evento.tool_use_result);
    for (const bloque of content) {
      if (bloque.type !== 'tool_result') continue;
      const destino = [...turno.bloques, ...(turno._parcial ?? [])].find((b) => b?.t === 'herramienta' && b.id === bloque.tool_use_id);
      if (!destino) continue;
      destino.resultado = {
        ...adjuntosCode.deResultado(bloque.content, `${evento.session_id}:${bloque.tool_use_id}`),
        ...(bloque.is_error && { error: 'La herramienta falló' }),
      };
      if (bloque === primero) destino.hecho = cambiosTurno.deUnPaso(evento.tool_use_result);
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
    const { contextWindow } = evento.modelUsage?.[estado.modelo] ?? evento.modelUsage?.[estado.ficha.modelo] ?? {};
    if (contextWindow > 0) estado.ficha.ventana = contextWindow;
    if (estado.ficha.contexto) sesion.ficha = { ...sesion.ficha, ...estado.ficha };
    delete turno._parcial;
  }
}

// En esta computadora o, si la carpeta es de una conexión SSH, en la otra máquina.
function dondeCorre({ carpeta }) {
  if (!ssh.esRemota(carpeta)) return { carpeta };
  const { conexion, ruta } = ssh.partir(carpeta);
  return { carpeta: os.homedir(), lanzar: (pedido) => ssh.lanzar(conexion, ruta, pedido) };
}

async function ejecutar(sesion, turno, contenido, cortar) {
  const estado = { cambio: false, herramientas: [], modelo: null, ficha: {} };
  let temporizador = null;
  let vioEvento = false;
  const avance = () => { temporizador = null; mostrarAvance(sesion); };
  cortar.signal.addEventListener('abort', () => negarPendientes(sesion.id), { once: true });
  let motivo = null;
  try {
    const sdk = await suscripcion.cargarSdk();
    // Si los conectores fallan, la sesión sigue sin ellos.
    const deRusty = await conectoresRusty(sesion.carpeta).catch((error) => { console.error('[Code] Conectores:', error.message); return {}; });
    ({ motivo } = await motor.correr({
      cli: comandoCli(), texto: contenido, senal: cortar.signal, ...dondeCorre(sesion),
      // La edición para distribuir ejecuta Claude Code con la clave de quien la usa.
      clave: variante.distribuible && !ssh.esRemota(sesion.carpeta) ? await claveApi() : null,
      opciones: opcionesSesion(sesion, sdk, cortar, deRusty),
      alEvento: (evento) => {
        vioEvento = true;
        procesarEvento(sesion, turno, evento, estado);
        temporizador ??= setTimeout(avance, RITMO);
      },
    }));
  } catch (error) {
    motivo = `Algo falló en la app: ${error.message}`;
  }
  clearTimeout(temporizador);
  negarPendientes(sesion.id);
  computadora.soltar(sesion.id);
  turno._parcial = undefined;
  if (!sesion.cliId && sesion.cliNuevo && vioEvento) sesion.cliId = sesion.cliNuevo;
  if (!turno.fin) {
    turno.fin = cortar.signal.aborted ? 'detenido' : 'error';
    if (turno.fin === 'error') turno.error = motivo ?? 'Claude Code se cerró sin devolver un resultado. Comprueba que esté instalado e iniciado sesión (`claude`).';
  }
  enCurso.delete(sesion.id);
  sesion.modificado = Date.now();
  sesion.noLeido = true; // La ventana que la está mostrando la marca leída enseguida.
  guardarSesion(sesion);
  mostrarAvance(sesion);
  avisarCambio();
  if (!sesiones.has(sesion.id)) return;
  alTerminar(sesion, turno);
  await entregas.alTerminar(sesion, turno);
}

/* ---------- Contexto y modelo ---------- */

const entornoConClave = async () => (variante.distribuible ? { ...process.env, ...comandoCli().env, ANTHROPIC_API_KEY: await claveApi() } : null);
const contextosVistos = new Map(); // id → { firma, promesa }
const medidos = new Map(); // id → { de, total }: el contexto medido para un dato de la sesión

function verContexto(id) {
  const sesion = obtener(id);
  if (!sesion.cliId || !sesion.ficha) throw new Error('Todavía no hay contexto para mostrar: aparece con la primera respuesta.');
  const remota = ssh.esRemota(sesion.carpeta);
  if (!remota && !fs.existsSync(sesion.carpeta)) throw new Error(`La carpeta de trabajo ya no existe: ${sesion.carpeta}`);
  const ficha = verFicha(sesion);
  const { contexto: de } = sesion.ficha;
  const firma = JSON.stringify([sesion.ficha, ficha.limite, sesion.mensajes.length]);
  const visto = contextosVistos.get(id);
  if (visto?.firma === firma) return visto.promesa;
  const viva = vivas.has(id);
  const promesa = (async () => {
    const env = await entornoConClave();
    const { modeloCli } = preferenciasEfectivas();
    const modelo = viva ? ficha.modelo : modeloCli;
    const respuesta = await contexto.consultar({ cliId: sesion.cliId, opciones: {
      ...(remota ? { cwd: os.homedir(), pathToClaudeCodeExecutable: 'claude', spawnClaudeCodeProcess: dondeCorre(sesion).lanzar } : { cwd: sesion.carpeta, ...(env && { env }) }),
      ...(modelo && { model: modelo }), disallowedTools: ['AskUserQuestion'],
      settings: { ...(viva ? {} : ajustesSesion(sesion)), disableAllHooks: true },
    } });
    medidos.set(id, { de, total: respuesta.totalTokens });
    if (sesiones.has(id)) mostrarAvance(sesion);
    return contexto.resumir(respuesta, viva ? ficha.limite : null);
  })();
  contextosVistos.set(id, { firma, promesa });
  promesa.catch(() => { if (contextosVistos.get(id)?.promesa === promesa) contextosVistos.delete(id); });
  return promesa;
}

const modelos = async () => (comandoCli().falta ? [] : contexto.modelos({ entorno: await entornoConClave() }));

// Lo que se elige en el menú del modelo. El modelo y el esfuerzo valen para todas las sesiones de Clawst; Ultracode, para una.
function ajustar({ id, modelo, esfuerzo, ultracode, compactar }) {
  if (typeof esfuerzo === 'string' && esfuerzo && !ESFUERZOS.has(esfuerzo)) throw new Error('Ese esfuerzo no existe.');
  cambiarPreferencias({ modelo, esfuerzo, compactar });
  if (id && typeof ultracode === 'boolean') {
    const sesion = obtener(id);
    sesion.ultracode = ultracode;
    guardarSesion(sesion);
  }
  if (id) mostrarAvance(obtener(id));
  return true;
}

/* ---------- Chat lateral ---------- */

// Preguntas sobre la sesión que no quedan en ella: Claude Code la bifurca sin guardar la copia, y
// solo puede leer archivos.
const verLateral = (id) => ({ mensajes: laterales.get(id)?.mensajes ?? [], enCurso: Boolean(laterales.get(id)?.cortar) });

async function lateral({ id, accion = 'ver', texto }) {
  const sesion = obtener(id);
  if (accion === 'detener') laterales.get(id)?.cortar?.abort();
  if (accion === 'limpiar') { laterales.get(id)?.cortar?.abort(); laterales.delete(id); }
  if (accion !== 'enviar') return verLateral(id);
  texto = String(texto ?? '').trim();
  if (!texto) throw new Error('El mensaje está vacío.');
  if (!sesion.cliId) throw new Error('Esperá a que Claude empiece a responder en la sesión.');
  if (!laterales.has(id)) laterales.set(id, { mensajes: [], cortar: null });
  const hilo = laterales.get(id);
  if (hilo.cortar) throw new Error('Espera a que termine la respuesta, o detenla.');
  const previas = hilo.mensajes.filter((m) => m.texto).map(({ rol, texto: t }) => `${rol === 'user' ? 'Pregunta' : 'Respuesta'}: ${t}`).join('\n\n');
  const respuesta = { rol: 'assistant', texto: '', error: null };
  hilo.mensajes.push({ rol: 'user', texto }, respuesta);
  hilo.cortar = new AbortController();
  const { signal } = hilo.cortar;
  let temporizador = null;
  const avance = () => { temporizador = null; if (laterales.get(id) === hilo) avisar('codigo:lateral', id, verLateral(id)); };
  avance();
  (async () => {
    const { modeloCli } = preferenciasEfectivas();
    let parcial = '';
    const { motivo } = await motor.correr({
      cli: comandoCli(), ...dondeCorre(sesion), senal: signal, clave: variante.distribuible && !ssh.esRemota(sesion.carpeta) ? await claveApi() : null,
      texto: `Esta es una consulta aparte sobre la conversación: respondela en forma breve, sin seguir con la tarea ni cambiar nada.${previas ? `\n\nConsultas anteriores:\n${previas}` : ''}\n\nPregunta: ${texto}`,
      opciones: {
        resume: sesion.cliId, forkSession: true, persistSession: false, strictMcpConfig: true,
        tools: ['Read', 'Glob', 'Grep'], permissionMode: 'dontAsk', systemPrompt: { type: 'preset', preset: 'claude_code' },
        ...(preferencias.soloCarpeta && { settings: { permissions: { blockWritesOutsideWorkingDirectories: true, blockReadsOutsideWorkingDirectories: true } } }),
        ...(modeloCli && { model: modeloCli }),
      },
      alEvento: (evento) => {
        if (evento.type === 'rate_limit_event') uso.registrar(evento);
        const delta = evento.type === 'stream_event' && !evento.parent_tool_use_id ? evento.event : null;
        if (delta?.type === 'message_start') parcial = '';
        if (delta?.type === 'content_block_delta' && delta.delta?.type === 'text_delta') respuesta.texto = (parcial += delta.delta.text);
        if (evento.type === 'result') {
          if (evento.is_error || evento.subtype !== 'success') respuesta.error = evento.result || nombreModo[evento.subtype] || 'Claude Code no pudo completar la tarea.';
          else if (evento.result) respuesta.texto = evento.result;
        }
        temporizador ??= setTimeout(avance, RITMO);
      },
    });
    if (!respuesta.texto && !respuesta.error) respuesta.error = signal.aborted ? 'Detuviste la respuesta.' : motivo ?? 'Claude Code se cerró sin devolver un resultado.';
  })().catch((error) => { respuesta.error = error.message; }).finally(() => {
    clearTimeout(temporizador);
    hilo.cortar = null;
    avance();
  });
  return verLateral(id);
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

// «Empezar desde cero»: una carpeta nueva y vacía, para que Claude no toque nada que ya exista.
function carpetaNueva(titulo) {
  const nombre = titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'sesion';
  const raiz = path.join(os.homedir(), 'Clawst');
  fs.mkdirSync(raiz, { recursive: true });
  for (let n = 1; ; n += 1) {
    const destino = path.join(raiz, n === 1 ? nombre : `${nombre}-${n}`);
    try { fs.mkdirSync(destino); return destino; } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
}

async function enviar({ id, texto, adjuntos, carpeta, arbol, ultracode, desdeCero }) {
  texto = String(texto ?? '').trim();
  adjuntos = adjuntosCode.validos(adjuntos);
  if (!texto && adjuntos.length === 0) throw new Error('El mensaje está vacío.');
  const provisorio = tituloProvisorio(texto || adjuntos[0].nombre);
  let sesion;
  if (id) {
    sesion = obtener(id);
    if (enCurso.has(sesion.id)) throw new Error('Espera a que termine la respuesta, o detenla.');
    if (sesion.arbol && !fs.existsSync(sesion.carpeta)) await arboles.restaurar(sesion.arbol).then(() => { sesion.arbol.quitado = false; });
    // La de otra máquina se comprueba al entrar en ella.
    if (ssh.esRemota(sesion.carpeta)) ssh.partir(sesion.carpeta);
    else if (!fs.existsSync(sesion.carpeta)) throw new Error(`La carpeta de trabajo ya no existe: ${sesion.carpeta}`);
    // Lo que sigue lo escribe Clawst: el historial local pasa a ser la fuente de verdad.
    if (sesion.importada) sesion.importada = false;
  } else {
    let elegida = carpeta || (desdeCero ? carpetaNueva(provisorio) : carpetas[0]);
    if (!elegida) throw new Error('Elige una carpeta de trabajo para la sesión.');
    const remota = ssh.esRemota(elegida);
    if (remota) ssh.partir(elegida);
    else {
      elegida = path.resolve(elegida);
      if (!fs.existsSync(elegida) || !fs.statSync(elegida).isDirectory()) throw new Error('La carpeta de trabajo no existe.');
    }
    // El worktree se crea antes que la sesión: si falla, no queda una sesión vacía.
    const copia = arbol && !remota ? await arboles.crear({
      carpeta: elegida, nombre: provisorio, base: typeof arbol.base === 'string' ? arbol.base : '',
      prefijo: preferencias.ramaPrefijo, ubicacion: preferencias.arbolUbicacion,
    }) : null;
    const ahora = Date.now();
    sesion = {
      id: randomUUID(),
      titulo: provisorio,
      carpeta: copia?.carpeta ?? elegida,
      ...(copia && { arbol: copia.arbol }),
      cliId: null,
      cliNuevo: null,
      creado: ahora,
      modificado: ahora,
      fijado: false,
      importada: false,
      ...(ultracode === true && { ultracode: true }),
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
  sesion.mensajes.push({ rol: 'user', texto, hora: Date.now(), ...(adjuntos.length > 0 && { adjuntos }) }, turno);
  sesion.modificado = Date.now();
  guardarSesion(sesion);

  const cortar = new AbortController();
  const curso = { cortar, turno, fin: null };
  enCurso.set(sesion.id, curso);
  avisarCambio();
  // Corre en segundo plano; la interfaz recibe los avances por 'codigo:avance'.
  curso.fin = ejecutar(sesion, turno, adjuntosCode.contenido(texto, adjuntos), cortar).catch((error) => console.error('[Código]', error));
  return { sesion: verSesion(sesion) };
}

function detener(id) {
  enCurso.get(id)?.cortar.abort();
}

// Devuelve por qué se conservó la copia de trabajo, o null si no quedó nada.
async function quitarArbol(sesion) {
  if (!sesion.arbol || sesion.arbol.quitado) return null;
  const { quitado, motivo } = await arboles.quitar(sesion.arbol);
  if (quitado) { sesion.arbol.quitado = true; guardarSesion(sesion); }
  return motivo ?? null;
}

async function eliminar(id) {
  const curso = enCurso.get(id);
  const sesion = sesiones.get(id);
  curso?.cortar.abort();
  laterales.get(id)?.cortar?.abort();
  sesiones.delete(id);
  for (const mapa of [laterales, recordados, contextosVistos, medidos, mandadas]) mapa.delete(id);
  navegador.olvidar(id);
  computadora.olvidar(id);
  await consola.cerrar(id); // Con la carpeta en uso, Windows no deja borrar el worktree.
  fs.rmSync(ruta('codigo', `${id}.json`), { force: true });
  for (const mensaje of sesion?.mensajes ?? []) adjuntosCode.archivosDe(mensaje).forEach(datosRusty.eliminarAdjunto);
  if (!sesion?.arbol) return { aviso: null };
  await curso?.fin; // Windows no deja borrar una carpeta en uso.
  return { aviso: await quitarArbol(sesion).catch((error) => error.message) };
}

async function cambiar({ id, titulo, fijado, archivada, noLeido, permisos: modo, proyecto }) {
  const sesion = obtener(id);
  if (modo !== undefined) {
    if (modo !== null && (!MODOS.has(modo) || (modo === 'bypassPermissions' && !preferencias.permitirOmision))) throw new Error('Ese modo de permisos no está disponible.');
    sesion.permisos = modo;
    guardarSesion(sesion);
    mostrarAvance(sesion);
    return verSesion(sesion);
  }
  if (proyecto !== undefined) {
    sesion.proyecto = datosRusty.proyectos.has(proyecto) ? proyecto : null;
    guardarSesion(sesion);
    return verSesion(sesion);
  }
  // Leer no es trabajar en ella: no la mueve de lugar en la lista.
  if (typeof noLeido === 'boolean') {
    sesion.noLeido = noLeido;
    guardarSesion(sesion);
    return verSesion(sesion);
  }
  if (archivada === true && enCurso.has(id)) throw new Error('Espera a que termine la respuesta, o detenla.');
  if (typeof titulo === 'string' && titulo.trim()) sesion.titulo = titulo.trim().slice(0, 120);
  if (typeof fijado === 'boolean') sesion.fijado = fijado;
  if (typeof archivada === 'boolean') sesion.archivada = archivada;
  sesion.modificado = Date.now();
  guardarSesion(sesion);
  const aviso = archivada === true ? await quitarArbol(sesion).catch((error) => error.message) : null;
  return { ...verSesion(sesion), aviso };
}

// Otra sesión con la misma conversación hasta acá. La copia la hace el SDK de Claude Code en su carpeta.
async function bifurcar(id) {
  const sesion = obtener(id);
  sincronizarTranscripcion(sesion);
  if (enCurso.has(id) || vivas.get(id)?.estado === 'busy') throw new Error('Espera a que termine la respuesta, o detenla.');
  if (sesion.arbol) throw new Error('Una sesión con worktree no se puede bifurcar: las dos trabajarían sobre la misma copia.');
  if (!sesion.cliId) throw new Error('Todavía no hay una conversación para bifurcar.');
  const titulo = `${sesion.titulo.slice(0, 100)} (bifurcación)`;
  // La conversación está en la otra máquina: la copia la hace Claude Code con el próximo mensaje.
  const remota = ssh.esRemota(sesion.carpeta);
  const { forkSession } = await import('@anthropic-ai/claude-agent-sdk');
  const { sessionId } = remota ? { sessionId: sesion.cliId } : await forkSession(sesion.cliId, { title: titulo }).catch((error) => {
    throw new Error(`Claude Code no pudo bifurcar la sesión: ${error.message}`);
  });
  const ahora = Date.now();
  const plana = JSON.parse(JSON.stringify(sesionPlana(sesion)));
  plana.mensajes.forEach(adjuntosCode.copiarArchivos);
  for (const clave of ['pr', 'sugerencia', 'archivoCli', 'cliNuevo']) delete plana[clave];
  const copia = { ...plana, id: randomUUID(), titulo, cliId: sessionId, ...(remota && { porBifurcar: true }), importada: false, fijado: false, archivada: false, noLeido: false, creado: ahora, modificado: ahora };
  sesiones.set(copia.id, copia);
  guardarSesion(copia);
  return verSesion(copia);
}

async function elegirCarpeta(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: idioma.t('Elegir carpeta de trabajo'), properties: ['openDirectory'] });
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
  if (ssh.esRemota(carpeta)) return ssh.listar(carpeta, MAX_ARCHIVOS);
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

async function leerArchivo(carpeta, relativa) {
  const datos = ssh.esRemota(carpeta) ? await ssh.leer(carpeta, relativa, 512 * 1024) : fs.readFileSync(dentroDe(carpeta, relativa));
  if (datos.length > 512 * 1024) throw new Error('El archivo pesa más de 512 KB; ábrelo con otro editor.');
  if (datos.includes(0)) throw new Error('Ese archivo parece binario.');
  return { ruta: relativa, contenido: datos.toString('utf8') };
}

const MAX_DIFF = 400_000;

// git sin los programas externos que el repositorio pueda tener configurados para mostrar cambios.
function git(carpeta, args) {
  if (ssh.esRemota(carpeta)) return ssh.git(carpeta, args);
  return new Promise((resolve) => {
    execFile('git', ['-C', path.resolve(carpeta), '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', ...args], { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: 15_000 }, (error, stdout, stderr) => {
      resolve({ ok: !error, codigo: error ? error.code : 0, salida: String(stdout ?? ''), error: String(stderr ?? '').trim() });
    });
  });
}

const DIFF = ['diff', '--no-ext-diff', '--no-textconv', '--no-color'];
// Contra el último commit, o contra lo preparado si todavía no hay ninguno.
const referencia = async (raiz) => ((await git(raiz, ['rev-parse', '--verify', '-q', 'HEAD'])).ok ? ['HEAD'] : ['--cached']);

// «XY ruta» separados por cero; un cambio de nombre trae además la ruta anterior.
function leerEstado(salida) {
  const partes = salida.split('\0');
  const archivos = [];
  let rama = '';
  for (let i = 0; i < partes.length; i += 1) {
    const parte = partes[i];
    if (!parte) continue;
    if (parte.startsWith('## ')) { rama = parte.slice(3).replace(/^No commits yet on /, '').split('...')[0]; continue; }
    const marca = parte.slice(0, 2);
    const archivo = { ruta: parte.slice(3), estado: marca === '??' ? 'nuevo' : /[AC]/.test(marca) ? 'agregado' : /R/.test(marca) ? 'renombrado' : /D/.test(marca) ? 'eliminado' : /U/.test(marca) ? 'conflicto' : 'modificado' };
    if (/[RC]/.test(marca)) { i += 1; archivo.antes = partes[i]; }
    archivos.push(archivo);
  }
  return { rama, archivos };
}

// La raíz que informa git en otra máquina se sigue leyendo por la misma conexión.
const enSuMaquina = (carpeta, raiz) => (ssh.esRemota(carpeta) ? ssh.direccion(ssh.partir(carpeta).conexion.id, raiz) : raiz);

async function cambiosGit(carpeta) {
  const raiz = await git(carpeta, ['rev-parse', '--show-toplevel']);
  if (!raiz.ok) return { disponible: false, error: /not a git repository/i.test(raiz.error) || !raiz.error ? 'Esta carpeta no es un repositorio de Git.' : raiz.error };
  const base = enSuMaquina(carpeta, raiz.salida.trim());
  const estado = await git(base, ['status', '--porcelain', '-z', '--branch', '--untracked-files=all']);
  if (!estado.ok) return { disponible: false, error: estado.error };
  const { rama, archivos } = leerEstado(estado.salida);
  const conteo = await git(base, [...DIFF, '--numstat', '--no-renames', '-z', ...await referencia(base)]);
  const lineas = new Map(conteo.salida.split('\0').filter(Boolean).map((linea) => { const [mas, menos, ...ruta] = linea.split('\t'); return [ruta.join('\t'), { mas: Number(mas) || 0, menos: Number(menos) || 0 }]; }));
  return { disponible: true, rama, total: archivos.length, archivos: archivos.slice(0, 500).map((archivo) => ({ ...archivo, ...lineas.get(archivo.ruta) })) };
}

// Lo que cambió un archivo en una respuesta: guardado con ella o en la transcripción de Claude Code.
function diffDeTurno({ id, turno, ruta: pedida }) {
  const sesion = obtener(id);
  const archivo = sesion.mensajes.find((mensaje) => mensaje.cambios?.id === turno)?.cambios.archivos.find((uno) => uno.ruta === pedida);
  if (!archivo) throw new Error('Ese cambio ya no está en la sesión.');
  if (archivo.diff) return { diff: archivo.diff, cortado: Boolean(archivo.cortado) };
  const transcripcion = sesion.archivoCli ?? (sesion.cliId ? archivoDeSesion(sesion.cliId) : null);
  let leido = null;
  try { leido = transcripcion && cambiosTurno.diffDe(transcripcion, turno, pedida); } catch { /* ya no está */ }
  if (!leido) throw new Error('Claude Code ya no guarda el detalle de este cambio.');
  return leido;
}

async function diffArchivo({ carpeta, ruta: relativa, ...valor } = {}) {
  if (valor.turno) return diffDeTurno({ ...valor, ruta: relativa });
  const raiz = await git(carpeta, ['rev-parse', '--show-toplevel']);
  if (!raiz.ok) throw new Error('Esta carpeta no es un repositorio de Git.');
  const base = enSuMaquina(carpeta, raiz.salida.trim());
  if (ssh.esRemota(base)) ssh.dentro(relativa); else dentroDe(base, relativa);
  const estado = await git(base, ['status', '--porcelain', '-z', '--untracked-files=all', '--', `:(literal)${relativa}`]);
  const nuevo = leerEstado(estado.salida).archivos[0]?.estado === 'nuevo';
  // Con --no-index git termina en 1 cuando hay diferencias.
  const { salida, ok, codigo, error } = nuevo
    ? await git(base, [...DIFF, '--no-index', '--', process.platform === 'win32' && !ssh.esRemota(base) ? 'NUL' : '/dev/null', relativa])
    : await git(base, [...DIFF, ...await referencia(base), '--', `:(literal)${relativa}`]);
  if (!ok && codigo !== 1) throw new Error(error || 'No se pudieron leer los cambios de ese archivo.');
  return { diff: salida.slice(0, MAX_DIFF), cortado: salida.length > MAX_DIFF };
}

/* ---------- Importar sesiones de Claude Code ---------- */

function textoDeContenido(contenido) {
  if (typeof contenido === 'string') return contenido;
  if (Array.isArray(contenido)) return contenido.filter((parte) => parte?.type === 'text').map((parte) => parte.text).join(' ');
  return '';
}

const MAX_TRANSCRIPCION = 16 * 1024 * 1024;
const MAX_MENSAJES_IMPORTADOS = 160;
// Sube cuando se lee algo nuevo de las transcripciones: las ya importadas se vuelven a leer.
const LECTURA = 2;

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

// Con qué modelo y esfuerzo respondió Claude Code, y cuánto contexto leyó para hacerlo.
function anotarFicha(ficha, { message, effort }) {
  if (!message?.model || message.model === '<synthetic>') return;
  const { input_tokens: nuevos = 0, cache_read_input_tokens: leidos = 0, cache_creation_input_tokens: guardados = 0 } = message.usage ?? {};
  ficha.modelo = message.model;
  if (typeof effort === 'string') ficha.esfuerzo = effort;
  if (nuevos + leidos + guardados > 0) Object.assign(ficha, { contexto: nuevos + leidos + guardados, aprox: false });
}

// Cambios hechos con `/model` y `/effort`: valen desde ya, sin esperar a la próxima respuesta.
function anotarComando(ficha, comando, salida) {
  if (comando?.nombre === '/model' && /^Set model to/.test(salida)) {
    const id = FAMILIAS[comando.argumentos] ?? comando.argumentos;
    if (/^claude-[\w.-]+$/.test(id)) { ficha.modelo = id; delete ficha.esfuerzo; }
  }
  if (comando?.nombre !== '/effort') return;
  const nivel = /^Set effort level to (\w+)/.exec(salida)?.[1];
  if (nivel) ficha.esfuerzo = nivel;
  if (/^Ultracode (on|off)/.test(salida)) ficha.ultracode = /^Ultracode on/.test(salida);
}

// La fila de mensajes por leer. Los avisos internos (tareas que terminan) no son mensajes de la persona.
function anotarCola(ficha, { operation, content }) {
  ficha.cola ??= [];
  const texto = typeof content === 'string' ? content.trim() : '';
  if (operation === 'enqueue') ficha.cola.push({ texto: texto.slice(0, 20_000), interno: /^<[a-z-]+>/.test(texto) });
  else if (operation === 'dequeue') ficha.cola.shift();
  else if (operation === 'popAll') ficha.cola = [];
  else if (operation === 'remove') {
    const cual = ficha.cola.findIndex((uno) => uno.texto === texto);
    const sinTexto = ficha.cola.findIndex((uno) => !uno.texto);
    if (cual >= 0 || sinTexto >= 0) ficha.cola.splice(cual >= 0 ? cual : sinTexto, 1);
  }
}

// Convierte el JSONL de una sesión de Claude Code en los mismos mensajes/bloques que usa
// Clawst: texto, razonamiento, herramientas con su entrada y el resultado de cada una.
const origenDe = ({ sessionId, uuid, timestamp }) => `${sessionId}:${uuid ?? timestamp}`;

function leerTranscripcion(rutaArchivo, ficha = {}) {
  let texto;
  try {
    texto = leerColaArchivo(rutaArchivo);
  } catch {
    return [];
  }
  const mensajes = [];
  let assistant = null;
  const medir = velocidad.lector();
  let comando = null; // el último comando «/» escrito en la terminal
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
    if (objeto?.type === 'system' && objeto.subtype === 'compact_boundary') {
      const { trigger, preTokens, postTokens } = objeto.compactMetadata ?? {};
      if (trigger === 'auto' && preTokens > 0) ficha.compactoCon = preTokens;
      if (postTokens > 0) Object.assign(ficha, { contexto: postTokens, aprox: true });
      cerrar();
      mensajes.push({ rol: 'nota', clase: 'compactado' });
      continue;
    }
    if (objeto?.type === 'queue-operation') { anotarCola(ficha, objeto); continue; }
    // Lo que la persona manda mientras Claude trabaja no queda como un mensaje común: va en este aviso.
    const enMedio = objeto?.type === 'attachment' && !objeto.isSidechain && objeto.attachment?.type === 'queued_command' ? objeto.attachment : null;
    if (enMedio && enMedio.commandMode === 'prompt' && !enMedio.isMeta && (enMedio.origin?.kind ?? 'human') === 'human') {
      const mensaje = adjuntosCode.mensajeDe(enMedio.prompt, origenDe(objeto));
      if (mensaje) { cerrar(); mensajes.push({ rol: 'user', hora: Date.parse(enMedio.timestamp ?? objeto.timestamp) || undefined, enMedio: true, ...mensaje }); }
      continue;
    }
    if (!objeto || (objeto.type !== 'user' && objeto.type !== 'assistant')) continue;
    // El resumen de una compactación lo escribe Claude Code para sí mismo.
    if (objeto.isMeta || objeto.isCompactSummary) continue;
    const contenido = objeto.message?.content;
    if (objeto.type !== 'assistant' && !objeto.isSidechain) medir(objeto);
    if (objeto.type === 'assistant') {
      if (!objeto.isSidechain) anotarFicha(ficha, objeto);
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
      if (!objeto.isSidechain) medir(objeto, assistant);
      continue;
    }
    if (typeof contenido === 'string') {
      const limpio = contenido.trim();
      if (!limpio) continue;
      const escrito = /^<command-name>(\/[^<]+)<\/command-name>[\s\S]*?<command-args>([\s\S]*?)<\/command-args>/.exec(limpio);
      const salida = /^<local-command-std(?:out|err)>([\s\S]*?)<\/local-command-std(?:out|err)>/.exec(limpio);
      if (escrito) comando = { nombre: escrito[1], argumentos: escrito[2].trim() };
      if (salida) {
        anotarComando(ficha, comando, salida[1]);
        // eslint-disable-next-line no-control-regex
        const texto = salida[1].replace(/\u001b\[[0-9;]*m/g, '').trim();
        if (texto && comando?.nombre !== '/compact') { cerrar(); mensajes.push({ rol: 'nota', texto: texto.slice(0, 4000) }); }
        continue;
      }
      cerrar();
      if (escrito) { mensajes.push({ rol: 'user', texto: `${comando.nombre} ${comando.argumentos}`.trim() }); continue; }
      mensajes.push({ rol: 'user', hora: Date.parse(objeto.timestamp) || undefined, ...adjuntosCode.deTerminal(limpio) });
      continue;
    }
    if (!Array.isArray(contenido)) continue;
    const resultados = contenido.filter((bloque) => bloque?.type === 'tool_result');
    for (const resultado of resultados) {
      const destino = buscarHerramienta(resultado.tool_use_id);
      if (!destino) continue;
      destino.resultado = {
        ...adjuntosCode.deResultado(resultado.content, `${objeto.sessionId}:${resultado.tool_use_id}`),
        ...(resultado.is_error && { error: 'La herramienta falló' }),
      };
    }
    if (resultados.length > 0) continue; // El resultado ya quedó pegado a su herramienta.
    const mensaje = adjuntosCode.mensajeDe(contenido, origenDe(objeto));
    if (!mensaje) continue;
    cerrar();
    mensajes.push({ rol: 'user', hora: Date.parse(objeto.timestamp) || undefined, ...mensaje });
  }
  cerrar();
  if (ficha.cola) ficha.cola = ficha.cola.filter(({ interno }) => !interno);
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
    lectura: LECTURA,
    mensajes: mensajes ?? (rutaArchivo ? cambiosTurno.anotar(leerTranscripcion(rutaArchivo), rutaArchivo) : []),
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
    if (!forzar && mtime === sesion.cliMtime && sesion.lectura === LECTURA) return false;
    const ficha = {};
    const mensajes = leerTranscripcion(sesion.archivoCli, ficha);
    if (mensajes.length === 0 && sesion.mensajes.length > 0) return false;
    sesion.mensajes = cambiosTurno.anotar(mensajes, sesion.archivoCli);
    sesion.lectura = LECTURA;
    sesion.cola = ficha.cola ?? [];
    delete ficha.cola;
    if (ficha.modelo) sesion.ficha = ficha;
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
  const previa = vivas.get(id);
  vivas.set(id, { estado, esperando, url, desde: previa?.desde ?? Date.now(), conecto: Boolean(previa?.conecto || url) });
  // Mientras está en la terminal, la fuente de verdad es la transcripción de Claude Code.
  sesion.importada = true;
  if (!sesion.archivoCli || path.basename(sesion.archivoCli, '.jsonl') !== sessionId) sesion.archivoCli = archivoDeSesion(sessionId);
  // Claude Code va ajustando el nombre; no se pisa uno que haya puesto el usuario.
  if (nombre && sesion.titulo === sesion.nombreVivo && nombre !== sesion.titulo) {
    sesion.titulo = nombre;
    sesion.nombreVivo = nombre;
  }
  const cambio = sincronizarTranscripcion(sesion);
  if (estado !== 'busy') enVivo.olvidar(id);
  if (cambio || forzarAviso) mostrarAvance(sesion);
}

function soltarViva(id) {
  vivas.delete(id);
  enVivo.olvidar(id);
  const sesion = sesiones.get(id);
  if (!sesion) return;
  sincronizarTranscripcion(sesion);
  if (sesion.soloViva && sesion.mensajes.length === 0) return eliminar(id);
  delete sesion.soloViva;
  delete sesion.nombreVivo;
  guardarSesion(sesion);
  mostrarAvance(sesion);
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

// Crea una por una las sesiones de Claude Code que faltan. `saltar` excluye ids que ya se
// importaron alguna vez, para que una sesión borrada no vuelva a aparecer.
function* sesionesPorImportar({ archivos: maxArchivos, saltar, titulos }) {
  const yaImportadas = new Set([...(saltar ?? []), ...[...sesiones.values()].map((sesion) => sesion.cliId).filter(Boolean)]);
  for (const { ruta: rutaArchivo, mtime } of listarArchivosCli(maxArchivos)) {
    const cliId = path.basename(rutaArchivo, '.jsonl');
    if (yaImportadas.has(cliId)) continue;
    const datos = datosDeArchivoCli(rutaArchivo);
    // Mientras tanto la pudo haber abierto una terminal.
    if (!datos || yaImportadas.has(datos.cliId) || [...sesiones.values()].some((sesion) => sesion.cliId === datos.cliId)) continue;
    yaImportadas.add(datos.cliId);
    const titulo = titulos?.get(datos.cliId) ?? titulos?.get(cliId);
    crearSesionImportada(titulo ? { ...datos, titulo } : datos, rutaArchivo, mtime);
    yield datos.cliId;
  }
}

// Cuántas hay, sin leerlas: alguna puede estar vacía y no importarse.
function cuantasPorImportar(saltar) {
  const ya = new Set([...saltar, ...[...sesiones.values()].map((sesion) => sesion.cliId)]);
  return new Set(listarArchivosCli(2000).map(({ ruta: archivo }) => path.basename(archivo, '.jsonl')).filter((id) => !ya.has(id))).size;
}

// `limite` es cuántas sesiones nuevas se crean como mucho.
function importarSesionesCli({ limite = 30, archivos = 120, saltar = null, titulos = null } = {}) {
  const cliIds = [];
  if (limite > 0) {
    for (const cliId of sesionesPorImportar({ archivos, saltar, titulos })) if (cliIds.push(cliId) >= limite) break;
  }
  if (cliIds.length > 0) guardarImportadas();
  return { importadas: cliIds.length, encontradas: cliIds.length, cliIds };
}

function guardarImportadas() {
  carpetas.length = Math.min(carpetas.length, 10);
  guardarIndice();
}

// Todas las que falten, con un respiro entre una y otra: leer un historial grande lleva un rato
// y, si se leyeran seguidos, la ventana quedaría congelada en el primer arranque.
async function importarTodasCli({ saltar = null, titulos = null } = {}) {
  const cliIds = [];
  for (const cliId of sesionesPorImportar({ archivos: 2000, saltar, titulos })) {
    cliIds.push(cliId);
    await new Promise((listo) => setTimeout(listo, 15));
  }
  if (cliIds.length > 0) guardarImportadas();
  return cliIds;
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
      elegido = { ...candidato, mensajes: cambiosTurno.anotar(mensajes, candidato.ruta) };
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

const pr = (valor) => entregas.atender(obtener(valor?.id), valor);
const infoGit = (carpeta) => (ssh.esRemota(carpeta) ? { repo: false, motivo: 'Por SSH se trabaja directamente en la carpeta, sin worktree.', ramas: [] } : arboles.informacion(path.resolve(String(carpeta))));

// La terminal del panel: en la carpeta o, por SSH, en la otra máquina.
const terminal = (valor = {}) => consola.atender(valor, { comando: ['ver', 'reiniciar'].includes(valor.accion)
  ? valor.conexion ? ssh.terminalNueva(valor.conexion) : ssh.esRemota(valor.carpeta) ? ssh.terminal(valor.carpeta) : null : null });

async function conexiones({ accion = 'ver', ...valor } = {}) {
  if (accion === 'guardar') { const nueva = await ssh.agregar(valor); avisarCambio(); return nueva; }
  if (accion === 'quitar') { ssh.quitar(valor.id); avisarCambio(); return true; }
  if (accion === 'carpetas') return ssh.carpetas(valor);
  return { conexiones: ssh.ver(), conocidas: ssh.conocidas() };
}

// Qué dice Claude Code sobre su sandbox en esta computadora.
let sandboxCache = null;
async function estadoSandbox() {
  if (sandboxCache) return sandboxCache;
  const cli = comandoCli();
  if (cli.falta) return { disponible: false, motivos: ['No encontré Claude Code.'] };
  const { salida } = await arboles.correr(cli.exe, [...cli.prefijo, 'sandbox', 'status'], { timeout: 20_000, env: cli.env });
  try {
    const estado = JSON.parse(salida.slice(salida.indexOf('{'), salida.lastIndexOf('}') + 1));
    sandboxCache = { disponible: Boolean(estado.available), motivos: estado.reasons ?? [] };
    return sandboxCache;
  } catch { return { disponible: false, motivos: ['Esta versión de Claude Code no informa el estado del sandbox.'] }; }
}

async function cerrar() {
  entregas.cerrar();
  enVivo.cerrar();
  computadora.cerrar();
  const sinTerminales = consola.cerrarTodo();
  for (const { cortar } of laterales.values()) cortar?.abort();
  const pendientes = [...enCurso.values()];
  for (const { cortar } of pendientes) cortar.abort();
  await Promise.race([Promise.all([sinTerminales, ...pendientes.map(({ fin }) => fin)]), new Promise((listo) => setTimeout(listo, 4000))]);
}

const trabajando = () => enCurso.size > 0 || [...vivas.values()].some(({ estado }) => estado === 'busy');

module.exports = {
  ajustar, verContexto, modelos, ESFUERZOS, TAMANIOS,
  terminal, conexiones,
  responder, lateral, pr, infoGit, estadoSandbox,
  configurarCli, trabajando, ajustesSesion, vincularViva, actualizarViva, sinNube, soltarViva,
  anotarEspera, iniciar, cerrar, verTodo, verSesion, abrir, enviar, detener, eliminar, cambiar, bifurcar,
  elegirCarpeta, cambiarPreferencias, listarArchivos, leerArchivo, diffArchivo, cambiosGit,
  cuantasPorImportar, importarSesionesCli, importarTodasCli, importarSesionCli, comandoCli,
  aplicarTitulosOficiales,
};
