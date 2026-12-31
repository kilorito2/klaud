// Lo que comparten las pantallas de la zona principal: encabezado, textos vacíos y volver a dibujar.
import { h, icon, $ } from './ui.js';

export const page = $('#view-page');

export const head = (title, subtitle, ...actions) =>
  h('header', { class: 'page-head' }, h('div', {}, h('h1', {}, title), subtitle && h('p', {}, subtitle)), h('div', { class: 'page-actions' }, actions));

export const empty = (text) => h('p', { class: 'empty' }, text);

// Vuelve a dibujar la pantalla abierta cuando cambia algo que no está en los datos (una pestaña, un filtro).
export const redibujar = () => page.dispatchEvent(new Event('redibujar'));

// Pestañas y botones que sobreviven a un redibujo: el foco vuelve al que lleva el mismo nombre.
export const conFoco = (nombre) => ({ data: { foco: nombre } });

// Lista de opciones que se despliega, con lo elegido a la vista.
export function desplegable(opciones, valor, alElegir, abrirMenu, nombre) {
  const elegida = opciones.find(([id]) => id === valor) ?? opciones[0];
  const boton = h('button', {
    class: 'option with-icon', type: 'button', ...conFoco(nombre),
    onclick: () => abrirMenu(boton, opciones.map(([id, label, detail]) => ({ label, detail, checked: id === elegida[0], action: () => { alElegir(id); redibujar(); } }))),
  }, h('span', {}, elegida[0] === opciones[0][0] && opciones.titulo ? opciones.titulo : elegida[1]), icon('abajo'));
  return boton;
}
