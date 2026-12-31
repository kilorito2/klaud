// Ventana nativa «Acerca de Claude», como la de la app oficial (306×421, sin
// minimizar ni maximizar). En Windows el rol «about» de Electron no hace nada,
// por eso la ventana se crea a mano desde el menú Ayuda → Acerca de Claude.
const { BrowserWindow, app, ipcMain, shell } = require('electron');
const path = require('node:path');

const AYUDA = 'https://support.claude.com/';
let ventana = null;
let instalado = false;

function instalar() {
  if (instalado) return;
  instalado = true;
  ipcMain.handle('acerca:version', () => ({ version: app.getVersion() }));
  ipcMain.handle(
    'acerca:actualizaciones',
    () => 'No se ha podido comprobar si hay actualizaciones. Esta copia local de Rusty no tiene actualizador automático: actualiza las dependencias con npm install y vuelve a abrir la app.',
  );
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
    title: 'Acerca de Claude',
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

module.exports = { abrir };
