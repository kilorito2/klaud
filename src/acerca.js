// Ventana nativa «Acerca de Claude», como la de la app oficial (306×421, sin
// minimizar ni maximizar). En Windows el rol «about» de Electron no hace nada,
// por eso la ventana se crea a mano desde el menú Ayuda → Acerca de Clawst.
const { BrowserWindow, app, clipboard, ipcMain, shell } = require('electron');
const path = require('node:path');
const actualizador = require('./actualizador');
const variante = require('./variante');
const idioma = require('./idioma');

const AYUDA = 'https://support.claude.com/';
let ventana = null;
let instalado = false;

// Lo que cuenta el actualizador, en una frase.
function explicar({ disponible, fase, version, actual, error }) {
  if (!disponible) return 'Esta copia corre desde el código fuente: se actualiza con git y npm install. Para recibir versiones nuevas solas, instalala con npm run instalador.';
  if (fase === 'al-dia') return `Tenés la última versión (${actual}).`;
  if (fase === 'lista') return `La versión ${version} está lista. Se instala desde Configuración → Aplicación de escritorio.`;
  if (fase === 'demorada') return `Hay una versión ${version}; espera a que dejes la conexión de uso medido.`;
  return error ?? 'Buscando…';
}

// Textos de la ventana, por id de elemento.
const textos = () => Object.fromEntries(Object.entries({
  nombre: variante.producto,
  version: `Versión ${app.getVersion()}`,
  nota: variante.distribuible ? 'Aplicación independiente que usa la API de Claude. No está afiliada a Anthropic ni cuenta con su respaldo.' : 'Copia local de Clawst. No es la aplicación oficial de Anthropic.',
  copiar: 'Copiar versión',
  buscar: 'Buscar actualizaciones…',
  buscando: 'Buscando…',
  ayuda: variante.distribuible ? 'Documentación de la API' : 'Ayuda de Claude',
  soporte: variante.distribuible ? 'Política de uso' : 'Obtener soporte',
}).map(([id, texto]) => [id, id === 'nombre' ? texto : idioma.t(texto)]));

function instalar() {
  if (instalado) return;
  instalado = true;
  ipcMain.handle('acerca:version', () => ({ version: app.getVersion(), distribuible: variante.distribuible, textos: textos() }));
  ipcMain.handle('acerca:actualizaciones', async () => idioma.t(explicar(await actualizador.buscar())));
  ipcMain.handle('acerca:ayuda', () => shell.openExternal(variante.distribuible ? 'https://platform.claude.com/docs' : AYUDA));
  ipcMain.handle('acerca:soporte', () => shell.openExternal(variante.distribuible ? 'https://www.anthropic.com/legal/aup' : AYUDA));
  ipcMain.handle('acerca:copiar', () => { clipboard.writeText(`${variante.producto} ${app.getVersion()} · Electron ${process.versions.electron} · Windows ${require('node:os').release()}`); return idioma.t('Copiado'); });
  ipcMain.handle('acerca:cerrar', (event) => {
    const propia = BrowserWindow.fromWebContents(event.sender);
    if (propia && propia === ventana) propia.close();
  });
}

function abrir(padre) {
  instalar();
  if (ventana && !ventana.isDestroyed()) {
    ventana.show();
    ventana.focus();
    return ventana;
  }
  ventana = new BrowserWindow({
    width: 306,
    height: 421,
    parent: padre && !padre.isDestroyed() ? padre : undefined,
    title: idioma.t(`Acerca de ${variante.producto}`),
    show: false,
    frame: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    backgroundColor: '#191919',
    webPreferences: {
      preload: path.join(__dirname, 'acerca-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  ventana.setMenuBarVisibility(false);
  ventana.once('ready-to-show', () => ventana.show());
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  ventana.on('closed', () => { ventana = null; });
  ventana.loadFile(path.join(__dirname, 'renderer', 'acerca.html'));
  return ventana;
}

module.exports = { abrir, explicar };
