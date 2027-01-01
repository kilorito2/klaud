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

export function renderMarkdown(source) {
  const content = DOMPurify.sanitize(marked.parse(source, { gfm: true, async: false }), OPTIONS);

  // Las imágenes de internet no se cargan solas: avisarían a su sitio que se leyó el chat.
  for (const image of content.querySelectorAll('img')) {
    const url = image.getAttribute('src') ?? '';
    const name = image.alt || 'Ver imagen';
    image.replaceWith(/^https?:/.test(url) && !image.closest('a') ? h('a', { href: url }, name) : name);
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
