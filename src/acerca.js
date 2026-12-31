// Ventana nativa «Acerca de Claude», como la de la app oficial (306×421, sin
// minimizar ni maximizar). En Windows el rol «about» de Electron no hace nada,
// por eso la ventana se crea a mano desde el menú Ayuda → Acerca de Claude.
const { BrowserWindow, app, ipcMain, shell } = require('electron');
const path = require('node:path');
const actualizador = require('./actualizador');
const variante = require('./variante');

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

function instalar() {
  if (instalado) return;
  instalado = true;
  ipcMain.handle('acerca:version', () => ({ version: app.getVersion(), distribuible: variante.distribuible }));
  ipcMain.handle('acerca:actualizaciones', async () => explicar(await actualizador.buscar()));
  ipcMain.handle('acerca:ayuda', () => shell.openExternal(AYUDA));
  ipcMain.handle('acerca:soporte', () => shell.openExternal(AYUDA));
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
    title: `Acerca de ${variante.producto}`,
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
