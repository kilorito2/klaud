// Idioma del proceso principal: menús, bandeja, avisos y diálogos de Windows.
const { crearTraductor } = require('./renderer/idiomas/motor.mjs');
const datos = require('./datos');
const variante = require('./variante');

const opciones = { marcaPropia: variante.distribuible };
const traductores = { es: crearTraductor({}, opciones), en: crearTraductor(require('./renderer/idiomas/en.json'), opciones) };

const t = (texto, detalle) => (typeof texto === 'string' ? (traductores[datos.verAjustes().idioma] ?? traductores.es)(texto, detalle) : texto);
const exacto = (texto) => t(texto, { patrones: false });

// Traduce las etiquetas de un menú completo, con sus submenús.
const menu = (lista) => lista.map((opcion) => ({
  ...opcion,
  ...(opcion.label && { label: t(opcion.label) }),
  ...(Array.isArray(opcion.submenu) && { submenu: menu(opcion.submenu) }),
}));

module.exports = { t, exacto, menu };
