// Aprobar por voz: mientras hay un permiso en pantalla, escucha «sí» o «no». Vale solo por esa vez.
import { data } from './store.js';
import { h, icon } from './ui.js';

let turno = null; // { id, oir }
let cuenta = 0;
window.rusty.alOirVoz((dato) => { if (dato.id === turno?.id) turno.oir(dato); });

// Devuelve { aviso, soltar }, o null si no corresponde escuchar.
export function escucharPermiso({ sirve, responder }) {
  if (!data.ajustes.aprobarPorVoz || !sirve) return null;
  const texto = h('span', {}, 'Preparando el micrófono…');
  const aviso = h('p', { class: 'voz-permiso', role: 'status' }, icon('microfono'), texto);
  const propio = { id: (cuenta += 1) };
  let reloj = null;
  const apagar = (mensaje) => { aviso.classList.remove('escucha'); texto.textContent = mensaje; };
  const empezar = async () => {
    // Si Clawst está leyendo en voz alta, se espera: podría responderse solo.
    if (speechSynthesis.speaking) { reloj = setTimeout(empezar, 400); return; }
    const { error } = await window.rusty.pedir('voz:escuchar', { id: propio.id });
    if (error) apagar(error);
  };
  propio.oir = ({ listo, decision, fin, error }) => {
    if (listo) { aviso.classList.add('escucha'); texto.textContent = 'Escuchando: decí «sí» para permitir una vez o «no» para rechazar.'; return; }
    if (decision && speechSynthesis.speaking) { aviso.classList.remove('escucha'); empezar(); return; }
    if (decision) { apagar(decision === 'si' ? 'Se oyó que sí.' : 'Se oyó que no.'); soltar(); responder(decision === 'si'); return; }
    if (fin) apagar('Dejé de escuchar. Respondé con los botones.');
    if (error) apagar(error);
  };
  const soltar = () => {
    clearTimeout(reloj);
    if (turno !== propio) return;
    turno = null;
    window.rusty.pedir('voz:parar', { id: propio.id });
  };
  turno = propio;
  empezar();
  return { aviso, soltar };
}
