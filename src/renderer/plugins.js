// Plugins: conectores, plugins y Skills de Claude Code, y las herramientas de Clawst. Muestra lo que
// hay de verdad en esta computadora y en la cuenta, y el catálogo de los marketplaces agregados.
import { enElChat, elegirParaChat } from './elegidos.js';
import { accionesConector, agregarConector, CONECTORES_CONOCIDOS, editarMcp, ESTADOS_CONECTOR, sumarConector } from './connectors.js';
import { locale, t } from './idioma.js';
import { startDraft } from './composer.js';
import { conFoco, desplegable, empty, head, redibujar } from './pagina.js';
import { attempt, data, navigate, refresh, request } from './store.js';
import { confirmDialog, copyText, formDialog, h, icon, iconButton, openMenu, toast } from './ui.js';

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
let dePlugins = null; // conectores que traen los plugins activos
let conectoresError = null;
let skillsChat = []; // las que se pueden usar en los chats
let conectando = null; // clave del que espera al navegador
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
  const suyos = request('plugins:conectores', { fresco }).then((lista) => { dePlugins = lista; conectoresError = null; }, (error) => { dePlugins ??= []; conectoresError = error.message; });
  await listo;
  skillsChat = await request('plugins:skills').catch(() => skillsChat);
  llego();
  await conectados; llego();
  await suyos; llego();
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
const conLogo = new Set(); // los que ya se vieron: al redibujar no parpadean
const PROGRAMAS = [[/^obsidian/i, 'obsidianmd'], [/^roblox/i, 'roblox']]; // servidores de esta computadora: no hay sitio que mirar
const ALOJADOS = /\.(supabase\.co|vercel\.app|netlify\.app|workers\.dev|pages\.dev|onrender\.com|fly\.dev|herokuapp\.com|run\.app|github\.io)$/; // el ícono sería el del alojamiento
const AGENTES = { 'googleapis.com': 'google.com', 'modelcontextprotocol.io': 'modelcontextprotocol.io' };
// Para un conector, el ícono del sitio al que se conecta.
const logoDeSitio = (url) => {
  const host = url && lugarDe({ url: url.includes('://') ? url : `https://${url}` })?.split(':')[0];
  if (!host || /^[\d.]+$|^localhost$/.test(host) || ALOJADOS.test(host)) return null;
  return `logo://sitio/${Object.entries(AGENTES).find(([fin]) => host.endsWith(fin))?.[1] ?? host}`;
};
const logoDePrograma = (nombre) => { const dueno = PROGRAMAS.find(([es]) => es.test(nombre))?.[1]; return dueno ? `logo://dueno/${dueno}` : null; };
function logo(nombre, src) {
  const letra = inicial(nombre);
  if (!src) return letra;
  letra.classList.add('logo', ...(src.startsWith('logo://dueno/') ? ['lleno'] : []));
  letra.classList.toggle('listo', conLogo.has(src));
  letra.append(h('img', { src, alt: '', draggable: false, onload: () => { conLogo.add(src); letra.classList.add('listo'); }, onerror: (event) => { event.target.remove(); letra.classList.remove('logo', 'lleno', 'listo'); } }));
  return letra;
}
const inicial = (nombre) => {
  const tono = TONOS[[...nombre].reduce((suma, letra) => suma + letra.codePointAt(0), 0) % TONOS.length];
  return h('span', { class: 'plug-ico', style: `--tono:${tono}`, 'aria-hidden': 'true', 'data-propio': '' }, nombre.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() || '·');
};
const partes = (...lista) => h('small', { class: 'plug-sub' }, lista.filter(Boolean).map((parte) => (typeof parte === 'string' ? h('span', {}, parte) : parte)));
const propio = (valor) => valor && h('span', { 'data-propio': '' }, valor);
const compacto = (numero) => new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(numero);

function filaPlugin({ nombre, titulo = nombre, icono, imagen, descripcion, sub, estado, acciones = [], menu, abrir, clase = '' }) {
  const mas = menu && iconButton('puntos', `Opciones de ${titulo}`, () => openMenu(mas, menu()));
  return h('li', { class: `plug-fila ${clase}` },
    icono ? h('span', { class: 'plug-ico sistema', 'aria-hidden': 'true' }, icon(icono)) : logo(titulo, imagen),
    h('div', { class: 'plug-texto' },
      abrir ? h('button', { class: 'plug-nombre', 'data-propio': '', onclick: abrir }, titulo) : h('b', { class: 'plug-nombre', 'data-propio': '' }, titulo),
      descripcion && h('p', { class: 'plug-desc', 'data-propio': '' }, descripcion),
      sub),
    estado, ...acciones, mas);
}

/* ---------- Conectores ---------- */

const lugarDe = ({ url }) => { try { return new URL(url).host; } catch { return null; } };

const propios = () => (data.conectores ?? []).map((servidor) => ({
  tipo: 'conector', nombre: servidor.nombre, buscar: `${servidor.nombre} ${servidor.comando ?? ''} ${servidor.url ?? ''} ${servidor.herramientas.map((tool) => tool.nombre).join(' ')}`,
  activo: servidor.estado !== 'detenido', atencion: ['sesion', 'error', 'conectando'].includes(servidor.estado),
  fila: () => filaPlugin({
    nombre: servidor.nombre, clase: 'connector', imagen: logoDeSitio(servidor.url) ?? logoDePrograma(servidor.nombre), abrir: () => verFicha('conector', servidor.nombre),
    sub: partes(servidor.url ? 'Conector' : 'Servidor local', propio(lugarDe(servidor) ?? servidor.comando?.split(/[\\/]/).at(-1)), servidor.herramientas.length > 0 && `${servidor.herramientas.length} herramientas`),
    estado: h('span', { class: `estado estado-${servidor.estado}` }, ESTADOS_CONECTOR[servidor.estado] ?? servidor.estado),
    acciones: accionesConector(servidor),
    menu: () => menuConector(servidor),
  }),
}));

const ESTADOS_CUENTA = { connected: ['lista', 'Conectado'], 'needs-auth': ['sesion', 'Requiere iniciar sesión'], pending: ['iniciando', 'Iniciando…'], failed: ['error', 'Error'], disabled: ['detenido', 'Desactivado'] };
const usoEnChat = (clave, id, nombre) => ({
  label: enElChat(clave, id) ? 'Dejar de usar en el chat' : 'Usar en el chat', icon: 'comentarios',
  action: async () => { const usa = await elegirParaChat(clave, id); llego(); toast(usa ? `${nombre} ya se puede usar en tus chats.` : `${nombre} ya no se usa en tus chats.`); },
});
const deLaCuenta = () => (cuenta ?? []).map(({ nombre, estado, herramientas, lugar }) => {
  const [clase, rotulo] = ESTADOS_CUENTA[estado] ?? ['detenido', estado];
  return {
    tipo: 'conector', nombre, buscar: `${nombre} ${herramientas.join(' ')}`, activo: estado === 'connected', atencion: estado === 'needs-auth' || estado === 'failed', deCuenta: true,
    fila: () => filaPlugin({
      nombre, imagen: logoDeSitio(lugar), abrir: () => verFicha('cuenta', nombre), sub: partes('Conector de tu cuenta', herramientas.length > 0 && `${herramientas.length} herramientas`, enElChat('chatConectores', nombre) ? 'Se usa en Code y en el chat' : 'Se usa en Code'),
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
    skillsChat = await request('plugins:skills').catch(() => skillsChat);
    request('plugins:conectores', { fresco: true }).then((lista) => { dePlugins = lista; llego(); }, () => {});
    if (hallados) hallados = { ...hallados, plugins: hallados.plugins.filter(({ id }) => !nuevo.instalados.some((otro) => otro.id === id)) };
    toast(aviso);
  }
  llego();
}

async function instalar(plugin) {
  const aceptado = await confirmDialog(`Instalar ${plugin.nombre}`,
    `Se instala «${plugin.id}» en Claude Code, para tus sesiones de Code y la terminal; sus Skills también se pueden usar en el chat. Un plugin puede ejecutar programas en tu computadora con tus permisos: instalá solo los de autores en los que confíes.`, 'Instalar');
  if (aceptado) cambiar(plugin, 'instalar', `${plugin.nombre} quedó instalado. Se usa en las sesiones de Code nuevas.`);
}

async function desinstalar(plugin) {
  if (await confirmDialog('Desinstalar plugin', `Se va a quitar «${plugin.nombre}» de Claude Code.`, 'Desinstalar')) cambiar(plugin, 'desinstalar', `${plugin.nombre} se desinstaló.`);
}

const cuantos = (numero, uno, varios) => numero > 0 && (numero === 1 ? `1 ${uno}` : `${numero} ${varios}`);
const deAutor = ({ autor, marketplace }) => (autor ? h('span', {}, 'De ', propio(autor)) : propio(marketplace));

const menuPlugin = (plugin) => [
  ...(susSkills(plugin).length ? [{ label: usaEnChat(plugin) ? 'Dejar de usar sus Skills en el chat' : 'Usar sus Skills en el chat', icon: 'comentarios', action: () => skillsAlChat(plugin) }] : []),
  ...(plugin.deLaCuenta ? [{ label: 'Administrar en claude.ai', icon: 'web', action: () => abrirWeb('https://claude.ai/settings/capabilities') }] : [
    plugin.activo
      ? { label: 'Desactivar', icon: 'parar', action: () => cambiar(plugin, 'desactivar', `${plugin.nombre} quedó desactivado.`) }
      : { label: 'Activar', icon: 'listo', action: () => cambiar(plugin, 'activar', `${plugin.nombre} quedó activado.`) },
  ]),
  ...(plugin.sitio ? [{ label: 'Ver su sitio', icon: 'web', action: () => abrirWeb(plugin.sitio) }] : []),
  ...(plugin.deLaCuenta ? [] : ['hr', { label: 'Desinstalar…', icon: 'papelera', danger: true, action: () => desinstalar(plugin) }]),
];

// Los conectores que trae cada plugin: se conectan desde acá, sin abrir una sesión de Code.
const deEste = (plugin) => (plugin.activo ? dePlugins ?? [] : []).filter((uno) => uno.plugin === plugin.id.slice(0, plugin.id.lastIndexOf('@')));
const faltaIngresar = (plugin) => deEste(plugin).filter(({ estado }) => estado === 'needs-auth');

async function conectar({ clave, nombre }) {
  conectando = clave;
  llego();
  toast('Terminá de iniciar sesión en tu navegador. Después volvé a Clawst.');
  const lista = await attempt('plugins:conectar', clave);
  if (conectando === clave) conectando = null;
  if (lista) { dePlugins = lista; toast(`${nombre} quedó conectado. Se usa en las sesiones de Code nuevas.`); }
  llego();
}

function filaDePlugin(uno) {
  const [clase, rotulo] = ESTADOS_CUENTA[uno.estado] ?? ['detenido', uno.estado];
  const esperando = conectando === uno.clave;
  const noAnota = /client registration/i.test(uno.error ?? '');
  return filaPlugin({
    nombre: uno.nombre, imagen: logoDeSitio(uno.lugar),
    sub: partes('Conector', propio(lugarDe({ url: uno.lugar })), uno.herramientas.length > 0 && `${uno.herramientas.length} herramientas`),
    descripcion: null,
    estado: h('span', { class: `estado estado-${esperando ? 'iniciando' : clase}`, title: uno.error ?? '' }, esperando ? 'Esperando al navegador…' : noAnota ? 'No acepta conexiones' : rotulo),
    acciones: esperando ? [h('button', { class: 'btn-light', onclick: () => request('plugins:cancelar-conectar') }, 'Cancelar')]
      : uno.estado === 'needs-auth' ? [h('button', { class: 'btn-light', disabled: Boolean(conectando), onclick: () => conectar(uno) }, 'Conectar')] : [],
  });
}

// Las Skills de un plugin activo también se pueden usar en los chats.
const susSkills = (plugin) => skillsChat.filter(({ id }) => id.startsWith(`${plugin.id}/`)).map(({ id }) => id);
const usaEnChat = (plugin) => { const ids = susSkills(plugin); return ids.length > 0 && ids.every((id) => enElChat('chatSkills', id)); };
async function skillsAlChat(plugin) {
  const ids = susSkills(plugin);
  const saca = usaEnChat(plugin);
  const otras = (data.ajustes.chatSkills ?? []).filter((id) => !ids.includes(id));
  if ((await attempt('ajustes:cambiar', { chatSkills: saca ? otras : [...otras, ...ids] })) === undefined) return;
  await refresh();
  llego();
  toast(saca ? `Las Skills de ${plugin.nombre} ya no se usan en tus chats.` : `Las Skills de ${plugin.nombre} ya se pueden usar en tus chats.`);
}

const instalados = () => (local?.instalados ?? []).map((plugin) => ({
  atencion: plugin.errores.length > 0 || faltaIngresar(plugin).length > 0,
  tipo: 'plugin', nombre: plugin.nombre, buscar: `${plugin.nombre} ${plugin.id} ${plugin.descripcion} ${plugin.autor}`, activo: plugin.activo, skills: plugin.trae.skills,
  fila: () => filaPlugin({
    nombre: plugin.nombre, imagen: plugin.logo, abrir: () => verFicha('plugin', plugin.id),
    sub: partes('Plugin', deAutor(plugin), cuantos(plugin.trae.skills, 'Skill', 'Skills'), cuantos(plugin.trae.comandos, 'comando', 'comandos'), cuantos(plugin.trae.agentes, 'agente', 'agentes'), cuantos(plugin.trae.conectores, 'conector', 'conectores')),
    estado: ocupado === plugin.id ? h('span', { class: 'estado estado-iniciando' }, 'Un momento…') : !plugin.activo ? h('span', { class: 'estado' }, 'Desactivado')
      : plugin.errores.length ? h('span', { class: 'estado estado-error', title: plugin.errores.join('\n') }, 'Error')
      : faltaIngresar(plugin).length > 0 && h('span', { class: 'estado estado-sesion' }, 'Requiere iniciar sesión'),
    acciones: plugin.activo && faltaIngresar(plugin).length > 0 ? [h('button', { class: 'btn-light', onclick: () => { verFicha('plugin', plugin.id); parte = 'conectores'; redibujar(); } }, 'Conectar')] : [],
    menu: () => menuPlugin(plugin),
  }),
}));

const skills = () => (local?.skills ?? []).map((skill) => ({
  tipo: 'skill', nombre: skill.nombre, buscar: `${skill.nombre} ${skill.descripcion}`, activo: true,
  fila: () => filaPlugin({
    nombre: skill.nombre, descripcion: skill.descripcion, abrir: () => verFicha('skill', skill.id), sub: partes('Skill', 'En tu carpeta personal', enElChat('chatSkills', skill.id) ? 'Se usa en Code y en el chat' : 'Se usa en Code'),
    menu: () => [usoEnChat('chatSkills', skill.id, skill.nombre), { label: 'Abrir su carpeta', icon: 'carpeta', action: () => attempt('plugins:skill', skill.id) }],
  }),
}));

function filaCatalogo(plugin) {
  const espera = ocupado === plugin.id;
  return filaPlugin({
    nombre: plugin.nombre, imagen: plugin.logo, descripcion: plugin.descripcion, clase: 'del-catalogo',
    sub: partes('Plugin', deAutor(plugin), plugin.instalaciones > 0 && `${compacto(plugin.instalaciones)} instalaciones`),
    abrir: () => { delCatalogo = plugin; verFicha('plugin', plugin.id); },
    acciones: [espera ? h('span', { class: 'estado estado-iniciando' }, 'Instalando…') : iconButton('mas', `Instalar ${plugin.nombre}`, () => instalar(plugin), 'icon-btn plug-sumar')],
  });
}

const conocidos = () => {
  const puestos = new Set([...(data.conectores ?? []).map(({ nombre }) => nombre.toLowerCase()), ...(cuenta ?? []).map(({ nombre }) => nombre.toLowerCase())]);
  const direcciones = new Set((data.conectores ?? []).map(({ url }) => url));
  return CONECTORES_CONOCIDOS.filter(({ nombre, url }) => !puestos.has(nombre.toLowerCase()) && !direcciones.has(url));
};
const filaConocido = (conector) => filaPlugin({
  nombre: conector.nombre, imagen: logoDeSitio(conector.url), descripcion: conector.descripcion, clase: 'del-catalogo', sub: partes('Conector', propio(lugarDe(conector))),
  acciones: [iconButton('mas', `Agregar ${conector.nombre}`, async () => {
    const aceptado = await confirmDialog(`Agregar ${conector.nombre}`, `Clawst se va a conectar a ${lugarDe(conector)}. ${conector.sinSesion ? 'No pide iniciar sesión.' : 'Se abre tu navegador para que inicies sesión y elijas a qué puede entrar.'}`, 'Agregar');
    if (aceptado) sumarConector({ nombre: conector.nombre, url: conector.url }).catch((error) => toast(error.message));
  }, 'icon-btn plug-sumar')],
});

/* ---------- Ficha ---------- */

const TIPOS = [['conector', 'Conectores'], ['skill', 'Skills'], ['plugin', 'Plugins']];
let delCatalogo = null; // el último que se abrió desde el catálogo
let parte = 'resumen';
const verFicha = (tipo, id) => { parte = 'resumen'; navigate('plugins', `${tipo}/${id}`); };

const actualizarHerramientas = { label: 'Actualizar lista de herramientas', icon: 'refrescar', action: () => recargar() };
const menuConector = ({ nombre, estado }) => [
  { ...actualizarHerramientas, action: () => attempt('conectores:reiniciar', nombre) },
  { label: estado === 'detenido' ? 'Activar' : 'Desactivar', icon: estado === 'detenido' ? 'listo' : 'parar', action: () => attempt('conectores:alternar', { nombre, activo: estado === 'detenido' }) },
];

const POLITICAS = [['preguntar', 'Requiere aprobación'], ['siempre', 'Permitir siempre'], ['nunca', 'Bloquear']];
function filaPolitica(clave, nombre, { descripcion, soloLee }) {
  const guardado = data.ajustes.mcpPermisos?.[clave];
  const valor = guardado === 'nunca' ? 'nunca' : guardado ? 'siempre' : 'preguntar';
  return h('li', { class: 'ficha-permiso' },
    h('div', { class: 'plug-texto' }, h('b', { class: 'plug-nombre', 'data-propio': '' }, nombre), descripcion && h('p', { class: 'plug-desc', 'data-propio': '' }, descripcion), h('small', { class: 'plug-sub' }, soloLee ? 'Solo lee' : 'Puede hacer cambios')),
    h('select', { class: 'field', ariaLabel: `Permiso de ${nombre}`, ...conFoco(`permiso-${clave}`), onchange: (event) => attempt('conectores:politica', { clave, valor: event.target.value }) },
      POLITICAS.map(([id, label]) => h('option', { value: id, selected: id === valor }, label))));
}

// En el chat se usa lo que se eligió para los chats; de un plugin, sus Skills.
async function probarEnChat({ clave, id, nombre, texto: pedido, antes }) {
  await antes?.();
  if (clave && !enElChat(clave, id)) await elegirParaChat(clave, id);
  startDraft({ text: pedido ?? t('Usá {0} para ').replace('{0}', nombre) });
}

// Un conector que apunta a esta computadora falla casi siempre porque su programa está cerrado.
const consejoLocal = ({ url }) => {
  const lugar = lugarDe({ url });
  if (!/^(127\.0\.0\.1|localhost)(:|$)/.test(lugar ?? '')) return null;
  return /:2712[34]$/.test(lugar) ? 'Lo atiende Obsidian: abrilo con el complemento «Local REST API» activado y actualizá la lista de herramientas.'
    : 'Lo atiende un programa de esta computadora: abrilo y actualizá la lista de herramientas.';
};

// Los datos de la ficha según qué es: { titulo, rotulo, estado, descripcion, datos, herramientas, acciones, menu, enlace }
function datosFicha(tipo, id) {
  if (tipo === 'conector') {
    const servidor = (data.conectores ?? []).find(({ nombre }) => nombre === id);
    return servidor && {
      titulo: id, rotulo: servidor.url ? 'Conector' : 'Servidor local', estado: [servidor.estado, ESTADOS_CONECTOR[servidor.estado] ?? servidor.estado],
      imagen: logoDeSitio(servidor.url) ?? logoDePrograma(id), consejo: servidor.estado === 'error' && consejoLocal(servidor),
      descripcion: CONECTORES_CONOCIDOS.find(({ url }) => url === servidor.url)?.descripcion, error: servidor.error, enlace: servidor.url,
      datos: [['Origen', servidor.url ?? [servidor.comando, ...(servidor.argumentos ?? [])].join(' ')], ['Sesión', servidor.conSesion ? 'Iniciada' : servidor.estado === 'sesion' ? 'Hay que iniciarla' : 'No hace falta'], ['Seguridad', servidor.url ? 'Lo que Claude le mande sale a ese servidor. Su sesión se guarda cifrada en esta computadora.' : 'Es un programa de esta computadora y corre con tus permisos.']],
      herramientas: servidor.herramientas.map((tool) => ({ ...tool, clave: `${id}:${tool.nombre}` })),
      probar: servidor.estado === 'lista' && { nombre: id }, acciones: accionesConector(servidor), menu: menuConector(servidor),
    };
  }
  if (tipo === 'cuenta') {
    const conector = (cuenta ?? []).find(({ nombre }) => nombre === id);
    return conector && {
      titulo: id, imagen: logoDeSitio(conector.lugar), rotulo: 'Conector de tu cuenta', estado: ESTADOS_CUENTA[conector.estado] ?? ['detenido', conector.estado], enlace: conector.lugar && `https://${conector.lugar}`,
      datos: [['Origen', conector.lugar ?? 'claude.ai'], ['Sesión', conector.estado === 'needs-auth' ? 'Se inicia en claude.ai' : 'La guarda tu cuenta de Claude'], ['Seguridad', 'Lo que Claude le mande sale a ese servicio. Conectarlo o quitarlo se hace en claude.ai.']],
      herramientas: conector.herramientas.map((nombre) => ({ nombre, clave: `${conector.clave}:${nombre}`, soloLee: conector.leen.includes(nombre) })),
      probar: conector.estado === 'connected' && { clave: 'chatConectores', id, nombre: id },
      acciones: conector.estado === 'connected' ? [] : [h('button', { class: 'btn-light', onclick: () => abrirWeb('https://claude.ai/settings/connectors') }, 'Conectar en claude.ai')],
      menu: [usoEnChat('chatConectores', id, id), actualizarHerramientas, { label: 'Administrar en claude.ai', icon: 'web', action: () => abrirWeb('https://claude.ai/settings/connectors') }],
    };
  }
  if (tipo === 'skill') {
    const skill = local?.skills.find((una) => una.id === id);
    return skill && {
      titulo: skill.nombre, rotulo: 'Skill', estado: ['lista', 'Agregada'], descripcion: skill.descripcion,
      datos: [['Origen', 'Tu carpeta personal de Claude Code'], ['Uso', enElChat('chatSkills', id) ? 'Se usa en Code y en el chat' : 'Se usa en Code']],
      probar: { clave: 'chatSkills', id, nombre: skill.nombre }, acciones: [],
      menu: [usoEnChat('chatSkills', id, skill.nombre), { label: 'Abrir su carpeta', icon: 'carpeta', action: () => attempt('plugins:skill', id) }],
    };
  }
  const puesto = local?.instalados.find((uno) => uno.id === id);
  const plugin = puesto ?? [...(local?.populares ?? []), ...(hallados?.plugins ?? []), delCatalogo].find((uno) => uno?.id === id);
  return plugin && {
    titulo: plugin.nombre, imagen: plugin.logo, error: puesto?.errores.join('\n'), rotulo: 'Plugin', descripcion: plugin.descripcion, enlace: plugin.sitio, plugin, puesto,
    probar: puesto?.activo && susSkills(puesto).length > 0 && { nombre: plugin.nombre, antes: () => usaEnChat(puesto) || skillsAlChat(puesto) },
    estado: !puesto ? null : puesto.activo ? ['lista', 'Agregado'] : ['detenido', 'Desactivado'],
    datos: [['Autor', plugin.autor || null], ['Marketplace', plugin.marketplace], ['Versión', plugin.version || null], ['Categoría', plugin.categoria && (CATEGORIAS[plugin.categoria] ?? plugin.categoria)], ['Instalaciones', plugin.instalaciones > 0 && compacto(plugin.instalaciones)]].filter(([, valor]) => valor),
    acciones: ocupado === id ? [h('span', { class: 'estado estado-iniciando' }, 'Un momento…')] : puesto ? [] : [h('button', { class: 'btn-light', onclick: () => instalar(plugin) }, 'Instalar')],
    menu: puesto ? menuPlugin(puesto) : [],
  };
}

const lista = (titulo, nombres) => nombres?.length > 0 && h('div', {}, h('h3', {}, titulo), h('div', { class: 'connector-tools' }, nombres.map((uno) => h('span', { class: 'tool-chip', 'data-propio': '' }, uno))));
const dato = ([nombre, valor]) => h('div', {}, h('dt', {}, nombre), h('dd', {}, valor));

function ficha(tipo, id) {
  const ver = datosFicha(tipo, id);
  if (!ver) return [(tipo === 'cuenta' ? cuenta : tipo === 'conector' ? true : local) === null ? cargando('Leyendo…') : empty('Ya no está en esta computadora ni en tu cuenta.')];
  const { puesto } = ver;
  const mas = ver.menu.length > 0 && iconButton('puntos', `Opciones de ${ver.titulo}`, () => openMenu(mas, ver.menu));
  const partesFicha = [['resumen', 'Resumen'], ['permisos', 'Permisos'], ...(puesto && (puesto.trae.nombres?.conectores.length || deEste(puesto).length) ? [['conectores', 'Conectores']] : [])];
  if (!partesFicha.some(([cual]) => cual === parte) || (!ver.herramientas && !puesto)) parte = 'resumen';
  const cuerpos = {
    resumen: () => [
      ver.descripcion && h('p', { class: 'ficha-descripcion', 'data-propio': '' }, ver.descripcion),
      ver.consejo && h('p', { class: 'hint' }, ver.consejo),
      ver.error && h('pre', { class: 'connector-error' }, ver.error),
      h('dl', { class: 'ficha-datos' }, ver.datos.map(dato)),
      ver.herramientas && (ver.herramientas.length ? lista('Herramientas', ver.herramientas.map(({ nombre }) => nombre)) : h('p', { class: 'hint' }, 'Todavía no informó ninguna herramienta.')),
      puesto && [lista('Skills', puesto.trae.nombres.skills), lista('Comandos', puesto.trae.nombres.comandos), lista('Agentes', puesto.trae.nombres.agentes)],
      ver.plugin && !puesto && h('p', { class: 'hint' }, 'Al instalarlo vas a ver qué Skills, comandos, agentes y conectores trae.'),
    ],
    permisos: () => (ver.herramientas ? [
      h('p', { class: 'hint' }, 'Vale para el chat. En las sesiones de Code manda el modo de permisos de cada sesión.'),
      ver.herramientas.length ? h('ul', { class: 'plug-filas' }, ver.herramientas.map((tool) => filaPolitica(tool.clave, tool.nombre, tool))) : empty('Todavía no informó ninguna herramienta.'),
    ] : [
      h('p', {}, 'Lo que traen sus Skills, comandos y conectores pide permiso según el modo de cada sesión de Code.'),
      puesto.trae.automatizaciones > 0 && h('p', { class: 'form-error' }, 'Este plugin trae automatizaciones (hooks): se ejecutan solas, con tus permisos y sin preguntar.'),
    ]),
    conectores: () => {
      const suyos = deEste(puesto);
      return [
        !puesto.activo ? h('p', { class: 'hint' }, 'Activá el plugin para conectarlos.')
          : dePlugins === null ? cargando('Mirando cómo están…') : h('p', { class: 'hint' }, 'Se usan en las sesiones de Code. Al conectar, iniciás sesión en tu navegador y Claude Code guarda el permiso.'),
        conectoresError && h('p', { class: 'form-error' }, conectoresError),
        suyos.length ? h('ul', { class: 'plug-filas' }, suyos.map(filaDePlugin)) : lista('Conectores', puesto.trae.nombres.conectores),
        suyos.some(({ error }) => /client registration/i.test(error ?? '')) && h('p', { class: 'hint' }, '«No acepta conexiones»: el servidor de ese servicio rechaza a Claude Code. No se arregla desde esta computadora; los demás conectores andan igual.'),
      ];
    },
  };
  return [
    h('header', { class: 'ficha-cabeza' }, logo(ver.titulo, ver.imagen),
      h('div', { class: 'plug-texto' }, h('h1', { 'data-propio': '' }, ver.titulo), h('small', { class: 'plug-sub' }, h('span', {}, ver.rotulo), ver.plugin && deAutor(ver.plugin))),
      ver.estado && h('span', { class: `estado estado-${ver.estado[0]}` }, ver.estado[1]),
      h('div', { class: 'ficha-acciones' }, ver.acciones,
        ver.probar && h('button', { class: 'btn-light', onclick: () => probarEnChat(ver.probar) }, 'Probar en chat'),
        ver.enlace && iconButton('enlace', 'Copiar enlace', (event) => copyText(ver.enlace, event.currentTarget)), mas)),
    (ver.herramientas || puesto) && h('div', { class: 'lib-tabs', role: 'tablist' }, partesFicha.map(([cual, label]) => h('button', { class: 'lib-tab', role: 'tab', 'aria-selected': String(parte === cual), ...conFoco(`ficha-${cual}`), onclick: () => { parte = cual; redibujar(); } }, label))),
    h('div', { class: 'ficha-cuerpo' }, cuerpos[parte]().flat().filter(Boolean)),
  ];
}

/* ---------- Agregar ---------- */

const aplicar = (nuevo, aviso) => { if (!nuevo) return; local = nuevo; hallados = null; toast(aviso); llego(); };

async function agregarMarketplace() {
  const valores = await formDialog('Agregar marketplace', [{ name: 'origen', label: 'Repositorio de GitHub, dirección o carpeta', placeholder: 'dueño/repositorio', required: true }], 'Agregar');
  if (!valores) return;
  toast('Agregando…');
  aplicar(await attempt('plugins:marketplace', valores.origen), 'El marketplace quedó agregado: sus plugins ya están en el catálogo.');
}

async function crearPlugin() {
  const valores = await formDialog('Crear un plugin', [
    { name: 'nombre', label: 'Nombre (minúsculas, números y guiones)', placeholder: 'mi-plugin', required: true },
    { name: 'descripcion', label: 'Qué hace (opcional)' },
  ], 'Crear');
  if (valores) aplicar(await attempt('plugins:crear', valores), 'Creé el plugin y abrí su carpeta. Se carga en las sesiones de Code nuevas.');
}

async function crearPluginConClaude() {
  const enviado = await attempt('codigo:enviar', { desdeCero: true, texto: t('Quiero crear un plugin de Claude Code. Preguntame qué tiene que hacer, armalo en esta carpeta con su .claude-plugin/plugin.json y revisalo con «claude plugin validate».') });
  if (enviado?.sesion) window.dispatchEvent(new CustomEvent('code-open', { detail: enviado.sesion.id }));
}

async function subirPlugin(que) {
  const elegido = await attempt('plugins:elegir', que);
  if (!elegido) return;
  const { trae } = elegido;
  const tiene = [cuantos(trae.skills, 'Skill', 'Skills'), cuantos(trae.comandos, 'comando', 'comandos'), cuantos(trae.agentes, 'agente', 'agentes'), trae.automatizaciones > 0 && 'automatizaciones'].filter(Boolean).map((una) => t(una)).join(', ');
  const aceptado = await confirmDialog(`Instalar ${elegido.nombre}`, `${elegido.descripcion ? `${elegido.descripcion} ` : ''}${tiene ? `(${tiene}) ` : ''}${t('Un plugin puede ejecutar programas en tu computadora con tus permisos: instalá solo los de autores en los que confíes.')}`, 'Instalar');
  if (!aceptado) return;
  toast('Instalando…');
  aplicar(await attempt('plugins:subir', elegido.nombre), `${elegido.nombre} quedó instalado. Se usa en las sesiones de Code nuevas.`);
}

// La misma conexión con otra sesión: se agrega con un número al lado.
function otraCuenta(conector) {
  const usados = new Set((data.conectores ?? []).map(({ nombre }) => nombre));
  let numero = 2;
  while (usados.has(`${conector.nombre} ${numero}`)) numero += 1;
  sumarConector({ nombre: `${conector.nombre} ${numero}`, url: conector.url }).catch((error) => toast(error.message));
}

function menuMarketplaces() {
  let todos = null;
  return (repintar) => {
    if (!todos) { todos = []; request('plugins:marketplaces').then((nuevos) => { todos = nuevos; repintar(); }, () => {}); }
    return [
      { label: 'Marketplaces', back: true, icon: 'flecha-izq' },
      ...todos.map(({ nombre, origen }) => ({ label: nombre, detail: origen, propio: true, detallePropio: true, icon: 'papelera', action: async () => {
        if (await confirmDialog('Quitar marketplace', `Se va a quitar «${nombre}» de Claude Code, con los plugins que hayas instalado de ahí.`, 'Quitar')) aplicar(await attempt('plugins:sin-marketplace', nombre), 'El marketplace se quitó.');
      } })),
      ...(todos.length ? ['hr', { nota: 'Tocá uno para quitarlo.' }] : [{ nota: 'Todavía no hay marketplaces.' }]),
    ];
  };
}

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
    ...(completa && algunos.length > 0
      ? [piden.length > 0 && seccion('Necesita atención', null, cuantas(piden)), ...TIPOS.map(([tipo, titulo]) => { const suyos = andan.filter((pieza) => pieza.tipo === tipo); return suyos.length > 0 && seccion(titulo, null, cuantas(suyos)); })]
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
  // Los de las credenciales se ven en Configuración → Capacidades → Credenciales.
  const permisos = Object.keys(data.ajustes.mcpPermisos ?? {}).filter((clave) => !clave.startsWith('credencial:'));
  return permisos.length > 0 && seccion('Permisos recordados', null, h('ul', { class: 'rows connector-permissions' }, permisos.map((clave) =>
    h('li', { class: 'row' }, icon('listo'), h('span', { class: 'clip' }, clave.replace(':', ' · ')), data.ajustes.mcpPermisos[clave] === 'nunca' && h('small', {}, 'Bloqueada'), iconButton('cerrar', `Quitar permiso de ${clave}`, () => attempt('conectores:revocar', { clave }))))));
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
  const deFicha = /^(conector|cuenta|plugin|skill)\/(.+)$/s.exec(id ?? '');
  if (deFicha) return [h('button', { class: 'btn-link plug-volver', onclick: () => navigate('plugins') }, icon('flecha-izq'), 'Plugins'), ...ficha(deFicha[1], deFicha[2])];
  const mas = iconButton('puntos', 'Más opciones', () => openMenu(mas, [
    { label: 'Actualizar', icon: 'refrescar', action: recargar },
    'hr',
    { label: 'Editar configuración…', detail: 'Los conectores de esta computadora', icon: 'ajustes', action: editarMcp },
    { label: 'Abrir mcp.json', icon: 'archivo', action: () => attempt('sistema:abrir', { que: 'mcp' }) },
    ...(distribuible() ? [] : [{ label: 'Marketplaces', icon: 'plugins', submenu: menuMarketplaces() }, { label: 'Administrar conectores de tu cuenta', icon: 'web', action: () => abrirWeb('https://claude.ai/settings/connectors') }]),
  ]));
  const agregar = h('button', { class: 'btn-light plug-add', ...conFoco('agregar') }, 'Agregar', icon('abajo'));
  const conocidosPuestos = CONECTORES_CONOCIDOS.filter(({ url, sinSesion }) => !sinSesion && (data.conectores ?? []).some((uno) => uno.url === url));
  agregar.onclick = () => openMenu(agregar, [
    ...(distribuible() ? [] : [{ label: 'Plugin del catálogo…', detail: 'Para tus sesiones de Code', icon: 'plugins', action: () => navigate('plugins', 'directorio') }]),
    { label: 'Conector personalizado…', detail: 'Servidor remoto, con su dirección', icon: 'web', action: agregarConector },
    { label: 'Servidor local…', detail: 'Un programa de esta computadora', icon: 'terminal', action: editarMcp },
    ...(conocidosPuestos.length ? [{ label: 'Agregar otra cuenta', icon: 'usuario-mas', submenu: [
      { label: 'Agregar otra cuenta', back: true, icon: 'flecha-izq' }, ...conocidosPuestos.map((conector) => ({ label: conector.nombre, propio: true, action: () => otraCuenta(conector) })),
    ] }] : []),
    ...(distribuible() ? [] : ['hr',
      { label: 'Subir plugin', icon: 'compartir', submenu: [{ label: 'Subir plugin', back: true, icon: 'flecha-izq' }, { label: 'Archivo ZIP…', icon: 'archivo', action: () => subirPlugin('zip') }, { label: 'Carpeta…', icon: 'carpeta', action: () => subirPlugin('carpeta') }] },
      { label: 'Crear un plugin…', icon: 'nuevo', action: crearPlugin },
      { label: 'Crear con Claude', icon: 'logo', action: crearPluginConClaude },
      { label: 'Agregar marketplace…', icon: 'web', action: agregarMarketplace },
    ]),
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
