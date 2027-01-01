// Lo que comparten las pruebas end-to-end: esperar, manejar una ventana por el protocolo de
// depuración de Chromium y cerrar los procesos que abrió la prueba.
import { execFileSync } from 'node:child_process';

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export async function until(what, check, timeout = 30_000) {
  const limite = Date.now() + timeout;
  for (;;) {
    const valor = await check().catch(() => null);
    if (valor) return valor;
    if (Date.now() > limite) throw new Error(`No ocurrió a tiempo: ${what}`);
    await sleep(50);
  }
}

export const sockets = [];

export function matarArbol(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch { /* ya cerró */ }
  } else {
    try { child.kill('SIGTERM'); } catch { /* ya cerró */ }
  }
}

export class Remote {
  static async open(url) {
    const remoto = new this();
    remoto.pendientes = new Map();
    remoto.problemas = [];
    remoto.siguiente = 0;
    remoto.socket = new WebSocket(url);
    sockets.push(remoto.socket);
    remoto.socket.onmessage = ({ data }) => remoto.recibir(JSON.parse(data));
    await new Promise((done, fallo) => {
      remoto.socket.onopen = done;
      remoto.socket.onerror = () => fallo(new Error(`Sin conexión con ${url}`));
    });
    for (const dominio of ['Runtime', 'Log', 'Page']) await remoto.enviar(`${dominio}.enable`);
    return remoto;
  }
  recibir({ id, method, params, result, error }) {
    if (id) {
      const pendiente = this.pendientes.get(id);
      if (!pendiente) return;
      this.pendientes.delete(id);
      if (error) pendiente.fallo(new Error(error.message));
      else pendiente.done(result);
    } else if (method === 'Runtime.exceptionThrown') {
      const d = params.exceptionDetails;
      this.problemas.push(d.exception?.description ?? d.text);
    } else if (method === 'Log.entryAdded' && params.entry.level === 'error') {
      this.problemas.push(params.entry.text);
    } else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      this.problemas.push(params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  }
  enviar(method, params = {}) {
    const id = ++this.siguiente;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((done, fallo) => {
      this.pendientes.set(id, { done, fallo });
      setTimeout(() => fallo(new Error(`Sin respuesta a ${method}`)), 20_000).unref();
    });
  }
  async eval(expresion) {
    const { result, exceptionDetails } = await this.enviar('Runtime.evaluate', {
      expression: expresion, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  // Ventanas hijas sin foco (Acerca de): evaluate sin userGesture/awaitPromise, que ahí se cuelga.
  async evalBasico(expresion) {
    const { result, exceptionDetails } = await this.enviar('Runtime.evaluate', { expression: expresion, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  text() {
    return this.eval('document.body.innerText');
  }
  see(texto, timeout) {
    return until(`ver «${texto}»`, async () => (await this.text()).includes(texto), timeout);
  }
  gone(texto, timeout) {
    return until(`dejar de ver «${texto}»`, async () => !(await this.text()).includes(texto), timeout);
  }
  async click(selector) {
    const hecho = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
    if (!hecho) throw new Error(`No existe el selector: ${selector}`);
  }
  // Con el mouse de verdad: para lo que depende de apretar y soltar, no solo del clic.
  async apretar(selector) {
    const punto = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!punto) throw new Error(`No existe el selector: ${selector}`);
    for (const type of ['mousePressed', 'mouseReleased']) await this.enviar('Input.dispatchMouseEvent', { type, ...punto, button: 'left', clickCount: 1 });
  }
  async clickTexto(selector, texto) {
    const hecho = await this.eval(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((n) => n.textContent.includes(${JSON.stringify(texto)})); if (!el) return false; el.click(); return true; })()`);
    if (!hecho) throw new Error(`No existe ${selector} con texto «${texto}»`);
  }
  async fill(selector, valor) {
    const hecho = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); el.value = ${JSON.stringify(valor)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    if (!hecho) throw new Error(`No existe el campo: ${selector}`);
  }
  async ipc(canal, valor) {
    return this.eval(`window.rusty.pedir(${JSON.stringify(canal)}, ${JSON.stringify(valor)})`);
  }
  async ipcResultado(canal, valor) {
    const respuesta = await this.ipc(canal, valor);
    if (respuesta?.error) throw new Error(respuesta.error);
    return respuesta?.resultado;
  }
}

// Iconos corridos del centro de su botón, o a otra altura que el texto que acompañan.
export const torcidos = (page) => page.eval(`(() => {
  const salida = [];
  const arriba = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
  const caja = (el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; };
  const quien = (el) => [el, el.parentElement].map((e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + [...e.classList].map((c) => '.' + c).join('')).reverse().join(' > ');
  for (const svg of arriba.querySelectorAll('svg')) {
    if (!svg.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || svg.closest('.markdown, .mascot, .mini-muestra, .greeting, [class*=ilustracion]')) continue;
    const dibujo = caja(svg.querySelector('use') ?? svg);
    if (!dibujo.w) continue;
    const boton = svg.closest('button, [role=button], a');
    const solo = boton && !boton.innerText?.trim() && boton.querySelectorAll('svg').length === 1 && boton.children.length === 1;
    if (solo) {
      const b = caja(boton);
      const [dx, dy] = [dibujo.x - b.x, dibujo.y - b.y];
      if (b.w <= 60 && Math.max(Math.abs(dx), Math.abs(dy)) > 1) salida.push('boton ' + quien(boton) + ' ' + (svg.querySelector('use')?.getAttribute('href') ?? '') + ' dx=' + dx.toFixed(1) + ' dy=' + dy.toFixed(1));
      continue;
    }
    const vecino = [svg.nextElementSibling, svg.previousElementSibling].find((e) => e && e.innerText?.trim() && getComputedStyle(e).display !== 'none');
    if (!vecino) continue;
    const rango = document.createRange(); rango.selectNodeContents(vecino);
    const linea = rango.getClientRects();
    if (new Set([...linea].map((r) => Math.round(r.bottom / 6))).size !== 1) continue; // varios renglones
    const dy = caja(svg).y - (linea[0].y + linea[0].height / 2);
    if (Math.abs(dy) > 1.25) salida.push('fila ' + quien(svg) + ' dy=' + dy.toFixed(1) + ' «' + vecino.innerText.trim().slice(0, 20) + '»');
  }
  return salida;
})()`);
