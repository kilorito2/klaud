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
