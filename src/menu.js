const { app, Menu, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const acerca = require('./acerca');
const idioma = require('./idioma');
const variante = require('./variante');
const atajos = require('./atajos');
const datos = require('./datos');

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

// La última ventana usada va primero. Las que cuelgan de otra (Acerca de) no cuentan.
const usadas = [];
app.on('browser-window-focus', (_evento, win) => {
  if (usadas.includes(win)) usadas.splice(usadas.indexOf(win), 1);
  usadas.unshift(win);
});

function irAVentana(paso) {
  const abiertas = usadas.filter((win) => !win.isDestroyed() && !win.getParentWindow() && (win.isVisible() || win.isMinimized()));
  usadas.splice(0, usadas.length, ...abiertas);
  // «Siguiente» recorre todas: la que lleva más tiempo sin usarse.
  const destino = abiertas.length > 1 ? abiertas.at(paso) : null;
  if (!destino) return;
  if (destino.isMinimized()) destino.restore();
  destino.focus();
}

function alFrente(_item, win) {
  if (!win) return;
  win.setAlwaysOnTop(!win.isAlwaysOnTop());
  win.webContents.send('orden', 'avisar', idioma.t(win.isAlwaysOnTop() ? 'La ventana queda siempre al frente.' : 'La ventana ya no queda al frente.'));
}

function crearMenu({ nuevaVentana, cambiarZoom, mostrarPrincipal }) {
  const acercar = (_item, win) => cambiarZoom(win, +0.5);
  const alejar = (_item, win) => cambiarZoom(win, -0.5);

  const propios = datos.verAjustes().atajos;
  const visibles = new Set();
  const tecla = (id) => {
    visibles.add(id);
    const [primera] = atajos.teclasDe(atajos.ACCIONES.find((accion) => accion.id === id), propios);
    return primera ? { accelerator: primera } : {};
  };
  const delMenu = {
    'ventana-nueva': () => nuevaVentana(),
    'ventana-principal': () => mostrarPrincipal(),
    'ventana-ultima': () => irAVentana(1),
    'ventana-siguiente': () => irAVentana(-1),
    'al-frente': alFrente,
    'cerrar-ventana': (_item, win) => win?.close(),
  };

  const plantilla = [
    {
      label: 'Archivo',
      submenu: [
        { label: 'Nueva sesión', ...tecla('nueva-sesion'), click: ordenar('crear') },
        { id: 'salir-incognito', label: 'Salir del modo incógnito', visible: false, click: ordenar('salir-incognito') },
        { label: 'Nueva ventana', ...tecla('ventana-nueva'), click: () => nuevaVentana() },
        { label: 'Nueva ventana de Code', click: () => nuevaVentana('code') },
        separador,
        { label: 'Nuevo proyecto…', click: ordenar('proyecto-nuevo') },
        separador,
        { label: 'Abrir archivo…', ...tecla('abrir-archivo'), click: ordenar('abrir-archivo') },
        { label: 'Abrir carpeta…', ...tecla('abrir-carpeta'), click: ordenar('abrir-carpeta') },
        { label: 'Importar datos de Claude…', click: ordenar('importar-claude') },
        { label: 'Reabrir sesión cerrada', ...tecla('reabrir'), click: ordenar('reabrir-cerrado') },
        separador,
        { label: 'Configuración', ...tecla('configuracion'), click: ordenar('configuracion') },
        separador,
        { label: 'Cerrar la sesión de código', ...tecla('cerrar'), click: ordenar('cerrar-code') },
        { label: 'Cerrar ventana', role: 'close', ...tecla('cerrar-ventana') },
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
        { label: 'Buscar en la conversación…', ...tecla('buscar-chat'), click: ordenar('buscar-chat') },
        { label: 'Buscar siguiente', ...tecla('buscar-siguiente'), click: ordenar('buscar-siguiente') },
        { label: 'Buscar anterior', ...tecla('buscar-anterior'), click: ordenar('buscar-anterior') },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Paleta de comandos…', ...tecla('paleta'), click: ordenar('buscar') },
        { id: 'lateral', label: 'Barra lateral', type: 'checkbox', ...tecla('lateral'), click: ordenar('lateral') },
        { label: 'Panel lateral', ...tecla('panel'), click: ordenar('panel') },
        { label: 'Cerrar panel', ...tecla('cerrar-panel'), click: ordenar('cerrar-panel') },
        { label: 'Chat lateral', ...tecla('chat-lateral'), click: ordenar('chat-lateral') },
        { label: 'Cerrar vista dividida', ...tecla('cerrar-division'), click: ordenar('cerrar-division') },
        separador,
        { label: 'Cambios', ...tecla('cambios'), click: ordenar('panel-cambios') },
        { label: 'Navegador', ...tecla('navegador'), click: ordenar('panel-navegador') },
        { label: 'Archivos', ...tecla('archivos'), click: ordenar('panel-archivos') },
        { label: 'Terminal', ...tecla('terminal'), click: ordenar('panel-terminal') },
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
        { id: 'volver', label: 'Volver', ...tecla('atras'), click: ordenar('ir', -1) },
        { id: 'adelante', label: 'Adelante', ...tecla('adelante'), click: ordenar('ir', 1) },
        separador,
        { id: 'modo-chat', label: 'Claude', type: 'checkbox', click: ordenar('modo', 'chat') },
        { id: 'modo-code', label: 'Code', type: 'checkbox', click: ordenar('modo', 'code') },
        separador,
        { label: 'Sesión anterior', ...tecla('sesion-anterior'), click: ordenar('sesion-anterior') },
        { label: 'Sesión siguiente', ...tecla('sesion-siguiente'), click: ordenar('sesion-siguiente') },
        separador,
        { label: 'Buscar…', ...tecla('buscar'), click: ordenar('buscar') },
      ],
    },
    {
      label: 'Ventana',
      submenu: [
        { label: 'Mover a una ventana nueva', ...tecla('mover-nueva'), click: ordenar('ventana-nueva') },
        { label: 'Mover a la ventana principal', ...tecla('mover-principal'), click: ordenar('mover-principal') },
        { label: 'Mantener ventana al frente', ...tecla('al-frente'), click: alFrente },
        separador,
        { id: 'ventana-principal', label: 'Ventana principal', type: 'checkbox', checked: true, click: () => mostrarPrincipal() },
      ],
    },
    {
      label: 'Ayuda',
      submenu: [
        { label: 'Ayuda de Claude', accelerator: 'F1', click: () => abrirExterna(AYUDA) },
        { label: 'Atajos de teclado', ...tecla('atajos'), click: ordenar('atajos') },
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
            { label: 'Reiniciar Clawst', click: reiniciar },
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
        { label: 'Acerca de Clawst', click: (_item, win) => acerca.abrir(win) },
      ],
    },
  ];
  // Las teclas de más y las acciones que no tienen renglón en el menú funcionan igual.
  const ocultas = atajos.ACCIONES.flatMap((accion) => atajos.teclasDe(accion, propios).slice(visibles.has(accion.id) ? 1 : 0)
    .map((accelerator) => atajo(accelerator, accion.orden ? ordenar(...accion.orden) : delMenu[accion.id])));
  plantilla.find(({ label }) => label === 'Ver').submenu.push(...ocultas);
  return Menu.buildFromTemplate(idioma.menu(plantilla));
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
