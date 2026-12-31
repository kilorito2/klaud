const {
  app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, nativeTheme, shell, globalShortcut, screen, session, clipboard,
} = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crearMenu, abrirMenu } = require('./menu');
const acerca = require('./acerca');
const chats = require('./chats');
const artefactos = require('./artefactos');
const datos = require('./datos');

// Solo en desarrollo: carpeta de datos propia (la usan las pruebas end-to-end).
if (!app.isPackaged && process.env.RUSTY_DATA_DIR) app.setPath('userData', process.env.RUSTY_DATA_DIR);

// La aceleración de hardware se decide antes de que Electron esté listo.
try {
  const previos = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'datos', 'ajustes.json'), 'utf8'));
  if (previos.aceleracionHardware === false) app.disableHardwareAcceleration();
} catch {
  // Primer arranque: se usa la configuración predeterminada.
}

artefactos.registrarEsquema();
app.setAppUserModelId('com.rusty.desktop');

const PALETAS = {
  oscura: {
    fondo: '#191919',
    barra: { color: '#191919', symbolColor: '#c2c2c2', height: 44 },
    barraDiálogo: { color: '#0d0d0d', symbolColor: '#616161', height: 44 },
  },
  clara: {
    fondo: '#f7f7f5',
    barra: { color: '#f7f7f5', symbolColor: '#3f3f3f', height: 44 },
    barraDiálogo: { color: '#e8e8e4', symbolColor: '#8a8a8a', height: 44 },
  },
};

const paletaActual = () => (nativeTheme.shouldUseDarkColors ? PALETAS.oscura : PALETAS.clara);
const oscurecidas = new WeakSet();
const marcoIncognito = new WeakSet();
const ventanas = new Set();
let mainWindow = null;
let quickWindow = null;
let tray = null;
let atajoActual = null;
let atajoDeseado = null;
let atajoError = null;
let saliendo = false;
let quitting = false;

const QUICK_SIZE = { width: 660, height: 148 };
const recurso = (nombre) => path.join(__dirname, 'assets', nombre);
const fondoActual = () => paletaActual().fondo;

// La parte nativa de la barra tiene que crecer junto con la página.
function ajustarBarra(win) {
  if (!win || win.isDestroyed()) return;
  const paleta = paletaActual();
  // El incógnito oficial tiene marco claro y panel oscuro, sea cual sea el tema.
  const base = marcoIncognito.has(win)
    ? { color: '#efefef', symbolColor: '#191919', height: 50 }
    : (oscurecidas.has(win) ? paleta.barraDiálogo : paleta.barra);
  const height = Math.round(base.height * win.webContents.getZoomFactor());
  try {
    win.setTitleBarOverlay({ ...base, height });
  } catch {
    // La ventana rápida no tiene barra de título.
  }
}

// paso 0 vuelve al tamaño real.
function cambiarZoom(win, paso) {
  if (!win) return;
  const nivel = paso === 0 ? 0 : win.webContents.getZoomLevel() + paso;
  win.webContents.setZoomLevel(Math.max(-3, Math.min(3, nivel)));
  ajustarBarra(win);
}

// Zoom base configurable (Configuración → Apariencia). Los atajos Ctrl+= / Ctrl+- siguen
// ajustando por encima de esta base.
const ZOOMS_BASE = [0.9, 1, 1.1, 1.25];
const zoomBase = () => {
  const valor = Number(datos.verAjustes().zoomInterfaz);
  return ZOOMS_BASE.find((permitido) => Math.abs(permitido - valor) < 0.001) ?? 1;
};
function aplicarZoomBase(win) {
  if (!win || win.isDestroyed()) return;
  try {
    win.webContents.setZoomFactor(zoomBase());
    ajustarBarra(win);
  } catch {
    // La ventana pudo cerrarse mientras se aplicaba.
  }
}

function confine(contents, win) {
  // Los enlaces se abren en el navegador; la ventana y los artefactos no van a otro sitio.
  contents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame ? event.url !== contents.getURL() : !artefactos.esVista(event.url)) event.preventDefault();
  });
}

function posicionarRapida() {
  if (!quickWindow) return;
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  quickWindow.setBounds({
    ...QUICK_SIZE,
    x: Math.round(workArea.x + (workArea.width - QUICK_SIZE.width) / 2),
    y: Math.round(workArea.y + workArea.height * 0.22),
  });
}

function toggleQuick() {
  if (!quickWindow) {
    quickWindow = new BrowserWindow({
      ...QUICK_SIZE,
      show: false,
      frame: false,
      resizable: false,
      movable: true,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: 'Rusty: pregunta rápida',
      icon: recurso('icon.png'),
      backgroundColor: fondoActual(),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    confine(quickWindow.webContents, quickWindow);
    quickWindow.on('blur', () => quickWindow?.hide());
    quickWindow.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      quickWindow?.hide();
    });
    quickWindow.on('closed', () => { quickWindow = null; });
    quickWindow.on('show', () => { posicionarRapida(); });
    quickWindow.webContents.on('did-finish-load', () => { quickWindow?.setBackgroundColor(fondoActual()); });
    quickWindow.loadFile(path.join(__dirname, 'renderer', 'rapida.html'));
  }
  if (quickWindow.isVisible()) {
    quickWindow.hide();
    return;
  }
  posicionarRapida();
  quickWindow.show();
  quickWindow.focus();
}

function mostrarPrincipal(opciones = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createWindow();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  const avisar = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (opciones.configuracion) mainWindow.webContents.send('orden', 'configuracion');
    if (opciones.chatId) mainWindow.webContents.send('orden', 'abrir-chat', opciones.chatId);
  };
  if (mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', avisar);
  else avisar();
}

function createWindow(ruta) {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 480,
    minHeight: 320,
    show: false,
    title: 'Rusty',
    icon: recurso('icon.png'),
    backgroundColor: fondoActual(),
    // Oculta la barra de título del sistema y deja solo sus botones, sobre la nuestra.
    titleBarStyle: 'hidden',
    titleBarOverlay: paletaActual().barra,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Se muestra recién cuando está pintada, para que no haya un destello blanco.
  win.once('ready-to-show', () => win.show());
  // El zoom queda guardado entre sesiones, y recargar cierra cualquier diálogo.
  win.webContents.on('did-finish-load', () => {
    oscurecidas.delete(win);
    marcoIncognito.delete(win);
    win.setBackgroundColor(fondoActual());
    aplicarZoomBase(win);
    ajustarBarra(win);
  });
  confine(win.webContents, win);
  win.on('close', (event) => {
    if (quitting) return;
    if (datos.verAjustes().cerrarABandeja) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => {
    ventanas.delete(win);
    if (win === mainWindow) mainWindow = null;
    if (!quitting && !datos.verAjustes().cerrarABandeja) app.quit();
  });
  ventanas.add(win);
  if (!mainWindow) mainWindow = win;
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), ruta ? { hash: ruta } : undefined);
  return win;
}

function crearBandeja() {
  let imagen;
  try {
    imagen = nativeImage.createFromPath(recurso('tray.png'));
  } catch {
    imagen = nativeImage.createEmpty();
  }
  tray = new Tray(imagen);
  tray.setToolTip('Rusty');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir Rusty', click: () => mostrarPrincipal() },
      { label: 'Pregunta rápida', click: () => toggleQuick() },
      { type: 'separator' },
      { label: 'Salir', click: () => { quitting = true; app.quit(); } },
    ]),
  );
  tray.on('click', () => mostrarPrincipal());
  tray.on('double-click', () => mostrarPrincipal());
}

// Aplica en el proceso principal lo que cambió en los ajustes guardados.
function aplicarNativo(ajustes, cambios = {}, { estricto = true } = {}) {
  nativeTheme.themeSource = ['light', 'dark', 'system'].includes(ajustes.tema) ? ajustes.tema : 'dark';
  if (Object.prototype.hasOwnProperty.call(cambios ?? {}, 'zoomInterfaz')) {
    for (const win of ventanas) aplicarZoomBase(win);
  }

  const atajo = typeof ajustes.atajoRapido === 'string' ? ajustes.atajoRapido.trim() : '';
  const cambioAtajo = Object.prototype.hasOwnProperty.call(cambios ?? {}, 'atajoRapido');
  if (cambioAtajo || atajo !== atajoDeseado) {
    let registrado = true;
    if (atajo && !(atajo === atajoActual && globalShortcut.isRegistered(atajo))) {
      try {
        registrado = globalShortcut.register(atajo, toggleQuick);
      } catch {
        registrado = false;
      }
    }
    if (!registrado) {
      atajoError = `No se puede usar el atajo "${atajo}": no es válido o lo usa otra aplicación.`;
      if (estricto) throw new Error(atajoError);
      // En el arranque no se corta nada: la ventana rápida sigue disponible desde la bandeja.
      atajoDeseado = atajo;
      for (const win of ventanas) {
        if (!win.isDestroyed()) {
          win.setBackgroundColor(fondoActual());
          ajustarBarra(win);
        }
      }
      return;
    }
    if (atajoActual && atajoActual !== atajo) {
      try { globalShortcut.unregister(atajoActual); } catch { /* nada */ }
    }
    atajoActual = atajo;
    atajoDeseado = atajo;
    atajoError = null;
  }

  for (const win of ventanas) {
    if (win.isDestroyed()) continue;
    win.setBackgroundColor(fondoActual());
    ajustarBarra(win);
  }
  if (quickWindow && !quickWindow.isDestroyed()) quickWindow.setBackgroundColor(fondoActual());
}

function datosDiagnostico() {
  const ajustes = datos.verAjustes();
  return [
    `Rusty ${app.getVersion()}`,
    `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
    `Sistema: ${process.platform} ${os.release()} (${os.arch()})`,
    `ID de instalación: ${ajustes.idInstalacion}`,
    `Modelo: ${ajustes.modelo} · Esfuerzo: ${ajustes.esfuerzo} · Herramientas: ${ajustes.herramientas}`,
    `Plugins: ${Object.entries(ajustes.plugins).map(([k, v]) => `${k}=${v ? 'sí' : 'no'}`).join(', ')}`,
    `Tema: ${ajustes.tema} · Cerrar a bandeja: ${ajustes.cerrarABandeja ? 'sí' : 'no'} · Atajo rápido: ${ajustes.atajoRapido || 'ninguno'}`,
    `Aceleración de hardware: ${ajustes.aceleracionHardware ? 'activada' : 'desactivada'}`,
    `Clave de API guardada: ${ajustes.tieneClave ? 'sí' : 'no'}`,
    `Chats guardados: ${datos.chats.size} · Proyectos: ${datos.proyectos.size} · Artefactos: ${datos.artefactos.size}`,
    `Carpeta de datos: ${path.join(app.getPath('userData'), 'datos')}`,
    `Carpeta de registros: ${app.getPath('logs')}`,
  ].join('\n');
}

function registrarSistema() {
  ipcMain.handle('ventana:nueva', (_event, { modo, id } = {}) => {
    const ruta = modo === 'code' && id ? `codigo=${encodeURIComponent(id)}` : id ? `chat=${encodeURIComponent(id)}` : undefined;
    createWindow(ruta);
    return true;
  });
  ipcMain.handle('ventana:principal', (_event, opciones) => {
    mostrarPrincipal(opciones && typeof opciones === 'object' ? opciones : {});
    return true;
  });
  ipcMain.handle('ventana:rapida', () => { toggleQuick(); return true; });
  ipcMain.handle('rapida:cerrar', () => { quickWindow?.hide(); return true; });

  ipcMain.handle('sistema:info', () => {
    const ajustes = datos.verAjustes();
    return {
      version: app.getVersion(),
      nombre: app.getName(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      plataforma: `${process.platform} ${os.release()} (${os.arch()})`,
      idInstalacion: ajustes.idInstalacion,
      usuario: (() => {
        try { return os.userInfo().username; } catch { return 'usuario'; }
      })(),
      rutaDatos: path.join(app.getPath('userData'), 'datos'),
      rutaRegistros: app.getPath('logs'),
      atajoActivo: Boolean(atajoActual) && globalShortcut.isRegistered(atajoActual),
      atajoError,
    };
  });
  ipcMain.handle('sistema:copiar-id', () => {
    const id = datos.verAjustes().idInstalacion;
    clipboard.writeText(id);
    return id;
  });
  // «Enviar comentarios» del menú del perfil: Rusty es local, así que se guarda en el equipo.
  ipcMain.handle('sistema:comentario', (_event, texto) => {
    const contenido = String(texto ?? '').trim().slice(0, 20_000);
    if (!contenido) throw new Error('El comentario está vacío.');
    const carpeta = path.join(app.getPath('userData'), 'datos');
    fs.mkdirSync(carpeta, { recursive: true });
    const ruta = path.join(carpeta, 'comentarios.md');
    const fecha = new Date().toLocaleString('es-AR');
    fs.appendFileSync(ruta, `## ${fecha}\n\n${contenido}\n\n`, 'utf8');
    return { resultado: { ruta } };
  });
  ipcMain.handle('sistema:abrir', async (_event, { que, url } = {}) => {
    if (que === 'url') {
      if (typeof url === 'string' && /^(https?:|mailto:)/i.test(url)) await shell.openExternal(url);
      return true;
    }
    let destino;
    if (que === 'registros') {
      destino = app.getPath('logs');
      fs.mkdirSync(destino, { recursive: true });
    } else if (que === 'datos') destino = path.join(app.getPath('userData'), 'datos');
    else if (que === 'export') {
      destino = path.join(app.getPath('userData'), 'datos', 'claude-export');
      fs.mkdirSync(destino, { recursive: true });
    }
    else if (que === 'mcp') destino = datos.rutaMcp();
    if (!destino) return false;
    const problema = await shell.openPath(destino);
    if (problema) throw new Error(problema);
    return true;
  });
  ipcMain.handle('sistema:diagnostico', async () => {
    const informe = datosDiagnostico();
    const destino = path.join(app.getPath('downloads'), 'rusty-diagnostico.txt');
    fs.writeFileSync(destino, informe, 'utf8');
    shell.showItemInFolder(destino);
    return { ruta: destino, informe };
  });
  ipcMain.handle('sistema:limpiar-cache', async () => {
    await session.defaultSession.clearCache();
    app.relaunch();
    quitting = true;
    app.quit();
    return true;
  });
  ipcMain.handle('sistema:reiniciar', () => {
    app.relaunch();
    quitting = true;
    app.quit();
    return true;
  });
  ipcMain.handle('sistema:devtools', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.webContents.openDevTools({ mode: 'detach' });
    return true;
  });
  ipcMain.handle('sistema:aceleracion', async (_event, { activar } = {}) => {
    datos.cambiarAjustes({ aceleracionHardware: Boolean(activar) });
    app.relaunch();
    quitting = true;
    app.quit();
    return true;
  });
}

// Una sola copia a la vez, porque comparten lo guardado: abrirla de nuevo muestra la ventana.
if (!app.requestSingleInstanceLock()) app.exit();

app.on('second-instance', () => mostrarPrincipal());

app.on('before-quit', () => { quitting = true; });

app.on('will-quit', (event) => {
  if (saliendo) return;
  event.preventDefault();
  saliendo = true;
  try { globalShortcut.unregisterAll(); } catch { /* nada */ }
  tray?.destroy();
  tray = null;
  chats.cerrar().catch(() => {}).finally(() => app.exit(0));
});

app.whenReady().then(async () => {
  app.setAboutPanelOptions({
    applicationName: 'Rusty',
    applicationVersion: app.getVersion(),
    copyright: 'Clon local de Claude Desktop para la API de Claude',
    credits: 'Electron · Anthropic SDK · Claude Code CLI · MCP',
  });
  nativeTheme.themeSource = 'dark';
  datos.alCambiarAjustes(aplicarNativo);
  artefactos.iniciar();
  await chats.iniciar({
    alAbrirTerminal: (id) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      // Se muestra sin quitarle el foco a la terminal donde se está escribiendo.
      if (!mainWindow.isVisible() || mainWindow.isMinimized()) mainWindow.showInactive();
      mainWindow.webContents.send('orden', 'terminal-nueva', id);
    },
  });
  aplicarNativo(datos.verAjustes(), {}, { estricto: false });
  nativeTheme.on('updated', () => {
    for (const win of ventanas) {
      if (win.isDestroyed()) continue;
      win.setBackgroundColor(fondoActual());
      ajustarBarra(win);
    }
    if (quickWindow && !quickWindow.isDestroyed()) quickWindow.setBackgroundColor(fondoActual());
  });

  registrarSistema();
  ipcMain.on('barra:oscurecer', (event, oscura) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (oscura) oscurecidas.add(win);
    else oscurecidas.delete(win);
    ajustarBarra(win);
  });
  ipcMain.on('ventana:incognito', (event, activo) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (activo) marcoIncognito.add(win);
    else marcoIncognito.delete(win);
    ajustarBarra(win);
  });

  // Como la ventana no tiene marco, el menú no se dibuja solo: esto activa sus
  // atajos, y se abre con el botón de las tres rayas.
  const menu = crearMenu({
    nuevaVentana: (ruta) => createWindow(ruta),
    cambiarZoom,
    toggleQuick,
    mostrarPrincipal,
  });
  Menu.setApplicationMenu(menu);
  ipcMain.handle('menu:abrir', (event, estado) =>
    abrirMenu(menu, BrowserWindow.fromWebContents(event.sender), estado),
  );
  // Abre la ventana nativa «Acerca de Claude» (la misma que usa el menú Ayuda).
  ipcMain.handle('ventana:acerca', (event) => {
    const ventana = acerca.abrir(BrowserWindow.fromWebContents(event.sender));
    return {
      abierta: Boolean(ventana) && !ventana.isDestroyed(),
      titulo: ventana.getTitle(),
      ancho: ventana.getBounds().width,
      alto: ventana.getBounds().height,
    };
  });

  crearBandeja();
  mainWindow = createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().filter((win) => win !== quickWindow).length === 0) mainWindow = createWindow();
    else mostrarPrincipal();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !datos.verAjustes().cerrarABandeja) app.quit();
});
