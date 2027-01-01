// De una conversación larga se dibuja el último cuarto. Al subir se suman tandas de mensajes anteriores,
// y al volver abajo del todo se sueltan: así cuánto gasta no depende de lo larga que sea.
const PARTE = 0.25;
const MINIMO = 20;
const TANDA = 30; // cuántos se suman cada vez que se sube
const MARGEN = 10; // cuántos de más se toleran antes de soltar, para no hacerlo con cada mensaje
const ANTES = 900; // a cuántos píxeles del borde de arriba se pide la tanda siguiente

// `lista` es el elemento con los mensajes, `total` cuántos hay, `aLaVista` si se está viendo y `pintar` redibuja.
export function tandas({ scroller, lista, total, aLaVista, pintar }) {
  let desde = null; // el primero que se dibuja; null es «todavía no se eligió»
  let relleno = 0; // los que hizo falta sumar para llenar la ventana
  let ocupado = false;
  const base = () => Math.max(MINIMO, Math.ceil(total() * PARTE)) + relleno;
  const falta = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  // Lo que se está leyendo no se mueve aunque se sumen o se saquen mensajes arriba.
  const mover = (nuevo) => {
    const abajo = () => lista.lastElementChild?.getBoundingClientRect().top ?? 0;
    const antes = abajo();
    desde = Math.max(0, nuevo);
    ocupado = true;
    try { pintar(); } finally { ocupado = false; }
    scroller.scrollTop += abajo() - antes;
  };
  // Con mensajes cortos, una tanda puede no alcanzar para que haya algo que desplazar.
  const llenar = () => {
    while (desde > 0 && scroller.scrollHeight < scroller.clientHeight * 2) { relleno += TANDA; mover(desde - TANDA); }
  };
  const acomodar = () => {
    if (ocupado || desde === null || !aLaVista() || !lista.childElementCount) return;
    if (falta() < 4) {
      // Un mensaje a medio editar o un texto seleccionado no se sueltan.
      const elegido = getSelection();
      const enUso = lista.querySelector('.editing') || (!elegido.isCollapsed && lista.contains(elegido.anchorNode));
      if (total() - desde > base() + MARGEN && !enUso) mover(total() - base());
      llenar();
    } else if (desde > 0 && scroller.scrollTop < ANTES) mover(desde - TANDA);
  };
  scroller.addEventListener('scroll', acomodar, { passive: true });
  addEventListener('resize', acomodar);
  return {
    // Desde qué mensaje dibujar.
    desde() {
      if (desde === null || desde >= total()) desde = Math.max(0, total() - base());
      return desde;
    },
    // Al abrir otra conversación: por el final, o desde donde se la había dejado.
    abrir(lugar = null) { relleno = 0; desde = lugar; },
    // Después de dibujar: completa lo que falte o suelta lo que sobre.
    acomodar,
    // Dibuja hasta ese mensaje y devuelve su elemento.
    traer(indice) {
      if (indice < desde) mover(indice);
      return lista.children[indice - desde];
    },
  };
}
