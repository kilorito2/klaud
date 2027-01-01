// «Ejecutar al inicio»: Clawst arranca con Windows, sin ventana, y queda en la bandeja. Así una
// terminal con `claude` se detecta aunque nunca hayas abierto la app.
const { app } = require('electron');
const path = require('node:path');

const OCULTO = '--oculto';
// Con datos aislados (pruebas) nunca se toca el arranque de Windows.
const aislado = Boolean(process.env.RUSTY_DATA_DIR) || app.commandLine.hasSwitch('user-data-dir');
let simulado = false;

// En desarrollo el ejecutable es Electron: hay que decirle qué carpeta abrir.
const entrada = () => ({ path: process.execPath, args: app.isPackaged ? [OCULTO] : [path.join(__dirname, '..'), OCULTO] });

function aplicar(activo) {
  if (aislado) { simulado = activo; return; }
  app.setLoginItemSettings({ openAtLogin: activo, ...entrada() });
}

// Windows permite apagarlo desde el Administrador de tareas: se informa lo que va a pasar de verdad.
function ver() {
  if (aislado) return { activo: simulado, bloqueado: false };
  const estado = app.getLoginItemSettings(entrada());
  return { activo: estado.openAtLogin, bloqueado: estado.openAtLogin && estado.executableWillLaunchAtLogin === false };
}

module.exports = { aplicar, ver, oculto: () => process.argv.includes(OCULTO) };
