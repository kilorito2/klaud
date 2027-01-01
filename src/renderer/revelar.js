// El texto de una terminal llega de a renglones: acá se muestra corrido, a medida que alcanza al que llegó.
// Nunca muestra algo que no haya llegado, y se pone al día en menos de un segundo.
const CUADRO = 33;
const ALCANCE = 180;

export function revelador(pintar) {
  let clave = null;
  let visible = 0;
  let largo = 0;
  let reloj = null;
  let antes = 0;
  const seguir = () => {
    reloj = null;
    const ahora = performance.now();
    visible = Math.min(largo, visible + Math.max(2, (largo - visible) * (1 - Math.exp(-(ahora - antes) / ALCANCE))));
    antes = ahora;
    pintar();
  };
  // Devuelve la parte que ya se puede mostrar. Con `entero`, todo de una.
  return (id, texto, entero) => {
    if (id !== clave) { clave = id; visible = 0; antes = performance.now(); }
    largo = texto.length;
    if (entero) visible = largo;
    if (visible >= largo) return texto;
    if (reloj === null) { antes = performance.now(); reloj = setTimeout(seguir, CUADRO); }
    const corte = Math.floor(visible);
    return texto.slice(0, /[\uD800-\uDBFF]/.test(texto[corte - 1] ?? '') ? corte - 1 : corte);
  };
}
