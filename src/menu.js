const { app, Menu, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const acerca = require('./acerca');
const idioma = require('./idioma');
const variante = require('./variante');

// Lo que depende de la cuenta de claude.ai no está en la edición para distribuir.
const soloPersonal = (...opciones) => (variante.distribuible ? [] : opciones);
const AYUDA = variante.distribuible ? 'https://platform.claude.com/docs' : 'https://support.claude.com/';

const separador = { type: 'separator' };

// Atajo adicional para una opción que ya está en el menú.
const atajo = (accelerator, click) => ({
  label: accelerator,
  accelerator,
  click,
  visible: false,
  acceleratorWorksWhenHidden: true,
});

// Le pide un cambio a la interfaz de la ventana (lo atiende renderer.js).
const ordenar = (...orden) => (_item, win) => win?.webContents.send('orden', ...orden);

function restablecerPosicion(_item, win) {
  if (!win) return;
  const { workAreaSize } = screen.getPrimaryDisplay();
  win.setFullScreen(false);
  win.unmaximize();
  win.setSize(Math.min(1200, workAreaSize.width), Math.min(800, workAreaSize.height));
  win.center();
}

function reiniciar() {
  app.relaunch();
  app.quit();
}

function abrirExterna(url) {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
}

function abrirCarpeta(destino, crear = false) {
  if (crear) fs.mkdirSync(destino, { recursive: true });
  return shell.openPath(destino);
}

function crearMenu({ nuevaVentana, cambiarZoom, mostrarPrincipal }) {
  const acercar = (_item, win) => cambiarZoom(win, +0.5);
  const alejar = (_item, win) => cambiarZoom(win, -0.5);

  return Menu.buildFromTemplate(idioma.menu([
    {
      label: 'Archivo',
      submenu: [
        { label: 'Nueva sesión', accelerator: 'Ctrl+N', click: ordenar('crear') },
        { id: 'salir-incognito', label: 'Salir del modo incógnito', visible: false, click: ordenar('salir-incognito') },
        { label: 'Nueva ventana', accelerator: 'Ctrl+Alt+Shift+N', click: () => nuevaVentana() },
        separador,
        { label: 'Nuevo proyecto…', click: ordenar('proyecto-nuevo') },
        separador,
        { label: 'Abrir archivo…', accelerator: 'Ctrl+Alt+Shift+O', click: ordenar('abrir-archivo') },
        { label: 'Abrir carpeta…', accelerator: 'Ctrl+Shift+O', click: ordenar('abrir-carpeta') },
        { label: 'Importar datos de Claude…', click: ordenar('importar-claude') },
        { label: 'Reabrir sesión cerrada', accelerator: 'Ctrl+Shift+T', click: ordenar('reabrir-cerrado') },
        separador,
        { label: 'Configuración', accelerator: 'Ctrl+,', click: ordenar('configuracion') },
        separador,
        { label: 'Cerrar la sesión de código', accelerator: 'Ctrl+W', click: ordenar('cerrar-code') },
        { label: 'Cerrar ventana', role: 'close', accelerator: 'Ctrl+Shift+W' },
        separador,
        { label: 'Salir', role: 'quit' },
      ],
    },
    {
      label: 'Edición',
      submenu: [
        { label: 'Deshacer', role: 'undo' },
        { label: 'Rehacer', role: 'redo' },
        separador,
        { label: 'Cortar', role: 'cut' },
        { label: 'Copiar', role: 'copy' },
        { label: 'Pegar', role: 'paste' },
        { label: 'Eliminar', role: 'delete' },
        { label: 'Seleccionar todo', role: 'selectAll' },
        separador,
        { label: 'Buscar en la conversación…', accelerator: 'Ctrl+F', click: ordenar('buscar-chat') },
        { label: 'Buscar siguiente', accelerator: 'F3', click: ordenar('buscar-siguiente') },
        { label: 'Buscar anterior', accelerator: 'Shift+F3', click: ordenar('buscar-anterior') },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Paleta de comandos…', accelerator: 'Ctrl+K', click: ordenar('buscar') },
        { id: 'lateral', label: 'Barra lateral', type: 'checkbox', accelerator: 'Ctrl+B', click: ordenar('lateral') },
        { label: 'Panel lateral', accelerator: 'Ctrl+.', click: ordenar('panel') },
        { label: 'Chat lateral', accelerator: 'Ctrl+;', click: ordenar('chat-lateral') },
        { label: 'Cerrar vista dividida', accelerator: 'Ctrl+Alt+W', click: ordenar('cerrar-division') },
        separador,
        { label: 'Cambios', accelerator: 'Ctrl+Shift+D', click: ordenar('panel-cambios') },
        { label: 'Navegador', accelerator: 'Ctrl+Shift+B', click: ordenar('panel-navegador') },
        { label: 'Archivos', accelerator: 'Ctrl+Shift+F', click: ordenar('panel-archivos') },
        // El signo nombra la tecla física: en un teclado latinoamericano es la barra invertida.
        { label: 'Terminal', accelerator: 'Ctrl+\\', click: ordenar('panel-terminal') },
        separador,
        ...soloPersonal(
          { label: 'Control remoto de Claude Code…', click: ordenar('control-remoto') },
          { label: 'Uso del plan…', click: ordenar('uso') },
          separador,
        ),
        { id: 'zoom-real', label: 'Tamaño real', accelerator: 'Ctrl+0', click: (_item, win) => cambiarZoom(win, 0) },
        { label: 'Acercar', accelerator: 'Ctrl+=', click: acercar },
        atajo('Ctrl+Plus', acercar),
        atajo('Ctrl+numadd', acercar),
        { label: 'Alejar', accelerator: 'Ctrl+-', click: alejar },
        atajo('Ctrl+numsub', alejar),
        separador,
        { label: 'Pantalla completa', role: 'togglefullscreen', accelerator: 'F11' },
        separador,
        { label: 'Recargar', role: 'reload', accelerator: 'F5' },
        { label: 'Herramientas de desarrollo', accelerator: 'Ctrl+Shift+I', click: (_item, win) => win?.webContents.toggleDevTools() },
      ],
    },
    {
      label: 'Ir',
      submenu: [
        { id: 'volver', label: 'Volver', accelerator: 'Alt+Left', click: ordenar('ir', -1) },
        { id: 'adelante', label: 'Adelante', accelerator: 'Alt+Right', click: ordenar('ir', 1) },
        separador,
        { id: 'modo-chat', label: 'Claude', type: 'checkbox', click: ordenar('modo', 'chat') },
        { id: 'modo-code', label: 'Code', type: 'checkbox', click: ordenar('modo', 'code') },
        separador,
        { label: 'Sesión anterior', accelerator: 'Ctrl+Shift+;', click: ordenar('sesion-anterior') },
        { label: 'Sesión siguiente', accelerator: 'Ctrl+Shift+=', click: ordenar('sesion-siguiente') },
        separador,
        { label: 'Buscar…', accelerator: 'Ctrl+Shift+K', click: ordenar('buscar') },
      ],
    },
    {
      label: 'Ventana',
      submenu: [
        { label: 'Abrir en una ventana nueva', click: ordenar('ventana-nueva') },
        separador,
        { id: 'ventana-principal', label: 'Ventana principal', type: 'checkbox', checked: true, click: () => mostrarPrincipal() },
      ],
    },
    {
      label: 'Ayuda',
      submenu: [
        { label: 'Ayuda de Claude', accelerator: 'F1', click: () => abrirExterna(AYUDA) },
        { label: 'Atajos de teclado', click: ordenar('atajos') },
        { label: 'Ver registro de cambios', click: ordenar('cambios') },
        separador,
        {
          label: 'Solución de problemas',
          submenu: [
            { label: 'Mostrar registros en el Explorador de archivos', click: () => abrirCarpeta(app.getPath('logs'), true) },
            { label: 'Mostrar carpeta de datos', click: () => abrirCarpeta(path.join(app.getPath('userData'), 'datos'), true) },
            { label: 'Copiar ID de instalación', click: ordenar('copiar-id') },
            { label: 'Generar informe de diagnóstico', click: ordenar('diagnostico') },
            separador,
            { label: 'Restablecer posición de la ventana', click: restablecerPosicion },
            { label: 'Herramientas de desarrollo', click: (_item, win) => win?.webContents.openDevTools({ mode: 'detach' }) },
            { id: 'aceleracion', label: 'Aceleración de hardware', type: 'checkbox', checked: true, click: ordenar('aceleracion') },
            separador,
            { label: 'Importar sesiones de la CLI de Claude Code…', click: ordenar('importar-cli') },
            { label: 'Reiniciar Claude', click: reiniciar },
            { label: 'Borrar caché y reiniciar', click: ordenar('limpiar-cache') },
          ],
        },
        separador,
        { label: 'Obtener ayuda', click: () => abrirExterna(AYUDA) },
        { label: 'Enviar comentarios…', click: ordenar('comentarios') },
        separador,
        { label: 'Política de uso', click: () => abrirExterna('https://www.anthropic.com/legal/aup') },
        { label: 'Política de privacidad', click: () => abrirExterna('https://www.anthropic.com/legal/privacy') },
        { label: 'Términos del servicio', click: () => abrirExterna('https://www.anthropic.com/legal/consumer-terms') },
        separador,
        { label: 'Buscar actualizaciones…', click: ordenar('buscar-actualizaciones') },
        { label: 'Acerca de Claude', click: (_item, win) => acerca.abrir(win) },
      ],
    },
  ]));
}

// Abre el menú en (x, y) de la ventana y avisa cuando se cierra.
function abrirMenu(menu, win, { x, y, lateral, modo, volver, adelante, aceleracion, temporal }) {
  const zoomReal = menu.getMenuItemById('zoom-real');
  menu.getMenuItemById('lateral').checked = lateral;
  menu.getMenuItemById('modo-chat').checked = modo === 'chat';
  menu.getMenuItemById('modo-code').checked = modo === 'code';
  menu.getMenuItemById('ventana-principal').checked = true;
  const aceleracionItem = menu.getMenuItemById('aceleracion');
  if (aceleracionItem) aceleracionItem.checked = aceleracion !== false;
  const salirIncognito = menu.getMenuItemById('salir-incognito');
  if (salirIncognito) {
    salirIncognito.visible = Boolean(temporal);
    salirIncognito.enabled = Boolean(temporal);
  }
  const historial = [['volver', volver], ['adelante', adelante]].map(([id, activo]) => [menu.getMenuItemById(id), activo]);
  for (const [opcion, activo] of historial) opcion.enabled = activo;
  zoomReal.enabled = win.webContents.getZoomLevel() !== 0;

  const zoom = win.webContents.getZoomFactor();
  return new Promise((resolve) => {
    menu.popup({
      window: win,
      x: Math.round(x * zoom),
      y: Math.round(y * zoom),
      callback: () => {
        // Apagadas también dejarían de funcionar sus atajos; solo hace falta mientras se ven.
        for (const opcion of [zoomReal, ...historial.map(([volverOAdelante]) => volverOAdelante)]) opcion.enabled = true;
        resolve();
      },
    });
  });
}

module.exports = { crearMenu, abrirMenu };
