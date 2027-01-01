// Listas, colores, fechas y horas con el aspecto de Clawst en vez de las ventanitas del navegador.
// Los campos siguen siendo los de siempre (<select>, <input>): acá solo se reemplaza lo que se abre.
import { locale } from './idioma.js';
import { h, icon, iconButton, openMenu } from './ui.js';

const avisar = (campo) => { for (const tipo of ['input', 'change']) campo.dispatchEvent(new Event(tipo, { bubbles: true })); };
function poner(campo, valor) {
  if (campo.value === valor) return;
  campo.value = valor;
  avisar(campo);
}

/* ---------- Listas ---------- */

function abrirLista(campo) {
  if (campo.disabled) return;
  campo.focus({ focusVisible: false });
  const opciones = [...campo.options];
  const derecha = getComputedStyle(campo).textAlign === 'right';
  openMenu(campo, [
    ...(opciones.length > 12 ? [{ buscar: 'Buscar' }] : []),
    ...opciones.map((opcion) => ({ label: opcion.textContent, propio: opcion.hasAttribute('data-propio'), filtra: true, disabled: opcion.disabled, checked: opcion.selected, action: () => poner(campo, opcion.value) })),
  ], { className: 'menu-lista', derecha, ancho: campo.offsetWidth });
}

function abrirHoras(campo) {
  if (campo.disabled) return;
  const horas = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  if (campo.value && !horas.includes(campo.value)) horas.push(campo.value);
  openMenu(campo, horas.sort().map((hora) => ({ label: hora, checked: hora === campo.value, action: () => poner(campo, hora) })), { className: 'menu-lista menu-horas', ancho: campo.offsetWidth });
}

// Campo de texto con sugerencias: se puede escribir o elegir de la lista. `cargar` devuelve los nombres.
export function conSugerencias(campo, titulo, cargar, { fuentes = false } = {}) {
  let nombres = null;
  const boton = iconButton('abajo', titulo, () => openMenu(boton, (repintar) => {
    if (!nombres) Promise.resolve(cargar()).catch(() => []).then((lista) => { nombres = lista; repintar(); });
    if (!nombres) return [{ nota: 'Buscando…' }];
    if (!nombres.length) return [{ nota: 'No encontré ninguna. Podés escribir el nombre.' }];
    return [{ buscar: 'Buscar' }, ...nombres.map((nombre) => ({ label: nombre, propio: true, filtra: true, fuente: fuentes ? nombre : null, checked: nombre === campo.value, action: () => poner(campo, nombre) }))];
  }, { className: 'menu-lista menu-largo', derecha: true, ancho: campo.offsetWidth }), 'sugerir');
  return h('span', { class: 'con-sugerencias' }, campo, boton);
}

/* ---------- Ventanita flotante ---------- */

function flotar(ancla, clase, titulo, ...contenido) {
  const caja = h('div', { class: `flyout flotante ${clase}`, role: 'dialog', ariaLabel: titulo }, contenido);
  caja.popover = 'auto';
  // Dentro del diálogo abierto: lo que queda afuera de un diálogo no responde.
  (ancla.closest('dialog[open]') ?? document.body).append(caja);
  const { left, right, top, bottom } = ancla.getBoundingClientRect();
  caja.showPopover();
  const { offsetWidth: ancho, offsetHeight: alto } = caja;
  const abajo = bottom + 6 + alto <= innerHeight - 8;
  const desde = left + ancho > innerWidth - 8 || left > innerWidth / 2 ? right - ancho : left;
  caja.style.left = `${Math.max(8, Math.min(desde, innerWidth - ancho - 8))}px`;
  caja.style.top = `${Math.max(8, abajo ? bottom + 6 : top - 6 - alto)}px`;
  caja.style.transformOrigin = `${desde === left ? 'left' : 'right'} ${abajo ? 'top' : 'bottom'}`;
  caja.addEventListener('toggle', ({ newState }) => { if (newState === 'closed') setTimeout(() => { const menu = caja.querySelector('#menu'); if (menu) document.body.append(menu); caja.remove(); }, 200); });
  return caja;
}

/* ---------- Color ---------- */

export function aHsv(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mayor = Math.max(r, g, b);
  const resto = mayor - Math.min(r, g, b);
  const tono = !resto ? 0 : mayor === r ? ((g - b) / resto + 6) % 6 : mayor === g ? (b - r) / resto + 2 : (r - g) / resto + 4;
  return [tono * 60, mayor ? resto / mayor : 0, mayor];
}
export function aHex([tono, saturacion, brillo]) {
  const canal = (n) => {
    const k = (n + tono / 60) % 6;
    return Math.round(255 * (brillo - brillo * saturacion * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${canal(5)}${canal(3)}${canal(1)}`;
}

const COLORES = ['#ededed', '#ffe08a', '#ffb86b', '#ff9a8d', '#f5a3d0', '#c4a7ff', '#8ec5ff', '#7fe0d0', '#9fe3a8', '#d97757'];
const limitar = (n) => Math.max(0, Math.min(1, n));

// `alMover` corre mientras se busca el color; `alElegir`, al soltarlo.
export function elegirColor(ancla, { valor, titulo, alMover, alElegir }) {
  let hsv = aHsv(valor);
  let guardado = valor;
  const punto = h('span', { class: 'color-punto' });
  const campo = h('div', { class: 'color-campo', tabIndex: 0, role: 'slider', ariaLabel: 'Saturación y brillo', ariaValueMin: '0', ariaValueMax: '100' }, punto);
  const tono = h('input', { class: 'color-tono', type: 'range', min: 0, max: 359, ariaLabel: 'Tono' });
  const muestra = h('span', { class: 'color-muestra' });
  const codigo = h('input', { class: 'color-codigo', type: 'text', maxLength: 7, spellcheck: false, ariaLabel: 'Código del color' });
  const fichas = COLORES.map((color) => {
    const ficha = h('button', { class: 'color-ficha', title: color, ariaLabel: color, onclick: () => { hsv = aHsv(color); pintar(); guardar(); } });
    ficha.style.background = color;
    return ficha;
  });
  const pintar = (escribiendo = false) => {
    const hex = aHex(hsv);
    campo.style.setProperty('--tono', `hsl(${hsv[0]} 100% 50%)`);
    campo.ariaValueNow = String(Math.round(hsv[2] * 100));
    campo.ariaValueText = hex;
    punto.style.left = `${hsv[1] * 100}%`;
    punto.style.top = `${(1 - hsv[2]) * 100}%`;
    punto.style.background = hex;
    muestra.style.background = hex;
    tono.value = hsv[0];
    if (!escribiendo) codigo.value = hex;
    fichas.forEach((ficha) => ficha.setAttribute('aria-pressed', String(ficha.title === hex)));
    alMover(hex);
  };
  const guardar = () => { const hex = aHex(hsv); if (hex !== guardado) { guardado = hex; alElegir(hex); } };
  const seguir = (event) => {
    const { left, top, width, height } = campo.getBoundingClientRect();
    hsv = [hsv[0], limitar((event.clientX - left) / width), 1 - limitar((event.clientY - top) / height)];
    pintar();
  };
  campo.addEventListener('pointerdown', (event) => { campo.setPointerCapture(event.pointerId); seguir(event); });
  campo.addEventListener('pointermove', (event) => { if (campo.hasPointerCapture(event.pointerId)) seguir(event); });
  campo.addEventListener('lostpointercapture', guardar);
  campo.addEventListener('keydown', (event) => {
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] ?? [0, 0];
    if (!x && !y) return;
    event.preventDefault();
    const paso = event.shiftKey ? 0.1 : 0.02;
    hsv = [hsv[0], limitar(hsv[1] + x * paso), limitar(hsv[2] + y * paso)];
    pintar();
  });
  campo.addEventListener('keyup', guardar);
  tono.addEventListener('input', () => { hsv[0] = Number(tono.value); pintar(); });
  tono.addEventListener('change', guardar);
  codigo.addEventListener('input', () => {
    const hex = `#${codigo.value.replace(/[^0-9a-f]/gi, '').toLowerCase()}`;
    if (hex.length === 7) { hsv = aHsv(hex); pintar(true); }
  });
  codigo.addEventListener('change', () => { pintar(); guardar(); });
  const gotero = window.EyeDropper && iconButton('gotero', 'Tomar un color de la pantalla', async () => {
    const tomado = await new window.EyeDropper().open().catch(() => null); // Escape: no eligió ninguno
    if (!tomado || !/^#[0-9a-f]{6}$/i.test(tomado.sRGBHex)) return;
    hsv = aHsv(tomado.sRGBHex.toLowerCase());
    pintar();
    guardar();
  }, 'color-gotero');
  const caja = flotar(ancla, 'color-caja', titulo, campo, tono, h('div', { class: 'color-fila' }, muestra, codigo, gotero), h('div', { class: 'color-fichas' }, fichas));
  caja.addEventListener('toggle', ({ newState }) => { if (newState === 'closed') guardar(); });
  pintar();
}

/* ---------- Fecha y hora ---------- */

const dos = (n) => String(n).padStart(2, '0');
const aTexto = (fecha) => `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`;

function abrirCalendario(campo) {
  if (campo.disabled) return;
  const inicio = campo.value ? new Date(campo.value) : new Date();
  let [dia, hora] = [aTexto(inicio), `${dos(inicio.getHours())}:${dos(inicio.getMinutes())}`];
  let [anio, mes] = [inicio.getFullYear(), inicio.getMonth()];
  const primero = locale().startsWith('en') ? 0 : 1; // en qué día empieza la semana
  const titulo = h('b', { 'data-propio': '' });
  const grilla = h('div', { class: 'cal-dias' });
  const guardar = () => poner(campo, `${dia}T${hora}`);
  const pintar = (enfocar) => {
    titulo.textContent = new Date(anio, mes, 1).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
    const corrido = (new Date(anio, mes, 1).getDay() - primero + 7) % 7;
    const fechas = Array.from({ length: 42 }, (_, i) => new Date(anio, mes, 1 - corrido + i));
    grilla.replaceChildren(
      ...fechas.slice(0, 7).map((fecha) => h('span', { class: 'cal-semana', 'data-propio': '' }, fecha.toLocaleDateString(locale(), { weekday: 'narrow' }))),
      ...fechas.map((fecha) => h('button', {
        class: `cal-dia${fecha.getMonth() === mes ? '' : ' otro'}${aTexto(fecha) === aTexto(new Date()) ? ' hoy' : ''}`, 'data-dia': aTexto(fecha), 'data-propio': '',
        'aria-pressed': String(aTexto(fecha) === dia), tabIndex: aTexto(fecha) === dia ? 0 : -1, ariaLabel: fecha.toLocaleDateString(locale(), { dateStyle: 'long' }), onclick: () => ir(fecha),
      }, String(fecha.getDate()))),
    );
    if (enfocar) grilla.querySelector(`[data-dia="${dia}"]`)?.focus({ focusVisible: enfocar === 'teclado' });
  };
  const ir = (fecha, como = 'mouse') => { dia = aTexto(fecha); [anio, mes] = [fecha.getFullYear(), fecha.getMonth()]; pintar(como); guardar(); };
  const correr = (cuanto) => { const otro = new Date(anio, mes + cuanto, 1); [anio, mes] = [otro.getFullYear(), otro.getMonth()]; pintar(); };
  grilla.addEventListener('keydown', (event) => {
    const paso = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!paso) return;
    event.preventDefault();
    const [a, m, d] = dia.split('-').map(Number);
    ir(new Date(a, m - 1, d + paso), 'teclado');
  });
  const reloj = h('input', { class: 'field', type: 'time', value: hora, ariaLabel: 'Hora', onchange: () => { if (reloj.value) { hora = reloj.value; guardar(); } } });
  pintar(); // antes de ubicarlo: así ya tiene su tamaño
  const caja = flotar(campo, 'cal-caja', 'Elegir fecha y hora',
    h('div', { class: 'cal-cabecera' }, titulo, iconButton('flecha-izq', 'Mes anterior', () => correr(-1)), iconButton('flecha-derecha', 'Mes siguiente', () => correr(1))),
    grilla,
    h('div', { class: 'cal-pie' }, h('span', {}, 'Hora'), reloj, h('button', { class: 'btn-light', onclick: () => caja.hidePopover() }, 'Listo')));
  pintar('mouse');
}

/* ---------- Se abren desde el campo de siempre ---------- */

const CON_ICONO = 'input[type=time], input[type=datetime-local]';
// Lista entera, o solo el icono de la derecha en los campos donde también se escribe.
function queAbre({ target, clientX }) {
  if (!(target instanceof HTMLElement)) return null;
  if (target.matches('select')) return abrirLista;
  if (!target.matches(CON_ICONO) || clientX < target.getBoundingClientRect().right - 34) return null;
  return target.type === 'time' ? abrirHoras : abrirCalendario;
}
let apretado = null;
document.addEventListener('mousedown', (event) => {
  apretado = event.button === 0 && queAbre(event) ? event.target : null;
  if (apretado) event.preventDefault();
}, true);
document.addEventListener('click', (event) => {
  const abrir = apretado === event.target && queAbre(event);
  apretado = null;
  if (!abrir) return;
  event.preventDefault();
  abrir(event.target);
}, true);
document.addEventListener('keydown', (event) => {
  const { target, key, altKey } = event;
  if (!(target instanceof HTMLElement) || event.ctrlKey || event.metaKey) return;
  const lista = target.matches('select') && ['Enter', ' ', 'ArrowDown', 'ArrowUp', 'F4'].includes(key);
  const icono = target.matches(CON_ICONO) && (key === 'F4' || key === ' ' || (altKey && key === 'ArrowDown'));
  if (!lista && !icono) return;
  event.preventDefault();
  (lista ? abrirLista : target.type === 'time' ? abrirHoras : abrirCalendario)(target);
}, true);
