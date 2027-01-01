// Plugins y Skills de Claude Code: lo que está instalado en esta computadora, el catálogo de los
// marketplaces y los cambios que pide la persona. Todo pasa por el comando `claude plugin`.
const { app, shell } = require('electron');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ssh = require('./ssh');
const logos = require('./logos');
const suscripcion = require('./suscripcion');
const variante = require('./variante');
const remoto = require('./remoto');
const { abrirNavegador } = require('./oauth');

const OFICIAL = 'claude-plugins-official';
const VIGENCIA = 10 * 60_000;
const ID = /^[\w.-]{1,100}@[\w.-]{1,100}$/;
const PROBLEMA = 'Claude Code no pudo completar el pedido.';

const carpetaClaude = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const leerJson = (ruta) => { try { return JSON.parse(fs.readFileSync(ruta, 'utf8')); } catch { return null; } };
const texto = (valor, largo = 400) => (typeof valor === 'string' ? valor.replace(/\s+/g, ' ').trim().slice(0, largo) : '');

// «code-review» → «Code review»: solo cuando el plugin no trae un nombre para mostrar.
const SIGLAS = { github: 'GitHub', gitlab: 'GitLab', api: 'API', mcp: 'MCP', lsp: 'LSP', pr: 'PR', ui: 'UI', md: 'MD', sdk: 'SDK', ai: 'AI', aws: 'AWS', typescript: 'TypeScript', javascript: 'JavaScript', php: 'PHP', chrome: 'Chrome', claude: 'Claude' };
const nombreLindo = (nombre) => {
  const palabras = nombre.split(/[-_]+/).filter(Boolean).map((p) => SIGLAS[p.toLowerCase()] ?? p).join(' ');
  return palabras.charAt(0).toUpperCase() + palabras.slice(1);
};

let catalogo = null; // { hora, disponibles: [...], instalados: [...], categorias: [...] }
let leyendo = null;
let cuenta = null; // { hora, conectores: [...] }
let leyendoCuenta = null;

async function cli(args, opciones) {
  const { ok, stdout, stderr } = await suscripcion.correrCli(['plugin', ...args], { timeout: 180_000, maxBuffer: 64 * 1024 * 1024, ...opciones });
  if (!ok) throw new Error(texto(stderr.replace(/^[\s✘×]+/, '') || stdout, 500) || PROBLEMA);
  return stdout;
}

// Lo que cada marketplace cuenta de sus plugins: nombre para mostrar, autor, categoría y sitio.
function fichas() {
  const mapa = new Map();
  for (const [marketplace, { installLocation, source: origen } = {}] of Object.entries(leerJson(path.join(carpetaClaude(), 'plugins', 'known_marketplaces.json')) ?? {})) {
    const { plugins = [] } = leerJson(path.join(String(installLocation), '.claude-plugin', 'marketplace.json')) ?? {};
    for (const plugin of Array.isArray(plugins) ? plugins : []) mapa.set(`${plugin.name}@${marketplace}`, { ...plugin, delMarketplace: origen?.repo ?? origen?.url });
  }
  return mapa;
}

function verPlugin({ id, nombre, autor, marketplace, descripcion, version, instalaciones, fuente }, ficha) {
  const sitio = [ficha?.homepage, fuente?.url, fuente?.repo && `https://github.com/${fuente.repo}`].find((u) => /^https:\/\//.test(u ?? ''));
  return {
    id, marketplace,
    nombre: texto(ficha?.displayName, 80) || nombreLindo(nombre),
    descripcion: texto(ficha?.description) || texto(descripcion),
    autor: texto(ficha?.author?.name ?? ficha?.author, 80),
    categoria: texto(ficha?.category, 40).toLowerCase(),
    version: texto(version, 40), instalaciones: Number(instalaciones) || 0,
    sitio: sitio ? sitio.replace(/\.git$/, '') : null,
    logo: logos.logoDePlugin({ nombre, autor: texto(ficha?.author?.name ?? ficha?.author ?? autor, 80), fuente: ficha?.source ?? fuente, sitio, delMarketplace: ficha?.delMarketplace }),
  };
}

const nombres = (carpeta, sub, vale) => { try { return fs.readdirSync(path.join(carpeta, sub), { withFileTypes: true }).filter(vale).slice(0, 60).map(({ name }) => name.replace(/\.md$/, '')); } catch { return []; } };

// Qué trae un plugin instalado, mirando su carpeta.
function contenido(carpeta, plugin) {
  const contar = (sub, vale) => { try { return fs.readdirSync(path.join(carpeta, sub), { withFileTypes: true }).filter(vale).length; } catch { return 0; } };
  const md = (entrada) => entrada.isFile() && entrada.name.endsWith('.md');
  return {
    skills: contar('skills', (entrada) => entrada.isDirectory()), comandos: contar('commands', md), agentes: contar('agents', md),
    conectores: Object.keys(plugin.mcpServers ?? {}).length,
    automatizaciones: fs.existsSync(path.join(carpeta, 'hooks', 'hooks.json')) ? 1 : 0,
    nombres: {
      skills: nombres(carpeta, 'skills', (entrada) => entrada.isDirectory()), comandos: nombres(carpeta, 'commands', md), agentes: nombres(carpeta, 'agents', md),
      conectores: Object.keys(plugin.mcpServers ?? {}).slice(0, 60),
    },
  };
}

async function leerCatalogo() {
  const { installed = [], available = [] } = JSON.parse(await cli(['list', '--json', '--available'], { timeout: 45_000 }));
  const datos = fichas();
  const instalados = installed.flatMap((plugin) => {
    const corte = plugin.id.lastIndexOf('@');
    const [nombre, marketplace] = [plugin.id.slice(0, corte), plugin.id.slice(corte + 1)];
    // Los que vienen dentro de Claude Code y los de una sola sesión no se administran.
    if (marketplace === 'builtin' || marketplace === 'inline') return [];
    const propio = leerJson(path.join(String(plugin.installPath), '.claude-plugin', 'plugin.json'));
    const visto = verPlugin({ id: plugin.id, nombre, marketplace, autor: propio?.author?.name ?? propio?.author, descripcion: propio?.description, version: plugin.version, fuente: { url: propio?.homepage } }, datos.get(plugin.id));
    return [{ ...visto, autor: visto.autor || texto(propio?.author?.name ?? propio?.author, 80), activo: plugin.enabled !== false, errores: [plugin.errors ?? []].flat().map((error) => texto(error?.message ?? error)).filter(Boolean), deLaCuenta: marketplace === 'synced', trae: contenido(String(plugin.installPath), plugin) }];
  });
  const puestos = new Set(instalados.map(({ id }) => id));
  const disponibles = available
    .filter(({ pluginId }) => ID.test(pluginId) && !puestos.has(pluginId))
    .map((p) => verPlugin({ id: p.pluginId, nombre: p.name, marketplace: p.marketplaceName, descripcion: p.description, version: p.version, instalaciones: p.installCount, fuente: p.source }, datos.get(p.pluginId)))
    .sort((a, b) => b.instalaciones - a.instalaciones || Number(b.marketplace === OFICIAL) - Number(a.marketplace === OFICIAL));
  const cuantos = new Map();
  for (const { categoria } of disponibles) if (categoria) cuantos.set(categoria, (cuantos.get(categoria) ?? 0) + 1);
  const categorias = [...cuantos].sort((a, b) => b[1] - a[1]).map(([id, cantidad]) => ({ id, cantidad }));
  return { hora: Date.now(), instalados, disponibles, categorias };
}

async function pedirCatalogo(fresco) {
  // Una lectura que empezó antes del cambio no sirve: se espera a que termine y se lee de nuevo.
  if (fresco) while (leyendo) await leyendo.catch(() => {});
  else if (catalogo && Date.now() - catalogo.hora < VIGENCIA) return catalogo;
  leyendo ??= leerCatalogo().then((nuevo) => { catalogo = nuevo; return nuevo; }).finally(() => { leyendo = null; });
  return leyendo;
}

/* ---------- Skills ---------- */

// Solo hace falta el encabezado de cada SKILL.md: `name` y `description`, en una línea o en varias.
function encabezado(archivo) {
  const bloque = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(fs.readFileSync(archivo, 'utf8').slice(0, 20_000))?.[1] ?? '';
  const campo = (nombre) => {
    const crudo = new RegExp(`^${nombre}:[ \\t]*([^\\r\\n]*(?:\\r?\\n[ \\t]+[^\\r\\n]*)*)`, 'm').exec(bloque)?.[1] ?? '';
    return crudo.replace(/^[>|][+-]?\s*/, '').trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  };
  return { nombre: campo('name'), descripcion: campo('description') };
}

const carpetaSkills = () => path.join(carpetaClaude(), 'skills');

function skills() {
  let entradas = [];
  try { entradas = fs.readdirSync(carpetaSkills()); } catch { return []; }
  return entradas.flatMap((id) => {
    try {
      const { nombre, descripcion } = encabezado(path.join(carpetaSkills(), id, 'SKILL.md'));
      return [{ id, nombre: texto(nombre, 80) || id, descripcion: texto(descripcion) }];
    } catch { return []; } // No es una Skill: carpeta suelta o sin SKILL.md.
  }).sort((a, b) => a.nombre.localeCompare(b.nombre));
}

// Dónde guarda sus Skills un plugin: `skills/` y lo que agregue en su manifiesto.
function carpetasDe(plugin) {
  const extra = leerJson(path.join(plugin, '.claude-plugin', 'plugin.json'))?.skills ?? [];
  const adentro = [extra].flat().filter((r) => typeof r === 'string').map((r) => path.resolve(plugin, r)).filter((r) => r.startsWith(path.resolve(plugin) + path.sep));
  return [...new Set([path.join(plugin, 'skills'), ...adentro])];
}

// Las Skills que se pueden usar en un chat: las personales y las de los plugins activos.
function skillsDelChat() {
  if (variante.distribuible) return [];
  const personales = skills().map((skill) => ({ ...skill, origen: null, carpeta: path.join(carpetaSkills(), skill.id) }));
  const activos = leerJson(path.join(carpetaClaude(), 'settings.json'))?.enabledPlugins ?? {};
  const instalados = leerJson(path.join(carpetaClaude(), 'plugins', 'installed_plugins.json'))?.plugins ?? {};
  const deplugins = Object.entries(instalados).flatMap(([id, copias]) => {
    const base = [copias].flat().find(({ scope } = {}) => scope === 'user')?.installPath;
    if (!base || activos[id] !== true) return [];
    const nombre = id.slice(0, id.lastIndexOf('@'));
    return carpetasDe(base).flatMap((lugar) => {
      let entradas = [];
      try { entradas = fs.readdirSync(lugar); } catch { return []; }
      return entradas.flatMap((sub) => {
        try {
          const { nombre: propio, descripcion } = encabezado(path.join(lugar, sub, 'SKILL.md'));
          return [{ id: `${id}/${sub}`, nombre: texto(propio, 80) || sub, descripcion: texto(descripcion), origen: nombreLindo(nombre), carpeta: path.join(lugar, sub) }];
        } catch { return []; }
      });
    });
  });
  return [...personales, ...deplugins];
}

const sinCarpeta = ({ carpeta: _carpeta, ...skill }) => skill;

// Un plugin propio que solo tiene accesos a las Skills elegidas. Así el chat no carga el resto de la
// configuración de Claude Code: ni sus permisos, ni sus automatizaciones, ni los otros plugins.
function prepararSkills(ids) {
  const elegidas = skillsDelChat().filter(({ id }) => ids.includes(id));
  if (!elegidas.length) return null;
  const conNombre = elegidas.map((skill) => ({ ...skill, corto: skill.id.replace(/@[^/]*\//, '-').replace(/[^\w.-]/g, '-') }));
  const huella = createHash('sha1').update(JSON.stringify(conNombre.map(({ corto, carpeta }) => [corto, carpeta]))).digest('hex').slice(0, 12);
  const carpeta = path.join(app.getPath('userData'), 'skills-chat', huella);
  fs.mkdirSync(path.join(carpeta, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(carpeta, 'skills'), { recursive: true });
  fs.writeFileSync(path.join(carpeta, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'rusty', version: '1.0.0', description: 'Skills elegidas para los chats de Clawst' }));
  for (const { corto, carpeta: origen } of conNombre) {
    try { fs.symlinkSync(fs.realpathSync(origen), path.join(carpeta, 'skills', corto), 'junction'); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const raices = conNombre.map(({ carpeta: origen }) => fs.realpathSync(origen) + path.sep);
  return {
    carpeta, titulos: conNombre.map(({ nombre }) => nombre),
    nombres: [...new Set(conNombre.flatMap(({ corto, nombre }) => [`rusty:${corto}`, `rusty:${nombre}`]))],
    contiene: (archivo) => { try { const real = fs.realpathSync(String(archivo)); return raices.some((raiz) => real.startsWith(raiz)); } catch { return false; } },
  };
}

/* ---------- Conectores de la cuenta ---------- */

const rutaCuenta = () => path.join(app.getPath('userData'), 'datos', 'conectores-cuenta.json');

const FORMATO = 2;
function recordarCuenta() {
  if (cuenta) return cuenta;
  const guardada = leerJson(rutaCuenta());
  if (guardada?.formato === FORMATO) cuenta = guardada;
  return cuenta;
}

// Abrir Claude Code y conectar todo tarda unos segundos: mientras tanto se muestra lo último que se vio.
async function conectoresCuenta(fresco) {
  if (!suscripcion.estadoCached().activa) return [];
  recordarCuenta();
  const vigente = cuenta && Date.now() - cuenta.hora < VIGENCIA;
  if (vigente && !fresco) return cuenta.conectores;
  leyendoCuenta ??= suscripcion.conectoresCuenta().then((conectores) => {
    cuenta = { formato: FORMATO, hora: Date.now(), conectores };
    fs.writeFileSync(rutaCuenta(), JSON.stringify(cuenta));
    return conectores;
  }).finally(() => { leyendoCuenta = null; });
  if (cuenta && !fresco) { leyendoCuenta.catch(() => {}); return cuenta.conectores; }
  return leyendoCuenta;
}

const verCuenta = async (fresco) => (await conectoresCuenta(fresco)).map(({ nombre, clave, config, estado, herramientas }) => ({
  nombre, clave, estado, lugar: mismaDireccion(config?.url), herramientas: herramientas.map((tool) => tool.nombre), leen: herramientas.filter((tool) => tool.soloLee).map((tool) => tool.nombre),
}));

const elegidosDeCuenta = ({ chatConectores }) => (recordarCuenta()?.conectores ?? []).filter(({ nombre, config }) => config && chatConectores.includes(nombre));

// Lo que la persona eligió para sus chats, listo para pasárselo a Claude Code.
async function paraChat(ajustes) {
  if (variante.distribuible) return null;
  if (ajustes.chatConectores.length && !recordarCuenta()) await conectoresCuenta(false).catch(() => []);
  return {
    conectores: Object.fromEntries(elegidosDeCuenta(ajustes).map(({ clave, config }) => [clave, config])),
    nombres: elegidosDeCuenta(ajustes).filter(({ estado }) => estado === 'connected').map(({ nombre }) => nombre),
    skills: ajustes.chatSkills.length ? prepararSkills(ajustes.chatSkills) : null,
  };
}

const soloLee = (clave) => (recordarCuenta()?.conectores ?? []).some((conector) => conector.herramientas.some((tool) => tool.soloLee && `${conector.clave}:${tool.nombre}` === clave));

/* ---------- Conectores de los plugins ---------- */

let dePlugins = null; // { hora, lista }
let leyendoPlugins = null;
let conectando = null; // { clave, corte }

async function verConectores(fresco) {
  if (variante.distribuible || !suscripcion.buscarCli()) return [];
  if (dePlugins && !fresco && Date.now() - dePlugins.hora < VIGENCIA) return dePlugins.lista;
  leyendoPlugins ??= suscripcion.conectoresPlugins().then((lista) => { dePlugins = { hora: Date.now(), lista }; return lista; }).finally(() => { leyendoPlugins = null; });
  return leyendoPlugins;
}

async function conectar(clave) {
  if (variante.distribuible) throw new Error('Esta edición no usa los plugins de Claude Code.');
  if (!(await verConectores(false)).some((uno) => uno.clave === clave)) throw new Error('Ese conector no está: fijate que su plugin esté activado.');
  conectando?.corte.abort();
  const mio = { clave, corte: new AbortController() };
  conectando = mio;
  try {
    const listo = await suscripcion.conectarMcp(clave, abrirNavegador, mio.corte.signal);
    if (dePlugins) dePlugins.lista = dePlugins.lista.map((uno) => (uno.clave === clave ? listo : uno));
    return dePlugins?.lista ?? [listo];
  } finally { if (conectando === mio) conectando = null; }
}
const cancelarConectar = () => { conectando?.corte.abort(); };

/* ---------- En Code ---------- */

const mismaDireccion = (url) => { try { const { host, pathname } = new URL(url); return `${host}${pathname.replace(/\/+$/, '')}`.toLowerCase(); } catch { return null; } };

// Los conectores de Clawst que Claude Code no tiene ya, por su cuenta o en esa carpeta: si están en los
// dos lados gana el suyo, que puede tener otra sesión iniciada.
function conectoresParaCode(propios, carpeta) {
  const config = leerJson(path.join(os.homedir(), '.claude.json')) ?? {};
  const clave = (ruta) => path.resolve(ruta).toLowerCase();
  const delProyecto = Object.entries(config.projects ?? {}).find(([ruta]) => clave(ruta) === clave(carpeta))?.[1]?.mcpServers;
  const suyos = { ...config.mcpServers, ...delProyecto, ...leerJson(path.join(carpeta, '.mcp.json'))?.mcpServers };
  const nombres = new Set(Object.keys(suyos).map((nombre) => nombre.toLowerCase()));
  const direcciones = new Set([
    ...Object.values(suyos).map(({ url } = {}) => mismaDireccion(url)),
    ...(recordarCuenta()?.conectores ?? []).filter(({ estado }) => estado === 'connected').map((conector) => mismaDireccion(conector.config?.url)),
  ].filter(Boolean));
  return propios
    .filter(({ nombre, url, estado }) => estado === 'lista' && !/^rusty_/i.test(nombre) && !nombres.has(nombre.toLowerCase()) && !direcciones.has(mismaDireccion(url)))
    .map(({ nombre }) => nombre);
}

// Comandos de Claude Code que en Clawst no hacen nada útil: cambian la terminal, valen por una sola
// respuesta o tienen su propio botón.
const SIN_USO = new Set(['clear', 'color', 'focus', 'fast', 'heapdump', 'model', 'effort', 'rename', 'config', 'agents', 'import', 'output-style', 'auto-mode-setup', 'workflow-launch-exec', 'reload-skills', 'reload-plugins', 'keybindings-help', 'exit', 'login', 'logout', 'extra-usage', 'usage-credits', 'loop', 'advisor', 'autocompact']);
const comandosVistos = new Map(); // carpeta → { hora, lista }

async function comandos({ carpeta = '', fresco = false } = {}) {
  if (!suscripcion.buscarCli()) return [];
  // Las Skills propias son de esta computadora: por SSH solo valen los comandos del programa.
  const remota = ssh.esRemota(carpeta);
  if (remota) return (await comandos({ fresco })).filter(({ deClaude }) => deClaude);
  if (carpeta && !fs.existsSync(carpeta)) carpeta = '';
  const visto = comandosVistos.get(carpeta);
  if (visto && !fresco && Date.now() - visto.hora < VIGENCIA) return visto.lista;
  const lista = (await suscripcion.comandosCode({ carpeta, confiada: Boolean(carpeta) && remoto.confianza(carpeta) }))
    .filter(({ name }) => /^[^\s_][^\s]*$/.test(name) && !SIN_USO.has(name))
    .map(({ name, description, argumentHint, builtin }) => ({ nombre: name, descripcion: texto(description, 240), argumentos: texto(argumentHint, 80), deClaude: builtin === true }));
  comandosVistos.set(carpeta, { hora: Date.now(), lista });
  return lista;
}

/* ---------- Lo que pide la interfaz ---------- */

const PORTADA = 24;

async function ver({ fresco = false } = {}) {
  if (variante.distribuible || !suscripcion.buscarCli()) return { disponible: false, instalados: [], skills: [], populares: [], categorias: [], total: 0 };
  const base = { disponible: true, skills: skills(), instalados: [], populares: [], categorias: [], total: 0, error: null };
  try {
    const { instalados, disponibles, categorias } = await pedirCatalogo(fresco);
    return { ...base, instalados, categorias, populares: disponibles.slice(0, PORTADA), total: disponibles.length };
  } catch (error) {
    return { ...base, error: error.message };
  }
}

async function buscar({ texto: pedido = '', categoria = '', desde = 0 } = {}) {
  if (variante.distribuible) return { plugins: [], total: 0 };
  const { disponibles } = await pedirCatalogo(false);
  const palabras = String(pedido).toLowerCase().split(/\s+/).filter(Boolean);
  const puntaje = ({ id, nombre, descripcion, autor }) => {
    const titulo = `${nombre} ${id}`.toLowerCase();
    const todo = `${titulo} ${descripcion} ${autor}`.toLowerCase();
    if (!palabras.every((p) => todo.includes(p))) return -1;
    return palabras.every((p) => titulo.includes(p)) ? 1 : 0;
  };
  const encontrados = disponibles
    .filter((plugin) => !categoria || plugin.categoria === categoria)
    .map((plugin) => ({ plugin, puntos: palabras.length ? puntaje(plugin) : 0 }))
    .filter(({ puntos }) => puntos >= 0)
    .sort((a, b) => b.puntos - a.puntos); // Estable: dentro de cada grupo quedan por instalaciones.
  const inicio = Math.max(0, Number(desde) || 0);
  return { plugins: encontrados.slice(inicio, inicio + PORTADA).map(({ plugin }) => plugin), total: encontrados.length };
}

const ACCIONES = {
  instalar: (id) => ['install', id, '--scope', 'user'],
  activar: (id) => ['enable', id],
  desactivar: (id) => ['disable', id],
  desinstalar: (id) => ['uninstall', id],
};

async function cambiar({ id, accion } = {}) {
  if (variante.distribuible) throw new Error('Esta edición no usa los plugins de Claude Code.');
  if (!ID.test(id ?? '') || !Object.hasOwn(ACCIONES, accion)) throw new Error('Ese cambio no es válido.');
  await cli(ACCIONES[accion](id));
  comandosVistos.clear();
  dePlugins = null;
  return ver({ fresco: true });
}

function abrirSkill(id) {
  const carpeta = path.join(carpetaSkills(), path.basename(String(id)));
  if (!skills().some((skill) => skill.id === id)) throw new Error('Esa Skill ya no está en tu carpeta.');
  return shell.openPath(carpeta).then((error) => { if (error) throw new Error(error); });
}

/* ---------- Marketplaces, plugins propios y subidos ---------- */

const soloPersonal = () => { if (variante.distribuible) throw new Error('Esta edición no usa los plugins de Claude Code.'); };
const marketplaces = () => (variante.distribuible ? [] : Object.entries(leerJson(path.join(carpetaClaude(), 'plugins', 'known_marketplaces.json')) ?? {}).map(([nombre, { source } = {}]) => ({
  nombre, origen: texto(source?.repo ?? source?.url ?? source?.path ?? '', 300),
})));

// Una dirección https, un repositorio de GitHub (dueño/repo) o una carpeta de esta computadora.
async function agregarMarketplace(origen) {
  soloPersonal();
  origen = String(origen ?? '').trim();
  const vale = /^https:\/\/\S+$/.test(origen) || /^[\w.-]+\/[\w.-]+(#[\w./-]+)?$/.test(origen) || (path.isAbsolute(origen) && fs.existsSync(origen));
  if (!vale || origen.startsWith('-')) throw new Error('Escribí un repositorio de GitHub (dueño/repositorio), una dirección https o la ruta de una carpeta.');
  await cli(['marketplace', 'add', origen]);
  return ver({ fresco: true });
}

async function quitarMarketplace(nombre) {
  soloPersonal();
  if (!marketplaces().some((uno) => uno.nombre === nombre)) throw new Error('Ese marketplace ya no está.');
  await cli(['marketplace', 'remove', nombre]);
  return ver({ fresco: true });
}

const NOMBRE_PLUGIN = /^[a-z0-9][a-z0-9-]{0,63}$/;

// El esqueleto de un plugin nuevo, en la carpeta de Skills: Claude Code lo carga solo.
async function crear({ nombre, descripcion = '' } = {}) {
  soloPersonal();
  if (!NOMBRE_PLUGIN.test(nombre ?? '')) throw new Error('El nombre va en minúsculas, con números y guiones.');
  const carpeta = path.join(carpetaSkills(), nombre);
  if (fs.existsSync(carpeta)) throw new Error('Ya hay una Skill o un plugin con ese nombre.');
  const detalle = texto(descripcion, 300);
  await cli(['init', nombre, '--with', 'skills', ...(detalle ? [`--description=${detalle}`] : [])]);
  await shell.openPath(carpeta);
  return ver({ fresco: true });
}

// Una Skill escrita en Clawst (por ejemplo, a partir de una grabación). Nunca pisa otra.
function guardarSkill({ nombre, descripcion, instrucciones } = {}) {
  soloPersonal();
  if (!NOMBRE_PLUGIN.test(nombre ?? '')) throw new Error('El nombre va en minúsculas, con números y guiones.');
  const detalle = String(descripcion ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000);
  const cuerpo = String(instrucciones ?? '').trim();
  if (!detalle || !cuerpo) throw new Error('La Skill necesita una descripción y sus instrucciones.');
  const carpeta = path.join(carpetaSkills(), nombre);
  if (fs.existsSync(carpeta)) throw new Error('Ya hay una Skill o un plugin con ese nombre.');
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(path.join(carpeta, 'SKILL.md'), `---\nname: ${nombre}\ndescription: ${JSON.stringify(detalle)}\n---\n\n${cuerpo.slice(0, 100_000)}\n`, { flag: 'wx' });
  comandosVistos.clear();
  return { id: nombre };
}

// Lo que se sube queda en un marketplace propio de Clawst, dentro de sus datos.
const SUBIDOS = 'subidos-en-rusty';
const MAX_SUBIDO = 50 * 1024 * 1024;
const MAX_ARCHIVOS = 3000;
let porSubir = null; // { ficha, origen, limpiar }

function archivosDe(carpeta) {
  let [bytes, cantidad] = [0, 0];
  const recorrer = (lugar) => {
    for (const entrada of fs.readdirSync(lugar, { withFileTypes: true })) {
      if (['.git', 'node_modules'].includes(entrada.name)) continue;
      const ruta = path.join(lugar, entrada.name);
      if (entrada.isSymbolicLink()) throw new Error('El plugin tiene accesos directos a otras carpetas: no se puede subir así.');
      if (entrada.isDirectory()) recorrer(ruta);
      else { bytes += fs.statSync(ruta).size; cantidad += 1; }
      if (bytes > MAX_SUBIDO || cantidad > MAX_ARCHIVOS) throw new Error('El plugin es demasiado grande.');
    }
  };
  recorrer(carpeta);
}

function descomprimir(archivo) {
  const AdmZip = require('adm-zip');
  let entradas;
  try { entradas = new AdmZip(archivo).getEntries().filter((una) => !una.isDirectory); } catch { throw new Error('No pude leer ese ZIP.'); }
  if (entradas.length > MAX_ARCHIVOS || entradas.reduce((suma, una) => suma + una.header.size, 0) > MAX_SUBIDO) throw new Error('El plugin es demasiado grande.');
  const destino = fs.mkdtempSync(path.join(app.getPath('temp'), 'rusty-plugin-'));
  for (const una of entradas) {
    const ruta = path.resolve(destino, una.entryName);
    // Ningún archivo puede salir de la carpeta temporal.
    if (!ruta.startsWith(destino + path.sep)) { fs.rmSync(destino, { recursive: true, force: true }); throw new Error('Ese ZIP no es seguro: intenta escribir fuera de su carpeta.'); }
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    fs.writeFileSync(ruta, una.getData());
  }
  return destino;
}

const descartar = () => { if (porSubir?.limpiar) fs.rmSync(porSubir.limpiar, { recursive: true, force: true }); porSubir = null; };

// Primero se mira qué es; recién se instala cuando la persona lo confirma.
function prepararSubida(ruta) {
  soloPersonal();
  descartar();
  const limpiar = fs.statSync(ruta).isDirectory() ? null : descomprimir(ruta);
  try {
    let origen = limpiar ?? ruta;
    const hijos = fs.readdirSync(origen);
    // Un ZIP suele traer todo adentro de una sola carpeta.
    if (limpiar && hijos.length === 1 && !hijos.includes('.claude-plugin')) origen = path.join(origen, hijos[0]);
    const ficha = leerJson(path.join(origen, '.claude-plugin', 'plugin.json'));
    if (!ficha || !NOMBRE_PLUGIN.test(ficha.name ?? '')) throw new Error('Ahí no hay un plugin: falta .claude-plugin/plugin.json con un nombre válido.');
    archivosDe(origen);
    porSubir = { ficha, origen, limpiar };
    return { nombre: ficha.name, descripcion: texto(ficha.description), autor: texto(ficha.author?.name ?? ficha.author, 80), trae: contenido(origen, ficha) };
  } catch (error) {
    if (limpiar) fs.rmSync(limpiar, { recursive: true, force: true });
    throw error;
  }
}

async function subir(nombre) {
  soloPersonal();
  if (!porSubir || porSubir.ficha.name !== nombre) throw new Error('Elegí el plugin de nuevo.');
  const { ficha, origen } = porSubir;
  const base = path.join(app.getPath('userData'), SUBIDOS);
  const destino = path.join(base, 'plugins', nombre);
  const manifiesto = path.join(base, '.claude-plugin', 'marketplace.json');
  fs.rmSync(destino, { recursive: true, force: true });
  fs.cpSync(origen, destino, { recursive: true, filter: (ruta) => !['.git', 'node_modules'].includes(path.basename(ruta)) });
  descartar();
  const otros = (leerJson(manifiesto)?.plugins ?? []).filter((uno) => uno.name !== nombre);
  fs.mkdirSync(path.dirname(manifiesto), { recursive: true });
  fs.writeFileSync(manifiesto, JSON.stringify({ name: SUBIDOS, owner: { name: 'Clawst' }, plugins: [...otros, { name: nombre, source: `./plugins/${nombre}`, description: texto(ficha.description) }] }, null, 2));
  await cli(marketplaces().some((uno) => uno.nombre === SUBIDOS) ? ['marketplace', 'update', SUBIDOS] : ['marketplace', 'add', base]);
  await cli(ACCIONES.instalar(`${nombre}@${SUBIDOS}`));
  comandosVistos.clear();
  return ver({ fresco: true });
}

module.exports = {
  guardarSkill,
  marketplaces, agregarMarketplace, quitarMarketplace, crear, prepararSubida, subir, descartar,
  ver, buscar, cambiar, abrirSkill, verCuenta, verConectores, conectar, cancelarConectar, encabezado, nombreLindo,
  skillsDelChat: () => skillsDelChat().map(sinCarpeta), prepararSkills, paraChat, soloLee, conectoresParaCode, comandos,
};
