// Velocímetro del cuadro de texto: a cuántos tokens por segundo escribe Claude.
import { locale } from './idioma.js';
import { h } from './ui.js';

const TOPE = 150; // tokens por segundo con la aguja al máximo
const RITMO = 250; // no cambia el número más de cuatro veces por segundo
const numero = (valor) => new Intl.NumberFormat(locale(), { maximumFractionDigits: 0 }).format(valor);

export const velocimetro = () => h('span', { class: 'velocidad', role: 'img', hidden: true },
  h('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' },
    h('path', { d: 'M3.77 14.6A7.2 7.2 0 1 1 16.23 14.6' }),
    h('path', { class: 'aguja', d: 'M10 11V6.300' }),
    h('circle', { class: 'fill', cx: '10', cy: '11', r: '1.3' })),
  h('span', { class: 'velocidad-numero' }));

const pintados = new WeakMap();

// Mientras escribe, el ritmo del momento (estimado); al terminar, el promedio real de la respuesta.
export function pintarVelocidad(pastilla, mensajes, enCurso) {
  const ultimo = mensajes?.findLast((mensaje) => mensaje.rol !== 'nota');
  const { tokens, ms, ahora, conEspera } = (ultimo?.rol === 'user' ? null : ultimo?.velocidad) ?? {};
  const enVivo = enCurso && ahora > 0;
  const valor = enVivo ? ahora : tokens / (ms / 1000);
  if (!Number.isFinite(valor)) {
    pastilla.hidden = true;
    return;
  }
  if (enVivo && performance.now() - (pintados.get(pastilla) ?? 0) < RITMO) return;
  pintados.set(pastilla, performance.now());
  pastilla.hidden = false;
  pastilla.classList.toggle('viva', enVivo);
  pastilla.querySelector('.velocidad-numero').textContent = `${enVivo ? '~' : ''}${numero(valor)} tok/s`;
  pastilla.querySelector('.aguja').style.transform = `rotate(${-120 + 240 * Math.min(1, valor / TOPE)}deg)`;
  const n = numero(valor);
  const s = enVivo ? '' : numero(Math.max(1, ms / 1000));
  pastilla.title = enVivo ? `Ahora: unos ${n} tokens por segundo (estimado mientras escribe)`
    : conEspera ? `Promedio de la respuesta: ${n} tokens por segundo (${numero(tokens)} en ${s} s, contando la espera)`
      : `Promedio de la respuesta: ${n} tokens por segundo (${numero(tokens)} en ${s} s)`;
  pastilla.setAttribute('aria-label', pastilla.title);
}
