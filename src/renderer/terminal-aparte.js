// La terminal trae xterm, que pesa más que el resto de Code: se carga recién al mostrar la primera.
let modulo = null;
const cargar = () => (modulo ??= import('./terminal.js'));
// Sin ninguna abierta no hay nada que limpiar ni que cerrar.
const siEsta = (nombre) => async (...datos) => (modulo ? (await modulo)[nombre](...datos) : undefined);

export const mostrarTerminal = async (...datos) => (await cargar()).mostrarTerminal(...datos);
export const limpiarTerminal = siEsta('limpiarTerminal');
export const reiniciarTerminal = siEsta('reiniciarTerminal');
export const cerrarTerminal = siEsta('cerrarTerminal');
export const olvidarTerminal = siEsta('olvidarTerminal');
