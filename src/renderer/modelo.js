// Menú del modelo en Code: modelos, esfuerzo y «Más modelos», con los paneles al costado.
import { attempt, data, request } from './store.js';
import { h, icon } from './ui.js';

let lista = null; // la de Claude Code: [{ id, nombre, mas, esfuerzos }]
let fallo = null;
const NIVELES = { medium: ['Recomendado', ''], max: ['Uso de 5× o más', 'aviso'] };

export async function leerModelos() {
  if (lista?.length) return;
  try { lista = await request('codigo:modelos'); fallo = null; } catch (error) { fallo = error.message; }
}

const deFamilia = (id) => /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id ?? '');
export function nombreModelo(id) {
  if (!id) return 'Predeterminado';
  const conocido = data.modelos.find((m) => m.id === id) ?? lista?.find((m) => m.id === id);
  if (conocido) return conocido.nombre;
  const [, familia, mayor, menor] = deFamilia(id) ?? [];
  return familia ? `${familia[0].toUpperCase()}${familia.slice(1)} ${mayor}${menor ? `.${menor}` : ''}` : id;
}

// En el plan Pro, los Fable se pagan aparte.
export const conCreditos = (id) => /^claude-fable-/.test(id) && String(data.suscripcion?.activa ? data.suscripcion.plan : '').toLowerCase() === 'pro';

function fila({ nombre, elegido, derecha, insignia, simbolo, tono, alElegir, ...resto }) {
  return h('button', { class: 'side-item mm-fila', type: 'button', role: elegido === undefined ? 'menuitem' : 'menuitemradio', 'aria-checked': elegido === undefined ? null : String(elegido), onclick: alElegir, ...resto },
    h('span', { class: 'mm-nombre' }, nombre),
    insignia && h('span', { class: `mm-insignia ${tono ?? ''}` }, simbolo && icon(simbolo), insignia),
    h('span', { class: 'mm-derecha' }, elegido ? icon('listo') : derecha));
}

// `estado()`: { id, enTerminal, modelo, esfuerzo, ultracode, flujos, propio }. `ultracodeNueva(valor)`: para la sesión que todavía no existe.
export function abrirMenuModelo(boton, estado, ultracodeNueva) {
  const previo = document.querySelector('.mm');
  if (previo) return previo.hidePopover();
  const lado = h('div', { class: 'flyout menu mm-lado', popover: 'auto', role: 'menu' });
  const menu = h('div', { class: 'flyout menu mm', popover: 'auto', role: 'menu', 'aria-label': 'Modelo y esfuerzo' });
  let abierto = null; // qué muestra el costado

  const cambiar = async (cambio) => { menu.hidePopover(); await attempt('codigo:modelo', { id: estado().id, ...cambio }); };
  const deModelo = (m, indice) => fila({
    nombre: m.nombre, elegido: estado().modelo === m.id, derecha: indice === undefined ? null : String(indice + 1),
    insignia: conCreditos(m.id) ? 'Requiere créditos de uso' : indice === 0 && m.id === principal() && 'Predeterminado', simbolo: conCreditos(m.id) ? 'info' : null, alElegir: () => cambiar({ modelo: m.id }),
  });

  function filasEsfuerzo() {
    const { modelo, esfuerzo, ultracode, flujos, id } = estado();
    const niveles = lista?.find((m) => m.id === modelo)?.esfuerzos;
    const visibles = data.esfuerzos.filter((nivel) => !niveles || niveles.includes(nivel.id));
    if (visibles.length === 0) return [h('p', { class: 'menu-nota' }, 'Este modelo no tiene niveles de esfuerzo.')];
    return [
      h('p', { class: 'menu-nota' }, 'Un mayor esfuerzo significa respuestas más completas, pero lleva más tiempo y consume tus límites más rápido.'),
      ...visibles.map((nivel) => fila({ nombre: nivel.nombre, elegido: esfuerzo === nivel.id, insignia: NIVELES[nivel.id]?.[0], tono: NIVELES[nivel.id]?.[1], simbolo: NIVELES[nivel.id]?.[1], alElegir: () => cambiar({ esfuerzo: nivel.id }) })),
      h('hr'),
      h('label', { class: 'mm-ultracode' },
        h('span', {}, h('b', {}, 'Ultracode'), h('small', {}, flujos ? 'Grandes tareas de programación. Claude planifica y ejecuta el flujo de trabajo.' : 'Necesita los flujos de trabajo dinámicos: se prenden en Configuración → Code.')),
        h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: ultracode, disabled: !flujos, onchange: (event) => {
          const valor = event.target.checked;
          if (id) attempt('codigo:modelo', { id, ultracode: valor });
          else ultracodeNueva(valor);
        } })),
    ];
  }
  function filasMas() {
    const { propio, enTerminal } = estado();
    const otros = (lista ?? []).filter((m) => m.mas);
    return [
      ...(otros.length ? otros.map((m) => deModelo(m)) : [h('p', { class: fallo ? 'form-error' : 'menu-nota' }, fallo ? `No pude leer los modelos de Claude Code: ${fallo}` : lista ? 'Claude Code no informó otros modelos.' : 'Leyendo los modelos de Claude Code…')]),
      ...(enTerminal ? [] : [h('hr'), fila({ nombre: 'Predeterminado de Claude Code', elegido: !propio, alElegir: () => cambiar({ modelo: '' }) })]),
    ];
  }

  function mostrarLado(cual, enfocar = false) {
    const ancla = menu.querySelector(`[data-lado="${cual}"]`);
    abierto = cual;
    for (const otra of menu.querySelectorAll('[data-lado]')) otra.setAttribute('aria-expanded', String(otra === ancla));
    lado.replaceChildren(...(cual === 'esfuerzo' ? filasEsfuerzo() : filasMas()));
    if (!lado.matches(':popover-open')) lado.showPopover();
    const caja = menu.getBoundingClientRect();
    const izquierda = caja.left - lado.offsetWidth - 5;
    lado.style.left = `${izquierda >= 8 ? izquierda : Math.min(caja.right + 5, innerWidth - lado.offsetWidth - 8)}px`;
    lado.style.top = `${Math.max(8, Math.min(caja.top, caja.bottom - lado.offsetHeight))}px`;
    if (enfocar) lado.querySelector('button')?.focus({ focusVisible: false });
  }
  const conLado = (cual, nombre, derecha) => fila({
    nombre, derecha: [derecha && h('span', {}, derecha), h('span', { class: 'menu-chevron' }, icon('abajo'))], 'data-lado': cual, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
    alElegir: (event) => mostrarLado(cual, event.detail === 0), onmouseenter: () => mostrarLado(cual),
  });

  const principal = () => principales()[0]?.id;
  const principales = () => (lista?.length ? lista.filter((m) => !m.mas) : data.modelos);
  function pintar() {
    const { esfuerzo, enTerminal } = estado();
    menu.replaceChildren(
      h('p', { class: 'menu-heading' }, 'Modelo'),
      ...principales().map(deModelo), h('hr'),
      conLado('esfuerzo', 'Esfuerzo', data.esfuerzos.find((e) => e.id === esfuerzo)?.nombre), h('hr'),
      conLado('mas', 'Más modelos'),
      ...(enTerminal ? [h('p', { class: 'menu-nota' }, 'En una terminal, lo que elijas queda también para las sesiones nuevas de Claude Code.')] : []),
      lado,
    );
  }
  const colocar = () => {
    const caja = boton.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(caja.left, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, caja.top - 6 - menu.offsetHeight)}px`;
  };

  menu.addEventListener('keydown', (event) => {
    const enLado = lado.contains(event.target);
    const botones = [...(enLado ? lado : menu).querySelectorAll('button, input')].filter((b) => enLado || !lado.contains(b));
    const paso = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const numero = /^[1-9]$/.test(event.key) && !enLado ? principales()[Number(event.key) - 1] : null;
    if (paso) botones.at((botones.indexOf(document.activeElement) + paso) % botones.length).focus();
    else if (event.key === 'ArrowRight' && event.target.dataset.lado) mostrarLado(event.target.dataset.lado, true);
    else if (event.key === 'ArrowLeft' && enLado) { lado.hidePopover(); menu.querySelector(`[data-lado="${abierto}"]`)?.focus(); }
    else if (numero) cambiar({ modelo: numero.id });
    else return;
    event.preventDefault();
  });
  menu.addEventListener('toggle', (event) => {
    if (event.target !== menu || event.newState !== 'closed') return;
    boton.setAttribute('aria-expanded', 'false');
    // Se quita después: el clic que lo cerró puede ser el del mismo botón.
    setTimeout(() => menu.remove(), 0);
  });
  pintar();
  document.body.append(menu);
  menu.showPopover();
  boton.setAttribute('aria-expanded', 'true');
  colocar();
  menu.querySelector('button')?.focus({ focusVisible: false });
  if (!lista?.length) leerModelos().then(() => {
    if (!menu.isConnected) return;
    const cual = lado.matches(':popover-open') ? abierto : null;
    pintar(); colocar();
    if (cual) mostrarLado(cual);
  });
  return undefined;
}
