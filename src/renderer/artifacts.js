// Artefactos: el panel que se abre a la derecha y sus miniaturas.
import { renderMarkdown } from './markdown.js';
import { attempt, onRoute } from './store.js';
import { $, copyText, h, iconButton } from './ui.js';

const panel = $('#artifact-panel');
let current = null;
let lastArtifact = null;

const frame = (url, props) => h('iframe', { src: url, title: 'Vista previa del artefacto', ...props });

async function preview(artifact) {
  if (artifact.tipo === 'markdown') return h('div', { class: 'artifact-doc' }, renderMarkdown(artifact.contenido));
  const url = await attempt('artefacto:vista', artifact);
  // Con allow-scripts funciona lo interactivo, pero sigue aislado de la app.
  return frame(url, { class: 'artifact-frame', sandbox: 'allow-scripts' });
}

const source = (artifact) => h('pre', { class: 'artifact-source', tabIndex: 0 }, artifact.contenido);

export async function openArtifact(artifact) {
  current = artifact;
  lastArtifact = artifact;
  const hasPreview = artifact.tipo !== 'codigo';
  const body = h('div', { class: 'artifact-body' });

  const show = async (asCode) => {
    const content = asCode ? source(artifact) : await preview(artifact);
    if (current !== artifact) return;
    body.replaceChildren(content);
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.code === String(asCode)));
  };
  const tabs = hasPreview
    ? [['Vista', false], ['Código', true]].map(([label, code]) =>
        h('button', { class: 'tab', data: { code }, onclick: () => show(code) }, label),
      )
    : [];
  const copyButton = iconButton('copiar', 'Copiar', () => copyText(artifact.contenido, copyButton));

  panel.replaceChildren(
    h(
      'header',
      { class: 'artifact-head' },
      h('h2', { class: 'clip', title: artifact.titulo }, artifact.titulo),
      tabs.length > 0 && h('div', { class: 'tabs' }, tabs),
      copyButton,
      iconButton('bajar', 'Descargar', () => attempt('artefacto:descargar', artifact)),
      iconButton('cerrar', 'Cerrar', closeArtifact),
    ),
    body,
  );
  panel.hidden = false;
  document.body.classList.add('con-panel');
  await show(!hasPreview);
}

export function closeArtifact() {
  current = null;
  panel.hidden = true;
  // Al sacar el marco se detiene lo que estuviera corriendo adentro.
  panel.replaceChildren();
  document.body.classList.remove('con-panel');
}

onRoute(() => closeArtifact());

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
  return new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short' }).replace('.', '');
}

export function createThumbnail(artifact, live = true, conLeyenda = false) {
  const box = h('span', { class: `thumb thumb-${artifact.tipo}` });
  if (live && (artifact.tipo === 'html' || artifact.tipo === 'svg')) {
    attempt('artefacto:vista', artifact).then((url) => {
      if (url) box.append(frame(url, { sandbox: '', tabIndex: -1, ariaHidden: 'true' }));
    });
  } else {
    box.append(h('span', { class: 'thumb-text' }, artifact.contenido.slice(0, 600)));
  }
  const leyenda = conLeyenda
    ? h('span', { class: 'artifact-caption' },
        h('span', { class: 'artifact-title' }, artifact.titulo || 'Sin título'),
        h('span', { class: 'artifact-time' }, fechaCorta(artifact.modificado)))
    : null;
  return h('button', { class: 'artifact', ariaLabel: artifact.titulo, title: artifact.titulo, onclick: () => openArtifact(artifact) }, box, leyenda);
}
