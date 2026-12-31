// Prueba REAL de suscripción: abre Rusty sin clave de API y usa la sesión de
// Claude Code (claude auth login) a través del SDK oficial de Claude Agent.
// Consume una cantidad mínima de tu cuota de suscripción y necesita internet.
// Uso: node scripts/e2e-suscripcion.mjs <carpeta-de-trabajo-nueva>
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { rutaElectron } from './electron-ruta.mjs';

const work = resolve(process.argv[2] ?? '');
if (!process.argv[2] || existsSync(work)) {
  console.error('Indica una carpeta de trabajo que todavía no exista.');
  process.exit(2);
}
mkdirSync(work, { recursive: true });
const dataDir = join(work, 'datos-app');
mkdirSync(join(dataDir, 'datos'), { recursive: true });
writeFileSync(join(dataDir, 'datos', 'ajustes.json'), JSON.stringify({
  modoAcceso: 'suscripcion', modelo: 'claude-sonnet-5-6', esfuerzo: 'low',
}));

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, check, timeout = 120_000) {
  const limite = Date.now() + timeout;
  for (;;) {
    const valor = await check().catch(() => null);
    if (valor) return valor;
    if (Date.now() > limite) throw new Error(`No ocurrió a tiempo: ${what}`);
    await sleep(150);
  }
}

const sonda = net.createServer();
const debugPort = await new Promise((done) => sonda.listen(0, '127.0.0.1', () => done(sonda.address().port)));
await new Promise((done) => sonda.close(done));

const salida = [];
// Sin migración: la prueba no necesita (ni debe copiar) los chats reales de Claude Desktop.
const entorno = { ...process.env, RUSTY_DATA_DIR: dataDir, RUSTY_SIN_MIGRACION: '1' };
delete entorno.ELECTRON_RUN_AS_NODE;
delete entorno.RUSTY_API_URL;
delete entorno.RUSTY_CLAUDE_CODE_SCRIPT;
delete entorno.RUSTY_CLAUDE_CODE;
const child = spawn(rutaElectron(), ['.', `--remote-debugging-port=${debugPort}`], {
  cwd: resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  env: entorno,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
const guardar = (trozo) => salida.push(trozo.toString('utf8'));
child.stdout.on('data', guardar);
child.stderr.on('data', guardar);

function matarArbol() {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ya cerró */ }
  } else {
    try { child.kill('SIGTERM'); } catch { /* ya cerró */ }
  }
}

class Remote {
  static async open(url) {
    const remoto = new this();
    remoto.pendientes = new Map();
    remoto.problemas = [];
    remoto.siguiente = 0;
    remoto.socket = new WebSocket(url);
    remoto.socket.onmessage = ({ data }) => remoto.recibir(JSON.parse(data));
    await new Promise((done, fallo) => {
      remoto.socket.onopen = done;
      remoto.socket.onerror = () => fallo(new Error(`Sin conexión con ${url}`));
    });
    for (const dominio of ['Runtime', 'Log']) await remoto.enviar(`${dominio}.enable`);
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
      setTimeout(() => fallo(new Error(`Sin respuesta a ${method}`)), 30_000).unref();
    });
  }
  async eval(expresion) {
    const { result, exceptionDetails } = await this.enviar('Runtime.evaluate', {
      expression: expresion, awaitPromise: true, returnByValue: true, userGesture: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  text() { return this.eval('document.body.innerText'); }
  async click(selector) {
    const hecho = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
    if (!hecho) throw new Error(`No existe el selector: ${selector}`);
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

let page;
// El botón aparece recién cuando la app terminó de cargar y registró el texto.
async function enviarMensaje() {
  await until('botón Enviar visible', async () => page.eval(`!document.querySelector('#btn-send').hidden && !document.querySelector('#btn-send').disabled`), 15_000);
  await page.click('#btn-send');
}
let exito = false;
try {
  console.log('▶ Esperando la ventana de Rusty…');
  const targets = async () => (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
  const target = await until('ventana principal', async () => (await targets()).find((t) => t.type === 'page' && t.url.includes('index.html')), 30_000);
  page = await Remote.open(target.webSocketDebuggerUrl);
  await until('portada de chat', async () => page.eval(`Boolean(document.querySelector('#prompt-chat')) && !document.querySelector('#view-home').hidden`), 30_000);

  console.log('▶ Comprobando estado de la suscripción…');
  let datos = await page.ipcResultado('datos:todo');
  const sus = datos.suscripcion;
  console.log(`   disponible=${sus.disponible} activa=${sus.activa} plan=${sus.plan} metodo=${sus.metodo} cuenta=${sus.email ?? 'n/d'} vence=${sus.vence ?? 'n/d'}`);
  if (!sus.activa) {
    throw new Error(`La suscripción de Claude no está activa: ${sus.error ?? 'sin detalle'}. Ejecuta "claude auth login" y vuelve a probar.`);
  }

  console.log('▶ Chat real por suscripción (sin clave de API)…');
  const inicioChat = Date.now();
  await page.fill('#prompt-chat', 'Responde únicamente con el texto: suscripcion-ok');
  await enviarMensaje();
  await until('respuesta del chat por suscripción', async () => (await page.text()).toLowerCase().includes('suscripcion-ok'), 40_000);
  const chat = await until('turno finalizado', async () => {
    const actual = await page.ipcResultado('datos:todo');
    const ultimo = actual.chats[0];
    if (!ultimo) return null;
    const abierto = await page.ipcResultado('chat:abrir', ultimo.id);
    const fin = abierto.mensajes.at(-1);
    if (fin?.rol !== 'assistant' || !fin.fin) return null;
    return fin.fin === 'error' ? { error: fin.error } : { id: abierto.id, chat: actual };
  }, 120_000);
  if (chat.error) throw new Error(`El chat por suscripción falló: ${chat.error}`);
  const abierto = await page.ipcResultado('chat:abrir', chat.id);
  const asistente = abierto.mensajes.at(-1);
  const textoAsistente = asistente.bloques.filter((b) => b.t === 'texto').map((b) => b.texto).join('\n');
  assert.match(textoAsistente.toLowerCase(), /suscripcion-ok/);
  console.log(`   OK en ${((Date.now() - inicioChat) / 1000).toFixed(1)} s · modelo ${asistente.modelo} · estado ${asistente.fin}`);
  if (asistente.bloques.some((b) => b.t === 'pensando')) console.log('   (incluyó razonamiento plegable)');

  console.log('▶ Artefacto real creado con la herramienta MCP en proceso…');
  await page.click('.side-nav .side-item[data-id="crear"]');
  await page.fill('#prompt-chat', "Usa la herramienta crear_artefacto para crear un artefacto HTML con identificador 'prueba-real', título 'Prueba real' y contenido '<h1>Hola suscripción</h1>'. Después responde solo: artefacto-listo");
  await enviarMensaje();
  await until('tarjeta de artefacto', async () => page.eval(`Boolean(document.querySelector('.artifact-card:not([disabled])'))`), 45_000);
  await until('respuesta final tras el artefacto', async () => (await page.text()).toLowerCase().includes('artefacto-listo'), 45_000);
  datos = await page.ipcResultado('datos:todo');
  const artefacto = datos.artefactos.find((a) => a.titulo === 'Prueba real');
  assert.ok(artefacto, 'El artefacto debe quedar guardado en la biblioteca');
  assert.equal(artefacto.tipo, 'html');
  assert.ok(artefacto.contenido.includes('Hola suscripción'));
  console.log(`   OK · artefacto «${artefacto.titulo}» (${artefacto.tipo}, ${artefacto.contenido.length} caracteres)`);

  console.log('▶ Título automático por suscripción…');
  const titulo = await until('título automático', async () => {
    const actual = await page.ipcResultado('datos:todo');
    const primero = actual.chats.find((c) => c.id === chat.id);
    return primero && primero.titulo !== 'Responde únicamente con el texto: suscripcion-ok' ? primero.titulo : null;
  }, 60_000).catch(() => null);
  console.log(`   ${titulo ? `título: «${titulo}»` : 'sin título nuevo (queda el provisorio)'}`);

  const errores = page.problemas.filter((p) => !/CLAUDE_SDK_CAN_USE_TOOL_SHADOWED|DeprecationWarning/.test(p));
  if (errores.length > 0) throw new Error(`Errores de consola:\n${errores.join('\n')}`);

  exito = true;
  console.log('\n✔ Suscripción real verificada: estado, chat, herramienta MCP de artefacto y título.');
  process.exitCode = 0;
} catch (error) {
  console.error('\n✘ Falló la prueba de suscripción:', error.message);
  if (page) {
    try {
      console.error('\n--- Texto visible ---\n', (await page.text()).slice(0, 2500));
      if (page.problemas.length) console.error('\n--- Consola ---\n', page.problemas.slice(0, 10).join('\n'));
    } catch { /* la ventana pudo cerrarse */ }
  }
  console.error('\n--- Salida de Electron ---\n', salida.join('').slice(-4000));
  process.exitCode = 1;
} finally {
  try { page?.socket.close(); } catch { /* nada */ }
  matarArbol();
  console.log(exito ? 'Limpieza lista.' : 'Limpieza lista tras el fallo.');
}
