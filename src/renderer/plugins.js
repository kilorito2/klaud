// Plugins: conectores, plugins y Skills de Claude Code, y las herramientas de Rusty. Muestra lo que
// hay de verdad en esta computadora y en la cuenta, y el catálogo de los marketplaces agregados.
import { enElChat, elegirParaChat } from './elegidos.js';
import { accionesConector, agregarConector, CONECTORES_CONOCIDOS, editarMcp, ESTADOS_CONECTOR, sumarConector } from './connectors.js';
import { locale } from './idioma.js';
import { conFoco, desplegable, empty, head, redibujar } from './pagina.js';
import { attempt, data, navigate, request } from './store.js';
import { confirmDialog, createDialog, h, icon, iconButton, openMenu, showDialog, toast } from './ui.js';

const HERRAMIENTAS = [
  ['web', 'web', 'Búsqueda web', 'Busca información actual y cita las fuentes. La API cobra 10 dólares cada 1.000 búsquedas, además del uso normal.'],
  ['leer', 'archivo', 'Leer páginas', 'Abre los enlaces que aparecen en el chat y lee su contenido.'],
  ['codigo', 'codigo', 'Ejecutar código', 'Hace cálculos y analiza datos con código, en un entorno aislado de Anthropic. No toca tu computadora.'],
  ['artefactos', 'biblioteca', 'Artefactos', 'Crea páginas, documentos y gráficos que se abren al lado del chat y quedan en Tu biblioteca.'],
];
const CATEGORIAS = {
  development: 'Desarrollo', productivity: 'Productividad', database: 'Bases de datos', monitoring: 'Monitoreo', security: 'Seguridad',
  design: 'Diseño', deployment: 'Publicación', testing: 'Pruebas', learning: 'Aprendizaje', location: 'Ubicación', math: 'Matemática', automation: 'Automatización', migration: 'Migración',
};
const MOSTRAR = [['todo', 'Todo'], ['activos', 'Activos'], ['atencion', 'Para revisar'], ['desactivados', 'Desactivados']];
const RESUMEN = 5;

const distribuible = () => data.variante === 'distribuible';
const abrirWeb = (url) => attempt('sistema:abrir', { que: 'url', url });

/* ---------- Lo que se pide a Claude Code ---------- */

let tab = 'todo';
let mostrar = 'todo';
let texto = '';
let categoria = '';
let local = null; // { disponible, instalados, skills, populares, categorias, total, error }
let cuenta = null; // conectores de la cuenta de Claude
let cuentaError = null;
let hallados = null; // { plugins, total } de la búsqueda o del catálogo
let ocupado = null; // id del plugin que se está cambiando
let version = 0; // cambia cada vez que llega algo: hace que la pantalla se vuelva a dibujar
let pedidoEn = 0;

const llego = () => { version += 1; redibujar(); };
export const usaPlugins = () => [data.ajustes.plugins, data.conectores, data.ajustes.mcpPermisos, data.ajustes.chatConectores, data.ajustes.chatSkills, version];

async function pedir(fresco) {
  if (distribuible() || (!fresco && Date.now() - pedidoEn < 60_000)) return;
  pedidoEn = Date.now();
  const listo = request('plugins:ver', { fresco }).then((nuevo) => { local = nuevo; }, (error) => { local ??= { disponible: true, instalados: [], skills: [], populares: [], categorias: [], total: 0 }; local.error = error.message; });
  const conectados = request('plugins:cuenta', { fresco }).then((lista) => { cuenta = lista; cuentaError = null; }, (error) => { cuenta ??= []; cuentaError = error.message; });
  await listo; llego();
  await conectados; llego();
}

let numeroBusqueda = 0;
let espera = null;
function buscarCatalogo({ sumar = false, demora = 0 } = {}) {
  clearTimeout(espera);
  const numero = numeroBusqueda += 1;
  if (distribuible()) return;
  espera = setTimeout(async () => {
    const desde = sumar ? hallados.plugins.length : 0;
    const nuevos = await attempt('plugins:buscar', { texto, categoria, desde });
    if (!nuevos || numero !== numeroBusqueda) return;
    hallados = sumar ? { ...nuevos, plugins: [...hallados.plugins, ...nuevos.plugins] } : nuevos;
    llego();
  }, demora);
}

/* ---------- Filas ---------- */

const TONOS = ['#7a4a3a', '#3f5f7d', '#4c6b4a', '#6a4f82', '#7d6433', '#3d6b6b', '#7b4560'];
const inicial = (nombre) => {
  const tono = TONOS[[...nombre].reduce((suma, letra) => suma + letra.codePointAt(0), 0) % TONOS.length];
  return h('span', { class: 'plug-ico', style: `--tono:${tono}`, 'aria-hidden': 'true', 'data-propio': '' }, nombre.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() || '·');
};
const partes = (...lista) => h('small', { class: 'plug-sub' }, lista.filter(Boolean).map((parte) => (typeof parte === 'string' ? h('span', {}, parte) : parte)));
const propio = (valor) => valor && h('span', { 'data-propio': '' }, valor);
const compacto = (numero) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(numero);

function filaPlugin({ nombre, titulo = nombre, icono, descripcion, sub, estado, acciones = [], menu, abrir, clase = '' }) {
  const mas = menu && iconButton('puntos', `Opciones de ${titulo}`, () => openMenu(mas, menu()));
  return h('li', { class: `plug-fila ${clase}` },
    icono ? h('span', { class: 'plug-ico sistema', 'aria-hidden': 'true' }, icon(icono)) : inicial(titulo),
    h('div', { class: 'plug-texto' },
      abrir ? h('button', { class: 'plug-nombre', 'data-propio': '', onclick: abrir }, titulo) : h('b', { class: 'plug-nombre', 'data-propio': '' }, titulo),
      descripcion && h('p', { class: 'plug-desc', 'data-propio': '' }, descripcion),
      sub),
    estado, ...acciones, mas);
}

/* ---------- Conectores ---------- */

function detalleConector(servidor) {
  const dialog = createDialog(servidor.nombre, [
    h('div', { class: 'connector-head' }, h('span', { class: `estado estado-${servidor.estado}` }, ESTADOS_CONECTOR[servidor.estado] ?? servidor.estado)),
    h('p', { class: 'connector-cmd', 'data-propio': '' }, servidor.comando ? [servidor.comando, ...(servidor.argumentos ?? [])].join(' ') : servidor.url),
    servidor.error && h('pre', { class: 'connector-error' }, servidor.error),
    h('h3', {}, 'Herramientas'),
    servidor.herramientas.length
      ? h('div', { class: 'connector-tools' }, servidor.herramientas.map((tool) => h('span', { class: 'tool-chip', title: tool.descripcion || tool.nombre, 'data-propio': '' }, tool.nombre)))
      : h('p', { class: 'hint' }, 'Todavía no informó ninguna.'),
  ].filter(Boolean), { className: 'plug-dialog' });
  showDialog(dialog);
}

const lugarDe = ({ url }) => { try { return new URL(url).host; } catch { return null; } };

const propios = () => (data.conectores ?? []).map((servidor) => ({
  tipo: 'conector', nombre: servidor.nombre, buscar: `${servidor.nombre} ${servidor.comando ?? ''} ${servidor.url ?? ''} ${servidor.herramientas.map((tool) => tool.nombre).join(' ')}`,
  activo: servidor.estado !== 'detenido', atencion: ['sesion', 'error', 'conectando'].includes(servidor.estado),
  fila: () => filaPlugin({
    nombre: servidor.nombre, clase: 'connector', abrir: () => detalleConector(servidor),
    sub: partes(servidor.url ? 'Conector' : 'Servidor local', propio(lugarDe(servidor) ?? servidor.comando?.split(/[\\/]/).at(-1)), servidor.herramientas.length > 0 && `${servidor.herramientas.length} herramientas`),
    estado: h('span', { class: `estado estado-${servidor.estado}` }, ESTADOS_CONECTOR[servidor.estado] ?? servidor.estado),
    acciones: accionesConector(servidor),
  }),
}));

const ESTADOS_CUENTA = { connected: ['lista', 'Conectado'], 'needs-auth': ['sesion', 'Requiere iniciar sesión'], pending: ['iniciando', 'Iniciando…'], failed: ['error', 'Error'], disabled: ['detenido', 'Desactivado'] };
const usoEnChat = (clave, id, nombre) => ({
  label: enElChat(clave, id) ? 'Dejar de usar en el chat' : 'Usar en el chat', icon: 'comentarios',
  action: async () => { const usa = await elegirParaChat(clave, id); llego(); toast(usa ? `${nombre} ya se puede usar en tus chats.` : `${nombre} ya no se usa en tus chats.`); },
});
const deLaCuenta = () => (cuenta ?? []).map(({ nombre, estado, herramientas }) => {
  const [clase, rotulo] = ESTADOS_CUENTA[estado] ?? ['detenido', estado];
  return {
    tipo: 'conector', nombre, buscar: `${nombre} ${herramientas.join(' ')}`, activo: estado === 'connected', atencion: estado === 'needs-auth' || estado === 'failed', deCuenta: true,
    fila: () => filaPlugin({
      nombre, sub: partes('Conector de tu cuenta', herramientas.length > 0 && `${herramientas.length} herramientas`, enElChat('chatConectores', nombre) ? 'Se usa en Code y en el chat' : 'Se usa en Code'),
      estado: h('span', { class: `estado estado-${clase}` }, rotulo),
      menu: () => [usoEnChat('chatConectores', nombre, nombre), { label: 'Administrar en claude.ai', icon: 'web', action: () => abrirWeb('https://claude.ai/settings/connectors') }],
    }),
  };
});

/* ---------- Plugins y Skills ---------- */

async function cambiar(plugin, accion, aviso) {
  if (ocupado) { toast('Esperá a que termine el cambio anterior.'); return; }
  ocupado = plugin.id;
  llego();
  const nuevo = await attempt('plugins:cambiar', { id: plugin.id, accion });
  ocupado = null;
  if (nuevo) {
    local = nuevo;
    if (hallados) hallados = { ...hallados, plugins: hallados.plugins.filter(({ id }) => !nuevo.instalados.some((otro) => otro.id === id)) };
    toast(aviso);
  }
  llego();
}

async function instalar(plugin) {
  const aceptado = await confirmDialog(`Instalar ${plugin.nombre}`,
    `Se instala «${plugin.id}» en Claude Code, para tus sesiones de Code y la terminal. Un plugin puede ejecutar programas en tu computadora con tus permisos: instalá solo los de autores en los que confíes.`, 'Instalar');
  if (aceptado) cambiar(plugin, 'instalar', `${plugin.nombre} quedó instalado. Se usa en las sesiones de Code nuevas.`);
}

async function desinstalar(plugin) {
  if (await confirmDialog('Desinstalar plugin', `Se va a quitar «${plugin.nombre}» de Claude Code.`, 'Desinstalar')) cambiar(plugin, 'desinstalar', `${plugin.nombre} se desinstaló.`);
}

const cuantos = (numero, uno, varios) => numero > 0 && (numero === 1 ? `1 ${uno}` : `${numero} ${varios}`);
const deAutor = ({ autor, marketplace }) => (autor ? h('span', {}, 'De ', propio(autor)) : propio(marketplace));

const instalados = () => (local?.instalados ?? []).map((plugin) => ({
  tipo: 'plugin', nombre: plugin.nombre, buscar: `${plugin.nombre} ${plugin.id} ${plugin.descripcion} ${plugin.autor}`, activo: plugin.activo, skills: plugin.trae.skills,
  fila: () => filaPlugin({
    nombre: plugin.nombre,
    sub: partes('Plugin', deAutor(plugin), cuantos(plugin.trae.skills, 'Skill', 'Skills'), cuantos(plugin.trae.comandos, 'comando', 'comandos'), cuantos(plugin.trae.agentes, 'agente', 'agentes'), cuantos(plugin.trae.conectores, 'conector', 'conectores')),
    estado: ocupado === plugin.id ? h('span', { class: 'estado estado-iniciando' }, 'Un momento…') : !plugin.activo && h('span', { class: 'estado' }, 'Desactivado'),
    menu: () => [
      ...(plugin.deLaCuenta ? [{ label: 'Administrar en claude.ai', icon: 'web', action: () => abrirWeb('https://claude.ai/settings/capabilities') }] : [
        plugin.activo
          ? { label: 'Desactivar', icon: 'parar', action: () => cambiar(plugin, 'desactivar', `${plugin.nombre} quedó desactivado.`) }
          : { label: 'Activar', icon: 'listo', action: () => cambiar(plugin, 'activar', `${plugin.nombre} quedó activado.`) },
      ]),
      ...(plugin.sitio ? [{ label: 'Ver su sitio', icon: 'web', action: () => abrirWeb(plugin.sitio) }] : []),
      ...(plugin.deLaCuenta ? [] : ['hr', { label: 'Desinstalar…', icon: 'papelera', danger: true, action: () => desinstalar(plugin) }]),
    ],
  }),
}));

const skills = () => (local?.skills ?? []).map((skill) => ({
  tipo: 'skill', nombre: skill.nombre, buscar: `${skill.nombre} ${skill.descripcion}`, activo: true,
  fila: () => filaPlugin({
    nombre: skill.nombre, descripcion: skill.descripcion, sub: partes('Skill', 'En tu carpeta personal', enElChat('chatSkills', skill.id) ? 'Se usa en Code y en el chat' : 'Se usa en Code'),
    menu: () => [usoEnChat('chatSkills', skill.id, skill.nombre), { label: 'Abrir su carpeta', icon: 'carpeta', action: () => attempt('plugins:skill', skill.id) }],
  }),
}));

function filaCatalogo(plugin) {
  const espera = ocupado === plugin.id;
  return filaPlugin({
    nombre: plugin.nombre, descripcion: plugin.descripcion, clase: 'del-catalogo',
    sub: partes('Plugin', deAutor(plugin), plugin.instalaciones > 0 && `${compacto(plugin.instalaciones)} instalaciones`),
    abrir: plugin.sitio && (() => abrirWeb(plugin.sitio)),
    acciones: [espera ? h('span', { class: 'estado estado-iniciando' }, 'Instalando…') : iconButton('mas', `Instalar ${plugin.nombre}`, () => instalar(plugin), 'icon-btn plug-sumar')],
  });
}

const conocidos = () => {
  const puestos = new Set([...(data.conectores ?? []).map(({ nombre }) => nombre.toLowerCase()), ...(cuenta ?? []).map(({ nombre }) => nombre.toLowerCase())]);
  const direcciones = new Set((data.conectores ?? []).map(({ url }) => url));
  return CONECTORES_CONOCIDOS.filter(({ nombre, url }) => !puestos.has(nombre.toLowerCase()) && !direcciones.has(url));
};
const filaConocido = (conector) => filaPlugin({
  nombre: conector.nombre, descripcion: conector.descripcion, clase: 'del-catalogo', sub: partes('Conector', propio(lugarDe(conector))),
  acciones: [iconButton('mas', `Agregar ${conector.nombre}`, async () => {
    const aceptado = await confirmDialog(`Agregar ${conector.nombre}`, `Rusty se va a conectar a ${lugarDe(conector)}. ${conector.sinSesion ? 'No pide iniciar sesión.' : 'Se abre tu navegador para que inicies sesión y elijas a qué puede entrar.'}`, 'Agregar');
    if (aceptado) sumarConector({ nombre: conector.nombre, url: conector.url }).catch((error) => toast(error.message));
  }, 'icon-btn plug-sumar')],
});

/* ---------- Secciones ---------- */

const seccion = (titulo, alMostrarTodo, ...cuerpo) => h('section', { class: 'plug-seccion' },
  h('div', { class: 'section-head' }, h('h2', {}, titulo),
    alMostrarTodo && h('button', { class: 'btn-link plug-todo', onclick: alMostrarTodo }, 'Mostrar todo', icon('flecha-derecha'))),
  cuerpo.flat().filter(Boolean));
const filas = (lista, clase = '') => h('ul', { class: `plug-filas ${clase}` }, lista);

const coincide = (pieza) => { const todo = pieza.buscar.toLowerCase(); return texto.toLowerCase().split(/\s+/).every((palabra) => todo.includes(palabra)); };
const visible = (pieza) => ({ todo: true, activos: pieza.activo, atencion: pieza.atencion, desactivados: !pieza.activo })[mostrar] && coincide(pieza);
// Primero lo que necesita algo de la persona; después, por nombre.
const ordenados = (lista) => lista.filter(visible).sort((a, b) => Number(Boolean(b.atencion && !b.deCuenta)) - Number(Boolean(a.atencion && !a.deCuenta)) || a.nombre.localeCompare(b.nombre, locale()));

const tuyos = () => ordenados([
  ...(tab === 'skills' ? instalados().filter(({ skills: tiene }) => tiene > 0) : []),
  ...(tab !== 'skills' ? [...propios(), ...deLaCuenta()] : []),
  ...(tab === 'todo' ? instalados() : []),
  ...(tab === 'skills' ? skills() : []),
]);

const cargando = (que) => h('p', { class: 'hint plug-cargando', role: 'status' }, que);
const problemas = () => [
  local?.error && tab !== 'conectores' && h('p', { class: 'form-error' }, `No pude leer los plugins de Claude Code: ${local.error}`),
  cuentaError && tab !== 'skills' && h('p', { class: 'form-error' }, `No pude leer los conectores de tu cuenta: ${cuentaError}`),
].filter(Boolean);

function resto(lista) {
  const nombres = [...new Set(lista.map(({ nombre }) => nombre))].slice(0, 3);
  const faltan = lista.length - lista.filter(({ nombre }) => nombres.includes(nombre)).length;
  return h('button', { class: 'plug-resto', onclick: () => navigate('plugins', 'tuyos') }, h('span', { 'data-propio': '' }, nombres.join(', ')), faltan > 0 && h('span', {}, `y ${faltan} más`));
}

function seccionTuyos(completa) {
  const lista = tuyos();
  const lee = !distribuible() && (tab !== 'skills' && cuenta === null ? 'Leyendo los conectores de tu cuenta…' : tab !== 'conectores' && local === null ? 'Leyendo los plugins de Claude Code…' : null);
  const algunos = completa ? lista : lista.slice(0, RESUMEN);
  const cuantas = (parte) => filas(parte.map((pieza) => pieza.fila()));
  const [piden, andan] = [algunos.filter(({ atencion }) => atencion), algunos.filter(({ atencion }) => !atencion)];
  const cuerpo = [
    problemas(),
    // En la lista completa, lo que pide algo va aparte y primero.
    ...(completa && piden.length > 0
      ? [seccion('Necesita atención', null, cuantas(piden)), andan.length > 0 && seccion('Activos', null, cuantas(andan))]
      : [algunos.length > 0 && cuantas(algunos)]),
    !completa && lista.length > RESUMEN && resto(lista.slice(RESUMEN)),
    lee && cargando(lee),
    algunos.length === 0 && !lee && empty(texto.trim() || mostrar !== 'todo' ? 'No hay nada con esos filtros.' : 'Todavía no agregaste nada.'),
  ];
  return completa ? cuerpo.flat().filter(Boolean) : seccion({ todo: 'Tus plugins', conectores: 'Tus conectores', skills: 'Tus Skills' }[tab], lista.length > RESUMEN && (() => navigate('plugins', 'tuyos')), ...cuerpo);
}

function seccionHerramientas() {
  const porSuscripcion = data.suscripcion?.activa && (data.ajustes.modoAcceso ?? 'auto') !== 'api';
  return seccion('Herramientas integradas', null,
    filas(HERRAMIENTAS.map(([id, icono, nombre, descripcion]) => h('li', { class: 'plug-fila' }, h('label', { class: 'plugin' },
      h('span', { class: 'plug-ico sistema', 'aria-hidden': 'true' }, icon(icono)),
      h('span', { class: 'plug-texto' }, h('b', { class: 'plug-nombre' }, nombre), h('small', { class: 'plug-desc' }, descripcion)),
      h('input', {
        type: 'checkbox', class: 'switch', role: 'switch', checked: data.ajustes.plugins[id], data: { plugin: id, foco: `herramienta-${id}` },
        onchange: (event) => attempt('ajustes:cambiar', { plugins: { [id]: event.target.checked } }),
      }))))),
    porSuscripcion && h('p', { class: 'hint' }, 'Con tu suscripción, todo esto funciona a través de Claude Code, y «Ejecutar código» usa un intérprete de JavaScript aislado, sin archivos ni red. El sandbox de Anthropic se usa con clave de API.'));
}

function seccionPermisos() {
  const permisos = Object.keys(data.ajustes.mcpPermisos ?? {});
  return permisos.length > 0 && seccion('Permisos recordados', null, h('ul', { class: 'rows connector-permissions' }, permisos.map((clave) =>
    h('li', { class: 'row' }, icon('listo'), h('span', { class: 'clip' }, clave.replace(':', ' · ')), iconButton('cerrar', `Quitar permiso de ${clave}`, () => attempt('conectores:revocar', { clave }))))));
}

function inicio() {
  const conectores = conocidos();
  return [
    seccionTuyos(false),
    tab !== 'conectores' && !distribuible() && seccion('Plugins populares', () => navigate('plugins', 'directorio'),
      local === null ? cargando('Leyendo el catálogo…') : local.populares.length ? filas(local.populares.slice(0, tab === 'todo' ? 6 : 10).map(filaCatalogo), 'dos') : empty('No hay marketplaces agregados en Claude Code.')),
    tab !== 'skills' && conectores.length > 0 && seccion('Conectores populares', null, filas(conectores.slice(0, tab === 'todo' ? 6 : undefined).map(filaConocido), 'dos')),
    tab === 'todo' && seccionHerramientas(),
    tab !== 'skills' && seccionPermisos(),
  ];
}

function encontrados() {
  const conectores = conocidos().filter((conector) => coincide({ buscar: `${conector.nombre} ${conector.descripcion}` }));
  const mios = tuyos();
  const catalogo = tab === 'conectores' || distribuible() ? null : hallados;
  if (mios.length + conectores.length === 0 && catalogo?.total === 0) return [empty('No encontré nada con eso.')];
  return [
    mios.length > 0 && seccion('Tuyos', null, filas(mios.map((pieza) => pieza.fila()))),
    tab !== 'skills' && conectores.length > 0 && seccion('Conectores', null, filas(conectores.map(filaConocido), 'dos')),
    tab !== 'conectores' && !distribuible() && (catalogo === null ? cargando('Buscando en el catálogo…') : catalogo.total > 0 && seccion('Plugins', null, listaCatalogo())),
    tab === 'conectores' && mios.length + conectores.length === 0 && empty('No encontré nada con eso.'),
  ];
}

const listaCatalogo = () => [
  filas(hallados.plugins.map(filaCatalogo), 'dos'),
  hallados.total > hallados.plugins.length && h('button', { class: 'btn-quiet lib-mostrar-mas', onclick: () => buscarCatalogo({ sumar: true }), ...conFoco('mostrar-mas') }, 'Mostrar más'),
];

/* ---------- Pantalla ---------- */

const recargar = () => {
  toast('Actualizando…');
  attempt('conectores:recargar');
  pedir(true);
};

export function pluginsPage(id, recienAbierta) {
  const directorio = id === 'directorio';
  if (recienAbierta) {
    texto = '';
    categoria = '';
    hallados = null;
    pedir(false);
    if (directorio) buscarCatalogo();
    else if (id !== 'tuyos') mostrar = 'todo';
  }
  const mas = iconButton('puntos', 'Más opciones', () => openMenu(mas, [
    { label: 'Actualizar', icon: 'refrescar', action: recargar },
    'hr',
    { label: 'Editar configuración…', detail: 'Los conectores de esta computadora', icon: 'ajustes', action: editarMcp },
    { label: 'Abrir mcp.json', icon: 'archivo', action: () => attempt('sistema:abrir', { que: 'mcp' }) },
    ...(distribuible() ? [] : [{ label: 'Administrar conectores de tu cuenta', icon: 'web', action: () => abrirWeb('https://claude.ai/settings/connectors') }]),
  ]));
  const agregar = h('button', { class: 'btn-light plug-add', ...conFoco('agregar') }, 'Agregar', icon('abajo'));
  agregar.onclick = () => openMenu(agregar, [
    ...(distribuible() ? [] : [{ label: 'Plugin del catálogo…', detail: 'Para tus sesiones de Code', icon: 'plugins', action: () => navigate('plugins', 'directorio') }]),
    { label: 'Conector personalizado…', detail: 'Servidor remoto, con su dirección', icon: 'web', action: agregarConector },
    { label: 'Servidor local…', detail: 'Un programa de esta computadora', icon: 'terminal', action: editarMcp },
  ]);
  const filtrar = iconButton('orden', 'Filtrar', () => openMenu(filtrar, [{ heading: 'Mostrar' }, ...MOSTRAR.map(([valor, label]) => ({ label, checked: mostrar === valor, action: () => { mostrar = valor; redibujar(); } }))]));
  const campo = h('input', {
    type: 'search', value: texto, placeholder: directorio ? 'Buscar en el catálogo' : 'Buscar', ariaLabel: 'Buscar plugins', ...conFoco('buscar'),
    oninput: () => {
      const antes = texto.trim();
      texto = campo.value;
      if (texto.trim() === antes) return;
      if (!directorio) hallados = null;
      if (directorio || (texto.trim() && tab !== 'conectores')) buscarCatalogo({ demora: 200 });
      if (!directorio) redibujar();
    },
  });
  const pestanas = [['todo', 'Todo'], ['conectores', 'Conectores'], ...(distribuible() ? [] : [['skills', 'Skills']])];
  const barra = h('div', { class: 'plug-toolbar' },
    h('label', { class: 'library-search plug-search' }, icon('buscar'), campo),
    !directorio && h('div', { class: 'plug-tabs', role: 'tablist' }, pestanas.map(([valor, label]) => h('button', {
      class: 'plug-tab', role: 'tab', 'aria-selected': String(tab === valor), ...conFoco(`tab-${valor}`),
      onclick: () => { tab = valor; if (texto.trim() && !hallados && tab !== 'conectores') buscarCatalogo(); redibujar(); },
    }, label))),
    !directorio && filtrar,
    directorio && local?.categorias.length > 0 && desplegable([['', 'Todas las categorías'], ...local.categorias.map(({ id: cual, cantidad }) => [cual, CATEGORIAS[cual] ?? cual, String(cantidad)])], categoria, (cual) => { categoria = cual; hallados = null; buscarCatalogo(); }, openMenu, 'categoria'),
    agregar);
  const titulo = directorio ? 'Plugins populares' : id === 'tuyos' ? { todo: 'Tus plugins', conectores: 'Tus conectores', skills: 'Tus Skills' }[tab] : 'Plugins';
  let cuerpo;
  if (directorio) {
    cuerpo = [
      hallados === null ? cargando('Leyendo el catálogo…') : hallados.total === 0 ? empty('No encontré nada con eso.') : listaCatalogo(),
      h('p', { class: 'hint' }, 'Son los plugins de los marketplaces que tenés agregados en Claude Code. Los de marketplaces de terceros no los revisa Anthropic.'),
    ];
  } else if (id === 'tuyos') cuerpo = seccionTuyos(true);
  else cuerpo = texto.trim() ? encontrados() : inicio();
  return [
    id && h('button', { class: 'btn-link plug-volver', onclick: () => navigate('plugins') }, icon('flecha-izq'), 'Plugins'),
    head(titulo, null, mas), barra, h('div', { class: 'plug-cuerpo' }, cuerpo.flat().filter(Boolean)),
  ];
}
