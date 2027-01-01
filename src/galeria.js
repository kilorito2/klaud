// Los ejemplos de Explorar: artefactos terminados que vienen con Clawst (src/galeria/<id>.html).
const fs = require('node:fs');
const path = require('node:path');
const datos = require('./datos');
const idioma = require('./idioma');

const TITULOS = {
  orbitas: 'Órbitas', ritmos: 'Caja de ritmos', gastos: 'Gastos del mes', viborita: 'Viborita', memoria: 'Memoria',
  habitos: 'Mis hábitos', concentracion: 'Concentración', ganancias: 'Calculadora de ganancias', paletas: 'Paletas', pizarra: 'Pizarra',
};

function abrir(id) {
  if (!Object.hasOwn(TITULOS, id)) throw new Error('Ese ejemplo no existe.');
  const contenido = fs.readFileSync(path.join(__dirname, 'galeria', `${id}.html`), 'utf8');
  return { titulo: idioma.t(TITULOS[id]), tipo: 'html', contenido: contenido.replace('%IDIOMA%', datos.verAjustes().idioma === 'en' ? 'en' : 'es') };
}

module.exports = { abrir, TITULOS };
