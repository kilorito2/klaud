// Si Clawst está al frente. Cuando se usa otra ventana, lo que se mueve solo se pausa: ahorra procesador.
const raiz = document.documentElement;
const oyentes = new Set();

export const alFrente = () => !raiz.classList.contains('sin-foco');
export function alCambiarFoco(atender) { oyentes.add(atender); return () => oyentes.delete(atender); }
export function ponerFoco(si) {
  if (si === alFrente()) return;
  raiz.classList.toggle('sin-foco', !si);
  // La otra mitad de la vista dividida es una página aparte.
  document.querySelector('#dividida iframe')?.contentDocument?.documentElement.classList.toggle('sin-foco', !si);
  for (const atender of oyentes) atender(si);
}
