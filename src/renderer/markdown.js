// Convierte Markdown en elementos seguros para mostrar.
import DOMPurify from '../../node_modules/dompurify/dist/purify.es.mjs';
import { marked } from '../../node_modules/marked/lib/marked.esm.js';
import { colorear } from './colores.js';
import { copyText, h, iconButton } from './ui.js';

const OPTIONS = {
  FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'iframe', 'dialog'],
  FORBID_ATTR: ['style', 'id', 'name'],
  RETURN_DOM_FRAGMENT: true,
};

export const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const DIRECCION = /https?:\/\/[^\s<>"'`]+/g;
const enlace = (url) => h('a', { href: url, target: '_blank', rel: 'noreferrer' }, url);

// Un texto tal cual, con sus direcciones como enlaces. El punto o el paréntesis del final no son parte.
export function conEnlaces(texto) {
  const partes = [];
  let desde = 0;
  for (const { 0: hallada, index } of texto.matchAll(DIRECCION)) {
    let url = hallada.replace(/[.,;:!?»”’\]}*]+$/, '');
    while (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1);
    if (!URL.canParse(url)) continue;
    partes.push(texto.slice(desde, index), enlace(url));
    desde = index + url.length;
  }
  return [...partes, texto.slice(desde)].filter(Boolean);
}

export function renderMarkdown(source) {
  const content = DOMPurify.sanitize(marked.parse(source, { gfm: true, async: false }), OPTIONS);

  // Las imágenes de internet no se cargan solas: avisarían a su sitio que se leyó el chat.
  for (const image of content.querySelectorAll('img')) {
    const url = image.getAttribute('src') ?? '';
    const name = image.alt || 'Ver imagen';
    image.replaceWith(/^https?:/.test(url) && !image.closest('a') ? h('a', { href: url }, name) : name);
  }
  // Una dirección escrita como código también se puede abrir.
  for (const codigo of content.querySelectorAll('code')) {
    const texto = codigo.textContent.trim();
    if (!codigo.closest('pre, a') && /^https?:\/\/\S+$/.test(texto) && URL.canParse(texto)) codigo.replaceChildren(enlace(texto));
  }
  for (const link of content.querySelectorAll('a')) {
    // Se abren en el navegador (ver setWindowOpenHandler en main.js).
    link.target = '_blank';
    link.rel = 'noreferrer';
  }
  for (const block of content.querySelectorAll('pre')) {
    const code = block.querySelector('code') ?? block;
    const language = code.className.match(/language-(\S+)/)?.[1] ?? '';
    const button = iconButton('copiar', 'Copiar código', () => copyText(code.textContent, button));
    const box = h('div', { class: 'code' }, h('header', {}, h('span', {}, language), button));
    code.replaceChildren(...colorear(code.textContent, language));
    block.replaceWith(box);
    box.append(block);
  }
  for (const table of content.querySelectorAll('table')) {
    const box = h('div', { class: 'table-box' });
    table.replaceWith(box);
    box.append(table);
  }
  return h('div', { class: 'markdown' }, content);
}
