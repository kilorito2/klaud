// Qué edición de Rusty es esta. Se decide al armar el instalador (scripts/instalador.mjs):
//  - «personal»: para tu propia computadora; usa tu sesión de Claude Code.
//  - «distribuible»: para dar a otras personas; solo clave de la API y marca propia, porque
//    Anthropic no permite ofrecer el inicio de sesión de Claude.ai dentro de productos de terceros.
const { app } = require('electron');
const { rusty = {} } = require('../package.json');

const pedida = (!app.isPackaged && process.env.RUSTY_VARIANTE) || rusty.variante;
const nombre = pedida === 'distribuible' ? 'distribuible' : 'personal';
const distribuible = nombre === 'distribuible';

module.exports = {
  nombre,
  distribuible,
  // Carpeta o dirección https donde este instalador busca versiones nuevas.
  origenActualizaciones: typeof rusty.actualizaciones === 'string' ? rusty.actualizaciones : '',
  producto: distribuible ? 'Rusty' : 'Claude',
};
