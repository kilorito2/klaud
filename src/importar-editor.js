// Trae preferencias de VS Code y de los editores que salieron de él: letra, tema, atajos y servidores
// MCP. Primero muestra lo que encontró; solo cambia lo que la persona elige, y del editor solo lee.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const atajos = require('./atajos');
const datos = require('./datos');

const EDITORES = [
  { id: 'vscode', nombre: 'Visual Studio Code', carpeta: 'Code' },
  { id: 'insiders', nombre: 'Visual Studio Code Insiders', carpeta: 'Code - Insiders' },
  { id: 'cursor', nombre: 'Cursor', carpeta: 'Cursor', mcp: ['.cursor', 'mcp.json'] },
  { id: 'windsurf', nombre: 'Windsurf', carpeta: 'Windsurf', mcp: ['.codeium', 'windsurf', 'mcp_config.json'] },
  { id: 'vscodium', nombre: 'VSCodium', carpeta: 'VSCodium' },
];
// Las pruebas usan otra carpeta, para no leer los editores de nadie.
const carpetaApps = () => (!app.isPackaged && process.env.RUSTY_EDITORES_DIR) || app.getPath('appData');
// Acción del editor → la equivalente de Clawst.
const ACCIONES = {
  'workbench.action.toggleSidebarVisibility': 'lateral', 'workbench.action.toggleAuxiliaryBar': 'panel', 'workbench.action.terminal.toggleTerminal': 'terminal',
  'workbench.action.quickOpen': 'paleta', 'workbench.action.findInFiles': 'buscar', 'workbench.view.search': 'buscar', 'workbench.view.explorer': 'archivos',
  'workbench.view.scm': 'cambios', 'workbench.action.openSettings': 'configuracion', 'workbench.action.openGlobalKeybindings': 'atajos', 'actions.find': 'buscar-chat',
  'workbench.action.navigateBack': 'atras', 'workbench.action.navigateForward': 'adelante', 'workbench.action.closeActiveEditor': 'cerrar', 'workbench.action.reopenClosedEditor': 'reabrir',
  'workbench.action.files.openFolder': 'abrir-carpeta', 'workbench.action.files.openFile': 'abrir-archivo', 'workbench.action.files.newUntitledFile': 'nueva-sesion', 'workbench.action.newWindow': 'ventana-nueva',
};
const TECLAS = { left: 'Left', right: 'Right', up: 'Up', down: 'Down', tab: 'Tab', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown', insert: 'Insert', space: 'Space', oem_5: '\\' };

// JSON con comentarios y comas de más, como lo escriben estos editores.
function leerJsonc(archivo) {
  let texto;
  try { texto = fs.readFileSync(archivo, 'utf8').replace(/^\uFEFF/, ''); } catch { return null; }
  const limpio = texto.replace(/("(?:\\.|[^"\\])*")|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g, (_todo, cadena) => cadena ?? ' ').replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_todo, cadena) => cadena ?? '');
  try { return JSON.parse(limpio); } catch { return null; }
}

const tecla = (valor) => {
  const partes = String(valor ?? '').trim().split('+');
  const ultima = partes.pop();
  return atajos.normalizar([...partes, TECLAS[ultima] ?? (/^f\d+$/.test(ultima) ? ultima.toUpperCase() : ultima)].join('+'));
};

function atajosDe(lista, actuales) {
  let propios = { ...actuales };
  const cambios = {};
  const fuera = [];
  for (const { key, command } of Array.isArray(lista) ? lista : []) {
    const id = ACCIONES[command];
    if (!id || cambios[id]) continue;
    const nombre = atajos.ver({}).find((accion) => accion.id === id)?.nombre ?? id;
    const limpia = /\s/.test(String(key).trim()) ? null : tecla(key);
    if (!limpia) { fuera.push(`${nombre} (${key})`); continue; }
    if (atajos.ver(propios).find((accion) => accion.id === id)?.teclas.includes(limpia)) continue;
    try { propios = atajos.combinar(propios, { [id]: limpia }); cambios[id] = { nombre, tecla: limpia }; } catch { fuera.push(`${nombre} (${limpia})`); }
  }
  return { cambios, fuera };
}

function temaDe(ajustes) {
  if (ajustes['window.autoDetectColorScheme'] === true) return 'system';
  const nombre = String(ajustes['workbench.colorTheme'] ?? '');
  if (/light|claro|latte|\bday\b|dawn/i.test(nombre)) return 'light';
  return /dark|oscuro|night|mocha|dracula|monokai|nord|black|moon/i.test(nombre) ? 'dark' : null;
}

function servidoresDe(editor, usuario, ajustes) {
  const fuentes = [leerJsonc(path.join(usuario, 'mcp.json')), ajustes.mcp, editor.mcp && leerJsonc(path.join(os.homedir(), ...editor.mcp))];
  const salida = {};
  for (const fuente of fuentes) {
    for (const [nombre, config] of Object.entries(fuente?.servers ?? fuente?.mcpServers ?? {})) {
      if (salida[nombre] || !config || typeof config !== 'object') continue;
      const url = config.url ?? config.serverUrl;
      if (typeof config.command !== 'string' && typeof url !== 'string') continue;
      salida[nombre] = url ? { type: config.type === 'sse' ? 'sse' : 'http', url, ...(config.headers && { headers: config.headers }) }
        : { command: config.command, args: Array.isArray(config.args) ? config.args.map(String) : [], ...(config.env && { env: config.env }) };
    }
  }
  return salida;
}

function revisar(editor) {
  const usuario = path.join(carpetaApps(), String(editor.carpeta), 'User');
  if (!fs.existsSync(usuario)) return null;
  const ajustes = leerJsonc(path.join(usuario, 'settings.json')) ?? {};
  const ahora = datos.verAjustes();
  const opciones = [];
  const fuente = String(ajustes['editor.fontFamily'] ?? '').split(',')[0].trim().replace(/^(["'])(.*)\1$/, '$2');
  if (fuente && /^[\p{L}\p{N} ._-]{1,60}$/u.test(fuente) && fuente !== ahora.fuenteCodigo) opciones.push({ id: 'fuente', detalle: fuente, aplicar: { fuenteCodigo: fuente } });
  const tamano = Math.round(Number(ajustes['editor.fontSize']));
  if (tamano >= 10 && tamano <= 20 && tamano !== ahora.tamanoCodigo) opciones.push({ id: 'tamano', detalle: `${tamano} px`, aplicar: { tamanoCodigo: tamano } });
  const tema = temaDe(ajustes);
  if (tema && tema !== ahora.tema) opciones.push({ id: 'tema', detalle: tema, aplicar: { tema } });
  const { cambios, fuera } = atajosDe(leerJsonc(path.join(usuario, 'keybindings.json')), ahora.atajos);
  for (const [id, { nombre, tecla: combinacion }] of Object.entries(cambios)) opciones.push({ id: `atajo:${id}`, nombre, detalle: combinacion, aplicar: { atajo: [id, combinacion] } });
  const ya = datos.leerConfigMcp().mcpServers;
  const sinPasar = [];
  for (const [nombre, config] of Object.entries(servidoresDe(editor, usuario, ajustes))) {
    if (ya[nombre]) continue;
    // Lo que el editor pregunta al arrancar (${input:…}) o completa solo no existe acá.
    if (/\$\{(input|workspaceFolder|command)/.test(JSON.stringify(config))) { sinPasar.push(nombre); continue; }
    opciones.push({ id: `mcp:${nombre}`, nombre, detalle: config.url ?? [config.command, ...config.args].join(' '), secretos: Object.keys(config.env ?? config.headers ?? {}), aplicar: { mcp: [nombre, config] } });
  }
  return { id: editor.id, nombre: editor.nombre, opciones, fuera: [...fuera, ...sinPasar] };
}

// A la interfaz va qué se encontró, sin los valores de las variables (pueden ser claves).
const ver = () => EDITORES.map(revisar).filter(Boolean).map(({ opciones, ...editor }) => ({ ...editor, opciones: opciones.map(({ aplicar: _aplicar, ...opcion }) => opcion) }));

function importar({ editor, opciones }) {
  const visto = revisar(EDITORES.find(({ id }) => id === editor) ?? {});
  if (!visto) throw new Error('No encontré la configuración de ese editor.');
  const elegidas = visto.opciones.filter(({ id }) => (opciones ?? []).includes(id));
  const ajustes = {};
  const nuevos = {};
  for (const { aplicar } of elegidas) {
    if (aplicar.mcp) nuevos[aplicar.mcp[0]] = aplicar.mcp[1];
    else if (aplicar.atajo) ajustes.atajos = { ...ajustes.atajos, [aplicar.atajo[0]]: aplicar.atajo[1] };
    else Object.assign(ajustes, aplicar);
  }
  if (Object.keys(ajustes).length) datos.cambiarAjustes(ajustes);
  if (Object.keys(nuevos).length) {
    const config = datos.configMcpEditable();
    datos.guardarConfigMcp({ ...config, mcpServers: { ...nuevos, ...config.mcpServers } });
  }
  return { importadas: elegidas.length, conectores: Object.keys(nuevos).length };
}

// Todo lo de todos los editores. Si dos eligen distinto tema o letra, vale el primero de la lista.
function importarTodo() {
  const total = { importadas: 0, conectores: 0 };
  const puestas = new Set();
  for (const { id, opciones } of ver()) {
    const nuevas = opciones.map((opcion) => opcion.id).filter((opcion) => !puestas.has(opcion));
    if (!nuevas.length) continue;
    for (const opcion of nuevas) puestas.add(opcion);
    const { importadas, conectores } = importar({ editor: id, opciones: nuevas });
    total.importadas += importadas;
    total.conectores += conectores;
  }
  return total;
}

module.exports = { ver, importar, importarTodo, leerJsonc, EDITORES };
