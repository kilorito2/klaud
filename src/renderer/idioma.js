// Idioma de la interfaz. En español no hace nada; en otro idioma traduce lo que se va dibujando,
// sin tocar lo que escribió la persona ni las respuestas de Claude.
import { crearTraductor } from './idiomas/motor.mjs';

// Contenido propio: mensajes, código, títulos de chats y sesiones.
const PROPIO = '.bubble, .markdown, pre, code, script, style, textarea, [data-propio]';
// Donde suele haber nombres puestos por la persona solo valen las traducciones exactas.
const NOMBRES = '.clip, h1';
const CON_PATRONES = '.step, .greeting, .menu, .usage-popover';
const ATRIBUTOS = ['title', 'aria-label', 'placeholder', 'alt'];

let traductor = null;
export const t = (texto) => (traductor && typeof texto === 'string' ? traductor(texto) : texto);
export const locale = () => document.documentElement.lang || 'es';

function traducirTexto(nodo) {
  const padre = nodo.parentElement;
  if (!padre || padre.closest(PROPIO)) return;
  const nuevo = traductor(nodo.data, { patrones: !padre.closest(NOMBRES) || Boolean(padre.closest(CON_PATRONES)) });
  if (nuevo !== nodo.data) nodo.data = nuevo;
}

function traducirAtributo(elemento, nombre) {
  if (elemento.closest('.bubble, .markdown, [data-propio]')) return;
  const valor = elemento.getAttribute(nombre);
  const nuevo = valor && traductor(valor);
  if (nuevo && nuevo !== valor) elemento.setAttribute(nombre, nuevo);
}

function recorrer(raiz) {
  if (raiz.nodeType === Node.TEXT_NODE) { traducirTexto(raiz); return; }
  if (raiz.nodeType !== Node.ELEMENT_NODE) return;
  const pasos = document.createTreeWalker(raiz, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let nodo = raiz; nodo; nodo = pasos.nextNode()) {
    if (nodo.nodeType === Node.TEXT_NODE) traducirTexto(nodo);
    else for (const nombre of ATRIBUTOS) traducirAtributo(nodo, nombre);
  }
}

// El mate de Clawst, para la edición que no lleva las marcas de Anthropic.
const LOGO = 'M8.500 10.500h16l-.5 3h-15zM10 13.500c0 3.500-3.500 5-3.500 10c0 5 4 8 10 8s10-3 10-8c0-5-3.500-6.500-3.500-10M17.500 10.500l4-7 6.500-1';

export async function fijarIdioma(id, { marcaPropia = false } = {}) {
  document.documentElement.lang = id;
  if (marcaPropia) {
    document.documentElement.dataset.marca = 'propia';
    for (const trazo of document.querySelectorAll('#i-logo path, svg.logo path, .quick-logo path')) trazo.setAttribute('d', LOGO);
  }
  if (id === 'es' && !marcaPropia) return;
  const diccionario = id === 'en' ? (await import('./idiomas/en.json', { with: { type: 'json' } })).default : {};
  traductor = crearTraductor(diccionario, { marcaPropia });
  // Los cambios se atienden antes de que se dibuje el cuadro: no se llega a ver el texto original.
  new MutationObserver((cambios) => {
    for (const { type, target, addedNodes, attributeName } of cambios) {
      if (type === 'characterData') traducirTexto(target);
      else if (type === 'attributes') traducirAtributo(target, attributeName);
      else addedNodes.forEach(recorrer);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATRIBUTOS });
  recorrer(document.body);
}
