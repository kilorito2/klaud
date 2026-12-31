// La mitad derecha de la vista dividida es esta misma interfaz dentro de un marco. Ahí no corre el
// preload: usa el puente de la ventana, que le presta dividida.js.
export const enPanel = window.parent !== window;
if (enPanel) {
  document.documentElement.classList.add('en-panel');
  window.rusty = window.parent.prestarPuente();
}
