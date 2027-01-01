// Evita que la computadora se suspenda sola: siempre que Clawst esté abierto, o solo mientras
// Claude trabaja. La pantalla se puede apagar igual, y cerrar la tapa siempre suspende.
const { powerMonitor, powerSaveBlocker } = require('electron');

let bloqueo = null;
let trabajando = () => false;
let ajustes = {};

const hayQueEvitar = (a, ocupado, conBateria) =>
  Boolean(a.mantenerActiva || (a.activaTrabajando && ocupado && (!conBateria || a.activaConBateria)));

function revisar() {
  const evitar = hayQueEvitar(ajustes, trabajando(), powerMonitor.isOnBatteryPower());
  if (evitar && bloqueo === null) bloqueo = powerSaveBlocker.start('prevent-app-suspension');
  else if (!evitar && bloqueo !== null) {
    powerSaveBlocker.stop(bloqueo);
    bloqueo = null;
  }
}

function iniciar(opciones) {
  trabajando = opciones.trabajando;
  powerMonitor.on('on-battery', revisar);
  powerMonitor.on('on-ac', revisar);
}

function aplicar(nuevos) {
  ajustes = nuevos;
  revisar();
}

module.exports = { iniciar, aplicar, revisar, hayQueEvitar, evitando: () => bloqueo !== null };
