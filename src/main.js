const {
  app, BrowserWindow, dialog, ipcMain, Menu, Tray, nativeImage, nativeTheme, shell, globalShortcut, screen, session, clipboard,
} = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { crearMenu, abrirMenu } = require('./menu');
const idioma = require('./idioma');
const acerca = require('./acerca');
const chats = require('./chats');
const artefactos = require('./artefactos');
const fondo = require('./fondo');
const logos = require('./logos');
const webClaude = require('./web-claude');
const navegador = require('./navegador');
const datos = require('./datos');
const variante = require('./variante');
const avisos = require('./avisos');
const energia = require('./energia');
const inicio = require('./inicio');
const actualizador = require('./actualizador');
const dictado = require('./dictado');

// Solo en desarrollo: carpeta de datos propia (la usan las pruebas end-to-end).
if (!app.isPackaged && process.env.RUSTY_DATA_DIR) app.setPath('userData', process.env.RUSTY_DATA_DIR);
// La edición para distribuir guarda lo suyo aparte, por si conviven las dos en el mismo equipo.
else if (app.isPackaged && variante.distribuible && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Klaud API'));
// La personal nació como «Rusty»: sus chats siguen en esa carpeta aunque la app cambie de nombre.
} else if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'rusty'));
}

// La aceleración de hardware se decide antes de que Electron esté listo.
try {
  const previos = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'datos', 'ajustes.json'), 'utf8'));
  if (previos.aceleracionHardware === false) app.disableHardwareAcceleration();
} catch {
  // Primer arranque: se usa la configuración predeterminada.
}

artefactos.registrarEsquema();
// Windows muestra las notificaciones a nombre del acceso directo con este mismo id; sin instalar,
// la forma admitida es usar el ejecutable.
app.setAppUserModelId(app.isPackaged ? (variante.distribuible ? 'com.rusty.api' : 'com.rusty.desktop') : process.execPath);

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
    : (oscurecidas.has(win) ? paleta.barraDiálogo : { ...paleta.barra, ...(datos.verAjustes().fondo !== 'ninguno' && { color: '#00000000' }) });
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

const INTERFAZ = pathToFileURL(path.join(__dirname, 'renderer', 'index.html')).href;
const esPanel = (url) => url.startsWith(`${INTERFAZ}?panel=1`);

function confine(contents, win) {
  // Los enlaces se abren en el navegador; la ventana y los artefactos no van a otro sitio.
  contents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-frame-navigate', (event) => {
    // Además de los artefactos, la vista dividida carga la propia interfaz en un marco.
    if (event.isMainFrame ? event.url !== contents.getURL() : !artefactos.esVista(event.url) && !esPanel(event.url)) event.preventDefault();
  });
}

// Navegador del panel de Code: páginas ajenas, sin acceso a Klaud ni al sistema. La partición la
// decide esta función y no la página, según Configuración → Code → Conservar cookies.
function protegerNavegador(win) {
  let sesionNueva = null;
  win.webContents.on('will-attach-webview', (event, preferencias, params) => {
    const deClaude = params.partition === webClaude.PARTICION && variante.cuentaWeb && webClaude.esDeClaude(params.src);
    const sesion = /^navegador-([\w-]{1,80})$/.exec(params.partition ?? '')?.[1];
    if (!deClaude && (!sesion || !/^https?:\/\//i.test(params.src ?? ''))) { event.preventDefault(); return; }
    sesionNueva = deClaude ? null : sesion;
    delete preferencias.preload;
    Object.assign(preferencias, { nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false });
    if (deClaude) { preferencias.partition = `persist:${webClaude.PARTICION}`; return; }
    const cookies = chats.preferenciasCodigo().cookies;
    preferencias.partition = cookies === 'compartidas' ? 'persist:navegador' : cookies === 'sesion' ? `persist:navegador-${sesion}` : 'navegador';
  });
  win.webContents.on('did-attach-webview', (_event, contenido) => {
    if (!sesionNueva) { webClaude.preparar(contenido, (que) => win.webContents.send('orden', 'web-claude', que)); return; }
    navegador.registrar(sesionNueva, contenido);
    contenido.session.setPermissionRequestHandler((_contenido, _permiso, responder) => responder(false));
    contenido.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) contenido.loadURL(url).catch(() => {});
      return { action: 'deny' };
    });
    contenido.on('will-frame-navigate', (event) => {
      if (!/^(https?|about|blob|data):/i.test(event.url)) event.preventDefault();
    });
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
      title: idioma.t('Klaud: pregunta rápida'),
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
    quickWindow.loadFile(path.join(__dirname, 'renderer', 'rapida.html'), {
      query: { idioma: datos.verAjustes().idioma, marca: variante.distribuible ? 'propia' : '' },
    });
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
    if (opciones.sesionId) mainWindow.webContents.send('orden', 'abrir-codigo', opciones.sesionId);
  };
  if (mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', avisar);
  else avisar();
}

// Con `oculta`, la ventana se prepara pero no aparece: Klaud queda en la bandeja.
function createWindow(ruta, { oculta = false } = {}) {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 480,
    minHeight: 320,
    show: false,
    title: 'Klaud',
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
      webviewTag: true,
    },
  });

  // Se muestra recién cuando está pintada, para que no haya un destello blanco.
  if (!oculta) win.once('ready-to-show', () => win.show());
  win.on('focus', () => avisos.limpiar(win));
  // Con otra ventana al frente se pausa lo que se mueve solo. En las pruebas no se sabe cuál queda adelante.
  const avisarFoco = (si) => { if (!win.isDestroyed() && (app.isPackaged || !process.env.RUSTY_SIEMPRE_AL_FRENTE)) win.webContents.send('orden', 'foco', si); };
  win.on('focus', () => avisarFoco(true));
  win.on('blur', () => avisarFoco(false));
  // El zoom queda guardado entre sesiones, y recargar cierra cualquier diálogo.
  win.webContents.on('did-finish-load', () => {
    oscurecidas.delete(win);
    marcoIncognito.delete(win);
    win.setBackgroundColor(fondoActual());
    avisarFoco(win.isFocused());
    aplicarZoomBase(win);
    ajustarBarra(win);
  });
  confine(win.webContents, win);
  protegerNavegador(win);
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
  tray.setToolTip('Klaud');
  ponerMenuBandeja();
  tray.on('click', () => mostrarPrincipal());
  tray.on('double-click', () => mostrarPrincipal());
}

function ponerMenuBandeja() {
  tray.setContextMenu(
    Menu.buildFromTemplate(idioma.menu([
      { label: 'Abrir Klaud', click: () => mostrarPrincipal() },
      { label: 'Pregunta rápida', click: () => toggleQuick() },
      { type: 'separator' },
      { label: 'Salir', click: () => { quitting = true; app.quit(); } },
    ])),
  );
}

// Atajo global de un ajuste. Si no se puede registrar, queda el anterior y se explica por qué.
function crearAtajo(clave, accion) {
  return {
    actual: '',
    error: null,
    aplicar(ajustes, cambios, estricto) {
      const pedido = String(ajustes[clave] ?? '').trim();
      if (pedido === this.actual && !Object.hasOwn(cambios, clave)) return;
      if (pedido && !(pedido === this.actual && globalShortcut.isRegistered(pedido))) {
        let registrado = false;
        try { registrado = globalShortcut.register(pedido, accion); } catch { /* combinación no válida */ }
        if (!registrado) {
          const error = `No se puede usar el atajo "${pedido}": no es válido o lo usa otra aplicación.`;
          if (estricto && Object.hasOwn(cambios, clave)) throw new Error(error);
          this.error = error;
          return;
        }
      }
      if (this.actual && this.actual !== pedido) {
        try { globalShortcut.unregister(this.actual); } catch { /* nada */ }
      }
      this.actual = pedido;
      this.error = null;
    },
  };
}

const ATAJOS = {
  rapido: crearAtajo('atajoRapido', () => toggleQuick()),
  // Trae Klaud al frente, con el cursor en el mensaje, y empieza a dictar.
  dictado: crearAtajo('atajoDictado', () => {
    mostrarPrincipal();
    mainWindow.webContents.send('orden', 'dictar');
  }),
};

// Aplica en el proceso principal lo que cambió en los ajustes guardados.
function aplicarNativo(ajustes, cambios, { estricto = true } = {}) {
  cambios ??= {};
  nativeTheme.themeSource = ['light', 'dark', 'system'].includes(ajustes.tema) ? ajustes.tema : 'dark';
  if (Object.hasOwn(cambios, 'zoomInterfaz')) {
    for (const win of ventanas) aplicarZoomBase(win);
  }

  // En el arranque no se corta nada: la ventana rápida sigue disponible desde la bandeja.
  for (const atajo of Object.values(ATAJOS)) atajo.aplicar(ajustes, cambios, estricto);
  if (Object.hasOwn(cambios, 'ejecutarAlInicio')) inicio.aplicar(Boolean(ajustes.ejecutarAlInicio));
  energia.aplicar(ajustes);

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
    `Klaud ${app.getVersion()}`,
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

function salir({ reabrir = false } = {}) {
  if (reabrir) app.relaunch();
  quitting = true;
  app.quit();
}

// Mismo trato que en chats.js: `{ resultado }` si salió bien o `{ error }` con el mensaje.
function atenderSistema(canal, accion) {
  ipcMain.handle(canal, async (event, valor) => {
    try {
      return { resultado: await accion(valor ?? {}, event) };
    } catch (error) {
      console.error(`[IPC ${canal}]`, error);
      return { error: error.message };
    }
  });
}

function registrarSistema() {
  atenderSistema('ventana:nueva', ({ modo, id } = {}) => {
    const ruta = modo === 'code' && id ? `codigo=${encodeURIComponent(id)}` : id ? `chat=${encodeURIComponent(id)}` : undefined;
    createWindow(ruta);
    return true;
  });
  // Muestra lo mismo en la ventana principal y cierra esta.
  atenderSistema('ventana:mover-principal', ({ modo, id }, event) => {
    const origen = BrowserWindow.fromWebContents(event.sender);
    if (origen === mainWindow) return false;
    mostrarPrincipal(modo === 'code' ? { sesionId: id } : { chatId: id });
    origen?.close();
    return true;
  });
  atenderSistema('ventana:principal', (opciones) => {
    mostrarPrincipal(opciones && typeof opciones === 'object' ? opciones : {});
    return true;
  });
  atenderSistema('ventana:rapida', () => { toggleQuick(); return true; });
  atenderSistema('rapida:cerrar', () => { quickWindow?.hide(); return true; });

  atenderSistema('sistema:info', () => {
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
        try { return os.userInfo().username; } catch { return ''; }
      })(),
      rutaDatos: path.join(app.getPath('userData'), 'datos'),
      rutaRegistros: app.getPath('logs'),
      atajoActivo: Boolean(ATAJOS.rapido.actual) && globalShortcut.isRegistered(ATAJOS.rapido.actual),
      atajoError: ATAJOS.rapido.error,
      dictadoError: ATAJOS.dictado.error,
      inicio: inicio.ver(),
      evitandoSuspension: energia.evitando(),
    };
  });
  atenderSistema('sistema:copiar-id', () => {
    const id = datos.verAjustes().idInstalacion;
    clipboard.writeText(id);
    return id;
  });
  // «Enviar comentarios» del menú del perfil: Klaud es local, así que se guarda en el equipo.
  atenderSistema('sistema:comentario', (texto) => {
    const contenido = String(texto ?? '').trim().slice(0, 20_000);
    if (!contenido) throw new Error('El comentario está vacío.');
    const carpeta = path.join(app.getPath('userData'), 'datos');
    fs.mkdirSync(carpeta, { recursive: true });
    const ruta = path.join(carpeta, 'comentarios.md');
    const fecha = new Date().toLocaleString('es-AR');
    fs.appendFileSync(ruta, `## ${fecha}\n\n${contenido}\n\n`, 'utf8');
    return { ruta };
  });
  atenderSistema('sistema:abrir', async ({ que, url, carpeta } = {}) => {
    if (que === 'sonido') { await shell.openExternal('ms-settings:sound'); return true; }
    if (que === 'url') {
      if (typeof url === 'string' && /^(https?:|mailto:)/i.test(url)) {
        if (!app.isPackaged && process.env.RUSTY_NAVEGADOR_ARCHIVO) fs.writeFileSync(process.env.RUSTY_NAVEGADOR_ARCHIVO, url);
        else await shell.openExternal(url);
      }
      return true;
    }
    let destino;
    // Solo carpetas: abrir un archivo cualquiera podría ejecutar un programa.
    if (que === 'carpeta') {
      if (typeof carpeta !== 'string' || !path.isAbsolute(carpeta) || !fs.statSync(carpeta, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Esa carpeta ya no existe.');
      destino = carpeta;
    } else if (que === 'registros') {
      destino = app.getPath('logs');
      fs.mkdirSync(destino, { recursive: true });
    } else if (que === 'datos') destino = path.join(app.getPath('userData'), 'datos');
    else if (que === 'export') {
      destino = path.join(app.getPath('userData'), 'datos', 'claude-export');
      fs.mkdirSync(destino, { recursive: true });
    }
    else if (que === 'mcp') destino = datos.rutaMcp();
    else if (que === 'settings-code') {
      destino = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
      if (!fs.existsSync(destino)) throw new Error('Claude Code todavía no tiene un settings.json: se crea al cambiar algo con /config.');
    }
    if (!destino) return false;
    const problema = await shell.openPath(destino);
    if (problema) throw new Error(problema);
    return true;
  });
  atenderSistema('sistema:diagnostico', async () => {
    const informe = datosDiagnostico();
    const destino = path.join(app.getPath('downloads'), 'rusty-diagnostico.txt');
    fs.writeFileSync(destino, informe, 'utf8');
    shell.showItemInFolder(destino);
    return { ruta: destino, informe };
  });
  // Una copia de lo que hay en Klaud. Sin claves, sesiones de conectores ni mcp.json, que puede tener tokens.
  atenderSistema('sistema:exportar-datos', async (_valor, event) => {
    const { canceled, filePath } = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: idioma.t('Exportar datos'), defaultPath: path.join(app.getPath('downloads'), `rusty-datos-${new Date().toISOString().slice(0, 10)}.zip`), filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    if (canceled) return null;
    const zip = new (require('adm-zip'))();
    for (const nombre of ['chats', 'adjuntos', 'codigo']) {
      const carpeta = path.join(datos.rutaDatos(), nombre);
      if (fs.existsSync(carpeta)) zip.addLocalFolder(carpeta, nombre);
    }
    for (const nombre of ['proyectos.json', 'artefactos.json', 'codigo.json', 'programadas.json', 'duet.json', 'ajustes.json']) {
      const archivo = path.join(datos.rutaDatos(), nombre);
      if (fs.existsSync(archivo)) zip.addLocalFile(archivo);
    }
    await zip.writeZipPromise(filePath, { overwrite: true });
    shell.showItemInFolder(filePath);
    return { ruta: filePath };
  });
  atenderSistema('sistema:limpiar-cache', async () => {
    await session.defaultSession.clearCache();
    salir({ reabrir: true });
    return true;
  });
  atenderSistema('sistema:reiniciar', () => {
    salir({ reabrir: true });
    return true;
  });
  atenderSistema('sistema:devtools', (_valor, event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.webContents.openDevTools({ mode: 'detach' });
    return true;
  });
  atenderSistema('sistema:aceleracion', async ({ activar } = {}) => {
    datos.cambiarAjustes({ aceleracionHardware: Boolean(activar) });
    salir({ reabrir: true });
    return true;
  });
  atenderSistema('sistema:dictar', () => dictado.iniciar());
  atenderSistema('sistema:avisar-prueba', () => avisos.notificar({
    clase: 'completada', titulo: 'Klaud', cuerpo: 'Así se ven los avisos de Klaud.', siempre: true,
  }) ?? 'no');

  atenderSistema('sistema:elegir-carpeta', async (_valor, event) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), { title: idioma.t('Elegir una carpeta'), properties: ['openDirectory', 'createDirectory'] });
    return canceled ? null : filePaths[0];
  });
  atenderSistema('actualizar:ver', () => actualizador.ver());
  atenderSistema('actualizar:buscar', () => actualizador.buscar());
  atenderSistema('actualizar:instalar', () => actualizador.instalar(() => salir()));
  atenderSistema('actualizar:origen', async (_valor, event) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: idioma.t('Carpeta donde se publican las versiones nuevas'), properties: ['openDirectory'],
    });
    if (canceled) return null;
    datos.cambiarAjustes({ origenActualizaciones: filePaths[0] });
    return filePaths[0];
  });
}

// Una sola copia a la vez, porque comparten lo guardado: abrirla de nuevo muestra la ventana.
if (!app.requestSingleInstanceLock()) app.exit();

app.on('second-instance', (_event, argumentos) => {
  if (!argumentos.includes('--oculto')) mostrarPrincipal();
});

app.on('before-quit', () => { quitting = true; });

app.on('will-quit', (event) => {
  if (saliendo) return;
  event.preventDefault();
  saliendo = true;
  try { globalShortcut.unregisterAll(); } catch { /* nada */ }
  tray?.destroy();
  tray = null;
  actualizador.cerrar();
  chats.cerrar().catch(() => {}).finally(() => app.exit(0));
});

app.whenReady().then(async () => {
  app.setAboutPanelOptions({
    applicationName: 'Klaud',
    applicationVersion: app.getVersion(),
    copyright: variante.distribuible ? 'Aplicación independiente para la API de Claude' : 'Clon local de Claude Desktop para la API de Claude',
    credits: 'Electron · Anthropic SDK · Claude Code CLI · MCP',
  });
  nativeTheme.themeSource = 'dark';
  datos.alCambiarAjustes((ajustes, cambios) => {
    aplicarNativo(ajustes, cambios);
    if (cambios.atajos && !Object.hasOwn(cambios, 'idioma')) instalarMenu();
    if (Object.hasOwn(cambios, 'idioma')) {
      instalarMenu();
      ponerMenuBandeja();
      quickWindow?.destroy(); // Se vuelve a crear en el idioma nuevo.
    }
  });
  artefactos.iniciar();
  fondo.iniciar();
  logos.iniciar();
  avisos.iniciar({ ventana: () => mainWindow, abrir: (destino) => mostrarPrincipal(destino) });
  energia.iniciar({ trabajando: chats.trabajando });
  await chats.iniciar({
    alCambiar: energia.revisar,
    alAbrirTerminal: (id) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      // Se muestra sin quitarle el foco a la terminal donde se está escribiendo.
      if (!mainWindow.isVisible() || mainWindow.isMinimized()) mainWindow.showInactive();
      mainWindow.webContents.send('orden', 'terminal-nueva', id);
    },
  });
  aplicarNativo(datos.verAjustes(), {}, { estricto: false });
  try {
    const elegido = datos.tomarEleccion();
    if (elegido) datos.cambiarAjustes(elegido);
  } catch (error) { console.error('[Instalador]', error); }
  // La primera vez que se abre instalada, la edición personal queda para arrancar con Windows: sin
  // Klaud en la bandeja nadie detecta las terminales. Se apaga en Aplicación de escritorio.
  if (datos.verAjustes().ejecutarAlInicio === null && app.isPackaged) {
    try { datos.cambiarAjustes({ ejecutarAlInicio: !variante.distribuible }); } catch (error) { console.error('[Inicio]', error); }
  }
  actualizador.iniciar({
    avisarCambio: () => {
      for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('datos:cambio');
    },
  });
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
  let menu;
  const instalarMenu = () => {
    menu = crearMenu({ nuevaVentana: (ruta) => createWindow(ruta), cambiarZoom, toggleQuick, mostrarPrincipal });
    Menu.setApplicationMenu(menu);
  };
  instalarMenu();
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
  mainWindow = createWindow(undefined, { oculta: inicio.oculto() });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().filter((win) => win !== quickWindow).length === 0) mainWindow = createWindow();
    else mostrarPrincipal();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !datos.verAjustes().cerrarABandeja) app.quit();
});
