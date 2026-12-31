// Claude en Chrome: la extensión oficial, que Claude Code maneja con `--chrome`. Acá solo se
// averigua si está instalada; la conexión y los permisos por sitio son de la extensión.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const EXTENSION = 'fcoeoabgfenejglbffodgkkbkcdhcgfn';
const ENLACE = `https://chromewebstore.google.com/detail/claude/${EXTENSION}`;
const VERSION_MINIMA = [1, 0, 36];

function carpetasNavegadores() {
  const local = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const mac = path.join(os.homedir(), 'Library', 'Application Support');
  const linux = path.join(os.homedir(), '.config');
  if (process.platform === 'win32') {
    return [['Google Chrome', path.join(local, 'Google', 'Chrome', 'User Data')], ['Microsoft Edge', path.join(local, 'Microsoft', 'Edge', 'User Data')],
      ['Brave', path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data')], ['Vivaldi', path.join(local, 'Vivaldi', 'User Data')]];
  }
  if (process.platform === 'darwin') return [['Google Chrome', path.join(mac, 'Google', 'Chrome')], ['Microsoft Edge', path.join(mac, 'Microsoft Edge')], ['Brave', path.join(mac, 'BraveSoftware', 'Brave-Browser')]];
  return [['Google Chrome', path.join(linux, 'google-chrome')], ['Microsoft Edge', path.join(linux, 'microsoft-edge')], ['Brave', path.join(linux, 'BraveSoftware', 'Brave-Browser')]];
}

const listar = (carpeta) => { try { return fs.readdirSync(carpeta); } catch { return []; } };
const numeros = (version) => version.split(/[._]/).map(Number);
const alcanza = (version) => {
  const v = numeros(version);
  for (let i = 0; i < 3; i += 1) if ((v[i] ?? 0) !== VERSION_MINIMA[i]) return (v[i] ?? 0) > VERSION_MINIMA[i];
  return true;
};

// Navegadores donde está la extensión, mirando solo si existe su carpeta en cada perfil.
function detectar(navegadores = carpetasNavegadores()) {
  const hallados = [];
  for (const [nombre, base] of navegadores) {
    const versiones = listar(base).filter((perfil) => perfil === 'Default' || /^Profile \d+$/.test(perfil))
      .flatMap((perfil) => listar(path.join(base, perfil, 'Extensions', EXTENSION))).filter((version) => /^\d/.test(version));
    if (versiones.length) hallados.push({ nombre, alDia: versiones.some(alcanza) });
  }
  return { instalada: hallados.length > 0, navegadores: hallados.map(({ nombre }) => nombre), vieja: hallados.length > 0 && !hallados.some(({ alDia }) => alDia), enlace: ENLACE };
}

module.exports = { detectar, ENLACE };
