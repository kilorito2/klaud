// Prueba end-to-end real: abre Rusty en Electron contra una API falsa, un conector MCP
// falso y una CLI falsa de Claude Code. No usa la red ni los datos del usuario.
// Uso: node scripts/e2e.mjs <carpeta-de-trabajo-nueva>
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rutaElectron } from './electron-ruta.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const work = resolve(process.argv[2] ?? '');
if (!process.argv[2] || existsSync(work)) {
  console.error('Indica una carpeta de trabajo que todavía no exista.');
  process.exit(2);
}
mkdirSync(work, { recursive: true });
const capturas = process.env.E2E_CAPTURAS ? join(work, 'capturas') : null;
if (capturas) mkdirSync(capturas, { recursive: true });
const foto = async (remoto, nombre) => {
  if (!capturas) return;
  const { data } = await remoto.enviar('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(capturas, `${nombre}.png`), Buffer.from(data, 'base64'));
};

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, check, timeout = 30_000) {
  const limite = Date.now() + timeout;
  for (;;) {
    const valor = await check().catch(() => null);
    if (valor) return valor;
    if (Date.now() > limite) throw new Error(`No ocurrió a tiempo: ${what}`);
    await sleep(50);
  }
}

/* ---------- Escenario en disco ---------- */

const dataDir = join(work, 'datos-app');
mkdirSync(join(dataDir, 'datos'), { recursive: true });
// Esta prueba usa la API falsa: fija el acceso en clave de API para no tocar la suscripción real.
writeFileSync(join(dataDir, 'datos', 'ajustes.json'), JSON.stringify({ modoAcceso: 'api' }));
const espacio = join(work, 'proyecto');
mkdirSync(espacio, { recursive: true });
writeFileSync(join(espacio, 'nota.txt'), 'hola mundo\n');
try {
  execFileSync('git', ['init', '-q'], { cwd: espacio });
  execFileSync('git', ['config', 'user.email', 'prueba@example.com'], { cwd: espacio });
  execFileSync('git', ['config', 'user.name', 'Prueba'], { cwd: espacio });
  execFileSync('git', ['add', '.'], { cwd: espacio });
  execFileSync('git', ['commit', '-qm', 'inicial'], { cwd: espacio });
  writeFileSync(join(espacio, 'nota.txt'), 'hola mundo modificado\n');
} catch {
  console.warn('Aviso: git no está disponible; la prueba de Cambios verificará el aviso.');
}
// Carpeta del usuario falsa con una sesión previa de Claude Code para probar la importación.
const fakeHome = join(work, 'home');
mkdirSync(join(fakeHome, '.claude', 'projects', 'C--proyecto'), { recursive: true });
// Datos locales de Claude para la migración (instrucciones, Claude Desktop con un conector, etc.).
writeFileSync(join(fakeHome, '.claude', 'CLAUDE.md'), 'Instrucciones de prueba que vienen de Claude Code.\n');
// Ajustes de Claude Code (como los reales de este equipo): modelo opus → Opus 5.6 con esfuerzo Extra.
writeFileSync(join(fakeHome, '.claude', 'settings.json'), JSON.stringify({ model: 'opus', modelSettings: { 'claude-opus-5-6': { effortLevel: 'xhigh' } } }));
const fakeDesktopDir = join(fakeHome, 'Claude-Data', 'claude_test');
mkdirSync(fakeDesktopDir, { recursive: true });
// Solo la carpeta de trabajo de la prueba está confiada para Control remoto.
writeFileSync(join(fakeHome, '.claude.json'), JSON.stringify({ projects: { [espacio]: { hasTrustDialogAccepted: true } } }));
const sinConfiar = join(work, 'proyecto-sin-confiar');
mkdirSync(sinConfiar, { recursive: true });
const transcripcionFalsa = [
  { type: 'user', sessionId: 'sesion-importada-0001', cwd: espacio, message: { role: 'user', content: 'Sesión importada de prueba' } },
  { type: 'assistant', sessionId: 'sesion-importada-0001', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'Pensando la respuesta importada' }, { type: 'text', text: 'Respuesta importada visible' }] } },
  { type: 'assistant', sessionId: 'sesion-importada-0001', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tu_importada', name: 'Read', input: { file_path: 'nota.txt' } }] } },
  { type: 'user', sessionId: 'sesion-importada-0001', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_importada', content: 'Contenido importado de nota.txt' }] } },
  { type: 'assistant', sessionId: 'sesion-importada-0001', message: { role: 'assistant', content: [{ type: 'text', text: 'Fin de la sesión importada' }] } },
];
writeFileSync(
  join(fakeHome, '.claude', 'projects', 'C--proyecto', 'sesion-importada-0001.jsonl'),
  `${transcripcionFalsa.map((linea) => JSON.stringify(linea)).join('\n')}\n`,
);
// El índice del modo Código ya conoce la carpeta de trabajo (evita el diálogo nativo).
writeFileSync(
  join(dataDir, 'datos', 'codigo.json'),
  JSON.stringify({ preferencias: { modelo: '', esfuerzo: '', permisos: 'auto' }, carpetas: [espacio] }),
);

/* ---------- API falsa de Anthropic ---------- */

let peticiones = 0;
let contadorIds = 0;
const api = http.createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (trozo) => { cuerpo += trozo; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://x');
    const json = (estado, objeto) => {
      res.writeHead(estado, { 'content-type': 'application/json' });
      res.end(JSON.stringify(objeto));
    };
    if (req.method === 'GET' && url.pathname.endsWith('/v1/models')) {
      return json(200, {
        data: [{ type: 'model', id: 'claude-sonnet-5-6', display_name: 'Sonnet 5.6', created_at: '2026-01-01T00:00:00Z' }],
        has_more: false, first_id: 'claude-sonnet-5-6', last_id: 'claude-sonnet-5-6',
      });
    }
    if (req.method !== 'POST' || !url.pathname.endsWith('/v1/messages')) {
      return json(404, { type: 'error', error: { type: 'not_found_error', message: 'Ruta falsa desconocida' } });
    }
    peticiones += 1;
    let body;
    try {
      body = JSON.parse(cuerpo);
    } catch {
      return json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'JSON inválido' } });
    }
    const sistema = String(body.system ?? '');
    if (!body.stream) {
      const texto = sistema.includes('Escribe un título') ? 'Título de prueba' : `Respuesta de ${body.model}`;
      return json(200, {
        id: `msg_falso_${++contadorIds}`, type: 'message', role: 'assistant', model: body.model,
        content: [{ type: 'text', text: texto }], stop_reason: 'end_turn', stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 },
      });
    }
    const eventos = [];
    const mensajeBase = { type: 'message', id: `msg_falso_${++contadorIds}`, role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } };
    const texto = (contenido, parada = 'end_turn') => {
      const mitad = Math.ceil(contenido.length / 2);
      return [
        { type: 'message_start', message: mensajeBase },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: contenido.slice(0, mitad) } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: contenido.slice(mitad) } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: parada, stop_sequence: null }, usage: { output_tokens: 5 } },
        { type: 'message_stop' },
      ];
    };
    const herramienta = (nombre, entrada) => [
      { type: 'message_start', message: mensajeBase },
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_${++contadorIds}`, name: nombre, input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(entrada) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 8 } },
      { type: 'message_stop' },
    ];
    const aTexto = (contenido) => {
      if (typeof contenido === 'string') return contenido;
      if (!Array.isArray(contenido)) return '';
      return contenido.map((parte) => parte?.type === 'text' ? parte.text : parte?.type === 'tool_result' ? aTexto(parte.content) : '').join('');
    };
    const ultimo = body.messages.at(-1);
    const resultadoHerramienta = ultimo?.role === 'user' && Array.isArray(ultimo.content)
      ? ultimo.content.find((bloque) => bloque?.type === 'tool_result')
      : null;
    if (resultadoHerramienta) {
      const salida = aTexto(resultadoHerramienta.content);
      eventos.push(...texto(salida.includes('artefacto ya se muestra') ? 'Listo, creé el artefacto.' : `El conector dijo: ${salida}`));
    } else {
      const pedido = aTexto(ultimo?.content);
      if (pedido.includes('#artefacto')) {
        eventos.push(...herramienta('crear_artefacto', { identificador: 'demo', titulo: 'Demo', tipo: 'html', contenido: '<h1>Hola artefacto</h1>' }));
      } else if (pedido.includes('#mcp')) {
        eventos.push(...herramienta('mcp__falso__saludar', { nombre: 'Ana' }));
      } else {
        eventos.push(...texto('Hola, soy una respuesta de prueba.'));
      }
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    for (const evento of eventos) res.write(`event: ${evento.type}\ndata: ${JSON.stringify(evento)}\n\n`);
    res.end();
  });
});

const libre = (servidor) => new Promise((done) => servidor.listen(0, '127.0.0.1', () => done(servidor.address().port)));
const apiPort = await libre(api);
const apiUrl = `http://127.0.0.1:${apiPort}`;

const sonda = net.createServer();
const debugPort = await libre(sonda);
await new Promise((done) => sonda.close(done));

/* ---------- Lanzar Electron ---------- */

const fakeCli = join(root, 'scripts', 'fake-claude-cli.mjs');
const fakeMcp = join(root, 'scripts', 'fake-mcp.mjs');
const salida = [];
const entorno = {
  ...process.env,
  RUSTY_DATA_DIR: dataDir,
  RUSTY_API_URL: apiUrl,
  RUSTY_CLAUDE_CODE_SCRIPT: fakeCli,
  USERPROFILE: fakeHome,
  HOME: fakeHome,
  RUSTY_SIN_MIGRACION: '1',
  RUSTY_IMPORT_POLL_MS: '600000',
  RUSTY_CLAUDE_DESKTOP_DIR: fakeDesktopDir,
};
// El entorno del agente puede traer ELECTRON_RUN_AS_NODE=1, que impide abrir Electron como app.
delete entorno.ELECTRON_RUN_AS_NODE;
const child = spawn(rutaElectron(), [root, `--remote-debugging-port=${debugPort}`], {
  cwd: root,
  env: entorno,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
const guardarSalida = (trozo) => salida.push(trozo.toString('utf8'));
child.stdout.on('data', guardarSalida);
child.stderr.on('data', guardarSalida);

function matarArbol() {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch { /* ya cerró */ }
  } else {
    try { child.kill('SIGTERM'); } catch { /* ya cerró */ }
  }
}

const sockets = [];

class Remote {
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

const targets = async () => (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
const targetDe = async (fragmento, timeout = 20_000) =>
  until(`ventana ${fragmento}`, async () => (await targets()).find((t) => t.type === 'page' && t.url.includes(fragmento)), timeout);

const paso = (nombre) => console.log(`\n▶ ${nombre}`);
let page;
let exito = false;

try {
  paso('Carga inicial del modo Chat');
  const principal = await targetDe('index.html');
  page = await Remote.open(principal.webSocketDebuggerUrl);
  await until('portada de chat visible', async () => page.eval(`Boolean(document.querySelector('#prompt-chat')) && !document.querySelector('#view-home').hidden && getComputedStyle(document.querySelector('#view-home')).display !== 'none'`));
  await page.see('Artefactos recientes');
  await foto(page, '01-chat-inicio');

  paso('Clave de la API (validación contra /v1/models)');
  await page.ipcResultado('ajustes:clave', 'clave-de-prueba');
  await until('clave guardada', async () => (await page.ipcResultado('datos:todo')).ajustes.tieneClave === true);

  paso('Chat: streaming, título automático y respuesta visible');
  await page.fill('#prompt-chat', 'Hola');
  await page.click('#btn-send');
  await page.see('Hola, soy una respuesta de prueba.');
  await until('título automático en la barra lateral', async () =>
    page.eval(`document.querySelector('#list-recent').innerText.includes('Título de prueba')`));
  let todo = await page.ipcResultado('datos:todo');
  assert.equal(todo.chats.length, 1);
  assert.equal(todo.chats[0].titulo, 'Título de prueba');
  await foto(page, '02-chat-conversacion');

  paso('Artefacto: tool_use, tarjeta, panel con vista y cierre');
  await page.click('.side-nav .side-item[data-id="crear"]');
  await page.fill('#prompt-chat', '#artefacto');
  await page.click('#btn-send');
  await page.see('Listo, creé el artefacto.');
  await until('tarjeta de artefacto', async () => page.eval(`Boolean(document.querySelector('.artifact-card:not([disabled])'))`));
  await page.click('.artifact-card');
  await until('panel de artefacto abierto', async () => page.eval(`!document.querySelector('#artifact-panel').hidden && document.querySelector('#artifact-panel').innerText.includes('Demo')`));
  const srcArtefacto = await page.eval(`document.querySelector('#artifact-panel iframe')?.src ?? ''`);
  assert.ok(srcArtefacto.startsWith('artefacto://'), `El iframe del artefacto usa ${srcArtefacto}`);
  await sleep(500);
  await foto(page, '03-artefacto');
  await page.click('#artifact-panel button[title="Cerrar"]');
  await until('panel de artefacto cerrado', async () => page.eval(`document.querySelector('#artifact-panel').hidden === true`));

  paso('Conector MCP: configuración, descubrimiento de herramientas, permiso y llamada');
  const configMcp = JSON.stringify({ mcpServers: { falso: { command: process.execPath, args: [fakeMcp] } } });
  await page.ipcResultado('conectores:guardar', configMcp);
  await until('conector listo con herramientas', async () => {
    const datos = await page.ipcResultado('datos:todo');
    const servidor = datos.conectores.find((c) => c.nombre === 'falso');
    return servidor?.estado === 'lista' && servidor.herramientas.some((h) => h.nombre === 'saludar');
  });
  await page.click('.side-nav .side-item[data-id="crear"]');
  await page.fill('#prompt-chat', '#mcp');
  await page.click('#btn-send');
  await until('diálogo de permiso', async () => page.eval(`Boolean(document.querySelector('.permiso-dialog[open]'))`), 15_000);
  await page.see('saludar');
  await page.clickTexto('.permiso-dialog button', 'Permitir siempre');
  await page.see('El conector dijo: Hola, Ana desde MCP');
  await until('permiso recordado', async () => (await page.ipcResultado('datos:todo')).ajustes.mcpPermisos['falso:saludar'] === true);
  await page.click('.side-nav .side-item[data-id="plugins"]');
  await page.see('Conectores MCP');
  await page.see('Conectado');
  await page.see('saludar');
  await until('permisos en la página de plugins', async () => page.eval(`document.body.innerText.includes('Permisos recordados') && document.body.innerText.includes('falso · saludar')`));
  await foto(page, '04-conectores');
  // Página de Plugins con la estructura oficial: buscador, pestañas y Agregar.
  await until('plugins con barra oficial', async () => page.eval(`Boolean(document.querySelector('.plug-tabs')) && [...document.querySelectorAll('.plug-tab')].map((b) => b.innerText.trim()).join(',') === 'Todo,Conectores,Skills' && Boolean(document.querySelector('.plug-add')) && Boolean(document.querySelector('.plug-search input'))`));
  await page.clickTexto('.plug-tab', 'Skills');
  await until('pestaña Skills muestra herramientas integradas', async () => page.eval(`document.querySelector('.plug-tab[aria-selected="true"]')?.innerText.trim() === 'Skills' && document.querySelector('#view-page').innerText.includes('Herramientas integradas') && !document.querySelector('#view-page').innerText.includes('Conectores MCP')`));
  await page.clickTexto('.plug-tab', 'Conectores');
  await until('pestaña Conectores muestra MCP', async () => page.eval(`document.querySelector('#view-page').innerText.includes('Conectores MCP') && !document.querySelector('#view-page').innerText.includes('Herramientas integradas')`));
  await page.fill('.plug-search input', 'saludar');
  await until('el buscador de plugins filtra conectores', async () => page.eval(`[...document.querySelectorAll('.connector[data-buscar]')].some((e) => !e.hidden && e.innerText.includes('falso'))`));
  await page.fill('.plug-search input', '');
  await page.clickTexto('.plug-tab', 'Todo');
  await until('pestaña Todo muestra todo', async () => page.eval(`document.querySelector('#view-page').innerText.includes('Conectores MCP') && document.querySelector('#view-page').innerText.includes('Herramientas integradas')`));

  paso('Tareas programadas: crear, listar, ejecutar ahora y reprogramar');
  // En la barra oficial, Programadas vive en «Más» del modo Code.
  await page.click('.mode[data-mode="code"]');
  await until('modo Código para abrir Más', async () => page.eval(`document.body.dataset.modo === 'code'`));
  await page.click('#btn-more');
  await until('menú Más de Code con Programadas', async () => page.eval(`document.querySelector('#flyout-more').matches(':popover-open') && document.querySelector('#flyout-items').innerText.includes('Programadas')`));
  const masDeCode = await page.eval(`document.querySelector('#flyout-items').innerText`);
  assert.ok(masDeCode.includes('Programadas') && masDeCode.includes('Explorar') && !masDeCode.includes('Claude Duet'), masDeCode);
  await page.click('#flyout-items .side-item[data-id="programadas"]');
  await page.see('Nueva tarea');
  await page.clickTexto('#view-page button', 'Nueva tarea');
  await until('diálogo de tarea', async () => page.eval(`Boolean(document.querySelector('.tarea-dialog[open]'))`));
  const cuando = new Date(Date.now() + 3600_000).toISOString();
  await page.eval(`(() => {
    const d = document.querySelector('.tarea-dialog');
    const inputs = d.querySelectorAll('input.field');
    inputs[0].value = 'Resumen diario'; inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
    d.querySelector('textarea').value = 'Hazme un resumen del día'; d.querySelector('textarea').dispatchEvent(new Event('input', { bubbles: true }));
    inputs[1].value = ${JSON.stringify(new Date(Date.now() + 3600_000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16))};
    inputs[1].dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await page.click('.tarea-dialog button[type="submit"]');
  await page.see('Resumen diario');
  await foto(page, '05-programadas');
  await until('tarea guardada', async () => (await page.ipcResultado('datos:todo')).programadas.some((p) => p.nombre === 'Resumen diario'));
  await page.click('button[title="Ejecutar ahora"]');
  await until('chat creado por la tarea', async () => {
    const datos = await page.ipcResultado('datos:todo');
    return datos.chats.some((c) => c.titulo === '⏰ Resumen diario');
  });
  const chatTarea = await until('respuesta en el chat de la tarea', async () => {
    const datos = await page.ipcResultado('datos:todo');
    const chat = datos.chats.find((c) => c.titulo === '⏰ Resumen diario');
    if (!chat) return null;
    const abierto = await page.ipcResultado('chat:abrir', chat.id);
    const ultimo = abierto.mensajes.at(-1);
    return ultimo?.rol === 'assistant' && ultimo.fin === 'end_turn' ? abierto : null;
  });
  assert.ok(chatTarea.mensajes[0].texto.includes('resumen del día'));
  await until('tarea marcada como ejecutada', async () => {
    const t = (await page.ipcResultado('datos:todo')).programadas.find((p) => p.nombre === 'Resumen diario');
    return Boolean(t?.ultima) && !t.ultimoError && t.activa === false;
  });

  paso('Claude Duet: dos modelos en paralelo');
  await page.click('#btn-more');
  await page.click('#flyout-items .side-item[data-id="duet"]');
  await page.see('Iniciar dúo');
  await page.fill('.duet-form textarea', 'Compara dos enfoques');
  await page.clickTexto('.duet-form button', 'Iniciar dúo');
  await until('dos respuestas del dúo', async () => page.eval(`document.querySelectorAll('.duet-card').length === 2 && [...document.querySelectorAll('.duet-card')].every((c) => c.innerText.includes('Respuesta de'))`), 15_000);
  const modelosDuo = await page.eval(`[...document.querySelectorAll('.duet-card header')].map((h) => h.textContent)`);
  assert.notEqual(modelosDuo[0], modelosDuo[1], 'El dúo debe usar dos modelos distintos');
  await foto(page, '06-duet');

  paso('Modo Código: sesión real con CLI falsa, streaming, herramienta y resultado');
  await page.click('.mode[data-mode="code"]');
  await until('portada de Código visible', async () => page.eval(`document.querySelector('#code-home').hidden === false && document.body.dataset.modo === 'code'`));
  await page.see('Empezar desde cero');
  const portadaCode = await page.eval(`(() => {
    const visible = (selector) => { const el = document.querySelector(selector); return Boolean(el) && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0; };
    const t = document.querySelector('#code-title');
    return {
      titulo: t && !t.hidden && visible('#code-title') ? t.innerText.trim() : '',
      carpeta: document.querySelector('#code-folder-opt').innerText.replace(/\\s+/g, ' ').trim(),
      localVisible: visible('#code-local-opt'), permisosVisible: visible('#code-perm-opt'), sinAyuda: !document.querySelector('#code-hint'),
      mascota: Boolean(document.querySelector('#code-home .mascot')?.getClientRects().length),
      chevron: Boolean(document.querySelector('#code-folder-opt .chevron')?.getClientRects().length),
    };
  })()`);
  assert.ok(portadaCode.titulo.startsWith('Nueva sesión'), JSON.stringify(portadaCode));
  assert.ok(portadaCode.carpeta.includes('Empezar desde cero'), JSON.stringify(portadaCode));
  assert.equal(portadaCode.localVisible, true);
  assert.equal(portadaCode.permisosVisible, false);
  assert.equal(portadaCode.sinAyuda, true);
  assert.equal(portadaCode.mascota, true, 'El personaje pixelado debe ser un SVG real y visible');
  assert.equal(portadaCode.chevron, true, 'Los chevrones de las opciones de Code deben ser SVG reales');
  const prefsCode = await page.ipcResultado('datos:todo');
  assert.equal(prefsCode.codigo.preferencias.modelo, '', 'Rusty no debe tener preferencia propia guardada en la prueba');
  assert.equal(prefsCode.codigo.preferencias.modeloEfectivo, 'claude-opus-5-6');
  assert.equal(prefsCode.codigo.preferencias.esfuerzoEfectivo, 'xhigh');
  const etiquetaModelo = await page.eval(`document.querySelector('#code-model-opt').innerText.replace(/\\s+/g, ' ').trim()`);
  assert.ok(etiquetaModelo.includes('Opus 5.6') && etiquetaModelo.includes('Extra'), etiquetaModelo);
  const barraCode = await page.eval(`(() => {
    const visible = (selector) => { const el = document.querySelector(selector); return Boolean(el) && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0; };
    return {
      crear: visible('.side-nav .side-item[data-id="crear"]'), remoto: visible('#btn-remote'), nueva: visible('#btn-code-new'),
      recientes: visible('#btn-code-recent'), lista: visible('#code-list'), anillo: visible('#btn-usage'),
    };
  })()`);
  assert.equal(barraCode.crear, true);
  assert.equal(barraCode.remoto, false);
  assert.equal(barraCode.nueva, false);
  assert.equal(barraCode.recientes, true);
  assert.equal(barraCode.lista, true);
  assert.equal(barraCode.anillo, true);
  await until('aviso anterior oculto antes de la portada de Code', async () => page.eval(`!document.querySelector('#toast')?.matches(':popover-open')`), 12_000);
  await foto(page, '07-code-home');
  // Como en la oficial, la carpeta se elige del menú; antes se muestra «Empezar desde cero».
  await page.click('#code-folder-opt');
  await until('menú de carpetas de Code', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('proyecto')`));
  await page.clickTexto('#menu button', 'proyecto');
  await until('carpeta elegida', async () => page.eval(`document.querySelector('#code-folder-opt').innerText.includes('proyecto')`));
  await page.fill('#prompt-code', 'edita el archivo');
  await page.click('#code-send');
  await page.see('Trabajando en la tarea.');
  await page.see('Hecho. Cambié el archivo.');
  await until('sesión de código en la barra lateral', async () => page.eval(`document.querySelector('#code-list').innerText.includes('edita el archivo')`));
  await until('bloques de herramienta', async () => page.eval(`document.querySelectorAll('#code-messages .step').length >= 1 && document.querySelector('#code-messages').innerText.includes('Leyó un archivo')`));
  todo = await page.ipcResultado('datos:todo');
  assert.equal(todo.codigo.sesiones.length, 1);
  assert.equal(todo.codigo.sesiones[0].carpeta, espacio);
  const idSesion = todo.codigo.sesiones[0].id;
  const sesionGuardada = await page.ipcResultado('codigo:abrir', idSesion);
  assert.match(String(sesionGuardada.cliId), /^[0-9a-f-]{36}$/);
  assert.equal(sesionGuardada.mensajes.at(-1).fin, 'listo');
  assert.equal(sesionGuardada.mensajes.at(-1).costo, 0.0123);
  await foto(page, '08-code-sesion');

  paso('Panel de Código: Archivos, Terminal, Cambios y Navegador');
  await page.click('#btn-panel');
  await until('panel abierto en Archivos', async () => page.eval(`!document.querySelector('#code-panel').hidden && document.querySelector('#code-panel').innerText.includes('Archivos')`));
  await page.see('nota.txt');
  await foto(page, '09-code-panel-archivos');
  await page.clickTexto('#code-panel .file-row', 'nota.txt');
  await page.see('hola mundo modificado');
  await page.clickTexto('#code-panel .tab', 'Terminal');
  await page.fill('.terminal-input input', 'echo hola-desde-terminal');
  await page.eval(`(() => { const el = document.querySelector('.terminal-input input'); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await page.see('hola-desde-terminal');
  await page.see('listo');
  await page.clickTexto('#code-panel .tab', 'Cambios');
  await until('cambios de Git', async () => page.eval(`document.querySelector('#code-panel').innerText.includes('nota.txt') && (document.querySelector('#code-panel').innerText.includes(' M nota.txt') || document.querySelector('#code-panel').innerText.includes('no es un repositorio'))`), 15_000);
  await foto(page, '10-code-panel-cambios');
  await page.clickTexto('#code-panel .tab', 'Navegador');
  await until('navegador integrado', async () => page.eval(`Boolean(document.querySelector('#code-panel iframe.code-browser'))`));
  await page.click('#code-panel button[title="Cerrar panel"]');
  await until('panel cerrado', async () => page.eval(`document.querySelector('#code-panel').hidden === true`));

  paso('Modo Código: error controlado de la CLI y nueva sesión');
  await page.click('#btn-code-new');
  await until('portada de Código de nuevo', async () => page.eval(`document.querySelector('#code-home').hidden === false`));
  await page.fill('#prompt-code', 'esta tarea falla');
  await page.click('#code-send');
  await page.see('No pude completar la tarea.');
  await until('mensaje de error visible', async () => page.eval(`Boolean(document.querySelector('#code-messages .ending.error'))`));
  todo = await page.ipcResultado('datos:todo');
  assert.equal(todo.codigo.sesiones.length, 2);
  const sesionFallo = (await page.ipcResultado('codigo:todo')).sesiones.find((s) => s.titulo.startsWith('esta tarea falla'));
  assert.ok(sesionFallo, 'La sesión fallida debe quedar listada');

  paso('Importar sesiones de la CLI de Claude Code');
  const importado = await page.ipcResultado('codigo:importar');
  assert.equal(importado.importadas, 1, JSON.stringify(importado));
  await until('sesión importada en la barra lateral', async () => page.eval(`document.querySelector('#code-list').innerText.includes('Sesión importada de prueba')`));
  todo = await page.ipcResultado('datos:todo');
  assert.ok(todo.codigo.sesiones.some((s) => s.titulo === 'Sesión importada de prueba' && s.importada));
  const importada = todo.codigo.sesiones.find((s) => s.titulo === 'Sesión importada de prueba');
  const conHistorial = await page.ipcResultado('codigo:abrir', importada.id);
  assert.equal(conHistorial.mensajes[0].rol, 'user');
  assert.equal(conHistorial.mensajes[0].texto, 'Sesión importada de prueba');
  const bloquesImportados = conHistorial.mensajes.flatMap((m) => m.bloques ?? []);
  assert.ok(bloquesImportados.some((b) => b.t === 'pensando' && b.texto.includes('Pensando la respuesta importada')));
  assert.ok(bloquesImportados.some((b) => b.t === 'texto' && b.texto.includes('Respuesta importada visible')));
  assert.ok(bloquesImportados.some((b) => b.t === 'herramienta' && b.nombre === 'Read' && b.resultado?.salida.includes('Contenido importado de nota.txt')));
  assert.ok(bloquesImportados.some((b) => b.t === 'texto' && b.texto.includes('Fin de la sesión importada')));

  paso('Terminales en vivo: aparece sola, se sigue, pide permiso y se cierra');
  const idViva = '11111111-2222-4333-8444-555555555555';
  const carpetaRegistro = join(fakeHome, '.claude', 'sessions');
  const registro = join(carpetaRegistro, `${process.pid}.json`);
  const transcripcion = join(fakeHome, '.claude', 'projects', 'C--proyecto', `${idViva}.jsonl`);
  mkdirSync(carpetaRegistro, { recursive: true });
  // Mismo registro que escribe la CLI real; el pid es el de esta prueba, que está vivo.
  const registrar = (extra) => writeFileSync(registro, JSON.stringify({
    pid: process.pid, sessionId: idViva, cwd: espacio, startedAt: Date.now(), kind: 'interactive', entrypoint: 'cli',
    name: 'proyecto-7f', status: 'idle', bridgeSessionId: 'session_viva1', ...extra,
  }));
  const anotar = (type, content) => appendFileSync(transcripcion, `${JSON.stringify({ type, sessionId: idViva, cwd: espacio, message: { role: type, content } })}\n`);
  const enPantalla = (texto) => page.eval(`document.querySelector('#code-messages').innerText.includes(${JSON.stringify(texto)})`);
  const tira = () => page.eval(`document.querySelector('.code-viva:not([hidden])')?.innerText ?? ''`);
  // Con algo a medio escribir no se cambia de pantalla.
  await page.fill('#prompt-code', 'borrador sin enviar');
  registrar();
  await until('aviso sin cambiar de pantalla', async () => page.eval(`document.body.innerText.includes('Se abrió Claude Code en una terminal')`), 10_000);
  assert.equal(await tira(), '');
  await page.fill('#prompt-code', '');
  rmSync(registro);
  await until('terminal sin mensajes fuera de la lista', async () => (await page.ipcResultado('codigo:todo')).sesiones.every((x) => !x.viva && x.titulo !== 'proyecto-7f'), 10_000);
  registrar();
  await until('la sesión se abre sola', async () => (await tira()).includes('En vivo en tu terminal'), 10_000);
  anotar('user', 'hola desde la terminal');
  registrar({ status: 'busy', name: 'Saludo inicial' });
  await until('mensaje de la terminal en vivo', async () => (await enPantalla('hola desde la terminal')) && (await enPantalla('Trabajando…')), 10_000);
  await until('nombre actualizado', async () => page.eval(`document.querySelector('#code-list').innerText.includes('Saludo inicial')`), 10_000);
  anotar('assistant', [{ type: 'text', text: 'respuesta en vivo' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }]);
  registrar({ status: 'waiting', waitingFor: 'permission prompt', name: 'Saludo inicial' });
  await until('permiso visible con lo que se aprueba', async () => { const t = await tira(); return t.includes('Bash') && t.includes('npm test') && t.includes('Permitir') && t.includes('Rechazar'); }, 10_000);
  await foto(page, '13-terminal-en-vivo');
  const vivaId = (await page.ipcResultado('codigo:todo')).sesiones.find((x) => x.viva).id;
  assert.match((await page.ipc('codigo:enviar', { id: vivaId, texto: '1' })).error ?? '', /espera una respuesta/, 'Un mensaje no puede contestar un permiso');
  assert.match((await page.ipc('codigo:responder', { id: vivaId, herramienta: 'otra', permitir: true })).error ?? '', /ya no está pendiente/);
  // Dos herramientas pendientes: no se sabe cuál se aprueba, así que se manda a la terminal.
  anotar('assistant', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'otro' } }]);
  await until('permiso ambiguo sin botones', async () => { const t = await tira(); return t.includes('contestá en la terminal') && !t.includes('Permitir'); }, 10_000);
  // Un menú abierto en la terminal (/model): se avisa y no se escribe, para no elegir una opción.
  registrar({ status: 'waiting', waitingFor: 'dialog open', name: 'Saludo inicial' });
  await until('menú abierto avisado', async () => (await tira()).includes('un menú con opciones'), 10_000);
  assert.match((await page.ipc('codigo:enviar', { id: vivaId, texto: 'hola' })).error ?? '', /espera una respuesta/);
  rmSync(registro);
  await until('sesión terminada, historial conservado', async () => (await tira()) === '' && (await enPantalla('respuesta en vivo')), 10_000);

  paso('Control remoto de Claude Code: confianza, servidor, sesión activa y enlace');
  const rechazado = await page.ipc('remoto:iniciar', { carpeta: sinConfiar });
  assert.match(rechazado.error ?? '', /no confía en esa carpeta/, JSON.stringify(rechazado));
  await page.click('#btn-remote');
  await until('diálogo de Control remoto', async () => page.eval(`Boolean(document.querySelector('.remote-dialog[open]'))`));
  await page.see('Abrir en Rusty cada sesión que inicie en una terminal');
  assert.equal(await page.eval(`[...document.querySelectorAll('.remote-dialog button')].some((b) => /terminal/i.test(b.innerText))`), false, 'El panel no crea terminales');
  // Servidor en segundo plano.
  await page.click('.remote-servidor > summary');
  await until('carpeta confiada detectada', async () => page.eval(`document.querySelector('.remote-dialog').innerText.includes('Carpeta confiada por Claude Code')`), 10_000);
  await foto(page, '13-control-remoto');
  // Reconectar: bloquea lo que la CLI no acepta junto con --continue y explica el fallo si no hay qué retomar.
  await page.click('.remote-form .remote-check input');
  assert.equal(await page.eval(`[...document.querySelectorAll('.remote-dialog .remote-form select, .remote-dialog .remote-form input[type=number]')].filter((c) => c.disabled).length`), 2);
  await page.clickTexto('.remote-dialog .remote-form button', 'Activar control remoto');
  await until('fallo de reconexión explicado', async () => page.eval(`document.querySelector('.remote-dialog .remote-server .form-error')?.innerText.includes('No se pudo reconectar')`), 15_000);
  await until('servidor fallido cerrado', async () => (await page.ipcResultado('remoto:ver')).servidores.every((s) => !s.activo), 15_000);
  await page.click('.remote-form .remote-check input');
  await page.clickTexto('.remote-dialog .remote-form button', 'Activar control remoto');
  await until('servidor conectado con enlace', async () => {
    const actual = await page.ipcResultado('remoto:ver');
    return actual.servidores.some((s) => s.activo && s.estado === 'conectado' && /claude\.ai\/code\/session_/.test(s.enlaceSesion ?? ''));
  }, 15_000);
  await until('el diálogo muestra el servidor conectado', async () => page.eval(`document.querySelector('.remote-dialog').innerText.includes('Conectado') && document.querySelector('.remote-dialog').innerText.includes('Abrir en claude.ai/code')`), 10_000);
  const remoto = await page.ipcResultado('remoto:ver');
  const servidor = remoto.servidores.find((s) => s.activo);
  assert.ok(servidor, JSON.stringify(remoto));
  assert.equal(servidor.carpeta, espacio);
  assert.equal(servidor.estado, 'conectado');
  assert.match(servidor.enlaceSesion, /^https:\/\/claude\.ai\/code\/session_fake\d+$/);
  assert.ok(remoto.sesiones.some((s) => s.deRusty && s.url === servidor.enlaceSesion), 'La sesión conectada debe figurar como activa');
  await page.see('Sesiones activas en este equipo');
  await page.clickTexto('.remote-dialog .remote-server .remote-actions button', 'Detener');
  await until('servidor detenido', async () => (await page.ipcResultado('remoto:ver')).servidores.every((s) => !s.activo), 15_000);
  assert.deepEqual((await page.ipcResultado('remoto:ver')).sesiones, [], 'Un servidor detenido no puede figurar como sesión activa');
  await until('el diálogo ya no muestra sesiones activas', async () => page.eval(`document.querySelector('.remote-dialog').innerText.includes('No hay sesiones remotas activas')`), 10_000);
  // Con una sesión previa, reconectar funciona y el estado sigue los cortes de red.
  await page.click('.remote-form .remote-check input');
  await page.clickTexto('.remote-dialog .remote-form button', 'Activar control remoto');
  const estadoServidor = async () => (await page.ipcResultado('remoto:ver')).servidores.find((s) => s.activo)?.estado;
  await until('reconexión en curso visible', async () => (await estadoServidor()) === 'reconectando', 15_000);
  await until('servidor reconectado', async () => (await estadoServidor()) === 'conectado', 15_000);
  await page.clickTexto('.remote-dialog .remote-server .remote-actions button', 'Detener');
  await until('servidor reenganchado detenido', async () => (await page.ipcResultado('remoto:ver')).servidores.every((s) => !s.activo), 15_000);
  await page.click('.remote-dialog button[title="Cerrar"]');
  await until('diálogo de Control remoto cerrado', async () => page.eval(`!document.querySelector('.remote-dialog[open]')`));

  paso('Uso del plan: popover del modo Código y panel en Configuración');
  await page.click('#btn-usage');
  await until('popover de Uso', async () => page.eval(`Boolean(document.querySelector('.usage-pop'))`));
  const textoPopover = await page.eval(`document.querySelector('.usage-pop').innerText`);
  assert.ok(textoPopover.includes('Límites de uso del plan') && textoPopover.includes('Límite de 5 horas') && textoPopover.includes('8%'), textoPopover);
  assert.ok(textoPopover.includes('Semanal · todos los modelos') && textoPopover.includes('6%'), textoPopover);
  assert.equal(await page.eval(`document.querySelector('#btn-usage').getAttribute('aria-expanded')`), 'true');
  await foto(page, '14-uso-popover');
  // «Actualizar» trae los límites del momento, incluidos los semanales por modelo.
  const usoFalso = (valores) => writeFileSync(join(fakeHome, 'uso-falso.json'), JSON.stringify(valores));
  const popover = () => page.eval(`document.querySelector('.usage-pop').innerText`);
  const actualizarUso = async () => {
    await until('botón Actualizar listo', async () => page.eval(`document.querySelector('.uso-pop-pie button')?.disabled === false`));
    await page.clickTexto('.usage-pop button', 'Actualizar');
  };
  usoFalso({ horas: 42, semana: 100, opus: 17 });
  await actualizarUso();
  await until('límites actualizados', async () => { const t = await popover(); return t.includes('42%') && t.includes('Semanal · Opus') && t.includes('17%') && t.includes('Límite alcanzado') && t.includes('Actualizado recién'); });
  assert.equal(await page.eval(`document.querySelector('#btn-usage').title`), 'Uso: 42% del límite de 5 horas');
  // Si la consulta falla, se dice y se conserva el último dato con su antigüedad.
  usoFalso({ error: 'Falla de prueba' });
  await actualizarUso();
  await until('fallo de la consulta visible', async () => { const t = await popover(); return t.includes('No se pudo actualizar') && t.includes('Falla de prueba') && t.includes('42%'); });
  // Una ventana que ya terminó no muestra su porcentaje viejo.
  usoFalso({ horas: 42, reinicioHoras: -1 });
  await actualizarUso();
  await until('ventana vencida sin porcentaje', async () => { const t = await popover(); return t.includes('Se restableció') && t.includes('—') && !t.includes('42%'); });
  assert.equal(await page.eval(`document.querySelector('#btn-usage').title`), 'Uso: sin datos actuales');
  usoFalso({});
  await actualizarUso();
  await until('límites normales otra vez', async () => { const t = await popover(); return t.includes('8%') && t.includes('6%') && !t.includes('No se pudo actualizar'); });
  await page.clickTexto('.usage-pop button', 'Ver todo');
  await until('Configuración abierta en Uso', async () => page.eval(`Boolean(document.querySelector('.cfg-dialog[open]')) && document.querySelector('.cfg-lateral .cfg-nav-item.activo')?.innerText.includes('Uso')`));
  assert.equal(await page.eval(`document.querySelectorAll('.cfg-lateral .cfg-nav-item').length`), 12);
  const textoUso = await page.eval(`document.querySelector('.cfg-pane').innerText`);
  assert.ok(textoUso.includes('Límites de uso del plan') && textoUso.includes('Sesión actual') && textoUso.includes('8% usado'), textoUso);
  assert.ok(textoUso.includes('Límites semanales') && textoUso.includes('Todos los modelos') && textoUso.includes('6% usado'), textoUso);
  await foto(page, '14-uso-del-plan');
  await page.click('.cfg-dialog button[title="Cerrar"]');
  await until('Configuración cerrada', async () => page.eval(`!document.querySelector('.cfg-dialog[open]')`));

  paso('Ventana rápida: atajo global alternativo (se abre por IPC) y envío al chat');
  await page.ipcResultado('ventana:rapida');
  const rapidaTarget = await targetDe('rapida.html');
  const rapida = await Remote.open(rapidaTarget.webSocketDebuggerUrl);
  await until('campo de la ventana rápida', async () => rapida.eval(`Boolean(document.querySelector('#quick-text'))`));
  await rapida.fill('#quick-text', 'Pregunta rápida de prueba');
  await rapida.click('#quick-send');
  await until('chat abierto en la ventana principal', async () => page.eval(`document.body.innerText.includes('Pregunta rápida de prueba') && document.body.innerText.includes('Hola, soy una respuesta de prueba.') && document.body.dataset.modo === 'chat'`), 20_000);
  const campoRapido = await until('ventana rápida limpia tras enviar', async () => (await rapida.eval(`document.querySelector('#quick-text').value`)) === '' ? 'vacío' : null);
  assert.equal(campoRapido, 'vacío');

  paso('Ventana Acerca de: nativa 306×421, versión, actualizaciones y cierre');
  const infoAcerca = await page.ipc('ventana:acerca');
  assert.equal(infoAcerca.titulo, 'Acerca de Claude');
  // Con escala fraccionaria Windows redondea a píxeles físicos: al 150 % da 307×423.
  assert.ok(Math.abs(infoAcerca.ancho - 306) <= 2 && Math.abs(infoAcerca.alto - 421) <= 2, JSON.stringify(infoAcerca));
  assert.equal(infoAcerca.abierta, true);
  const acercaTarget = await targetDe('acerca.html');
  const acerca = await Remote.open(acercaTarget.webSocketDebuggerUrl);
  await until('versión de Rusty en Acerca de', async () => acerca.evalBasico(`document.querySelector('#version')?.innerText.includes('Versión 0.1.0')`));
  const textoAcerca = await acerca.evalBasico('document.body.innerText');
  for (const t of ['Claude', 'Buscar actualizaciones…', 'Ayuda de Claude', 'Obtener soporte', 'Copia local de Rusty']) assert.ok(textoAcerca.includes(t), textoAcerca);
  await foto(acerca, '30-acerca-de');
  await acerca.evalBasico(`document.querySelector('#buscar').click()`);
  const estadoBuscando = await acerca.evalBasico(`document.querySelector('#estado').innerText`);
  assert.ok(estadoBuscando.includes('Buscando la última versión'), estadoBuscando);
  await until('estado de actualización honesto', async () => (await acerca.evalBasico('document.body.innerText')).includes('no tiene actualizador automático'));
  assert.deepEqual(acerca.problemas, [], acerca.problemas.join(' | '));
  await acerca.evalBasico('window.acerca.cerrar()');
  await until('ventana Acerca de cerrada', async () => !(await targets()).some((t) => /acerca\.html/.test(t.url)));

  paso('Menú del perfil: diseño oficial, Ayuda, comentarios y cierre de sesión');
  // Que no quede un aviso de pasos anteriores tapando la captura del menú.
  await until('aviso anterior oculto antes del perfil', async () => page.eval(`!document.querySelector('#toast')?.matches(':popover-open')`), 12_000);
  const pieChat = await page.eval(`(() => {
    const visible = (el) => Boolean(el) && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
    return { dispositivosVisible: visible(document.querySelector('#btn-devices')), anilloVisibleEnChat: visible(document.querySelector('#btn-usage')) };
  })()`);
  assert.equal(pieChat.dispositivosVisible, true);
  assert.equal(pieChat.anilloVisibleEnChat, false);
  const barraClaude = await page.eval(`(() => {
    const nav = document.querySelector('#nav-items');
    return {
      programa: Boolean(document.querySelector('.side-nav .side-item[data-id="programadas"]')),
      acciones: [...nav.querySelectorAll('.side-action')].map((b) => b.title),
      items: [...nav.querySelectorAll('.side-item')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim()),
    };
  })()`);
  assert.equal(barraClaude.programa, false);
  assert.deepEqual(barraClaude.acciones, ['Crear proyecto', 'Nuevo desde una plantilla']);
  assert.ok(barraClaude.items.some((t) => t.includes('Explorar')) && barraClaude.items.some((t) => t.includes('Plugins')), barraClaude.items.join(' | '));
  // El botón de plantilla abre el menú oficial con sus nombres y orden.
  await page.click('.side-action[title="Nuevo desde una plantilla"]');
  await until('menú oficial de plantillas', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Documentos') && document.querySelector('#menu').innerText.includes('Webflow Home · Webflow') && document.querySelector('#menu').innerText.includes('Fijar en la barra lateral')`));
  const plantillasMenu = await page.eval(`[...document.querySelectorAll('#menu button')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim())`);
  for (const etiqueta of ['Documentos', 'Diapositivas', 'Diseño', 'Hoja de cálculo', 'Datos', 'Pizarra', '3D Builds Beta', 'Webflow Home · Webflow', 'WeWeb', 'Tarea programada', 'Agregar plugins interactivos', 'Fijar en la barra lateral']) {
    assert.ok(plantillasMenu.some((t) => t.includes(etiqueta)), `Falta la plantilla «${etiqueta}»: ${plantillasMenu.join(' | ')}`);
  }
  await foto(page, '25-plantillas');
  await page.clickTexto('#menu button', 'Documentos');
  await until('plantilla Documentos precarga el pedido', async () => page.eval(`document.querySelector('#view-home').hidden === false && document.querySelector('#prompt-chat').value.includes('documento en un artefacto')`));
  await page.eval(`(() => { const c = document.querySelector('#prompt-chat'); c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  // El botón + de Proyectos abre el diálogo «Nuevo proyecto» con el diseño oficial.
  await page.click('.side-action[title="Crear proyecto"]');
  await until('diálogo oficial de Nuevo proyecto', async () => page.eval(`Boolean(document.querySelector('.proyecto-dialog[open]')) && document.querySelector('.proyecto-dialog').innerText.includes('¿En qué quieres trabajar?') && document.querySelector('.proyecto-dialog').innerText.includes('Suelta archivos o carpetas')`));
  const proyectoDialogo = await page.eval(`(() => {
    const d = document.querySelector('.proyecto-dialog');
    return {
      ancho: Math.round(d.getBoundingClientRect().width),
      nombrePlaceholder: d.querySelector('.proj-nombre')?.placeholder ?? '',
      trabajoPlaceholder: d.querySelector('.proj-trabajo')?.placeholder ?? '',
      tieneIcono: Boolean(d.querySelector('.proj-input-icon svg')),
      botones: [...d.querySelectorAll('.dialog-foot button')].map((b) => b.innerText.trim()),
    };
  })()`);
  assert.equal(proyectoDialogo.ancho, 520);
  assert.equal(proyectoDialogo.nombrePlaceholder, 'Rendimiento de la API');
  assert.equal(proyectoDialogo.trabajoPlaceholder, 'Finaliza el plan de lanzamiento del T3');
  assert.equal(proyectoDialogo.tieneIcono, true);
  assert.deepEqual(proyectoDialogo.botones, ['Cancelar', 'Crear proyecto']);
  await foto(page, '24-nuevo-proyecto');
  await page.fill('.proyecto-dialog .proj-nombre', 'Proyecto de prueba de interfaz');
  await page.fill('.proyecto-dialog .proj-trabajo', 'Contexto de prueba del proyecto');
  await page.clickTexto('.proyecto-dialog .dialog-foot button', 'Crear proyecto');
  await until('proyecto creado desde el diálogo', async () => {
    const datos = await page.ipcResultado('datos:todo');
    return datos.proyectos.some((p) => p.nombre === 'Proyecto de prueba de interfaz' && String(p.instrucciones).includes('Contexto de prueba del proyecto'));
  });
  await until('navegación al proyecto creado', async () => page.eval(`document.body.innerText.includes('Proyecto de prueba de interfaz') && document.body.innerText.includes('Instrucciones')`));
  // Editar proyecto usa el mismo modal oficial, precargado.
  await page.click('#view-page button[title="Más opciones"]');
  await until('menú del proyecto', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Editar…')`));
  await page.clickTexto('#menu button', 'Editar');
  await until('diálogo Editar proyecto', async () => page.eval(`Boolean(document.querySelector('.proyecto-dialog[open]')) && document.querySelector('.proyecto-dialog h2')?.innerText === 'Editar proyecto' && document.querySelector('.proyecto-dialog .proj-nombre')?.value === 'Proyecto de prueba de interfaz' && document.querySelector('.proyecto-dialog .proj-trabajo')?.value.includes('Contexto de prueba')`));
  await until('botón Guardar del proyecto', async () => page.eval(`document.querySelector('.proyecto-dialog .dialog-foot .btn-light')?.innerText === 'Guardar'`));
  await page.fill('.proyecto-dialog .proj-nombre', 'Proyecto de prueba editado');
  await page.clickTexto('.proyecto-dialog .dialog-foot button', 'Guardar');
  await until('proyecto editado', async () => {
    const datos = await page.ipcResultado('datos:todo');
    return datos.proyectos.some((p) => p.nombre === 'Proyecto de prueba editado' && String(p.instrucciones).includes('Contexto de prueba del proyecto'));
  });
  // Página Proyectos con la estructura oficial: lupa, orden, menú y Nuevo proyecto.
  await page.click('.side-nav .side-item[data-id="proyectos"]');
  await until('página Proyectos oficial', async () => page.eval(`document.querySelector('#view-page h1')?.innerText === 'Proyectos' && Boolean(document.querySelector('#view-page button[title="Buscar proyectos"]')) && Boolean(document.querySelector('#view-page button[title="Ordenar proyectos"]')) && Boolean(document.querySelector('#view-page button[title="Más opciones"]')) && document.querySelector('#view-page .page-actions .btn-light')?.innerText === 'Nuevo proyecto'`));
  await until('tarjetas de proyectos visibles', async () => page.eval(`[...document.querySelectorAll('#view-page .card[data-buscar]')].some((e) => e.innerText.includes('Proyecto de prueba editado'))`));
  await foto(page, '28-proyectos');
  await page.click('#view-page button[title="Buscar proyectos"]');
  await until('buscador de proyectos abierto', async () => page.eval(`Boolean(document.querySelector('.proj-search input'))`));
  await page.fill('.proj-search input', 'Prueba editado');
  await until('el buscador de proyectos filtra', async () => page.eval(`(() => { const visibles = [...document.querySelectorAll('#view-page .card[data-buscar]')].filter((e) => !e.hidden); return visibles.length >= 1 && visibles.every((e) => (e.dataset.buscar || '').toLowerCase().includes('prueba editado')); })()`));
  await page.fill('.proj-search input', 'no-existe-zzz');
  await until('estado sin resultados en Proyectos', async () => page.eval(`[...document.querySelectorAll('#view-page .card[data-buscar]')].every((e) => e.hidden) && !document.querySelector('.proj-sin-resultados')?.hidden`));
  await page.fill('.proj-search input', '');
  await page.click('#view-page button[title="Ordenar proyectos"]');
  await until('menú de orden de proyectos', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Nombre (A–Z)')`));
  await page.clickTexto('#menu button', 'Nombre (A–Z)');
  await until('proyectos ordenados por nombre', async () => page.eval(`(() => { const b = document.querySelector('#view-page button[title="Ordenar proyectos"]'); const t = [...document.querySelectorAll('#view-page .card[data-buscar] b')].map((e) => e.innerText); return Boolean(b) && b.dataset.orden === 'nombre' && t.length >= 1 && [...t].sort((a, c) => a.localeCompare(c, 'es', { sensitivity: 'base' })).every((v, i) => v === t[i]); })()`));
  await page.click('#view-page button[title="Buscar proyectos"]');
  await page.click('#btn-profile');
  await until('menú del perfil abierto', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Configuración')`));
  const menuPerfil = await page.eval(`(() => {
    const m = document.querySelector('#menu');
    const r = m.getBoundingClientRect();
    const botones = [...m.querySelectorAll('button')];
    return {
      ancho: Math.round(r.width),
      fondo: getComputedStyle(m).backgroundColor,
      items: botones.map((b) => b.innerText.replace(/\\s+/g, ' ').trim()),
      atajo: m.querySelector('.menu-shortcut')?.innerText.trim() ?? '',
      correo: m.querySelector('.menu-cuenta')?.innerText.trim() ?? '',
      iconos: botones.filter((b) => b.querySelector('svg')).length,
      expandido: document.querySelector('#btn-profile').getAttribute('aria-expanded'),
    };
  })()`);
  assert.equal(menuPerfil.ancho, 272);
  assert.equal(menuPerfil.fondo, 'rgb(48, 48, 48)');
  assert.equal(menuPerfil.atajo, 'Ctrl+,');
  assert.equal(menuPerfil.correo, 'pruebas@example.com');
  assert.equal(menuPerfil.expandido, 'true');
  assert.equal(menuPerfil.iconos, 8);
  for (const etiqueta of ['Configuración', 'Crear perfil de Claude', 'Idioma', 'Ayuda', 'Enviar comentarios', 'Ver todos los planes', 'Obtén apps y extensiones', 'Cerrar sesión']) {
    assert.ok(menuPerfil.items.some((texto) => texto.includes(etiqueta)), `Falta «${etiqueta}» en el menú del perfil: ${menuPerfil.items.join(' | ')}`);
  }
  // Captura con el ratón sobre «Enviar comentarios», como en la captura oficial.
  const puntoComentarios = await page.eval(`(() => { const b = [...document.querySelectorAll('#menu button')].find((n) => n.innerText.includes('Enviar comentarios')); const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
  await page.enviar('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 300, button: 'none' });
  await sleep(80);
  await page.enviar('Input.dispatchMouseEvent', { type: 'mouseMoved', x: puntoComentarios.x, y: puntoComentarios.y, button: 'none' });
  await sleep(250);
  assert.equal(await page.eval(`getComputedStyle([...document.querySelectorAll('#menu button')].find((n) => n.innerText.includes('Enviar comentarios'))).backgroundColor`), 'rgb(79, 79, 79)');
  await foto(page, '23-perfil-menu');
  await page.enviar('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 300, button: 'none' });
  // Ayuda abre un submenú dentro del mismo menú y «Volver» regresa.
  await page.clickTexto('#menu button', 'Ayuda');
  await until('submenú de Ayuda', async () => page.eval(`document.querySelector('#menu').innerText.includes('Centro de ayuda de Claude') && document.querySelector('#menu').innerText.includes('Documentación de Claude Code') && document.querySelector('#menu').innerText.includes('Atajos de teclado') && document.querySelector('#menu').innerText.includes('Volver')`));
  await page.clickTexto('#menu button', 'Volver');
  await until('menú principal de nuevo', async () => page.eval(`document.querySelector('#menu').innerText.includes('Cerrar sesión') && !document.querySelector('#menu').innerText.includes('Centro de ayuda')`));
  // Enviar comentarios abre un diálogo local; el guardado escribe en el equipo.
  await page.clickTexto('#menu button', 'Enviar comentarios');
  await until('diálogo de comentarios', async () => page.eval(`Boolean([...document.querySelectorAll('.dialog[open]')].find((d) => d.querySelector('.comentario-area')))`));
  assert.ok(await page.eval(`document.querySelector('.dialog[open] .dialog-text').innerText.includes('no se envía a ningún servidor')`));
  assert.equal(await page.eval(`document.querySelector('#btn-profile').getAttribute('aria-expanded')`), 'false');
  await page.clickTexto('.dialog[open] .dialog-foot button', 'Cerrar');
  await until('diálogo de comentarios cerrado', async () => page.eval(`![...document.querySelectorAll('.dialog[open]')].find((d) => d.querySelector('.comentario-area'))`));
  const comentarioGuardado = await page.ipcResultado('sistema:comentario', 'Comentario de prueba e2e');
  assert.ok(existsSync(comentarioGuardado.ruta));
  assert.ok(readFileSync(comentarioGuardado.ruta, 'utf8').includes('Comentario de prueba e2e'));
  // Cerrar sesión pide confirmación; se cancela para no tocar la sesión simulada.
  await page.click('#btn-profile');
  await until('menú abierto para Cerrar sesión', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Cerrar sesión')`));
  await page.clickTexto('#menu button', 'Cerrar sesión');
  await until('confirmación de cierre de sesión', async () => page.eval(`Boolean([...document.querySelectorAll('.dialog[open]')].find((d) => d.innerText.includes('Se cerrará la sesión de Claude Code')))`));
  await page.clickTexto('.dialog[open] .dialog-foot button', 'Cancelar');
  await until('confirmación de cierre de sesión cerrada', async () => page.eval(`![...document.querySelectorAll('.dialog[open]')].find((d) => d.innerText.includes('Se cerrará la sesión de Claude Code'))`));
  assert.equal((await page.ipcResultado('datos:todo')).suscripcion?.activa, true);

  paso('Apps y extensiones: «Obtén apps y extensiones» abre sus accesos reales');
  await page.click('#btn-profile');
  await until('menú del perfil para apps', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Obtén apps y extensiones')`));
  await page.clickTexto('#menu button', 'Obtén apps y extensiones');
  await until('diálogo de Apps y extensiones', async () => page.eval(`Boolean(document.querySelector('.devices-dialog[open]'))`));
  const textoDispositivos = await page.eval(`document.querySelector('.devices-dialog').innerText`);
  assert.ok(textoDispositivos.includes('Claude Duet') && textoDispositivos.includes('Control remoto') && textoDispositivos.includes('Claude en Chrome') && textoDispositivos.includes('App móvil') && textoDispositivos.includes('Ventana rápida'));
  await page.click('.devices-dialog button[title="Cerrar"]');
  await until('diálogo de Dispositivos cerrado', async () => page.eval(`!document.querySelector('.devices-dialog[open]')`));

  paso('Configuración: doce secciones, Apariencia, atajo y voz');
  await page.click('#btn-profile');
  await until('menú de perfil con Configuración', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Configuración')`));
  await page.clickTexto('#menu button', 'Configuración');
  await until('diálogo de configuración', async () => page.eval(`Boolean(document.querySelector('.cfg-dialog[open]'))`));
  assert.equal(await page.eval(`document.querySelectorAll('.cfg-lateral .cfg-nav-item').length`), 12);
  const textoSettings = await page.eval(`document.querySelector('.cfg-pane').innerText`);
  assert.ok(textoSettings.includes('Perfil') && textoSettings.includes('Método de acceso') && textoSettings.includes('Clave de la API'));
  await page.clickTexto('.cfg-lateral .cfg-nav-item', 'Apariencia');
  await until('sección Apariencia', async () => page.eval(`document.querySelector('.cfg-pane').innerText.includes('Ancho de la conversación') && document.querySelector('.cfg-pane').innerText.includes('Movimiento')`));
  await page.click('.cfg-pane .cfg-seg.iconos button[aria-label="Claro"]');
  await until('tema claro aplicado', async () => page.eval(`document.documentElement.dataset.tema === 'light'`));
  await page.eval(`(() => { const s = document.querySelector('.cfg-pane select[aria-label="Ancho de la conversación"]'); s.value = 'ancho'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until('ancho de conversación aplicado', async () => page.eval(`document.body.dataset.ancho === 'ancho'`));
  await foto(page, '11-configuracion-apariencia');
  await page.eval(`(() => { const s = document.querySelector('.cfg-pane select[aria-label="Ancho de la conversación"]'); s.value = 'estrecho'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until('ancho de conversación restaurado', async () => page.eval(`document.body.dataset.ancho === 'estrecho'`));
  const anchoAntesZoom = await page.eval('window.innerWidth');
  await page.eval(`(() => { const s = document.querySelector('.cfg-pane select[aria-label="Zoom"]'); s.value = '1.1'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until('zoom aplicado', async () => (await page.eval('window.innerWidth')) < anchoAntesZoom);
  await page.eval(`(() => { const s = document.querySelector('.cfg-pane select[aria-label="Zoom"]'); s.value = '1'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until('zoom restaurado', async () => (await page.eval('window.innerWidth')) === anchoAntesZoom);
  await foto(page, '11-configuracion-claro');
  await page.clickTexto('.cfg-lateral .cfg-nav-item', 'Capacidades');
  await until('sección Capacidades', async () => page.eval(`document.querySelector('.cfg-pane').innerText.includes('Buscar en la web') && document.querySelector('.cfg-pane').innerText.includes('Leer las respuestas en voz alta')`));
  assert.ok(await page.eval(`document.querySelectorAll('.cfg-pane .cfg-switch').length >= 5`));
  await foto(page, '16-configuracion-capacidades');
  await page.fill('.cfg-buscar', 'tema');
  await until('el buscador filtra las secciones', async () => page.eval(`[...document.querySelectorAll('.cfg-lateral .cfg-nav-item')].map((b) => b.innerText.trim()).join(',') === 'Apariencia'`));
  await page.clickTexto('.cfg-lateral .cfg-nav-item', 'Apariencia');
  await page.fill('.cfg-buscar', 'atajo');
  await until('el buscador encuentra atajos', async () => page.eval(`document.querySelector('.cfg-lateral').innerText.includes('Aplicación de escritorio')`));
  await page.clickTexto('.cfg-lateral .cfg-nav-item', 'Aplicación de escritorio');
  await until('sección Aplicación de escritorio', async () => page.eval(`document.querySelector('.cfg-pane').innerText.includes('Atajo de teclado de la Entrada Rápida') && document.querySelector('.cfg-pane').innerText.includes('Mantener Rusty en ejecución en la bandeja')`));
  await foto(page, '15-configuracion-escritorio');
  await page.fill('.cfg-buscar', '');
  await page.click('.cfg-dialog button[title="Cerrar"]');
  await until('diálogo de configuración cerrado', async () => page.eval(`!document.querySelector('.cfg-dialog[open]')`));
  await sleep(400);
  await foto(page, '12-chat-claro');
  const atajoMalo = await page.ipc('ajustes:cambiar', { atajoRapido: 'No+Es+Un+Atajo+%%%' });
  assert.ok(atajoMalo.error, 'Un atajo inválido debe devolver error y revertirse');
  await page.ipcResultado('ajustes:cambiar', { tema: 'dark' });
  await until('tema oscuro aplicado', async () => page.eval(`document.documentElement.dataset.tema === 'dark'`));

  paso('Tu biblioteca: pestañas, buscador, plantillas y vista');
  await page.click('.side-nav .side-item[data-id="biblioteca"]');
  await page.see('Tu biblioteca');
  await until('biblioteca con estructura oficial', async () => page.eval(`document.querySelector('#view-page').innerText.includes('Crea algo nuevo') && [...document.querySelectorAll('.lib-tab')].map((b) => b.innerText).join(',') === 'Recientes,Artefactos,Chats,Programadas'`));
  await until('tarjetas de plantillas de la biblioteca', async () => page.eval(`document.querySelectorAll('.lib-tile').length >= 8 && [...document.querySelectorAll('.lib-tile-label')].some((e) => e.innerText === 'Documentos')`));
  await until('artefacto Demo en la biblioteca', async () => page.eval(`[...document.querySelectorAll('.library-info')].some((e) => e.innerText.includes('Demo'))`));
  await foto(page, '26-biblioteca');
  await page.fill('.library-search input', 'Demo');
  await until('el buscador de la biblioteca filtra', async () => page.eval(`[...document.querySelectorAll('.library-item')].some((e) => !e.hidden && e.innerText.includes('Demo')) && [...document.querySelectorAll('.library-item')].filter((e) => !e.hidden).every((e) => (e.dataset.buscar || '').toLowerCase().includes('demo'))`));
  await page.fill('.library-search input', '');
  await page.clickTexto('.lib-tab', 'Chats');
  await until('pestaña Chats de la biblioteca', async () => page.eval(`document.querySelector('.lib-tab[aria-selected="true"]')?.innerText === 'Chats' && document.querySelector('#view-page').innerText.includes('Título de prueba')`));
  await page.clickTexto('.lib-tab', 'Programadas');
  await until('pestaña Programadas de la biblioteca', async () => page.eval(`document.querySelector('.lib-tab[aria-selected="true"]')?.innerText === 'Programadas' && document.querySelector('#view-page').innerText.includes('Resumen diario')`));
  await page.clickTexto('.lib-tab', 'Artefactos');
  await until('pestaña Artefactos de la biblioteca', async () => page.eval(`document.querySelector('.lib-tab[aria-selected="true"]')?.innerText === 'Artefactos' && document.querySelector('#view-page').innerText.includes('Crea algo nuevo')`));
  await page.clickTexto('.lib-tiles button', 'Documentos');
  await until('plantilla de biblioteca precarga el pedido', async () => page.eval(`!document.querySelector('#view-home').hidden && document.querySelector('#prompt-chat').value.includes('documento en un artefacto')`));
  await page.eval(`(() => { const c = document.querySelector('#prompt-chat'); c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  paso('Explorar: carrusel destacado, secciones y Mostrar todo');
  await page.click('.side-nav .side-item[data-id="explorar"]');
  await until('Explorar con estructura oficial', async () => page.eval(`document.querySelector('#view-page h1')?.innerText === 'Explorar' && Boolean(document.querySelector('.explore-hero')) && [...document.querySelectorAll('#view-page .page-actions button')].map((b) => b.innerText.trim()).includes('Crear perfil')`));
  await until('hero con Abrir y Crear tu propia copia', async () => page.eval(`document.querySelector('.explore-hero').innerText.includes('Abrir') && document.querySelector('.explore-hero').innerText.includes('Crear tu propia copia') && Boolean(document.querySelector('.explore-card-art svg'))`));
  const heroAntes = await page.eval(`document.querySelector('.explore-hero-copy h2').innerText`);
  await page.click('.hero-arrow.next');
  await until('carrusel de Explorar cambia de destacada', async () => page.eval(`document.querySelector('.explore-hero-copy h2').innerText !== ${JSON.stringify(heroAntes)}`));
  await until('sección con Mostrar todo', async () => page.eval(`[...document.querySelectorAll('.explore-section-head .btn-link')].some((b) => b.innerText.trim() === 'Mostrar todo')`));
  const tarjetasAntes = await page.eval(`document.querySelectorAll('.explore-section .explore-card').length`);
  await page.clickTexto('.explore-section .btn-link', 'Mostrar todo');
  await until('Mostrar todo despliega más ideas', async () => page.eval(`document.querySelectorAll('.explore-section .explore-card').length > ${tarjetasAntes}`));
  await foto(page, '27-explorar');
  await page.clickTexto('.explore-hero-actions button', 'Abrir');
  await until('Abrir plantilla de Explorar precarga el pedido', async () => page.eval(`!document.querySelector('#view-home').hidden && document.querySelector('#prompt-chat').value.length > 20`));
  await page.eval(`(() => { const c = document.querySelector('#prompt-chat'); c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  paso('Importar datos de Claude: migración local e importación del export ZIP');
  writeFileSync(
    join(fakeDesktopDir, 'claude_desktop_config.json'),
    JSON.stringify({ mcpServers: { 'conector-oficial': { command: process.execPath, args: [fakeMcp] } } }),
  );
  const localImport = await page.ipcResultado('claude:importar-local');
  assert.equal(localImport.tipo, 'local');
  assert.ok(localImport.conectores.includes('conector-oficial (Claude Desktop)'), JSON.stringify(localImport));
  assert.equal(localImport.instrucciones, true);
  await until('instrucciones importadas en ajustes', async () => {
    const actual = await page.ipcResultado('datos:todo');
    return String(actual.ajustes.instruccionesPersonales ?? '').includes('Instrucciones de prueba que vienen de Claude Code');
  });
  await until('conector de Claude Desktop importado y activo', async () => {
    const actual = await page.ipcResultado('datos:todo');
    return actual.conectores.some((c) => c.nombre === 'conector-oficial' && c.estado === 'lista');
  }, 30_000);
  const configTrasImportar = await page.ipcResultado('conectores:leer');
  assert.ok(configTrasImportar.texto.includes('conector-oficial') && configTrasImportar.texto.includes('falso'));

  const zipPrueba = new AdmZip();
  const conversacionOficial = [{
    uuid: 'conv-oficial-0001',
    name: 'Conversación de Claude',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:05:00Z',
    project_uuid: 'proy-oficial-0001',
    chat_messages: [
      {
        sender: 'human', text: 'Hola Claude',
        content: [{ type: 'text', text: 'Hola Claude' }],
        attachments: [{ file_name: 'adjunto.txt', extracted_content: 'Contenido del adjunto' }],
      },
      {
        sender: 'assistant', text: 'Respuesta oficial',
        content: [
          { type: 'thinking', thinking: 'Razono' },
          { type: 'text', text: 'Respuesta oficial' },
          { type: 'tool_use', id: 'tool-1', name: 'Read', input: { file_path: 'x.txt' } },
        ],
      },
      { sender: 'human', content: [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'Resultado de herramienta' }] },
      { sender: 'assistant', content: [{ type: 'text', text: 'Fin de la conversación' }] },
    ],
  }];
  const proyectosOficiales = [{
    uuid: 'proy-oficial-0001',
    name: 'Proyecto oficial',
    description: 'Proyecto importado del export de Claude',
    prompt_template: 'Responde con calma',
    created_at: '2026-11-20T09:00:00Z',
    updated_at: '2026-12-01T10:05:00Z',
    docs: [{ filename: 'nota-proyecto.txt', content: 'Contenido del documento del proyecto' }],
  }];
  zipPrueba.addFile('data-export/conversations.json', Buffer.from(JSON.stringify(conversacionOficial), 'utf8'));
  zipPrueba.addFile('data-export/projects.json', Buffer.from(JSON.stringify(proyectosOficiales), 'utf8'));
  const descargasFalsas = join(fakeHome, 'Downloads');
  mkdirSync(descargasFalsas, { recursive: true });
  const zipExport = join(descargasFalsas, 'data-export-prueba.zip');
  zipPrueba.writeZip(zipExport);

  const exportado = await page.ipcResultado('claude:importar', {});
  assert.equal(exportado.tipo, 'export');
  assert.equal(exportado.conversacionesNuevas, 1, JSON.stringify(exportado));
  assert.equal(exportado.proyectosNuevos, 1, JSON.stringify(exportado));
  assert.equal(exportado.mensajes, 2, JSON.stringify(exportado));
  todo = await page.ipcResultado('datos:todo');
  const proyectoImportado = todo.proyectos.find((p) => p.nombre === 'Proyecto oficial');
  assert.ok(proyectoImportado, 'El proyecto del export debe aparecer en Proyectos');
  assert.ok(proyectoImportado.instrucciones.includes('Responde con calma'));
  assert.equal(proyectoImportado.archivos.length, 1);
  const chatImportado = todo.chats.find((c) => c.titulo === 'Conversación de Claude');
  assert.ok(chatImportado, 'La conversación del export debe aparecer en el historial');
  assert.equal(chatImportado.proyecto, proyectoImportado.id);
  const chatOficialAbierto = await page.ipcResultado('chat:abrir', chatImportado.id);
  const textoChatOficial = JSON.stringify(chatOficialAbierto.mensajes);
  assert.ok(textoChatOficial.includes('Hola Claude') && textoChatOficial.includes('Contenido del adjunto'), textoChatOficial.slice(0, 400));
  assert.ok(textoChatOficial.includes('Respuesta oficial') && textoChatOficial.includes('Fin de la conversación'));
  assert.ok(chatOficialAbierto.mensajes.some((m) => m.rol === 'assistant' && m.bloques?.some((b) => b.t === 'pensando' && b.texto === 'Razono')));
  assert.ok(chatOficialAbierto.mensajes.some((m) => m.rol === 'assistant' && m.bloques?.some((b) => b.t === 'herramienta' && b.nombre === 'Read')));
  assert.ok(chatOficialAbierto.mensajes.some((m) => m.rol === 'assistant' && m.bloques?.some((b) => b.t === 'resultado' && b.para === 'tool-1' && b.salida === 'Resultado de herramienta')));
  const chatsAntes = (await page.ipcResultado('datos:todo')).chats.length;
  const repetido = await page.ipcResultado('claude:importar', { ruta: zipExport });
  assert.equal(repetido.yaImportado, true);
  assert.equal((await page.ipcResultado('datos:todo')).chats.length, chatsAntes);

  paso('Export oficial con manifiesto: ZIP por categoría (conversaciones, proyectos, memoria, diseño, nube y artefactos)');
  const manifiestoPrueba = {
    instructions: 'Download each file using the export_url.',
    created_at: '2026-12-31T06:00:00Z',
    total_files: 7,
    version: '1.0',
    data_files: [
      ['light_metadata', 'light_metadata-000.zip'],
      ['projects', 'projects-000.zip'],
      ['memories', 'memories-000.zip'],
      ['design_chats', 'design_chats-000.zip'],
      ['frames', 'frames-000.zip'],
      ['claude_code_cloud', 'claude_code_cloud-000.zip'],
      ['conversations', 'conversations-000.zip'],
    ].map(([category, filename], i) => ({
      batch_index: i, export_url: `https://claude.ai/export/sesion-prueba/download/token-${i}`, category, part: 0, filename,
    })),
  };
  writeFileSync(join(descargasFalsas, 'manifest-prueba.json'), JSON.stringify(manifiestoPrueba));
  const soloManifiesto = await page.ipcResultado('claude:importar', {});
  assert.equal(soloManifiesto.tipo, 'manifiesto');
  assert.equal(soloManifiesto.total, 7);
  assert.equal(soloManifiesto.faltantes.length, 7);
  assert.equal(soloManifiesto.sesion, 'sesion-prueba');
  const crearZip = (nombre, archivos) => {
    const z = new AdmZip();
    for (const [ruta, contenido] of Object.entries(archivos)) z.addFile(ruta, Buffer.from(JSON.stringify(contenido), 'utf8'));
    z.writeZip(join(descargasFalsas, nombre));
  };
  crearZip('conversations-000.zip', {
    'conversations.json': [{
      uuid: 'conv-manifiesto-1', name: 'Conversación por manifiesto', created_at: '2026-12-10T10:00:00Z', updated_at: '2026-12-10T10:05:00Z',
      chat_messages: [
        { sender: 'human', text: 'Hola por manifiesto', content: [{ type: 'text', text: 'Hola por manifiesto' }] },
        { sender: 'assistant', text: 'Respuesta por manifiesto', content: [{ type: 'text', text: 'Respuesta por manifiesto' }] },
      ],
    }],
  });
  crearZip('projects-000.zip', {
    'projects/proy-manifiesto-1.json': {
      uuid: 'proy-manifiesto-1', name: 'Proyecto por manifiesto', description: 'Proyecto del export nuevo', prompt_template: 'Instrucciones del proyecto nuevo',
      created_at: '2026-12-01T09:00:00Z', updated_at: '2026-12-10T09:00:00Z', docs: [{ filename: 'guia.md', content: 'Contenido de la guía del proyecto' }],
    },
  });
  crearZip('memories-000.zip', {
    'memories/cuenta-prueba.json': {
      account_uuid: 'cuenta-prueba', updated_at: '2026-12-10T10:00:00Z', conversations_memory: 'Memoria de conversaciones de prueba',
      memory_files: [
        { path: '/areas/prueba.md', content: 'Archivo de memoria de prueba', updated_at: '2026-12-10T10:00:00Z' },
        { path: '/people/ana.md', content: 'Persona de prueba', updated_at: '2026-12-09T10:00:00Z' },
      ],
    },
  });
  crearZip('design_chats-000.zip', {
    'design_chats/diseno-1.json': {
      uuid: 'diseno-1', title: 'Chat', project: { uuid: 'proy-diseno-1', name: 'Proyecto Diseño Prueba' },
      created_at: '2026-12-11T10:00:00Z', updated_at: '2026-12-11T10:05:00Z',
      messages: [
        { role: 'user', content: { content: 'Píntame una pantalla', attachments: [] } },
        { role: 'assistant', content: { content: 'Listo, aquí está', contentBlocks: [] } },
      ],
    },
  });
  crearZip('claude_code_cloud-000.zip', {
    'claude_code_cloud/agents.json': { claude_code_cloud: [{ agent_id: 'ag-1', name: 'Agente de prueba', description: 'Descripción del agente', instructions: 'Instrucciones del agente de prueba' }] },
    'claude_code_cloud/routines.json': { claude_code_cloud: [{ routine_id: 'ru-1', agent_id: 'ag-1', name: 'Rutina de prueba', prompt: 'Prompt de la rutina de prueba', enabled: true, schedule: { cron: '0 9 * * *', run_once_at: null }, ended_at: null }] },
    'claude_code_cloud/routine_runs.json': { claude_code_cloud: [{ routine_id: 'ru-1', scheduled_for: '2026-12-30T12:00:00Z', started_at: '2026-12-30T12:00:01Z', finished_at: '2026-12-30T12:00:05Z', status: 'completed', session_id: 'cse-prueba-1' }] },
    'claude_code_cloud/session_transcripts.json': { claude_code_cloud: [
      { session_id: 'cse-prueba-1', created_at: '2026-12-30T12:00:00Z', role: 'user', part: 1, parts: 1, session_title: 'Sesión de nube de prueba', content: [{ type: 'text', text: 'Pedido en la nube' }] },
      { session_id: 'cse-prueba-1', created_at: '2026-12-30T12:00:05Z', role: 'assistant', part: 1, parts: 1, session_title: 'Sesión de nube de prueba', content: [{ type: 'text', text: 'Respuesta en la nube' }] },
    ] },
  });
  crearZip('frames-000.zip', { 'artifacts/artifacts.json': { artifacts: [{ title: 'Artefacto de prueba', type: 'claude_slides', link: 'https://claude.ai/artifact/prueba', description: 'Descripción del artefacto', view_count: 5, created_at: '2026-12-01T00:00:00Z' }] } });
  crearZip('light_metadata-000.zip', { 'users.json': [{ uuid: 'cuenta-prueba', full_name: 'Cuenta de prueba', email_address: 'prueba@example.com' }], 'billing.json': { billing_method: 'none' } });
  const exportLote = await page.ipcResultado('claude:importar', {});
  assert.equal(exportLote.tipo, 'export-lote', JSON.stringify(exportLote));
  assert.equal(exportLote.archivos, 7);
  assert.equal(exportLote.conversacionesNuevas, 1, JSON.stringify(exportLote));
  assert.equal(exportLote.proyectosNuevos, 1);
  assert.equal(exportLote.disenoChats, 1);
  assert.equal(exportLote.nubeSesiones, 1);
  assert.equal(exportLote.memoriasDocumentos, 3);
  assert.equal(exportLote.artefactos, 1);
  todo = await page.ipcResultado('datos:todo');
  const proyectoManifiesto = todo.proyectos.find((p) => p.nombre === 'Proyecto por manifiesto');
  assert.ok(proyectoManifiesto && proyectoManifiesto.instrucciones.includes('Instrucciones del proyecto nuevo') && proyectoManifiesto.archivos.length === 1);
  assert.ok(todo.chats.some((c) => c.titulo === 'Conversación por manifiesto'));
  const proyectoMemoria = todo.proyectos.find((p) => p.nombre === 'Memoria de Claude');
  assert.ok(proyectoMemoria && proyectoMemoria.archivos.length === 3, 'Memoria de Claude con conversaciones + 2 archivos');
  const proyectoDiseno = todo.proyectos.find((p) => p.nombre === 'Proyecto Diseño Prueba');
  assert.ok(proyectoDiseno);
  const chatDiseno = todo.chats.find((c) => c.titulo === 'Proyecto Diseño Prueba');
  assert.ok(chatDiseno && chatDiseno.proyecto === proyectoDiseno.id);
  const chatNube = todo.chats.find((c) => c.titulo === 'Sesión de nube de prueba');
  const proyectoNube = todo.proyectos.find((p) => p.nombre === 'Claude Code en la nube');
  assert.ok(chatNube && proyectoNube && chatNube.proyecto === proyectoNube.id);
  assert.ok(proyectoNube.archivos.some((a) => a.nombre === 'claude-code-nube.md'));
  const proyectoArtefactos = todo.proyectos.find((p) => p.nombre === 'Artefactos publicados de Claude');
  assert.ok(proyectoArtefactos && proyectoArtefactos.archivos.length === 1);
  const chatDisenoAbierto = await page.ipcResultado('chat:abrir', chatDiseno.id);
  assert.ok(JSON.stringify(chatDisenoAbierto.mensajes).includes('Píntame una pantalla') && JSON.stringify(chatDisenoAbierto.mensajes).includes('Listo, aquí está'));
  const chatNubeAbierto = await page.ipcResultado('chat:abrir', chatNube.id);
  assert.ok(JSON.stringify(chatNubeAbierto.mensajes).includes('Pedido en la nube') && JSON.stringify(chatNubeAbierto.mensajes).includes('Respuesta en la nube'));
  assert.ok(existsSync(join(dataDir, 'datos', 'claude-export', 'sesion-prueba', 'conversations-000.zip')));
  assert.ok(existsSync(join(dataDir, 'datos', 'claude-export', 'sesion-prueba', 'light_metadata-000.zip')));
  assert.ok(existsSync(join(dataDir, 'datos', 'claude-export', 'sesion-prueba', 'manifest-prueba.json')));
  const chatsTrasManifiesto = (await page.ipcResultado('datos:todo')).chats.length;
  const reimportZip = await page.ipcResultado('claude:importar', { ruta: join(descargasFalsas, 'conversations-000.zip') });
  assert.equal(reimportZip.yaImportado, true);
  assert.equal((await page.ipcResultado('datos:todo')).chats.length, chatsTrasManifiesto);

  paso('Buscador global: diálogo oficial con pestañas, Acciones y resultados');
  await page.click('.side-nav .side-item[data-id="buscar"]');
  await until('diálogo de búsqueda', async () => page.eval(`Boolean(document.querySelector('.dialog.search[open]'))`));
  await until('buscador con pestañas oficiales', async () => page.eval(`[...document.querySelectorAll('.search-tab')].map((b) => b.innerText.trim()).join(',') === 'Todo,Artefactos,Sesiones,Code,Proyectos,Programadas' && document.querySelector('.search-tab[aria-selected="true"]')?.innerText.trim() === 'Todo'`));
  await until('buscador vacío con Recientes y Acciones', async () => page.eval(`document.querySelector('.results').innerText.includes('Recientes') && document.querySelector('.results').innerText.includes('Acciones') && document.querySelector('.results').innerText.includes('Nueva sesión') && document.querySelector('.results').innerText.includes('Título de prueba')`));
  const pieBusqueda = await page.eval(`document.querySelector('.search-foot')?.innerText.replace(/\\s+/g, ' ').trim()`);
  assert.ok(pieBusqueda.includes('Esc') && pieBusqueda.includes('Cambiar tipo'), pieBusqueda);
  await foto(page, '29-busqueda');
  await page.fill('.search-field', 'Resumen diario');
  await until('resultado de tarea programada', async () => page.eval(`document.querySelector('.results').innerText.includes('Resumen diario')`));
  await page.clickTexto('.search-tab', 'Programadas');
  await until('pestaña Programadas conserva la tarea', async () => page.eval(`document.querySelector('.results').innerText.includes('Resumen diario')`));
  await page.clickTexto('.search-tab', 'Artefactos');
  await until('pestaña Artefactos descarta la tarea', async () => page.eval(`document.querySelector('.search-tab[aria-selected="true"]')?.innerText.trim() === 'Artefactos' && !document.querySelector('.results').innerText.includes('Resumen diario') && document.querySelector('.results').innerText.includes('No encontré nada con eso.')`));
  await page.clickTexto('.search-tab', 'Todo');
  await page.fill('.search-field', 'edita el archivo');
  await until('resultado de sesión de código', async () => page.eval(`document.querySelector('.results').innerText.includes('Sesión de código')`));
  await page.clickTexto('.search-tab', 'Code');
  await until('pestaña Code muestra la sesión', async () => page.eval(`document.querySelector('.search-tab[aria-selected="true"]')?.innerText.trim() === 'Code' && document.querySelector('.results').innerText.includes('Sesión de código')`));
  await page.clickTexto('.search-tab', 'Todo');
  await page.fill('.search-field', '');
  await until('buscador vuelve al estado vacío', async () => page.eval(`document.querySelector('.results').innerText.includes('Acciones') && !document.querySelector('.search-empty')`));
  await page.eval(`(() => { const el = document.querySelector('.search-field'); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); })()`);
  await until('← → cambian la pestaña con el campo vacío', async () => page.eval(`document.querySelector('.search-tab[aria-selected="true"]')?.innerText.trim() === 'Artefactos'`));
  await page.clickTexto('.search-tab', 'Todo');
  await until('de vuelta en Todo', async () => page.eval(`document.querySelector('.search-tab[aria-selected="true"]')?.innerText.trim() === 'Todo' && document.querySelector('.results').innerText.includes('Nueva sesión')`));
  // «Nueva sesión» de Acciones abre la portada de Code; después se vuelve al modo chat.
  await page.click('.results .search-action');
  await until('Acción Nueva sesión abre la portada de Code', async () => page.eval(`!document.querySelector('.dialog.search') && document.body.dataset.modo === 'code' && document.querySelector('#code-home')?.hidden === false && document.querySelector('#code-title')?.innerText.trim() === 'Nueva sesión'`));
  await page.click('.mode[data-mode="chat"]');
  await until('de vuelta en modo chat', async () => page.eval(`document.body.dataset.modo === 'chat'`));

  paso('Reabrir chat cerrado y búsqueda dentro de la conversación');
  todo = await page.ipcResultado('datos:todo');
  const chatHola = todo.chats.find((c) => c.titulo === 'Título de prueba');
  await page.ipcResultado('chat:eliminar', chatHola.id);
  await until('chat eliminado', async () => !(await page.ipcResultado('datos:todo')).chats.some((c) => c.id === chatHola.id));
  const reabierto = await page.ipcResultado('datos:reabrir');
  assert.equal(reabierto.id, chatHola.id);
  await until('chat reabierto en la lista', async () => page.eval(`document.querySelector('#list-recent').innerText.includes('Título de prueba')`));

  paso('Modo incógnito: pantalla oficial, conversación no guardada y salida');
  // Desde un chat, el botón fantasma abre el inicio en modo incógnito.
  await page.click('#btn-ghost');
  await until('inicio en modo incógnito', async () => page.eval(`document.body.classList.contains('temporal') && !document.querySelector('#view-home').hidden`));
  const vistaIncognito = await page.eval(`(() => {
    const visible = (selector) => {
      const el = document.querySelector(selector);
      return Boolean(el) && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
    };
    const css = (selector) => getComputedStyle(document.querySelector(selector));
    const panel = document.querySelector('#app').getBoundingClientRect();
    return {
      titulo: document.querySelector('#titlebar-incognito').innerText.trim(),
      tituloVisible: visible('#titlebar-incognito'),
      encabezado: document.querySelector('#incognito-heading').innerText.replace(/\\s+/g, ' ').trim(),
      encabezadoVisible: visible('#incognito-heading'),
      saludoVisible: visible('#view-home > .greeting:not(.incognito-heading)'),
      pie: document.querySelector('#incognito-foot').innerText.replace(/\\s+/g, ' ').trim(),
      pieVisible: visible('#incognito-foot'),
      lateralVisible: visible('#sidebar'),
      artefactosVisibles: visible('#view-home .artifacts'),
      fantasmaVisible: visible('#btn-ghost'),
      modosVisibles: visible('.modes-clip'),
      borde: css('#composer').borderTopStyle,
      fondoBarra: css('.titlebar').backgroundColor,
      fondoPanel: css('#app').backgroundColor,
      radioPanel: css('#app').borderTopLeftRadius,
      tema: document.documentElement.dataset.tema,
      panel: { x: Math.round(panel.x), y: Math.round(panel.y), ancho: Math.round(panel.width), alto: Math.round(panel.height) },
    };
  })()`);
  assert.equal(vistaIncognito.titulo, 'Incógnito');
  assert.equal(vistaIncognito.tituloVisible, true);
  assert.equal(vistaIncognito.encabezado, 'Estás en modo incógnito');
  assert.equal(vistaIncognito.encabezadoVisible, true);
  assert.equal(vistaIncognito.saludoVisible, false);
  assert.equal(vistaIncognito.pieVisible, true);
  assert.ok(vistaIncognito.pie.includes('no aparecen en tu historial'));
  assert.ok(vistaIncognito.pie.includes('no se usan para entrenar a Claude'));
  assert.ok(vistaIncognito.pie.includes('Más información'));
  assert.equal(vistaIncognito.lateralVisible, false);
  assert.equal(vistaIncognito.artefactosVisibles, false);
  assert.equal(vistaIncognito.fantasmaVisible, false);
  assert.equal(vistaIncognito.modosVisibles, false);
  assert.equal(vistaIncognito.borde, 'dashed');
  assert.equal(vistaIncognito.fondoBarra, 'rgb(239, 239, 239)');
  assert.equal(vistaIncognito.fondoPanel, 'rgb(25, 25, 25)');
  assert.equal(vistaIncognito.radioPanel, '12px');
  assert.equal(vistaIncognito.tema, 'dark');
  assert.equal(vistaIncognito.panel.x, 8);
  assert.equal(vistaIncognito.panel.y, 50);
  // Espera a que se cierre cualquier aviso anterior para que no tape la captura.
  await until('aviso anterior oculto', async () => page.eval(`!document.querySelector('#toast')?.matches(':popover-open')`), 12_000);
  await foto(page, '21-incognito');
  // Un chat incógnito responde, pero no aparece en los chats guardados.
  const chatsAntesDeIncognito = (await page.ipcResultado('datos:todo')).chats.length;
  await page.fill('#prompt-chat', 'Prueba de conversación incógnita');
  await page.click('#btn-send');
  await until('respuesta en la conversación incógnita', async () => page.eval(`document.querySelector('#messages')?.innerText.includes('Hola, soy una respuesta de prueba')`));
  await until('título de la barra en la conversación incógnita', async () => page.eval(`getComputedStyle(document.querySelector('#titlebar-incognito')).display !== 'none' && getComputedStyle(document.querySelector('#sidebar')).display === 'none'`));
  await foto(page, '22-incognito-chat');
  const datosTrasIncognito = await page.ipcResultado('datos:todo');
  assert.equal(datosTrasIncognito.chats.length, chatsAntesDeIncognito);
  assert.ok(!datosTrasIncognito.chats.some((chat) => `${chat.titulo ?? ''}`.includes('Prueba de conversación incógnita')));
  // El título centrado cierra el incógnito y devuelve el inicio normal.
  await page.click('#titlebar-incognito');
  await until('inicio normal tras salir de incógnito', async () => page.eval(`!document.body.classList.contains('temporal') && !document.querySelector('#view-home').hidden && getComputedStyle(document.querySelector('#sidebar')).display !== 'none'`));
  const normalTrasIncognito = await page.eval(`({ encabezado: getComputedStyle(document.querySelector('#incognito-heading')).display, saludo: getComputedStyle(document.querySelector('#view-home > .greeting:not(.incognito-heading)')).display, barra: getComputedStyle(document.querySelector('.titlebar')).backgroundColor })`);
  assert.equal(normalTrasIncognito.encabezado, 'none');
  assert.notEqual(normalTrasIncognito.saludo, 'none');
  assert.notEqual(normalTrasIncognito.barra, 'rgb(239, 239, 239)');

  paso('Sin errores de consola en la ventana principal');
  await sleep(400);
  if (page.problemas.length > 0) throw new Error(`Errores de consola:\n${page.problemas.join('\n')}`);

  exito = true;
  console.log(`\n✔ Todo pasó. Peticiones a la API falsa: ${peticiones}.`);
  process.exitCode = 0;
} catch (error) {
  console.error('\n✘ Falló la prueba:', error.message);
  if (page) {
    try {
      console.error('\n--- Texto visible de la ventana ---\n', (await page.text()).slice(0, 3000));
      if (page.problemas.length) console.error('\n--- Errores de consola ---\n', page.problemas.join('\n'));
    } catch { /* la ventana pudo cerrarse */ }
  }
  console.error('\n--- Salida de Electron ---\n', salida.join('').slice(-4000));
  process.exitCode = 1;
} finally {
  for (const socket of sockets) {
    try { socket.close(); } catch { /* nada */ }
  }
  matarArbol();
  await new Promise((done) => api.close(done));
  console.log(exito ? 'Limpieza lista.' : 'Limpieza lista tras el fallo.');
}
