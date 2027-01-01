// Artefactos: el panel que se abre a la derecha y sus miniaturas.
import { locale, t } from './idioma.js';
import { renderMarkdown } from './markdown.js';
import { attempt, data, findChat, navigate, onRoute, request, route } from './store.js';
import { $, confirmDialog, copyText, h, icon, iconButton, openMenu, toast } from './ui.js';

const panel = $('#artifact-panel');
let current = null; // { artefacto, versiones, indice, codigo, marco, error }
let lastArtifact = null;
// Artefactos a los que la persona ya les permitió consultarle a Claude (hasta cerrar Clawst).
const conPermiso = new Set();

const frame = (url, props) => h('iframe', { src: url, title: 'Vista previa del artefacto', ...props });
const escaparHtml = (texto) => texto.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

/* ---------- Panel ---------- */

const mostrado = () => ({ ...current.artefacto, ...current.versiones[current.indice] });
const esUltima = () => current.indice === current.versiones.length - 1;

// Abre un artefacto: el de una tarjeta del chat (con su contenido) o uno de la biblioteca (con su id).
export async function openArtifact(artifact, { foco = true } = {}) {
  if (!artifact) return;
  const guardado = artifact.id ? await request('artefacto:abrir', artifact.id).catch(() => null) : null;
  if (!guardado && artifact.contenido === undefined) { toast('Ese artefacto ya no está en tu biblioteca.'); return; }
  const base = guardado ?? { ...artifact, id: null };
  let versiones = guardado?.versiones ?? [artifact];
  // La tarjeta abre la versión que dejó, aunque después haya otras.
  let indice = versiones.length - 1;
  if (artifact.contenido !== undefined && guardado) {
    indice = versiones.findLastIndex(({ contenido }) => contenido === artifact.contenido);
    if (indice < 0) { versiones = [artifact, ...versiones]; indice = 0; }
  }
  const { versiones: _v, ...artefacto } = base;
  current = { artefacto: { ...artefacto, chat: artefacto.chat ?? route().id }, versiones, indice, codigo: artefacto.tipo === 'codigo', marco: null, error: null };
  lastArtifact = artifact;
  panel.hidden = false;
  document.body.classList.add('con-panel');
  dibujar();
  if (!foco) return;
  panel.querySelector('h2')?.focus?.();
}

function dibujar() {
  const { artefacto, versiones, indice, codigo } = current;
  const pieza = mostrado();
  const nombreVersion = (i) => `v${i + 1}`;
  const versionButton = versiones.length > 1 && h('button', {
    class: 'option with-icon artifact-version', title: 'Cambiar versión del artefacto', ariaLabel: 'Cambiar versión del artefacto',
    onclick: () => openMenu(versionButton, versiones.map((version, i) => ({
      label: nombreVersion(i), checked: i === indice,
      detail: [version.modificado && new Date(version.modificado).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }), i === versiones.length - 1 && t('Última'), version.propia && t('Editada por vos')].filter(Boolean).join(' · '),
      action: () => { current.indice = i; current.error = null; dibujar(); },
    })).reverse()),
  }, h('span', {}, nombreVersion(indice)), icon('abajo'));
  const tabs = artefacto.tipo !== 'codigo' && h('div', { class: 'tabs' }, [['Vista', false], ['Código', true]].map(([label, code]) =>
    h('button', { class: 'tab', 'aria-pressed': String(code === codigo), data: { code }, onclick: () => { current.codigo = code; dibujar(); } }, label)));
  const copyButton = iconButton('copiar', 'Copiar', () => copyText(pieza.contenido, copyButton));
  const more = iconButton('puntos', 'Más opciones', () => {
    const chat = artefacto.chat && (findChat(artefacto.chat) ?? ([data.duet?.chat, ...(data.duet?.canales ?? []).map((canal) => canal.chat)].includes(artefacto.chat) ? { id: artefacto.chat } : null));
    const ampliado = document.body.classList.contains('panel-ampliado');
    openMenu(more, [
      { label: 'Descargar', icon: 'bajar', action: () => descargar('artefacto:descargar', pieza) },
      { label: 'Descargar como PDF', icon: 'archivo', action: () => descargarPdf(pieza) },
      'hr',
      ...(codigo ? [] : [{ label: 'Volver a cargar', icon: 'refrescar', action: () => { current.error = null; dibujar(); } }]),
      { label: ampliado ? 'Achicar el panel' : 'Ampliar el panel', icon: 'local', action: () => document.body.classList.toggle('panel-ampliado') },
      ...(artefacto.id ? [{ label: 'Editar el código', icon: 'codigo', action: editarCodigo }] : []),
      ...(chat && route().id !== chat.id ? [{ label: 'Ir al chat', icon: 'espera', action: () => navigate('chat', chat.id) }] : []),
    ]);
  });
  const body = h('div', { class: 'artifact-body' });
  panel.replaceChildren(
    h('header', { class: 'artifact-head' },
      h('h2', { class: 'clip', title: pieza.titulo, 'data-propio': '' }, pieza.titulo),
      versionButton, tabs, copyButton,
      iconButton('bajar', 'Descargar', () => descargar('artefacto:descargar', pieza)),
      more, iconButton('cerrar', 'Cerrar', closeArtifact)),
    !esUltima() && h('div', { class: 'artifact-aviso' },
      h('span', {}, 'Estás viendo una versión anterior.'),
      artefacto.id && h('button', { class: 'btn-quiet', onclick: restaurar }, 'Restaurar esta versión')) || '',
    h('div', { class: 'artifact-error', role: 'alert', hidden: true }),
    body,
  );
  current.marco = null;
  mostrar(body, pieza, codigo);
}

async function mostrar(body, pieza, codigo) {
  const abierto = current;
  if (codigo) { body.replaceChildren(h('pre', { class: 'artifact-source', tabIndex: 0 }, pieza.contenido)); return; }
  if (pieza.tipo === 'markdown') { body.replaceChildren(h('div', { class: 'artifact-doc' }, renderMarkdown(pieza.contenido))); return; }
  const url = await attempt('artefacto:vista', { id: pieza.id, tipo: pieza.tipo, contenido: pieza.contenido });
  if (current !== abierto || !url || !body.isConnected) return;
  // Con allow-scripts funciona lo interactivo, pero sigue aislado de la app.
  current.marco = frame(url, { class: 'artifact-frame', sandbox: 'allow-scripts allow-forms' });
  body.replaceChildren(current.marco);
}

async function guardarVersion(contenido, aviso) {
  const guardado = await attempt('artefacto:cambiar', { id: current.artefacto.id, contenido });
  if (!guardado || !current) return false;
  const { versiones, ...artefacto } = guardado;
  Object.assign(current, { artefacto, versiones, indice: versiones.length - 1, error: null });
  dibujar();
  toast(aviso);
  return true;
}

const restaurar = () => guardarVersion(mostrado().contenido, 'Versión restaurada.');

function editarCodigo() {
  const campo = h('textarea', { class: 'artifact-editor', value: mostrado().contenido, spellcheck: false, ariaLabel: 'Código del artefacto' });
  panel.querySelector('.artifact-body').replaceChildren(campo);
  panel.querySelector('.artifact-aviso')?.remove();
  panel.querySelector('.artifact-head').after(h('div', { class: 'artifact-aviso' },
    h('span', {}, 'Al guardar se crea una versión nueva. Claude la va a tener en cuenta.'),
    h('button', { class: 'btn-quiet', onclick: dibujar }, 'Cancelar'),
    h('button', { class: 'btn-light', onclick: () => guardarVersion(campo.value, 'Cambios guardados.') }, 'Guardar')));
  current.marco = null;
  campo.focus();
}

async function descargar(canal, pieza) {
  const ruta = await attempt(canal, pieza);
  if (ruta) toast(`Guardado en ${ruta}`);
}

function descargarPdf(pieza) {
  const estilo = '<!DOCTYPE html><meta charset="utf-8"><style>body{max-width:760px;margin:0 auto;padding:32px;font:15px/1.6 system-ui,sans-serif;color:#1a1a1a}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 Consolas,monospace}table{border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 8px}</style>';
  const propio = pieza.tipo === 'markdown' ? renderMarkdown(pieza.contenido).outerHTML : pieza.tipo === 'codigo' ? `<pre>${escaparHtml(pieza.contenido)}</pre>` : null;
  return descargar('artefacto:pdf', { titulo: pieza.titulo, ...(propio === null ? { tipo: pieza.tipo, contenido: pieza.contenido } : { tipo: 'html', contenido: estilo + propio }) });
}

export function closeArtifact() {
  current = null;
  panel.hidden = true;
  // Al sacar el marco se detiene lo que estuviera corriendo adentro.
  panel.replaceChildren();
  document.body.classList.remove('con-panel', 'panel-ampliado');
}

onRoute(() => closeArtifact());

/* ---------- Lo que pide un artefacto ---------- */

function mostrarError(mensaje) {
  if (current.error) return; // Con el primero alcanza: los demás suelen ser consecuencia.
  current.error = mensaje;
  const barra = panel.querySelector('.artifact-error');
  const pieza = mostrado();
  barra.hidden = false;
  barra.replaceChildren(
    h('div', {}, h('b', {}, 'Error al ejecutar el artefacto'), h('p', { 'data-propio': '' }, mensaje)),
    ...(current.artefacto.chat ? [h('button', { class: 'btn-light', onclick: () => pedirCorreccion(pieza, mensaje) }, 'Intentar corregir con Claude')] : []),
  );
}

// Deja el error escrito en el chat del artefacto, listo para enviar.
function pedirCorreccion({ titulo, chat }, mensaje) {
  if (route().id !== chat) navigate('chat', chat);
  const campo = $('#prompt-chat');
  campo.value = `${t('El artefacto da este error. Corregilo, por favor:')} «${titulo}»\n\n${mensaje}`;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  campo.focus();
}

async function preguntarAClaude(marco, { id, valor }) {
  const { artefacto } = current;
  const clave = artefacto.id ?? artefacto.contenido;
  const contestar = (respuesta) => marco.contentWindow?.postMessage({ rusty: 'respuesta', id, ...respuesta }, '*');
  if (!conPermiso.has(clave)) {
    const acepta = await confirmDialog('Este artefacto quiere usar Claude', `«${artefacto.titulo}» le va a mandar pedidos a Claude con tu cuenta, y cada uno cuenta para tu uso.`, 'Permitir');
    if (!acepta) return contestar({ error: t('La persona no lo permitió.') });
    conPermiso.add(clave);
  }
  try {
    contestar({ texto: await request('artefacto:preguntar', valor) });
  } catch (error) {
    contestar({ error: error.message });
  }
}

let preguntando = false; // Un artefacto no puede llenar la pantalla de diálogos.
async function confirmarPedido(titulo, texto, accion) {
  if (preguntando) return false;
  preguntando = true;
  try { return await confirmDialog(titulo, texto, accion); } finally { preguntando = false; }
}

// Los pedidos a Claude esperan su turno: el permiso se pregunta una sola vez.
let turno = Promise.resolve();

window.addEventListener('message', async ({ source, data: mensaje }) => {
  const marco = current?.marco;
  if (!marco || source !== marco.contentWindow || mensaje?.rusty !== 'artefacto') return;
  const { tipo, valor } = mensaje;
  if (tipo === 'error') mostrarError(String(valor).slice(0, 2000));
  else if (tipo === 'datos') {
    if (current.artefacto.id) request('artefacto:datos', { id: current.artefacto.id, valor }).catch((error) => toast(error.message));
  } else if (tipo === 'claude') {
    turno = turno.then(() => (current?.marco === marco ? preguntarAClaude(marco, mensaje) : null)).catch(() => {});
  } else if (tipo === 'enlace' && /^(https?|mailto):/i.test(valor)) {
    if (await confirmarPedido('Abrir un enlace', `El artefacto quiere abrir esta dirección en tu navegador: ${String(valor).slice(0, 500)}`, 'Abrir')) window.open(valor);
  } else if (tipo === 'descarga') {
    const nombre = String(valor?.nombre ?? '').slice(0, 150);
    if (await confirmarPedido('¿Permitir que este artefacto descargue un archivo?', `Quiere guardar «${nombre}» en tu computadora.`, 'Permitir')) descargar('artefacto:archivo', { nombre, contenido: valor.contenido });
  }
});

// Abre o cierra el panel con el último artefacto visto (Ctrl+.).
export function toggleArtifactPanel() {
  if (!panel.hidden) {
    closeArtifact();
    return true;
  }
  if (!lastArtifact) return false;
  openArtifact(lastArtifact);
  return true;
}

// Fecha compacta como la de las tarjetas de la portada oficial: «hace 31 min», «hace 5 h», «18 dic».
function fechaCorta(ms) {
  if (!Number.isFinite(ms)) return '';
  const minutos = Math.round((Date.now() - ms) / 60000);
  if (minutos < 1) return 'recién';
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.round(horas / 24);
  if (dias < 30) return `hace ${dias} d`;
  return new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short' }).replace('.', '');
}

export function createThumbnail(artifact, live = true, conLeyenda = false) {
  const box = h('span', { class: `thumb thumb-${artifact.tipo}` });
  if (live && (artifact.tipo === 'html' || artifact.tipo === 'svg')) {
    attempt('artefacto:vista', { id: artifact.id, tipo: artifact.tipo, contenido: artifact.contenido }).then((url) => {
      if (url) box.append(frame(url, { sandbox: '', tabIndex: -1, ariaHidden: 'true' }));
    });
  } else {
    box.append(h('span', { class: 'thumb-text' }, artifact.muestra ?? artifact.contenido?.slice(0, 600) ?? ''));
  }
  const leyenda = conLeyenda
    ? h('span', { class: 'artifact-caption' },
        h('span', { class: 'artifact-title', 'data-propio': '' }, artifact.titulo || t('Sin título')),
        h('span', { class: 'artifact-time' }, fechaCorta(artifact.modificado)))
    : null;
  return h('button', { class: 'artifact', ariaLabel: artifact.titulo, title: artifact.titulo, onclick: () => openArtifact(artifact) }, box, leyenda);
}
