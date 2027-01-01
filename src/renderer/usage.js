// Uso del plan: popover del modo Código y filas para Configuración → Uso.
// Los datos se consultan a Claude Code (lo mismo que `/usage`, sin gastar cuota) y se
// completan con el aviso `rate_limit_event` de cada respuesta. Un porcentaje solo se muestra
// mientras su ventana sigue vigente.
import { llenar } from './movimiento.js';
import { locale } from './idioma.js';
import { data, onData, request } from './store.js';
import { h, icon, timeAgo } from './ui.js';

const VENTANAS = {
  five_hour: { popover: 'Límite de 5 horas', ajustes: 'Sesión actual', semanal: false },
  seven_day: { popover: 'Semanal · todos los modelos', ajustes: 'Todos los modelos', semanal: true },
  seven_day_opus: { popover: 'Semanal · Opus', ajustes: 'Solo Opus', semanal: true },
  seven_day_sonnet: { popover: 'Semanal · Sonnet', ajustes: 'Solo Sonnet', semanal: true },
};

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export function horaCorta(fecha) {
  if (locale() !== 'es') return fecha.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  return fecha.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s*a\.\s*m\./i, ' a.m.')
    .replace(/\s*p\.\s*m\./i, ' p.m.');
}

// La ventana ya terminó: lo que se sabía de ella dejó de valer.
export const vencida = (ventana) => Number.isFinite(ventana?.resetsAt) && ventana.resetsAt * 1000 <= Date.now();

// "a las 3:40 a.m." para la ventana de 5 horas; "el 6 ene, 5:00 p.m." para la semanal.
export function textoReinicio(ventana, semanal) {
  if (!Number.isFinite(ventana?.resetsAt)) return null;
  const fecha = new Date(ventana.resetsAt * 1000);
  const hora = horaCorta(fecha);
  const paso = vencida(ventana);
  const verbo = paso ? 'Se restableció' : 'Se restablece';
  const otroDia = paso && fecha.toDateString() !== new Date().toDateString();
  if (semanal || otroDia) return `${verbo} el ${fecha.getDate()} ${locale() === 'es' ? MESES[fecha.getMonth()] : fecha.toLocaleDateString(locale(), { month: 'short' })}, ${hora}`;
  return `${verbo} a las ${hora}`;
}

const agotada = (ventana) => !vencida(ventana) && (ventana?.status === 'rejected' || ventana?.utilization >= 1);

// null = no se sabe. El 100 % queda reservado para el límite alcanzado de verdad.
export function porcentajeVentana(ventana) {
  if (!ventana || vencida(ventana)) return null;
  if (agotada(ventana)) return 100;
  if (typeof ventana.utilization !== 'number' || !Number.isFinite(ventana.utilization)) return null;
  return Math.max(0, Math.min(99, Math.round(ventana.utilization * 100)));
}

// Filas para mostrar: primero la de 5 horas y después las semanales que informe el plan.
export function ventanasUso(uso) {
  const filas = Object.keys(VENTANAS)
    .filter((id) => uso?.ventanas?.[id])
    .map((id) => ({ id, ventana: uso.ventanas[id], ...VENTANAS[id] }));
  for (const fila of uso?.porModelo ?? []) {
    filas.push({ id: `modelo:${fila.nombre}`, ventana: fila, popover: `Semanal · ${fila.nombre}`, ajustes: `Solo ${fila.nombre}`, semanal: true });
  }
  return filas;
}

// Consulta los límites actuales. Devuelve el texto del error, o null si salió bien.
export async function actualizarUso({ forzar = false } = {}) {
  try {
    data.uso = await request('uso:actualizar', { forzar });
    return null;
  } catch (error) {
    return error.message;
  }
}

export const textoActualizado = (uso) => (uso?.recibido ? `Actualizado ${timeAgo(uso.recibido)}` : 'Sin datos todavía');

export function planBonito(plan) {
  if (!plan) return '';
  const texto = String(plan);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function barra(porcentaje, ventana, etiqueta) {
  const lleno = agotada(ventana);
  const aviso = !lleno && !vencida(ventana) && ventana?.status && ventana.status !== 'allowed';
  return h(
    'div',
    {
      class: `uso-barra${lleno ? ' lleno' : ''}${aviso ? ' aviso' : ''}`, role: 'progressbar', 'aria-label': etiqueta,
      'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': porcentaje, 'aria-valuetext': porcentaje === null ? 'Sin datos actuales' : null,
    },
    h('span', { style: `width:${porcentaje ?? 0}%` }),
  );
}

// Fila del popover (compacta): etiqueta y reinicio/porcentaje arriba, barra debajo.
function filaUsoPopover({ ventana, popover: etiqueta, semanal }) {
  const pct = porcentajeVentana(ventana);
  const reinicio = textoReinicio(ventana, semanal);
  return h(
    'div',
    { class: 'uso-pop-fila' },
    h(
      'div',
      { class: 'uso-pop-linea' },
      h('span', { class: 'uso-pop-etiqueta' }, etiqueta),
      h(
        'span',
        { class: 'uso-pop-derecha' },
        reinicio && h('span', { class: 'uso-pop-reinicio' }, reinicio),
        h('b', { class: 'uso-pop-pct', title: pct === null ? 'Sin datos actuales' : null }, pct === null ? '—' : `${pct}%`),
      ),
    ),
    barra(pct, ventana, etiqueta),
    agotada(ventana) && h('small', { class: 'uso-pop-aviso' }, 'Límite alcanzado'),
  );
}

// Fila de Configuración: información a la izquierda, barra en el centro, texto a la derecha.
export function filaUsoAjustes({ ventana, ajustes: titulo, semanal }) {
  const pct = porcentajeVentana(ventana);
  const reinicio = textoReinicio(ventana, semanal);
  return h(
    'div',
    { class: 'cfg-uso-fila' },
    h('div', { class: 'cfg-uso-info' }, h('div', { class: 'cfg-uso-etiqueta' }, titulo), reinicio && h('small', {}, reinicio)),
    barra(pct, ventana, titulo),
    h('span', { class: 'cfg-uso-pct' }, pct === null ? 'Sin datos' : `${pct}% usado`),
  );
}

/* ---------- Popover del modo Código ---------- */

let popover = null;
let ancla = null;
let escuchaDatos = false;
let cerrandoPorClick = false;
let consultando = false;
let fallo = null;

function quitarEscuchas() {
  document.removeEventListener('pointerdown', alClickFuera, true);
  document.removeEventListener('keydown', alTeclaPopover, true);
  window.removeEventListener('resize', alRedimensionar);
}

function cerrar(enfocarAncla = true) {
  if (!popover) return;
  popover.remove();
  popover = null;
  quitarEscuchas();
  if (ancla) {
    ancla.setAttribute('aria-expanded', 'false');
    if (enfocarAncla) ancla.focus();
    ancla = null;
  }
}

export function cerrarUsagePopover() {
  cerrar(false);
}

function alClickFuera(evento) {
  if (!popover) return;
  if (popover.contains(evento.target) || ancla?.contains(evento.target)) return;
  cerrandoPorClick = true;
  cerrar(false);
  cerrandoPorClick = false;
}

function alTeclaPopover(evento) {
  if (evento.key !== 'Escape' || !popover) return;
  evento.preventDefault();
  evento.stopPropagation();
  cerrar(true);
}

function alRedimensionar() {
  if (popover && ancla) posicionar();
}

function posicionar() {
  if (!popover || !ancla) return;
  const r = ancla.getBoundingClientRect();
  const ancho = Math.min(438, window.innerWidth - 16);
  popover.style.width = `${ancho}px`;
  const izquierda = Math.max(8, Math.min(r.left, window.innerWidth - ancho - 8));
  popover.style.left = `${izquierda}px`;
  popover.style.bottom = `${Math.max(8, window.innerHeight - r.top + 8)}px`;
}

function abrirAjustesUso() {
  cerrar(false);
  window.dispatchEvent(new CustomEvent('rusty-config', { detail: { seccion: 'uso' } }));
}

function contenidoPopover(uso) {
  const activa = Boolean(data.suscripcion?.activa);
  const plan = activa ? data.suscripcion.plan : null;
  const piezas = [
    h(
      'div',
      { class: 'uso-pop-head' },
      h('span', { class: 'uso-pop-titulo' }, `Límites de uso del plan${plan ? ` · ${planBonito(plan)}` : ''}`),
      h('button', { class: 'uso-pop-todo', type: 'button', onclick: abrirAjustesUso }, h('span', {}, 'Ver todo'), icon('flecha-derecha')),
    ),
  ];
  if (!activa) {
    piezas.push(h('p', { class: 'uso-pop-vacio' }, 'Iniciá sesión con tu suscripción de Claude para ver los límites de tu plan.'));
    return piezas;
  }
  const filas = ventanasUso(uso);
  if (filas.length > 0) piezas.push(...filas.map(filaUsoPopover));
  else if (!consultando && !fallo) piezas.push(h('p', { class: 'uso-pop-vacio' }, 'Tu plan no informó ningún límite.'));
  if (fallo) piezas.push(h('p', { class: 'uso-pop-aviso', role: 'alert' }, `No se pudo actualizar: ${fallo}`));
  piezas.push(h(
    'div',
    { class: 'uso-pop-pie' },
    h('span', { role: 'status' }, consultando ? 'Consultando tu plan…' : textoActualizado(uso)),
    h('button', { class: 'uso-pop-todo', type: 'button', disabled: consultando, onclick: () => consultar(true) }, 'Actualizar'),
  ));
  return piezas;
}

async function consultar(forzar) {
  if (consultando || !data.suscripcion?.activa) return;
  consultando = true;
  pintarPopover(data.uso ?? null);
  fallo = await actualizarUso({ forzar });
  consultando = false;
  pintarPopover(data.uso ?? null);
}

function pintarPopover(uso) {
  if (!popover) return;
  const cuerpo = popover.querySelector('.uso-pop-cuerpo');
  if (cuerpo) cuerpo.replaceChildren(...contenidoPopover(uso));
}

function asegurarEscuchaDatos() {
  if (escuchaDatos) return;
  escuchaDatos = true;
  onData(() => pintarPopover(data.uso ?? null));
}

export function toggleUsagePopover(boton) {
  if (popover) {
    if (cerrandoPorClick) return;
    cerrar();
    return;
  }
  if (!boton) return;
  asegurarEscuchaDatos();
  ancla = boton;
  ancla.setAttribute('aria-expanded', 'true');
  popover = h(
    'div',
    { class: 'usage-pop', role: 'dialog', ariaLabel: 'Uso', tabindex: -1 },
    h('div', { class: 'uso-pop-cuerpo' }, ...contenidoPopover(data.uso ?? null)),
  );
  document.body.append(popover);
  posicionar();
  llenar(popover);
  popover.focus({ preventScroll: true });
  consultar(false);
  document.addEventListener('pointerdown', alClickFuera, true);
  document.addEventListener('keydown', alTeclaPopover, true);
  window.addEventListener('resize', alRedimensionar);
}
