// Lo que la lluvia deja por encima de la app: gotas pegadas al vidrio y charcos sobre el cuadro de escribir.
// Se dibuja en un lienzo que no recibe clics. El resto de la lluvia, la que cae atrás, está en fondo.js.
import { alCambiarFoco, alFrente } from './foco.js';
import { h } from './ui.js';

const CUADROS = 30;
const PASO = 4; // píxeles entre dos puntos de la superficie del charco
const ALTO_CHARCO = 7;
const entre = (a, b) => a + Math.random() * (b - a);

// Una gota de vidrio dibujada una sola vez: sombra arriba, luz abajo y un brillo.
function moldeGota() {
  const molde = h('canvas', { width: 48, height: 48 });
  const ctx = molde.getContext('2d');
  const cuerpo = ctx.createLinearGradient(0, 4, 0, 44);
  cuerpo.addColorStop(0, 'rgb(20 32 44 / 0.5)');
  cuerpo.addColorStop(0.55, 'rgb(130 165 195 / 0.25)');
  cuerpo.addColorStop(1, 'rgb(225 240 252 / 0.75)');
  ctx.fillStyle = cuerpo;
  ctx.beginPath();
  ctx.arc(24, 24, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgb(255 255 255 / 0.85)';
  ctx.beginPath();
  ctx.ellipse(17, 15, 4.5, 3, -0.6, 0, Math.PI * 2);
  ctx.fill();
  return molde;
}

// Devuelve cómo apagarla.
export function lloverEncima() {
  const lienzo = h('canvas', { id: 'lluvia-encima', 'aria-hidden': 'true' });
  const ctx = lienzo.getContext('2d');
  const molde = moldeGota();
  let vidrio = [];
  let cayendo = [];
  let salpicado = [];
  let chorros = [];
  let agua = 0.3; // 0 seco, 1 lleno
  let olas = [];
  let empuje = [];
  let cuadro = null;
  let buscado = -Infinity;
  let orilla = null; // dónde quedó el charco en el último cuadro
  let mano = null; // el mouse, en medidas del charco

  const nueva = (y = entre(0, innerHeight)) => ({ x: entre(0, innerWidth), y, r: 1.8 + Math.random() ** 2.4 * 5.6, edad: 0, vida: entre(14, 40), baja: 0 });
  const cuantas = () => Math.round((innerWidth * innerHeight) / 17000);
  const medir = () => {
    lienzo.width = innerWidth;
    lienzo.height = innerHeight;
    vidrio = vidrio.filter(({ x, y }) => x < innerWidth && y < innerHeight);
  };

  // Dónde está el cuadro de escribir ahora. Si no se ve ninguno, no hay charco.
  function barra(ahora) {
    if (ahora - buscado > 400) {
      buscado = ahora;
      cuadro = [...document.querySelectorAll('.composer')].find((uno) => uno.checkVisibility({ visibilityProperty: true })) ?? null;
    }
    const caja = cuadro?.isConnected ? cuadro.getBoundingClientRect() : null;
    return caja && caja.width > 80 ? { x: caja.left + 12, y: caja.top + 1, ancho: caja.width - 24, alto: caja.height } : null;
  }

  // El relieve decide dónde se junta primero; al subir el agua, los charcos se ensanchan y se unen.
  const relieve = (x) => 0.5 + 0.28 * Math.sin(x * 0.021 + 1) + 0.22 * Math.sin(x * 0.053 + 4);
  const hondo = (i, puntos) => {
    const punta = Math.min(1, i / 5, (puntos - 1 - i) / 5);
    return Math.sqrt(Math.max(0, agua - relieve(i * PASO))) * ALTO_CHARCO * Math.max(0, punta);
  };

  // El lienzo no recibe el mouse, así el cuadro de escribir sigue andando: se escucha la ventana.
  const enCharco = ({ clientX, clientY }) => {
    if (!orilla || document.querySelector('dialog[open]')) return null;
    const [x, y] = [clientX - orilla.x, clientY - orilla.y];
    return x > 0 && x < orilla.ancho && y > -16 && y < 10 ? x : null;
  };
  const salpicar = (x, cuantas, fuerza, rumbo = 0) => {
    const i = Math.round(x / PASO);
    if (!(hondo(i, olas.length) > 0.5)) return;
    for (let n = 0; n < cuantas && salpicado.length < 160; n += 1) salpicado.push({ x, y: -hondo(i, olas.length), vx: rumbo + entre(-60, 60), vy: -entre(0.5, 1) * fuerza });
  };
  const mover = (evento) => {
    const x = enCharco(evento);
    const ahora = evento.timeStamp;
    if (x !== null && mano) {
      const corrido = x - mano.x;
      const rapidez = Math.min(1600, Math.abs(corrido) / Math.max(0.004, (ahora - mano.hora) / 1000));
      const sentido = Math.sign(corrido);
      // Junta agua adelante del mouse y deja un hueco atrás, en todo el tramo que recorrió.
      for (let i = Math.round(Math.min(x, mano.x) / PASO); i <= Math.round(Math.max(x, mano.x) / PASO); i += 1) {
        for (const [lejos, signo] of [[2, 1], [-2, -0.7]]) {
          const j = i + lejos * sentido;
          if (j > 0 && j < empuje.length - 1) empuje[j] += signo * (20 + rapidez * 0.09);
        }
      }
      if (rapidez > 350) salpicar(x, 2, 70 + rapidez * 0.06, sentido * rapidez * 0.08);
    }
    mano = x === null ? null : { x, hora: ahora };
  };
  const tocar = (evento) => {
    const x = enCharco(evento);
    if (x === null) return;
    const centro = Math.round(x / PASO);
    for (let lejos = -4; lejos <= 4; lejos += 1) {
      const j = centro + lejos;
      if (j > 0 && j < empuje.length - 1) empuje[j] += Math.abs(lejos) < 2 ? -170 : 110;
    }
    salpicar(x, 18, 190);
  };

  function charco(lugar, dt) {
    const puntos = Math.floor(lugar.ancho / PASO) + 1;
    if (olas.length !== puntos) { olas = new Array(puntos).fill(0); empuje = new Array(puntos).fill(0); }
    if (Math.random() < dt * (lugar.ancho / 60)) cayendo.push({ x: entre(4, lugar.ancho - 4), y: -entre(90, 150) });
    for (const gota of cayendo) {
      gota.y += 620 * dt;
      if (gota.y < 0) continue;
      const i = Math.round(gota.x / PASO);
      if (i > 0 && i < puntos - 1) empuje[i] -= 46;
      agua = Math.min(1, agua + 0.0016);
      for (let n = 0; n < 3; n += 1) salpicado.push({ x: gota.x, y: -hondo(i, puntos), vx: entre(-45, 45), vy: -entre(40, 95) });
    }
    cayendo = cayendo.filter(({ y }) => y < 0);
    // Lleno: rebalsa por una punta y baja por el costado.
    if (agua > 0.9 && Math.random() < dt * 0.9) { agua -= 0.02; chorros.push({ lado: Math.random() < 0.5 ? 0 : 1, y: 6, v: 0 }); }

    for (let i = 1; i < puntos - 1; i += 1) empuje[i] = (empuje[i] + ((olas[i - 1] + olas[i + 1]) / 2 - olas[i]) * 190 * dt - olas[i] * 30 * dt) * 0.93;
    for (let i = 1; i < puntos - 1; i += 1) olas[i] = Math.max(-6, Math.min(8, olas[i] + empuje[i] * dt));

    ctx.save();
    ctx.translate(lugar.x, lugar.y);
    const alturas = olas.map((ola, i) => { const fondo = hondo(i, puntos); return fondo > 0.2 ? Math.max(0.4, fondo + ola * Math.min(1, fondo / 3)) : 0; });
    ctx.beginPath();
    ctx.moveTo(0, 0);
    alturas.forEach((alto, i) => ctx.lineTo(i * PASO, -alto));
    ctx.lineTo((puntos - 1) * PASO, 0);
    ctx.closePath();
    const color = ctx.createLinearGradient(0, -ALTO_CHARCO, 0, 0);
    color.addColorStop(0, 'rgb(176 208 234 / 0.72)');
    color.addColorStop(1, 'rgb(84 124 158 / 0.55)');
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgb(235 246 255 / 0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    alturas.forEach((alto, i) => { if (alto && alturas[i - 1]) ctx.lineTo(i * PASO, -alto); else ctx.moveTo(i * PASO, -alto); });
    ctx.stroke();

    ctx.strokeStyle = 'rgb(180 208 232 / 0.55)';
    ctx.beginPath();
    for (const { x, y } of cayendo) { ctx.moveTo(x + 1.2, y - 15); ctx.lineTo(x, y); }
    ctx.stroke();

    ctx.fillStyle = 'rgb(205 226 244 / 0.8)';
    for (const chispa of salpicado) {
      chispa.vy += 420 * dt;
      chispa.x += chispa.vx * dt;
      chispa.y += chispa.vy * dt;
      ctx.fillRect(chispa.x, chispa.y, 1.4, 1.4);
    }
    salpicado = salpicado.filter(({ y }) => y < 1);
    for (const chorro of chorros) {
      chorro.v = Math.min(150, chorro.v + 130 * dt);
      chorro.y += chorro.v * dt;
      ctx.drawImage(molde, (chorro.lado ? lugar.ancho + 11 : -13) - 1, chorro.y - 4, 5, 8);
    }
    chorros = chorros.filter(({ y }) => y < lugar.alto + 50);
    ctx.restore();
  }

  function gotas(dt) {
    if (vidrio.length < cuantas() && Math.random() < dt * 7) vidrio.push(nueva());
    for (const gota of vidrio) {
      gota.edad += dt;
      // Las pesadas terminan resbalando, se comen a las que tocan y dejan un rastro.
      if (!gota.baja && gota.r > 4.6 && Math.random() < dt * 0.06) gota.baja = entre(30, 75);
      if (gota.baja) {
        gota.y += gota.baja * (0.45 + 0.55 * Math.sin(gota.edad * 3) ** 2) * dt;
        gota.x += Math.sin(gota.edad * 2.3) * 5 * dt;
        for (const otra of vidrio) {
          if (otra === gota || otra.baja || Math.hypot(otra.x - gota.x, otra.y - gota.y) > otra.r + gota.r) continue;
          gota.r = Math.min(8.5, Math.hypot(gota.r, otra.r * 0.6));
          otra.vida = 0;
        }
        gota.rastro = (gota.rastro ?? 0) + gota.baja * dt;
        if (gota.rastro > 30) { gota.rastro = entre(-25, 10); gota.r = Math.max(3.4, gota.r - 0.1); gota.deja = true; }
      }
    }
    const rastros = vidrio.filter(({ deja }) => deja).map((gota) => { gota.deja = false; return { ...nueva(gota.y - gota.r * 1.6), x: gota.x + entre(-1.2, 1.2), r: entre(0.8, 2.2), vida: entre(3, 7) }; });
    vidrio = [...vidrio, ...rastros].filter(({ edad, vida, y, baja }) => (baja || edad < vida) && vida > 0 && y < innerHeight + 10);
    for (const { x, y, r, edad, vida, baja } of vidrio) {
      const crece = Math.min(1, 0.5 + edad * 2.5);
      ctx.globalAlpha = Math.min(1, edad * 5, baja ? 1 : (vida - edad) / 2) * 0.75;
      const ancho = r * 2.4 * crece;
      const alto = ancho * (baja ? 1.35 : 1.08);
      ctx.drawImage(molde, x - ancho / 2, y - alto / 2, ancho, alto);
    }
    ctx.globalAlpha = 1;
  }

  let ultimo = performance.now();
  let pedido = 0;
  const paso = (ahora) => {
    if (!alFrente()) { pedido = 0; return; }
    pedido = requestAnimationFrame(paso);
    if (ahora - ultimo < 1000 / CUADROS - 2) return;
    const dt = Math.min(0.05, (ahora - ultimo) / 1000);
    ultimo = ahora;
    ctx.clearRect(0, 0, lienzo.width, lienzo.height);
    gotas(dt);
    const lugar = barra(ahora);
    orilla = lugar;
    if (lugar) charco(lugar, dt);
  };
  medir();
  vidrio = Array.from({ length: Math.round(cuantas() * 0.6) }, () => ({ ...nueva(), edad: 1 }));
  addEventListener('resize', medir);
  addEventListener('pointermove', mover, { passive: true });
  addEventListener('pointerdown', tocar, { passive: true });
  document.body.append(lienzo);
  pedido = requestAnimationFrame(paso);
  const dejar = alCambiarFoco((si) => { if (si && !pedido) pedido = requestAnimationFrame(paso); });
  return () => { dejar(); cancelAnimationFrame(pedido); removeEventListener('resize', medir); removeEventListener('pointermove', mover); removeEventListener('pointerdown', tocar); lienzo.remove(); };
}
