// Prueba end-to-end real: abre Klaud en Electron contra una API falsa, un conector MCP
// falso y una CLI falsa de Claude Code. No usa la red ni los datos del usuario.
// Uso: node scripts/e2e.mjs <carpeta-de-trabajo-nueva>
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matarArbol, Remote, sleep, sockets, torcidos, until } from './arnes.mjs';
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
const dormirFoto = async (remoto, nombre) => { if (capturas) { await new Promise((r) => setTimeout(r, 400)); await foto(remoto, nombre); } };
const corridos = new Set();
const foto = async (remoto, nombre) => {
  for (const uno of await torcidos(remoto)) corridos.add(uno);
  if (!capturas) return;
  const { data } = await remoto.enviar('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(capturas, `${nombre}.png`), Buffer.from(data, 'base64'));
};

/* ---------- Escenario en disco ---------- */

const dataDir = join(work, 'datos-app');
mkdirSync(join(dataDir, 'datos'), { recursive: true });
// Esta prueba usa la API falsa: fija el acceso en clave de API para no tocar la suscripción real.
writeFileSync(join(dataDir, 'datos', 'ajustes.json'), JSON.stringify({ modoAcceso: 'api' }));
// Lo que deja la ventana del instalador, con un valor inválido y uno que no le corresponde tocar.
writeFileSync(join(dataDir, 'eleccion-instalador.json'), JSON.stringify({ miniGorro: 'mago', miniColor: '#5f9fe0', miniMano: 'bazuca', fondo: 'noche', ejecutarAlInicio: false, modoAcceso: 'suscripcion' }));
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
const pedidosChat = [];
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
      pedidosChat.push(body);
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
      eventos.push(...texto(salida.includes('artefacto ya se muestra') ? 'Listo, creé el artefacto.' : /^(Tarea|Recordatorio) \w+/.test(salida) ? `Anotado: ${salida}` : `El conector dijo: ${salida}`));
    } else {
      const pedido = aTexto(ultimo?.content);
      if (pedido.includes('#artefacto')) {
        eventos.push(...herramienta('crear_artefacto', { identificador: 'demo', titulo: 'Demo', tipo: 'html', contenido: '<h1>Hola artefacto</h1>' }));
      } else if (pedido.includes('#editar')) {
        eventos.push(...herramienta('editar_artefacto', { identificador: 'demo', cambios: [{ buscar: 'Hola artefacto', reemplazo: 'Chau artefacto' }] }));
      } else if (pedido.includes('#roto')) {
        eventos.push(...herramienta('crear_artefacto', { identificador: 'roto', titulo: 'Roto', tipo: 'html', contenido: '<!doctype html><p id="n"></p><script>localStorage.veces=Number(localStorage.veces||0)+1;n.textContent=localStorage.veces;setTimeout(()=>{noExiste()},200)</script>' }));
      } else if (pedido.includes('#consulta')) {
        eventos.push(...herramienta('crear_artefacto', { identificador: 'consulta', titulo: 'Consulta', tipo: 'html', contenido: '<script>window.claude.complete("hola").then((r)=>{throw new Error("Contestó: "+r)})</script>' }));
      } else if (pedido.includes('Llegó la hora')) {
        eventos.push(...texto(`Te recuerdo: ${pedido.split(': ').at(-1)}`));
      } else if (pedido.includes('#tarea')) {
        eventos.push(...herramienta('duet_tarea', { titulo: 'Llamar al contador', detalle: 'Falta el número', estado: 'espera' }));
      } else if (pedido.includes('#recordar')) {
        const cuando = new Date(Date.now() + 2500 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
        eventos.push(...herramienta('duet_recordatorio', { texto: 'tomar agua', cuando }));
      } else if (pedido.includes('#memoria')) {
        eventos.push(...herramienta('leer_memoria', { recuerdos: ['areas/prueba', 'no/existe'] }));
      } else if (pedido.includes('#sumar')) {
        eventos.push(...herramienta('mcp__falso__sumar', { a: 2, b: 3 }));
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

// En lugar de claude.ai: una página que intenta salir a otro sitio.
const claudeWeb = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<title>Comunidad</title><h1>De prueba ${req.url}</h1><a id="ajeno" href="https://accounts.google.com/x">Google</a><a id="propio" href="/otra">Otra</a><textarea id="nota"></textarea><script>document.title = [typeof window.rusty, typeof window.require].join()</script>`);
});
const claudeWebUrl = `http://127.0.0.1:${await libre(claudeWeb)}`;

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
  RUSTY_SIEMPRE_AL_FRENTE: '1',
  RUSTY_CLAUDE_WEB: claudeWebUrl,
  RUSTY_LOGOS_URL: claudeWebUrl,
  RUSTY_IMPORT_POLL_MS: '600000',
  RUSTY_DUET_MS: '300',
  RUSTY_CLAUDE_DESKTOP_DIR: fakeDesktopDir,
  // Los avisos se anotan: no se muestran en el escritorio de quien corre la prueba.
  RUSTY_AVISOS_ARCHIVO: join(work, 'avisos.jsonl'),
};
// El entorno del agente puede traer ELECTRON_RUN_AS_NODE=1, que impide abrir Electron como app.
delete entorno.ELECTRON_RUN_AS_NODE;
const child = spawn(rutaElectron(), [root, `--remote-debugging-port=${debugPort}`, '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows'], {
  cwd: root,
  env: entorno,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
const guardarSalida = (trozo) => salida.push(trozo.toString('utf8'));
child.stdout.on('data', guardarSalida);
child.stderr.on('data', guardarSalida);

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

  paso('Lo elegido en la ventana del instalador se aplica una sola vez');
  {
    const { ajustes } = await page.ipcResultado('datos:todo');
    assert.deepEqual([ajustes.miniGorro, ajustes.miniColor, ajustes.miniMano, ajustes.fondo, ajustes.ejecutarAlInicio, ajustes.modoAcceso], ['mago', '#5f9fe0', 'ninguno', 'noche', false, 'api']);
    assert.ok(!existsSync(join(dataDir, 'eleccion-instalador.json')), 'quedó el archivo de la elección');
    await page.ipcResultado('ajustes:cambiar', { miniGorro: 'ninguno', miniColor: '#d97757', fondo: 'ninguno' });
  }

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
  await until('panel de artefacto abierto solo al terminar', async () => page.eval(`!document.querySelector('#artifact-panel').hidden && document.querySelector('#artifact-panel').innerText.includes('Demo')`));
  const srcArtefacto = await page.eval(`document.querySelector('#artifact-panel iframe')?.src ?? ''`);
  assert.ok(srcArtefacto.startsWith('artefacto://'), `El iframe del artefacto usa ${srcArtefacto}`);
  await sleep(500);
  await foto(page, '03-artefacto');
  await page.click('#artifact-panel button[title="Cerrar"]');
  await until('panel de artefacto cerrado', async () => page.eval(`document.querySelector('#artifact-panel').hidden === true`));

  paso('Artefacto: edición de Claude, versiones, cambio a mano y restaurar');
  const enPanel = (texto) => page.eval(`document.querySelector('#artifact-panel').textContent.includes(${JSON.stringify(texto)})`);
  await page.fill('#prompt-chat', '#editar');
  await page.click('#btn-send');
  await until('segunda versión abierta', () => enPanel('v2'));
  await page.clickTexto('#artifact-panel .tab', 'Código');
  await until('código editado', () => enPanel('Chau artefacto'));
  await page.click('.artifact-version');
  await page.clickTexto('.menu .side-item', 'v1');
  await until('versión anterior', async () => (await enPanel('Hola artefacto')) && enPanel('Estás viendo una versión anterior.'));
  await foto(page, '03b-artefacto-versiones');
  await page.clickTexto('#artifact-panel button', 'Restaurar esta versión');
  await until('versión restaurada', () => enPanel('v3'));
  await page.click('#artifact-panel button[title="Más opciones"]');
  await page.clickTexto('.menu .side-item', 'Editar el código');
  await page.fill('.artifact-editor', '<h1>Hola artefacto a mano</h1>');
  await page.clickTexto('#artifact-panel button', 'Guardar');
  await until('cambio a mano guardado', () => enPanel('v4'));
  await page.fill('#prompt-chat', '#editar');
  await page.click('#btn-send');
  await until('Claude edita sobre el cambio a mano', async () => {
    const { artefactos } = await page.ipcResultado('datos:todo');
    return artefactos[0].versiones === 5 && artefactos[0].muestra === '<h1>Chau artefacto a mano</h1>';
  });

  paso('Artefacto: error con «Intentar corregir con Claude», datos guardados y consulta a Claude');
  await page.fill('#prompt-chat', '#roto');
  await page.click('#btn-send');
  await until('aviso del error', () => enPanel('noExiste is not defined'));
  await foto(page, '03c-artefacto-error');
  await page.clickTexto('#artifact-panel button', 'Intentar corregir con Claude');
  await until('error en el cuadro', async () => page.eval(`document.querySelector('#prompt-chat').value.includes('noExiste is not defined')`));
  await until('datos del artefacto en disco', async () => {
    const carpeta = join(dataDir, 'datos', 'artefactos-datos');
    return existsSync(carpeta) && readdirSync(carpeta).some((n) => readFileSync(join(carpeta, n), 'utf8').includes('"veces":"1"'));
  });
  await page.fill('#prompt-chat', '#consulta');
  await page.click('#btn-send');
  await until('permiso para consultar a Claude', async () => page.eval(`document.querySelector('dialog[open]')?.textContent.includes('Este artefacto quiere usar Claude')`));
  await page.clickTexto('dialog[open] button', 'Permitir');
  await until('respuesta de Claude dentro del artefacto', () => enPanel('Contestó: Respuesta de'));
  await page.click('#artifact-panel button[title="Cerrar"]');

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
  await page.clickTexto('.permiso-dialog[open] button', 'Permitir siempre');
  await page.see('El conector dijo: Hola, Ana desde MCP');
  await until('permiso recordado', async () => (await page.ipcResultado('datos:todo')).ajustes.mcpPermisos['falso:saludar'] === true);
  await page.click('.side-nav .side-item[data-id="plugins"]');
  await page.see('Tus plugins');
  await page.see('Conectado');
  await until('permisos en la página de plugins', async () => page.eval(`document.body.innerText.includes('Permisos recordados') && document.body.innerText.includes('falso · saludar')`));
  // Con la estructura oficial: buscador, pestañas y Agregar. Los plugins y los conectores salen de Claude Code.
  await until('plugins con barra oficial', async () => page.eval(`[...document.querySelectorAll('.plug-tab')].map((b) => b.innerText.trim()).join(',') === 'Todo,Conectores,Skills' && Boolean(document.querySelector('.plug-add')) && Boolean(document.querySelector('.plug-search input'))`));
  await until('conectores de la cuenta y plugins instalados', async () => page.eval(`['Agenda', 'Requiere iniciar sesión', 'Revisor', 'Plugins populares', 'Conectores populares', 'Notion', 'Herramientas integradas'].every((t) => document.querySelector('#view-page').innerText.includes(t))`));
  await foto(page, '04-conectores');
  await page.clickTexto('.connector .plug-nombre', 'falso');
  await until('ficha del conector con sus herramientas', async () => page.eval(`document.querySelector('.ficha-cuerpo')?.innerText.includes('saludar')`));
  await foto(page, '04b-ficha');
  await page.clickTexto('.lib-tab', 'Permisos');
  const politica = (valor) => page.eval(`(() => { const s = document.querySelector('.ficha-permiso select'); s.value = '${valor}'; s.dispatchEvent(new Event('change')); })()`);
  await politica('nunca');
  await until('herramienta bloqueada', async () => (await page.ipcResultado('datos:todo')).ajustes.mcpPermisos['falso:saludar'] === 'nunca');
  await foto(page, '04c-ficha-permisos');
  await politica('siempre');
  await until('herramienta permitida', async () => (await page.ipcResultado('datos:todo')).ajustes.mcpPermisos['falso:saludar'] === true);
  await page.click('.plug-volver');
  await page.click('.plug-add');
  await foto(page, '04d-agregar');
  assert.match(await page.eval(`document.querySelector('#menu').innerText`), /Subir plugin[\s\S]*Crear un plugin…[\s\S]*Crear con Claude[\s\S]*Agregar marketplace…/);
  await page.eval(`document.querySelector('#menu').hidePopover()`);
  assert.ok((await page.ipc('plugins:marketplace', '--scope')).error, 'un marketplace no puede ser una opción de la consola');
  await page.ipcResultado('plugins:marketplace', 'alguien/tienda-nueva');
  assert.ok((await page.ipcResultado('plugins:marketplaces')).some(({ nombre }) => nombre === 'tienda-nueva'));
  await page.ipcResultado('plugins:sin-marketplace', 'tienda-nueva');
  assert.ok(!(await page.ipcResultado('plugins:marketplaces')).some(({ nombre }) => nombre === 'tienda-nueva'));
  await page.clickTexto('.plug-tab', 'Skills');
  await until('pestaña Skills', async () => page.eval(`document.querySelector('#view-page').innerText.includes('Tus Skills') && !document.querySelector('#view-page').innerText.includes('Conectores populares')`));
  await page.clickTexto('.plug-tab', 'Conectores');
  await until('pestaña Conectores', async () => page.eval(`document.querySelector('#view-page').innerText.includes('Tus conectores') && !document.querySelector('#view-page').innerText.includes('Plugins populares')`));
  await page.fill('.plug-search input', 'saludar');
  await until('el buscador encuentra un conector por su herramienta', async () => page.eval(`document.querySelector('.connector')?.innerText.includes('falso') && !document.querySelector('#view-page').innerText.includes('Agenda')`));
  await page.fill('.plug-search input', '');
  await page.clickTexto('.plug-tab', 'Todo');
  await page.fill('.plug-search input', 'figma');
  await until('el buscador encuentra en el catálogo', async () => page.eval(`[...document.querySelectorAll('.del-catalogo')].some((e) => e.innerText.includes('Figma sync'))`));
  await page.click('.del-catalogo .plug-sumar');
  await page.clickTexto('dialog[open] button', 'Instalar');
  await until('plugin instalado con Claude Code', async () => (await page.ipcResultado('plugins:ver')).instalados.some(({ id, activo }) => id === 'figma-sync@tienda' && activo));
  assert.ok((await page.ipc('plugins:cambiar', { id: '--scope', accion: 'instalar' })).error, 'solo se aceptan ids de plugin');
  await page.ipcResultado('plugins:cambiar', { id: 'figma-sync@tienda', accion: 'desactivar' });
  assert.equal((await page.ipcResultado('plugins:ver')).instalados.find(({ id }) => id === 'figma-sync@tienda').activo, false);
  await page.fill('.plug-search input', '');
  await page.eval(`import('./store.js').then(({ navigate }) => navigate('plugins', 'directorio'))`);
  await until('catálogo completo, de a tandas', async () => page.eval(`document.querySelectorAll('.del-catalogo').length === 24`));
  await page.clickTexto('.lib-mostrar-mas', 'Mostrar más');
  await until('segunda tanda del catálogo', async () => page.eval(`document.querySelectorAll('.del-catalogo').length === 31`));

  paso('Chat: modo de permiso, «/», opciones de un mensaje, valorar, compartir y archivar');
  const pedirA = async (texto) => { await page.click('.side-nav .side-item[data-id="crear"]'); await page.fill('#prompt-chat', texto); await page.click('#btn-send'); };
  const dialogoPermiso = () => page.eval(`Boolean(document.querySelector('.permiso-dialog[open]'))`);
  await page.ipcResultado('conectores:revocar', { clave: 'falso:saludar' });
  await page.click('.side-nav .side-item[data-id="crear"]');
  await page.click('#opt-tools');
  await page.clickTexto('#menu button', 'Automático');
  await until('modo automático', async () => page.eval(`document.querySelector('#opt-tools').innerText.trim() === 'Automático'`));
  await pedirA('#mcp en automático');
  await page.see('El conector dijo: Hola, Ana desde MCP');
  assert.equal(await dialogoPermiso(), false, 'lo que solo lee no pregunta');
  await pedirA('#sumar en automático');
  await until('lo que no dice si solo lee, pregunta', dialogoPermiso, 15_000);
  await page.clickTexto('.permiso-dialog[open] button', 'Denegar');
  await page.ipcResultado('conectores:politica', { clave: 'falso:saludar', valor: 'nunca' });
  await pedirA('#mcp bloqueada');
  await until('bloqueada sin preguntar', async () => page.eval(`/El conector dijo: (?!Hola)/.test(document.querySelector('#messages').innerText)`), 15_000);
  assert.equal(await dialogoPermiso(), false);
  assert.ok((await page.ipc('conectores:politica', { clave: 'x', valor: 'siempre' })).error);
  await page.ipcResultado('ajustes:cambiar', { permisoChat: 'manual' });
  await page.ipcResultado('conectores:politica', { clave: 'falso:saludar', valor: 'siempre' });
  await page.click('.side-nav .side-item[data-id="crear"]');
  await page.click('#btn-add');
  await page.clickTexto('#menu button', 'Investigación');
  await until('aviso de investigación', async () => page.eval(`document.querySelector('#por-mensaje').innerText.includes('Investigación')`));
  await foto(page, '05c-chat-por-mensaje');
  await page.fill('#prompt-chat', '/');
  await until('menú de Skills', async () => page.eval(`document.querySelector('#skills-chat').hidden === false`));
  await page.fill('#prompt-chat', 'para archivar');
  await page.click('#btn-send');
  await page.see('Hola, soy una respuesta de prueba.');
  const conTools = JSON.stringify((await page.ipcResultado('datos:todo')).ajustes.herramientas);
  assert.equal(conTools, '"auto"', 'la investigación vale para un solo mensaje');
  assert.equal(await page.eval(`document.querySelector('#por-mensaje').innerText`), '');
  await page.click('#messages .actions [title="Buena respuesta"]');
  await until('valoración guardada', async () => page.eval(`document.querySelector('#messages .actions [title="Buena respuesta"]').getAttribute('aria-pressed') === 'true'`));
  const archivado = (await page.ipcResultado('datos:todo')).chats[0];
  assert.equal((await page.ipcResultado('chat:abrir', archivado.id)).mensajes[1].valor, 'bien');
  await page.click('#btn-compartir');
  await page.see('Este chat está solo en tu computadora');
  await foto(page, '05d-chat-compartir');
  await page.eval(`document.querySelector('#menu').hidePopover()`);
  await page.ipcResultado('chat:cambiar', { id: archivado.id, archivado: true });
  assert.equal((await page.ipcResultado('datos:todo')).chats.find(({ id }) => id === archivado.id).archivado, true);
  await page.ipcResultado('chat:enviar', { id: archivado.id, texto: 'sigo acá' });
  await until('vuelve al escribirle', async () => { const c = (await page.ipcResultado('datos:todo')).chats.find(({ id }) => id === archivado.id); return !c.archivado && !c.enCurso; });
  await page.ipcResultado('chat:eliminar', archivado.id);

  paso('Tareas programadas: crear, listar, ejecutar ahora y reprogramar');
  // En la barra oficial, Programadas vive en «Más» del modo Code.
  await page.click('.mode[data-mode="code"]');
  await until('modo Código para abrir Más', async () => page.eval(`document.body.dataset.modo === 'code'`));
  await page.click('#btn-more');
  await until('menú Más de Code con Programadas', async () => page.eval(`document.querySelector('#flyout-more').matches(':popover-open') && document.querySelector('#flyout-items').innerText.includes('Programadas')`));
  const masDeCode = await page.eval(`document.querySelector('#flyout-items').innerText`);
  assert.ok(masDeCode.includes('Programadas') && masDeCode.includes('Explorar') && !masDeCode.includes('Claude Duet'), masDeCode);
  await page.click('#flyout-items .side-item[data-id="programadas"]');
  await until('botón Crear tarea', async () => page.eval(`Boolean(document.querySelector('#view-page .lib-crear'))`));
  await page.click('#view-page .lib-crear');
  await page.clickTexto('#menu button', 'Empezar con una plantilla');
  await page.clickTexto('#menu button', 'Repaso de la semana');
  assert.equal(await page.eval(`(() => { const d = document.querySelector('.tarea-dialog'); const v = [d.querySelector('input.field').value, new Date(d.querySelector('[type=datetime-local]').value).getDay(), d.querySelector('.tarea-horario select').value].join('|'); d.close(); return v; })()`), 'Repaso de la semana|5|semanal');
  await until('formulario anterior cerrado', async () => page.eval(`!document.querySelector('.tarea-dialog')`));
  await page.click('#view-page .lib-crear');
  await page.clickTexto('#menu button', 'Configurar manualmente');
  await until('formulario de tarea', () => page.eval(`Boolean(document.querySelector('.tarea-dialog[open]'))`));
  await sleep(250);
  // Calendario y horas propios, con el mouse en el icono del campo.
  const enIcono = async (selector) => {
    const p = await page.eval(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.right - 14, y: r.y + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await page.enviar('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 });
  };
  const fechaPuesta = () => page.eval(`document.querySelector('.tarea-dialog input[type=datetime-local]').value`);
  const fechaInicial = await fechaPuesta();
  await enIcono('.tarea-dialog input[type=datetime-local]');
  await until('calendario propio', () => page.eval(`document.querySelectorAll('.cal-caja .cal-dia').length === 42`));
  await sleep(250);
  await foto(page, '13w-calendario');
  assert.ok(await page.eval(`(() => { const r = document.querySelector('.cal-caja').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`), 'El calendario entra en la ventana');
  await page.click('.cal-caja [aria-label="Mes siguiente"]');
  const dia15 = await page.eval(`(() => { const d = [...document.querySelectorAll('.cal-dia:not(.otro)')][14]; d.click(); return d.dataset.dia; })()`);
  assert.equal(await fechaPuesta(), `${dia15}T${fechaInicial.slice(11)}`);
  await enIcono('.cal-pie input[type=time]');
  await until('lista de horas', () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelectorAll('#menu button').length >= 48`));
  await sleep(250);
  await foto(page, '13w-horas');
  await page.clickTexto('#menu button', '09:30');
  assert.equal(await fechaPuesta(), `${dia15}T09:30`);
  assert.ok(await page.eval(`document.querySelector('.cal-caja').matches(':popover-open')`), 'El calendario sigue abierto');
  await page.eval(`(() => { const c = document.querySelector('.tarea-dialog input[type=datetime-local]'); c.value = ${JSON.stringify(fechaInicial)}; c.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('.cal-caja')?.hidePopover(); })()`);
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
  // Dos horarios se agregan y se quitan; lo avanzado tiene sus tres pestañas.
  await page.click('.tarea-dialog button[title="Agregar horario"]');
  assert.equal(await page.eval(`document.querySelectorAll('.tarea-horario').length`), 2);
  await page.click('.tarea-avanzada summary');
  for (const cual of ['conectores', 'avisos', 'general']) await page.click(`.tarea-avanzada [data-id="${cual}"]`);
  await foto(page, '05b-tarea-avanzada');
  await page.click('.tarea-horario:last-child button[title="Quitar horario"]');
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

  paso('Claude Duet: presentación, tarea, recordatorio que llega solo y ajustes');
  const enDuet = (texto) => page.eval(`document.querySelector('#app').textContent.includes(${JSON.stringify(texto)})`);
  assert.equal(await page.eval('document.body.dataset.modo'), 'code', 'Programadas abierta desde Code se queda en Code');
  await page.click('.mode[data-mode="chat"]');
  await page.click('#btn-more');
  await page.click('#flyout-items .side-item[data-id="duet"]');
  await until('primero, el de la cuenta', () => page.eval(`document.querySelector('#web-claude webview.actual')?.getURL() === '${claudeWebUrl}/duet'`));
  await page.clickTexto('.web-cabeza button', 'En esta computadora');
  await until('bienvenida', () => enDuet('Te damos la bienvenida a Claude Duet'));
  assert.equal(await page.eval(`document.querySelector('#web-claude').classList.contains('visible')`), false);
  await foto(page, '06-duet-inicio');
  await page.click('.duet-seguir');
  for (let i = 1; i <= 7; i += 1) {
    await until(`paso ${i} del recorrido`, () => page.eval(`document.querySelector('.duet-avance')?.ariaLabel.startsWith('Paso ${i} ')`));
    if (i === 4) { await page.click('.duet-datos summary'); await foto(page, '06-duet-datos'); }
    await page.click(i === 7 ? '.duet-boton.suave' : '.duet-boton');
  }
  await until('notificaciones', () => enDuet('Recibe notificaciones'));
  assert.equal((await page.ipcResultado('datos:todo')).duet.activo, false, 'No se activa antes de terminar el recorrido');
  await foto(page, '06-duet-notificaciones');
  await page.clickTexto('.duet-boton', 'Activar notificaciones');
  await until('hilo vacío', () => enDuet('Te doy la bienvenida'));
  assert.ok(await page.eval(`[...document.querySelectorAll('#nav-items [data-id]')].some((el) => el.dataset.id === 'duet')`), 'Al activarlo queda en la barra de Claude');
  await foto(page, '06-duet');
  await page.fill('#prompt-chat', '#tarea');
  await page.click('#btn-send');
  await until('tarea anotada', () => enDuet('Anotado: Tarea'));
  await page.fill('#prompt-chat', '#recordar');
  await page.click('#btn-send');
  await until('recordatorio anotado', () => enDuet('Anotado: Recordatorio'));
  await until('el recordatorio llegó solo', () => enDuet('Te recuerdo: tomar agua'), 15_000);
  await foto(page, '06b-duet-hilo');
  await page.clickTexto('#side-duet .side-item', 'Tareas');
  await until('tarea en espera', async () => (await enDuet('Requiere información')) && enDuet('Llamar al contador'));
  await page.clickTexto('.duet-tarea-boton', 'Llamar al contador');
  await foto(page, '06c-duet-tareas');
  await page.click('.duet-tarea .check');
  await until('tarea hecha por la persona', async () => (await page.ipcResultado('datos:todo')).duet.tareas[0].estado === 'hecha');
  await page.clickTexto('.duet-solapas button', 'Programadas');
  await until('rutinas programadas', async () => (await enDuet('Resumen matutino')) && enDuet('Seguimiento'));
  await foto(page, '06c-duet-programadas');
  await page.click('#side-duet [aria-label="Nuevo canal o grupo"]');
  await page.clickTexto('#menu button', 'Nuevo canal');
  await page.fill('dialog[open] [name="nombre"]', 'Sitio web');
  await page.click('dialog[open] [type="submit"]');
  await until('canal abierto', () => enDuet('Este canal es una conversación aparte'));
  await page.fill('#prompt-chat', 'hola canal');
  await page.click('#btn-send');
  await until('el canal contesta', async () => (await page.ipcResultado('chat:abrir', (await page.ipcResultado('datos:todo')).duet.canales[0].chat)).mensajes.length === 2);
  await until('y la respuesta se ve', () => page.eval(`document.querySelector('#messages .assistant .markdown') && !document.querySelector('#messages .working')`));
  await foto(page, '06e-duet-canal');
  await page.clickTexto('#side-duet .side-item', 'Crear');
  await until('Crear', () => enDuet('Crea algo que funcione para ti'));
  await foto(page, '06f-duet-crear');
  await page.click('#btn-duet-ajustes');
  await page.click('.cfg-switch[aria-label="Pausar todo"]');
  await until('todo en pausa', async () => (await page.ipcResultado('datos:todo')).duet.pausado === true);
  await foto(page, '06d-duet-ajustes');
  const conDuet = await page.ipcResultado('datos:todo');
  assert.ok(!conDuet.chats.some(({ id }) => id === conDuet.duet.chat), 'El hilo de Duet no va en la lista de chats');
  await page.clickTexto('.duet-pagina .btn-danger', 'Apagar y borrar');
  await page.clickTexto('dialog[open] .btn-danger', 'Apagar y borrar');
  await until('Duet apagado', async () => (await page.ipcResultado('datos:todo')).duet.activo === false);

  paso('Comparar modelos: dos en paralelo');
  await page.eval(`import('./store.js').then((s) => s.navigate('comparar'))`);
  await page.see('Modelo A');
  await page.fill('.comparar-form textarea', 'Compara dos enfoques');
  await page.clickTexto('.comparar-form button', 'Comparar');
  await until('dos respuestas para comparar', async () => page.eval(`document.querySelectorAll('.comparar-tarjeta').length === 2 && [...document.querySelectorAll('.comparar-tarjeta')].every((c) => c.innerText.includes('Respuesta de'))`), 15_000);
  const modelosDuo = await page.eval(`[...document.querySelectorAll('.comparar-tarjeta header')].map((h) => h.textContent)`);
  assert.notEqual(modelosDuo[0], modelosDuo[1], 'La comparación debe usar dos modelos distintos');
  await foto(page, '07-comparar');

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
  assert.equal(prefsCode.codigo.preferencias.modelo, '', 'Klaud no debe tener preferencia propia guardada en la prueba');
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

  paso('Code: el cuadro de una sesión, imágenes con Ctrl+V y pastilla de uso');
  const cuadro = () => page.eval(`(() => {
    const q = (s) => document.querySelector(s); const v = (s) => q(s).getClientRects().length > 0; const c = (s) => { const r = q(s).getBoundingClientRect(); return Math.round(r.top + r.height / 2); };
    return { alto: Math.round(q('#code-dock .composer').getBoundingClientRect().height), texto: q('#prompt-code').placeholder, flecha: v('#code-send'), apagada: q('#code-send').disabled && q('#code-send').classList.contains('apagado'),
      unaLinea: new Set(['#code-mas', '#prompt-code', '#code-dictate', '#code-send'].map(c)).size === 1, mascota: v('.code-box .mascot'), fichas: document.querySelectorAll('#code-chips .chip-imagen').length, uso: v('#code-uso') && q('#code-uso').title };
  })()`);
  await until('cuadro de sesión quieto', async () => (await cuadro()).flecha);
  const vacio = await cuadro();
  // Con la pantalla de Windows al 150 % los bordes se redondean y mide 43,3.
  assert.ok(Math.abs(vacio.alto - 44) <= 1, JSON.stringify(vacio));
  assert.deepEqual({ ...vacio, uso: Boolean(vacio.uso) }, { alto: vacio.alto, texto: vacio.texto, flecha: true, apagada: true, unaLinea: true, mascota: false, fichas: 0, uso: true }, JSON.stringify(vacio));
  const pegar = (campo) => page.eval(`(async () => {
    const lienzo = Object.assign(document.createElement('canvas'), { width: 40, height: 30 }); lienzo.getContext('2d').fillRect(0, 0, 20, 30);
    const datos = new DataTransfer(); datos.items.add(new File([await new Promise((r) => lienzo.toBlob(r))], 'image.png', { type: 'image/png' }));
    const evento = new ClipboardEvent('paste', { clipboardData: datos, bubbles: true, cancelable: true });
    document.querySelector('${campo}').dispatchEvent(evento); return evento.defaultPrevented;
  })()`);
  const cargadas = (donde) => page.eval(`[...document.querySelectorAll('${donde} img')].filter((i) => i.naturalWidth === 40).length`);
  assert.equal(await pegar('#prompt-code'), true);
  await until('vista previa de la imagen pegada', async () => await cargadas('#code-chips') === 1);
  assert.equal((await cuadro()).apagada, false, 'Una imagen sola ya se puede mandar');
  await pegar('#prompt-code');
  await until('dos imágenes', async () => await cargadas('#code-chips') === 2);
  await page.click('#code-chips .chip-remove');
  await until('una quitada', async () => (await cuadro()).fichas === 1);
  await foto(page, '29-code-imagen');
  await page.ipcResultado('ajustes:cambiar', { tema: 'light' });
  await dormirFoto(page, '29-code-imagen-claro');
  await page.ipcResultado('ajustes:cambiar', { tema: 'dark' });
  await page.fill('#prompt-code', 'mirá esta imagen');
  await page.click('#code-send');
  await until('imagen en el mensaje enviado', async () => await cargadas('#code-messages .message.user') === 1 && (await cuadro()).fichas === 0);
  const ultimoPedido = () => JSON.parse(readFileSync(join(fakeHome, 'cli-args.jsonl'), 'utf8').trim().split('\n').at(-1));
  await until('Claude Code recibe la imagen', async () => ultimoPedido().prompt === 'mirá esta imagen');
  assert.equal(ultimoPedido().imagenes.length, 1);
  assert.equal(ultimoPedido().imagenes[0].tipo, 'image/png');
  await until('termina la respuesta con imagen', async () => (await page.ipcResultado('codigo:abrir', idSesion)).mensajes.at(-1).fin === 'listo');
  assert.deepEqual((await page.ipcResultado('codigo:abrir', idSesion)).ficha, { modelo: 'fake-model', contexto: 50_000, ventana: 200_000, limite: 200_000, estimado: false });

  paso('Code: panel de contexto, compactar y menú del modelo');
  assert.equal((await cuadro()).uso, 'Contexto: 25% usado');
  const panelContexto = () => page.eval(`(document.querySelector('.ctx:popover-open')?.innerText ?? '').replace(/\\s+/g, ' ')`);
  await page.click('#code-uso');
  await until('desglose del contexto', async () => (await panelContexto()).includes('Espacio libre'));
  let textoContexto = await panelContexto();
  for (const parte of ['25% usado', '50 k / 200 k', 'Automático (200 k)', 'Mensajes 30 k 15.0%', 'Skills 9.3 k 4.7%', 'Búfer de compactación automática 33 k 16.5%', 'Espacio libre 117 k 58.5%', 'Herramientas MCP (diferidas) 28 k —', '117 k hasta la compactación automática', 'Compactado hace 13 minutos']) assert.ok(textoContexto.includes(parte), `${parte} en ${textoContexto}`);
  assert.ok(!textoContexto.includes('Archivos de memoria'), 'Lo que no ocupa nada no se lista');
  const consultaContexto = JSON.parse(readFileSync(join(fakeHome, 'contexto.jsonl'), 'utf8').trim().split('\n').at(-1));
  for (const arg of ['--fork-session', '--no-session-persistence']) assert.ok(consultaContexto.args.includes(arg), 'Se mira una copia que no se guarda');
  await page.eval(`document.querySelector('.ctx [data-lista="skills"] summary').click()`);
  assert.match(await panelContexto(), /Skills 2 larga 9 k corta 300/);
  await foto(page, '32-code-contexto');
  await page.ipcResultado('ajustes:cambiar', { tema: 'light' });
  await dormirFoto(page, '32-code-contexto-claro');
  await page.ipcResultado('ajustes:cambiar', { tema: 'dark' });
  await page.eval(`(() => { const s = document.querySelector('.ctx-select'); s.value = '400000'; s.dispatchEvent(new Event('change')); })()`);
  await until('tamaño guardado', async () => (await page.ipcResultado('codigo:todo')).preferencias.compactar === 400_000);
  await page.fill('#prompt-code', 'a medio escribir');
  await page.eval(`document.querySelector('.ctx') || document.querySelector('#code-uso').click()`);
  await until('botón de compactar', async () => page.eval(`Boolean(document.querySelector('.ctx-pie button:not([disabled])'))`));
  await page.click('.ctx-pie button');
  await until('sesión compactada', async () => (await page.ipcResultado('codigo:abrir', idSesion)).mensajes.at(-1).bloques?.some((b) => b.t === 'compactado'));
  await page.see('Claude resumió la conversación para liberar contexto');
  await until('pastilla después de compactar', async () => (await cuadro()).uso === 'Contexto: 16% usado');
  assert.equal(await page.eval(`document.querySelector('#prompt-code').value`), 'a medio escribir');
  const ajustesDe = (pedido) => { const { args } = pedido; const crudo = args.find((a) => a.startsWith('--settings='))?.slice(11) ?? args[args.indexOf('--settings') + 1]; return JSON.parse(crudo.startsWith('{') ? crudo : readFileSync(crudo, 'utf8')); };
  assert.equal(ultimoPedido().prompt, '/compact');
  assert.equal(ajustesDe(ultimoPedido()).autoCompactWindow, 400_000);
  await page.fill('#prompt-code', '');
  await page.ipcResultado('codigo:modelo', { compactar: 0 });

  const menuDe = (cual) => page.eval(`(document.querySelector('${cual}:popover-open')?.innerText ?? '').replace(/\\s+/g, ' ').trim()`);
  await page.click('#code-model-opt');
  await until('modelos de Claude Code', async () => (await menuDe('.mm')).startsWith('Modelo Opus 5.6 Predeterminado'));
  assert.match(await menuDe('.mm'), /Sonnet 5.6 2 Fable 5.2 Requiere créditos de uso 3 Haiku 5.5 4 Esfuerzo .*Más modelos/);
  await page.eval(`document.querySelector('.mm [data-lado="mas"]').click()`);
  await until('más modelos', async () => (await menuDe('.mm-lado')).startsWith('Opus 5.5 Haiku 4.5 Opus 4.6'));
  await foto(page, '34-code-mas-modelos');
  await page.eval(`document.querySelector('.mm [data-lado="esfuerzo"]').click()`);
  await until('esfuerzo al costado', async () => /Medio Recomendado Alto Extra Máx Uso de 5× o más Ultracode/.test(await menuDe('.mm-lado')));
  assert.ok(await page.eval(`(() => { const a = document.querySelector('.mm').getBoundingClientRect(), b = document.querySelector('.mm-lado').getBoundingClientRect(); return b.right <= a.left || b.left >= a.right; })()`), 'El costado no tapa el menú');
  await foto(page, '33-code-esfuerzo');
  await page.ipcResultado('ajustes:cambiar', { tema: 'light' });
  await dormirFoto(page, '33-code-esfuerzo-claro');
  await page.ipcResultado('ajustes:cambiar', { tema: 'dark' });
  await page.eval(`document.querySelector('.mm-ultracode input').click()`);
  await until('Ultracode en esta sesión', async () => (await page.ipcResultado('codigo:abrir', idSesion)).ultracode === true);
  await page.eval(`[...document.querySelectorAll('.mm-lado .mm-fila')].find((b) => b.innerText.startsWith('Alto')).click()`);
  await until('esfuerzo elegido', async () => (await page.ipcResultado('codigo:todo')).preferencias.esfuerzo === 'high' && await menuDe('.mm') === '');
  await page.click('#code-model-opt');
  await until('menú otra vez', async () => (await menuDe('.mm')).includes('Esfuerzo Alto'));
  await page.eval(`document.querySelector('.mm button').dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true, cancelable: true }))`);
  await until('modelo con el número', async () => page.eval(`document.querySelector('#code-model-opt').innerText.replace(/\\s+/g, ' ').trim() === 'Sonnet 5.6 Alto'`));
  await page.fill('#prompt-code', 'con otro modelo');
  await page.click('#code-send');
  await until('pedido con lo elegido', async () => ultimoPedido().prompt === 'con otro modelo');
  assert.equal(ajustesDe(ultimoPedido()).ultracode, true);
  const valorDe = (nombre) => { const { args } = ultimoPedido(); return args.find((a) => a.startsWith(`${nombre}=`))?.slice(nombre.length + 1) ?? args[args.indexOf(nombre) + 1]; };
  assert.deepEqual([valorDe('--model'), valorDe('--effort')], ['claude-sonnet-5-6', 'high']);
  await until('termina', async () => (await page.ipcResultado('codigo:abrir', idSesion)).mensajes.at(-1).fin === 'listo');
  await page.ipcResultado('codigo:modelo', { id: idSesion, modelo: '', esfuerzo: '', ultracode: false });
  await page.click('#code-mas');
  await page.clickTexto('.menu .side-item', 'Skills y comandos');
  await until('menú de comandos desde +', async () => page.eval(`document.querySelector('#comandos').hidden === false && document.querySelector('#prompt-code').value === '/'`));
  await page.fill('#prompt-code', '');

  paso('Panel de Código: entorno, pestaña, Archivos, terminal que sigue abierta, Cambios por archivo y Navegador');
  await page.click('#btn-panel');
  await until('panel abierto en el entorno', async () => page.eval(`!document.querySelector('#code-panel').hidden && Boolean(document.querySelector('#code-panel .code-entorno')) && !document.querySelector('.code-panel-lanzador')`));
  assert.equal(await page.eval(`document.querySelector('.code-entorno-fila').innerText.replace(/\\s+/g, ' ').trim()`), 'Remote Control Sin conectar');
  await foto(page, '09-code-panel-inicio');
  await page.click('#code-title');
  await until('menú de la sesión', async () => page.eval(`['Abrir en', 'Marcar como no leído', 'Copiar ID de sesión', 'Copiar enlace', 'Mover', 'Compartir', 'Bifurcar', 'Modo de permisos', 'Archivar'].every((texto) => document.querySelector('#menu').innerText.includes(texto))`));
  await foto(page, '35-code-menu-sesion');
  await page.eval(`document.querySelector('#menu').hidePopover()`);
  await page.click('#code-panel-mas');
  await until('menú + del panel', async () => page.eval(`Boolean(document.querySelector('.flyout.menu.panel-menu:popover-open'))`));
  assert.deepEqual(
    await page.eval(`[...document.querySelectorAll('.flyout.menu.panel-menu:popover-open .side-item')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim())`),
    ['Cambios Ctrl+Mayús+D', 'Navegador Ctrl+Mayús+B', 'Archivos Ctrl+Mayús+F', 'Terminal Ctrl+\\'],
  );
  await foto(page, '09a-code-panel-menu');
  await page.clickTexto('.flyout.menu.panel-menu .side-item', 'Archivos');
  await until('Archivos abierto desde +', async () => page.eval(`document.querySelector('#code-panel .code-panel-titulo')?.textContent === 'Archivos' && Boolean(document.querySelector('#code-panel .file-row'))`));
  await page.see('nota.txt');
  await foto(page, '09-code-panel-archivos');
  await page.clickTexto('#code-panel .file-row', 'nota.txt');
  await page.see('hola mundo modificado');
  const elegirPanel = async (nombre) => {
    await page.click('#code-panel-mas');
    await until(`menú + para ${nombre}`, async () => page.eval(`Boolean(document.querySelector('.flyout.menu.panel-menu:popover-open'))`));
    await page.clickTexto('.flyout.menu.panel-menu .side-item', nombre);
  };
  await elegirPanel('Terminal');
  const pantalla = () => page.eval(`[...document.querySelectorAll('.terminal-log .xterm-rows > div')].map((fila) => fila.textContent.trimEnd()).join('\\n').trimEnd()`);
  const teclear = (texto) => page.enviar('Input.insertText', { text: texto });
  const pulsar = async (key, codigo, modifiers = 0) => {
    const tecla = { key, code: /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: codigo, modifiers };
    await page.enviar('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...tecla });
    await page.enviar('Input.dispatchKeyEvent', { type: 'keyUp', ...tecla });
  };
  const enTerminal = async (comando) => { await teclear(comando); await pulsar('Enter', 13); };
  const enPantallaT = (texto) => until(`terminal: ${texto}`, async () => (texto instanceof RegExp ? texto.test(await pantalla()) : (await pantalla()).includes(texto)), 15_000);
  await enPantallaT(/proyecto>$/);
  assert.ok(await page.eval(`(() => { const c = document.querySelector('.terminal-log .xterm-rows span'); return getComputedStyle(c).fontFamily.includes('Consolas') && c.getBoundingClientRect().height > 8; })()`), 'xterm se dibuja con sus estilos');
  await enTerminal('mkdir ñandú & cd ñandú');
  await enPantallaT(/ñandú>$/);
  await enTerminal('set /p NOMBRE=Nombre:');
  await enPantallaT(/Nombre:$/);
  await enTerminal('Ana');
  await enTerminal('echo hola-%NOMBRE%');
  await enPantallaT('\nhola-Ana');
  // Un programa de pantalla completa: pinta en la pantalla alternativa, lee teclas sueltas y al salir devuelve la anterior.
  await enTerminal(`"${process.execPath}" "${join(root, 'scripts', 'pantalla-completa.mjs')}"`);
  await enPantallaT('EDITOR DE PRUEBA');
  const columnas = Number(/columnas: (\d+)/.exec(await pantalla())[1]);
  assert.ok(!(await pantalla()).includes('hola-Ana'), 'ocupa toda la pantalla');
  assert.deepEqual(await page.eval(`[...document.querySelectorAll('.terminal-log .xterm-rows span')].filter((s) => /EDITOR|columnas/.test(s.textContent)).map((s) => getComputedStyle(s).color)`), ['rgb(20, 20, 20)', 'rgb(217, 119, 87)'], 'los colores se ven');
  await pulsar('ArrowDown', 40);
  await enPantallaT('tecla: abajo');
  await page.click('#code-panel [title="Ampliar panel"]');
  await until('el programa se entera del tamaño nuevo', async () => Number(/columnas: (\d+)/.exec(await pantalla())?.[1]) > columnas, 10_000);
  await foto(page, '09b-code-panel-terminal');
  await page.click('#code-panel [title="Reducir panel"]');
  assert.ok((await pantalla()).includes('EDITOR DE PRUEBA'), 'sigue como estaba al cambiar la vista');
  await page.eval(`document.querySelector('.terminal-log .xterm-helper-textarea').focus()`);
  await pulsar('q', 81);
  await enPantallaT('hola-Ana');
  await enTerminal('ping -n 40 127.0.0.1');
  await enPantallaT('127.0.0.1');
  await pulsar('c', 67, 2);
  await enPantallaT(/\^C\n[^]*ñandú>$/);
  await enTerminal('cd .. & rmdir ñandú');
  await enPantallaT(/proyecto>$/);
  await page.click('#code-panel .code-panel-quitar');
  await until('la pestaña se cierra y el panel sigue', async () => page.eval(`!document.querySelector('#code-panel').hidden && Boolean(document.querySelector('.code-entorno'))`));
  await elegirPanel('Cambios');
  await until('archivo con cambios', async () => page.eval(`document.querySelector('.cambio summary')?.innerText.includes('nota.txt')`));
  await page.click('.cambio summary');
  await until('diff del archivo', async () => page.eval(`Boolean(document.querySelector('.cambio .mas') && document.querySelector('.cambio .menos'))`));
  await page.click('#code-panel button[title="Ampliar panel"]');
  await until('panel ampliado', async () => page.eval(`document.querySelector('#code-panel').offsetWidth > innerWidth * 0.7`));
  await page.click('#code-panel button[title="Reducir panel"]');
  await foto(page, '10-code-panel-cambios');
  await elegirPanel('Navegador');
  await until('navegador integrado', async () => page.eval(`Boolean(document.querySelector('#code-panel .code-browser'))`));
  await page.click('#code-panel button[title="Cerrar panel"]');
  await until('panel cerrado', async () => page.eval(`document.querySelector('#code-panel').hidden === true`));

  paso('Code: permisos de una sola sesión, mover a un proyecto, compartir y empezar desde cero');
  const general = (await page.ipcResultado('codigo:todo')).preferencias.permisos;
  await page.click('#code-title');
  await page.clickTexto('#menu button', 'Modo de permisos');
  await page.clickTexto('#menu button', 'Solo planificar');
  await until('modo de la sesión', async () => (await page.ipcResultado('codigo:todo')).sesiones.find(({ id }) => id === idSesion).permisos === 'plan');
  assert.equal((await page.ipcResultado('codigo:todo')).preferencias.permisos, general);
  await page.fill('#prompt-code', 'solo el plan');
  await page.click('#code-send');
  await until('pedido con ese modo', async () => ultimoPedido().prompt === 'solo el plan');
  assert.equal(valorDe('--permission-mode'), 'plan');
  await until('termina el plan', async () => (await page.ipcResultado('codigo:abrir', idSesion)).mensajes.at(-1).fin === 'listo');
  assert.ok((await page.ipc('codigo:cambiar', { id: idSesion, permisos: 'bypassPermissions' })).error, 'sin permisos exige habilitarlo');
  await page.ipcResultado('codigo:cambiar', { id: idSesion, permisos: null });
  const proyectoCode = await page.ipcResultado('proyecto:guardar', { nombre: 'Para Code', descripcion: '' });
  await page.ipcResultado('codigo:cambiar', { id: idSesion, proyecto: proyectoCode.id });
  assert.equal((await page.ipcResultado('codigo:todo')).sesiones.find(({ id }) => id === idSesion).proyecto, proyectoCode.id);
  await page.ipcResultado('proyecto:eliminar', proyectoCode.id);
  assert.equal((await page.ipcResultado('codigo:todo')).sesiones.find(({ id }) => id === idSesion).proyecto, null);
  await page.click('#btn-code-compartir');
  await page.see('Esta sesión está solo en tu computadora');
  await page.eval(`document.querySelector('#menu').hidePopover()`);
  const desdeCero = (await page.ipcResultado('codigo:enviar', { texto: 'Un juego de ñandúes', desdeCero: true })).sesion;
  assert.ok(desdeCero.carpeta.endsWith(join('Klaud', 'un-juego-de-nandues')) && desdeCero.carpeta.startsWith(fakeHome), desdeCero.carpeta);
  await until('termina la nueva', async () => (await page.ipcResultado('codigo:abrir', desdeCero.id)).mensajes.at(-1).fin === 'listo');
  await page.ipcResultado('codigo:eliminar', desdeCero.id);

  paso('Panel de Código en la portada, sin una sesión');
  await page.click('#btn-code-new');
  await until('portada', async () => page.eval(`document.querySelector('#code-home').hidden === false`));
  await page.click('#btn-panel');
  await until('iniciador en la portada', async () => page.eval(`Boolean(document.querySelector('#code-panel .code-panel-lanzador')) && !document.querySelector('.code-entorno')`));
  assert.deepEqual(
    await page.eval(`[...document.querySelectorAll('.code-panel-opcion')].map((b) => [b.dataset.panel, b.querySelector('.code-panel-opcion-label').textContent, b.querySelector('.code-panel-atajo').textContent])`),
    [
      ['cambios', 'Cambios', 'Ctrl+Mayús+D'],
      ['navegador', 'Navegador', 'Ctrl+Mayús+B'],
      ['archivos', 'Archivos', 'Ctrl+Mayús+F'],
      ['terminal', 'Terminal', 'Ctrl+\\'],
    ],
  );
  await foto(page, '09c-code-panel-portada');
  await page.click('.code-panel-opcion[data-panel="terminal"]');
  await until('terminal de la portada', async () => page.eval(`Boolean(document.querySelector('.terminal-log .xterm') || document.querySelector('.panel-sin-carpeta'))`));
  await page.click('#btn-panel');
  await until('panel cerrado con el botón de la barra', async () => page.eval(`document.querySelector('#code-panel').hidden === true && document.querySelector('#btn-panel').getAttribute('aria-expanded') === 'false'`));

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
  const anotar = (type, content) => appendFileSync(transcripcion, `${JSON.stringify({ type, timestamp: new Date().toISOString(), sessionId: idViva, cwd: espacio, message: { role: type, content } })}\n`);
  const enPantalla = (texto) => page.eval(`document.querySelector('#code-messages').textContent.includes(${JSON.stringify(texto)})`); // los que no se ven no se dibujan: innerText los saltea
  const tira = () => page.eval(`document.querySelector('.code-viva:not([hidden])')?.innerText ?? ''`);
  const enVivo = () => page.eval(`document.querySelector('#code-viva-opt').hidden ? '' : document.querySelector('#code-viva-opt').innerText.trim()`);
  // Con algo a medio escribir no se cambia de pantalla.
  await page.fill('#prompt-code', 'borrador sin enviar');
  registrar();
  await until('aviso sin cambiar de pantalla', async () => page.eval(`document.body.innerText.includes('Se abrió Claude Code en una terminal')`), 10_000);
  assert.equal(await enVivo(), '');
  await page.fill('#prompt-code', '');
  rmSync(registro);
  await until('terminal sin mensajes fuera de la lista', async () => (await page.ipcResultado('codigo:todo')).sesiones.every((x) => !x.viva && x.titulo !== 'proyecto-7f'), 10_000);
  registrar();
  await until('la sesión se abre sola', async () => (await enVivo()) === 'Remote Control', 10_000);
  assert.equal(await tira(), '');
  anotar('user', 'hola desde la terminal');
  registrar({ status: 'busy', name: 'Saludo inicial' });
  await until('mensaje de la terminal en vivo', async () => (await enPantalla('hola desde la terminal')) && (await enPantalla('Trabajando…')), 10_000);
  const gira = await page.eval(`(() => { const a = document.querySelector('.working .actividad'); return { tipo: a?.dataset.tipo, puntos: a?.children.length, titulo: a?.title, mueve: a?.getAnimations({ subtree: true }).length }; })()`);
  assert.deepEqual(gira, { tipo: 'trabajar', puntos: 4, titulo: 'Claude está ejecutando un comando o trabajando', mueve: 4 }, 'Mientras trabaja se cruzan cuatro puntos');
  const iconos = await page.eval(`import('./actividad.js').then(({ ACTIVIDADES, actividad }) => Object.keys(ACTIVIDADES).map((tipo) => { const a = actividad(tipo); document.body.append(a); const r = [tipo, a.getAnimations({ subtree: true }).length, Boolean(a.title)]; a.remove(); return r.join(); }))`);
  assert.deepEqual(iconos, ['trabajar,4,true', 'pensar,3,true', 'crear,2,true', 'esperar,3,true'], 'Cada actividad tiene su icono animado y dice para qué es');
  assert.equal(await page.eval(`document.querySelectorAll('.mascot').length`), 1, 'Hay un solo Claude chiquito');
  // Con otra ventana al frente, los puntos quedan en pausa y después siguen.
  const puntos = (si) => page.eval(`import('./foco.js').then(({ ponerFoco }) => { ponerFoco(${si}); return [...new Set(document.querySelector('.working .actividad').getAnimations({ subtree: true }).map((a) => a.playState))].join(); })`);
  assert.deepEqual([await puntos(false), await puntos(true)], ['paused', 'running']);
  // Lo que ya estaba dibujado se aprovecha, y lo que sale de la pantalla deja de moverse.
  await page.eval(`(() => { window.marcado = document.querySelector('#code-messages .message.user'); window.sueltas = [...document.querySelectorAll('.working .actividad i')].flatMap((i) => i.getAnimations()); return true; })()`);
  // Imágenes pegadas en la terminal y mensajes mandados mientras Claude trabaja.
  const pixel = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: readFileSync(join(root, 'src', 'assets', 'icon.png')).toString('base64') } };
  const fotos = () => page.eval(`[...document.querySelectorAll('#code-messages .message.user')].map((m) => [m.innerText.trim().split('\\n')[0], m.querySelectorAll('img').length, [...m.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0)].join('|'))`);
  anotar('user', [pixel, { type: 'text', text: 'mirá esta imagen' }]);
  anotar('assistant', [{ type: 'text', text: 'La veo.' }]);
  // Las capturas que mira Claude: miniaturas junto al paso, y en grande al tocarlas.
  for (let i = 0; i < 4; i += 1) {
    anotar('assistant', [{ type: 'tool_use', id: `foto${i}`, name: 'Read', input: { file_path: `captura${i}.png` } }]);
    anotar('user', [{ type: 'tool_result', tool_use_id: `foto${i}`, content: [pixel] }]);
  }
  const miniaturas = () => page.eval(`(() => { const f = [...document.querySelectorAll('.paso-fotos')].at(-1); return f ? [f.innerText.trim(), ...[...f.querySelectorAll('img')].map((i) => i.complete && i.naturalWidth > 0)].join() : ''; })()`);
  await until('capturas en miniatura', async () => (await miniaturas()) === '+1,true,true,true', 10_000);
  assert.ok(await page.eval(`window.marcado === document.querySelector('#code-messages .message.user')`), 'Un mensaje que no cambió no se vuelve a dibujar');
  assert.deepEqual(await page.eval(`[window.sueltas.length, window.sueltas.filter((a) => a.playState === 'running' && !a.effect.target.isConnected).length]`), [4, 0], 'No quedan animaciones de dibujos que ya no están');
  // De cada avance llega solo lo que cambió, y si falta algo de antes la sesión se pide entera.
  await page.eval(`(() => { window.llegadas = []; window.rusty.alAvanceCodigo((id, a) => window.llegadas.push([a.base, a.version, a.desde, a.cola.length])); return true; })()`);
  anotar('assistant', [{ type: 'text', text: 'Sigo con lo otro.' }]);
  await until('llega el mensaje nuevo', () => enPantalla('Sigo con lo otro.'), 10_000);
  const llegadas = (await page.eval('window.llegadas')).filter(([, , , cuantos]) => cuantos);
  assert.ok(llegadas.length && llegadas.every(([base, version, desde, cuantos]) => version === base + 1 && desde > 0 && cuantos <= 2), `solo lo nuevo: ${JSON.stringify(llegadas)}`);
  await foto(page, '13x-miniaturas');
  await page.click('.paso-fotos button');
  await until('imagen en grande', () => page.eval(`document.querySelector('.visor-imagen[open] img')?.naturalWidth > 0`));
  assert.equal(await page.eval(`[...document.querySelectorAll('.step.paso')].at(-1).open`), false, 'Tocar la imagen no abre los pasos');
  // Se recorren todas las de la conversación, también las que no entran en la miniatura.
  const visor = () => page.eval(`document.querySelector('.visor-cuenta').innerText + '|' + document.querySelectorAll('.visor-marco').length + '|' + document.querySelector('.visor-pasar button:last-child').disabled`);
  assert.equal(await visor(), '3 de 5|5|false');
  await page.click('.visor-pasar button:last-child');
  await sleep(300);
  await foto(page, '13y-visor');
  await page.eval(`document.querySelector('.visor-imagen').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
  assert.equal(await visor(), '5 de 5|3|true');
  const medio = await page.eval(`(() => { const r = document.querySelector('.visor-marco[data-lugar="0"] img').getBoundingClientRect(); return [(r.left + r.right) / 2 - innerWidth / 2, (r.top + r.bottom) / 2 - innerHeight / 2].map(Math.round); })()`);
  assert.deepEqual(medio, [0, 0], 'la imagen queda en el centro');
  await page.eval(`document.querySelector('.visor-tira').click()`);
  await until('un clic afuera cierra', () => page.eval(`!document.querySelector('.visor-imagen[open]')`));
  const encolar = (prompt, extra) => appendFileSync(transcripcion, `${JSON.stringify({ type: 'attachment', uuid: randomUUID(), timestamp: new Date().toISOString(), sessionId: idViva, attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt, ...extra } })}\n`);
  const cola = (operation, content) => appendFileSync(transcripcion, `${JSON.stringify({ type: 'queue-operation', operation, content, timestamp: new Date().toISOString(), sessionId: idViva })}\n`);
  const esperando = () => page.eval(`[...document.querySelectorAll('.en-espera')].map((x) => x.innerText.trim().replace(/\\s+/g, ' ')).join('|')`);
  cola('enqueue', '<task-notification> tarea');
  cola('enqueue', 'después seguí con esto');
  cola('enqueue');
  await until('mensajes en espera', async () => (await esperando()) === 'después seguí con esto En espera|Un mensaje en espera en la terminal. Aparece acá cuando Claude lo lee.', 10_000);
  await foto(page, '13x-en-espera');
  cola('remove', 'otra cosa mientras trabajás');
  cola('remove', 'después seguí con esto');
  encolar([pixel, pixel, { type: 'text', text: 'otra cosa mientras trabajás' }]);
  encolar('aviso interno', { commandMode: 'task-notification', origin: { kind: 'task-notification' } });
  await until('imágenes y mensajes de la terminal', async () => JSON.stringify(await fotos()) === JSON.stringify(['hola desde la terminal|0|true', 'mirá esta imagen|1|true', 'otra cosa mientras trabajás|2|true']), 10_000);
  assert.equal(await enPantalla('aviso interno'), false);
  assert.equal(await esperando(), '');
  await foto(page, '13x-imagenes');
  // El icono de la fila dice cómo está la sesión, y todos comparten el mismo centro.
  const marcaViva = () => page.eval(`[...document.querySelectorAll('#code-list .chat-row')].find((f) => f.innerText.includes('Saludo inicial'))?.querySelector('.marca-fila')?.title`);
  await until('marca: trabajando', async () => (await marcaViva()) === 'Trabajando', 10_000);
  await foto(page, '13z-marcas');
  registrar({ name: 'Saludo inicial' });
  await until('marca: activa', async () => (await marcaViva()) === 'Sesión activa', 10_000);
  registrar({ name: 'Saludo inicial', bridgeSessionId: undefined });
  await until('marca: sin nube', async () => (await marcaViva() ?? '').includes('no se pudo conectar con la nube'), 10_000);
  await foto(page, '13z-sin-nube');
  const centros = await page.eval(`[...document.querySelectorAll('#code-list .chat-row')].flatMap((fila) => {
    const centro = (el) => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2].map((n) => Math.round(n * 2) / 2); };
    const marca = fila.querySelector('.marca-fila > *');
    return marca ? [{ marca: centro(marca), mas: centro(fila.querySelector('.row-more')) }] : [];
  })`);
  assert.ok(centros.length > 1);
  for (const { marca, mas } of centros) assert.ok(Math.abs(marca[0] - mas[0]) <= 0.5 && Math.abs(marca[1] - mas[1]) <= 0.5, JSON.stringify(centros));

  // Filtro de la lista: la única abierta es la de la terminal.
  const enLista = () => page.eval(`[...document.querySelectorAll('#code-list [data-sesion] .side-item > .clip')].map((x) => x.textContent)`);
  const grupos = () => page.eval(`[...document.querySelectorAll('#code-list .list-grupo')].map((x) => x.textContent).join()`);
  const todasVisibles = (await enLista()).length;
  assert.ok(todasVisibles > 2);
  await page.click('#btn-code-filtro');
  await foto(page, '13y-filtro-menu');
  await page.clickTexto('#menu button', 'Activas');
  assert.deepEqual(await enLista(), ['Saludo inicial']);
  assert.ok(await page.eval(`document.querySelector('#menu').matches(':popover-open')`), 'Se pueden marcar varios');
  await page.clickTexto('#menu button', 'Cerradas');
  assert.equal((await enLista()).length, todasVisibles, 'Activas o cerradas son todas');
  await page.clickTexto('#menu button', 'Cerradas');
  await page.clickTexto('#menu button', 'Carpeta');
  await until('carpetas', () => page.eval(`Boolean(document.querySelector('#menu .menu-buscar'))`));
  await page.clickTexto('#menu button', 'Volver');
  await page.clickTexto('#menu button', 'Agrupar por');
  await page.clickTexto('#menu button', 'Estado');
  assert.equal(await grupos(), 'Sin conexión con la nube');
  await foto(page, '13y-filtro');
  // La lista sigue al estado: al cerrarse la terminal, deja de ser activa.
  assert.match(await page.eval(`document.querySelector('.filtro-resumen').innerText.replace(/\\s+/g, ' ')`), new RegExp(`^Activas 1/${todasVisibles}$`));
  await page.click('.filtro-resumen button');
  assert.equal((await enLista()).length, todasVisibles);
  assert.equal(await grupos(), 'Sin conexión con la nube,Cerradas');
  await page.click('#btn-code-filtro');
  await page.clickTexto('#menu button', 'Buscar por nombre');
  await page.fill('#code-filtro-texto', 'zzzz');
  await page.see('Ninguna sesión coincide con el filtro');
  await page.click('.filtro-resumen button');
  await page.click('#btn-code-filtro');
  await page.clickTexto('#menu button', 'Agrupar por');
  await page.clickTexto('#menu button', 'Sin agrupar');
  assert.equal(await grupos(), '');
  registrar({ status: 'busy', name: 'Saludo inicial' });
  await until('nombre actualizado', async () => page.eval(`document.querySelector('#code-list').innerText.includes('Saludo inicial')`), 10_000);
  anotar('assistant', [{ type: 'text', text: 'respuesta en vivo' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }]);
  appendFileSync(transcripcion, `${JSON.stringify({ type: 'assistant', effort: 'high', sessionId: idViva, message: { role: 'assistant', model: 'claude-opus-5-6', content: [], usage: { input_tokens: 5, cache_read_input_tokens: 1200 } } })}\n`);
  await until('modelo y esfuerzo reales de la terminal', async () => page.eval(`document.querySelector('#code-model-opt').innerText.replace(/\\s+/g, ' ').trim() === 'Opus 5.6 Alto'`), 10_000);
  const enVivoId = (await page.ipcResultado('codigo:todo')).sesiones.find((x) => x.viva).id;
  const fichaViva = async () => (await page.ipcResultado('codigo:abrir', enVivoId)).ficha;
  assert.equal((await fichaViva()).limite, null, 'Sin datos no se inventa un límite');
  assert.equal((await cuadro()).uso, 'Contexto: 1.2 k');
  const suelto = (objeto) => appendFileSync(transcripcion, `${JSON.stringify({ sessionId: idViva, ...objeto })}\n`);
  suelto({ type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 366_100, postTokens: 40_000 } });
  suelto({ type: 'user', isCompactSummary: true, message: { role: 'user', content: 'RESUMEN INTERNO' } });
  anotar('assistant', [{ type: 'tool_use', id: 't0', name: 'Bash', input: { command: 'npm test', description: 'Probar todo' } }]);
  await until('lo que está haciendo y hace cuánto', () => page.eval(`/^Ejecutando un comando\\s+\\d+s$/.test(document.querySelector('#code-messages .step.vivo summary')?.innerText.trim() ?? '')`), 10_000);
  await foto(page, '13a-paso-en-curso');
  suelto({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't0', content: 'ok' }] } });
  await until('el renglón queda con la descripción del comando', () => page.eval(`[...document.querySelectorAll('#code-messages .step summary')].some((x) => x.innerText.trim() === 'Probar todo')`), 10_000);
  // La respuesta aparece mientras se escribe, con el aviso que Klaud agrega a Claude Code si se activa.
  const ajustesCli = join(fakeHome, '.claude', 'settings.json');
  const antesCli = existsSync(ajustesCli) ? readFileSync(ajustesCli, 'utf8') : null;
  assert.equal((await page.ipcResultado('codigo:todo')).respuestaEnVivo, false, 'No se activa solo');
  assert.equal((await page.ipcResultado('codigo:configuracion', { respuestaEnVivo: true })).respuestaEnVivo, true);
  const gancho = JSON.parse(readFileSync(ajustesCli, 'utf8')).hooks.MessageDisplay[0].hooks[0];
  const escribe = (index, delta, final = false) => fetch(gancho.url, { method: 'POST', headers: gancho.headers, body: JSON.stringify({ hook_event_name: 'MessageDisplay', session_id: idViva, message_id: 'm-vivo', index, final, delta }) });
  await escribe(0, 'Primer renglón.\n\n');
  await until('primer renglón en vivo', () => enPantalla('Primer renglón.'), 3000);
  await escribe(1, 'Segundo renglón.');
  await until('segundo renglón en vivo', () => enPantalla('Segundo renglón.'), 3000);
  await foto(page, '13c-respuesta-en-vivo');
  anotar('assistant', [{ type: 'text', text: 'Primer renglón.\n\nSegundo renglón.\n\nY el final.' }]);
  await until('respuesta completa', () => enPantalla('Y el final.'), 10_000);
  assert.equal(await page.eval(`document.querySelector('#code-messages').innerText.split('Primer renglón.').length`), 2, 'No se repite');
  await page.ipcResultado('codigo:configuracion', { respuestaEnVivo: false });
  assert.deepEqual(JSON.parse(readFileSync(ajustesCli, 'utf8')), antesCli ? JSON.parse(antesCli) : {}, 'Al apagarla, la configuración queda como estaba');
  await assert.rejects(escribe(2, 'x'), 'El servidor se cerró');
  await until('compactada y trabajando: todavía sin número', async () => (await cuadro()).uso === 'Contexto: recién compactado', 10_000);
  registrar({ status: 'idle', name: 'Saludo inicial' });
  await until('límite deducido de la terminal', async () => (await cuadro()).uso === 'Contexto: 8% usado', 10_000);
  await page.click('#code-uso');
  await until('panel de la terminal', async () => (await panelContexto()).includes('Automático (400 k)') && (await panelContexto()).includes('compactó sola la última vez'));
  await page.click('#code-uso');
  assert.equal(await enPantalla('RESUMEN INTERNO'), false);
  suelto({ type: 'user', message: { role: 'user', content: '<command-name>/effort</command-name>\n<command-message>effort</command-message>\n<command-args>medium</command-args>' } });
  suelto({ type: 'user', message: { role: 'user', content: '<local-command-stdout>Set effort level to medium (saved as your default for new sessions): x</local-command-stdout>' } });
  await until('esfuerzo cambiado en la terminal', async () => await enPantalla('/effort medium') && page.eval(`document.querySelector('#code-model-opt').innerText.includes('Medio')`), 10_000);
  await page.click('#code-model-opt');
  await until('aviso de la terminal en el menú', async () => (await menuDe('.mm')).includes('queda también para las sesiones nuevas de Claude Code'));
  await page.click('#code-model-opt');
  // La terminal sigue trabajando y vuelve a pedir la herramienta.
  anotar('assistant', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }]);
  registrar({ status: 'waiting', waitingFor: 'permission prompt', name: 'Saludo inicial' });
  assert.equal(await page.eval(`document.querySelectorAll('#code-messages .step.vivo').length`), 0, 'Esperando un permiso no corre nada');
  await until('permiso visible con lo que se aprueba', async () => { const t = await tira(); return t.includes('Bash') && t.includes('npm test') && t.includes('Permitir') && t.includes('Rechazar'); }, 10_000);
  await foto(page, '13-terminal-en-vivo');
  const vivaId = (await page.ipcResultado('codigo:todo')).sesiones.find((x) => x.viva).id;
  assert.match((await page.ipc('codigo:enviar', { id: vivaId, texto: '1' })).error ?? '', /espera una respuesta/, 'Un mensaje no puede contestar un permiso');
  assert.match((await page.ipc('codigo:responder', { id: vivaId, herramienta: 'otra', permitir: true })).error ?? '', /ya no está pendiente/);
  // Dos herramientas pendientes: no se sabe cuál se aprueba, así que se manda a la terminal.
  anotar('assistant', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'otro' } }]);
  await until('permiso ambiguo sin botones', async () => { const t = await tira(); return t.includes('contestá en la terminal') && !t.includes('Permitir'); }, 10_000);
  // Los archivos que cambió se listan cuando termina, no mientras espera o trabaja.
  const tarjeta = () => page.eval(`document.querySelector('#code-messages .hechos')?.innerText.replace(/\\s+/g, ' ').trim() ?? ''`);
  const editado = (nombre, lines) => ({ filePath: join(espacio, nombre), hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines }] });
  const hecho = (id, toolUseResult) => suelto({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, toolUseResult });
  hecho('t1', { stdout: '', bashEditDiff: { files: ['uno.js', 'dos.js', 'tres.js'].map((n) => editado(n, ['-viejo', `+nuevo de ${n}`, '+otra'])), changedFiles: [...['uno.js', 'dos.js', 'tres.js'].map((n) => join(espacio, n)), join(espacio, 'foto.png')], createdFiles: [join(espacio, 'foto.png')], moreFiles: 1 } });
  hecho('t2', { filePath: join(espacio, 'uno.js').replaceAll('\\', '/'), structuredPatch: [{ oldStart: 9, oldLines: 0, newStart: 9, newLines: 1000, lines: Array.from({ length: 1000 }, (_, i) => `+linea ${i}`) }] });
  anotar('assistant', [{ type: 'text', text: 'Quedaron los cambios.' }]);
  await until('final en la terminal', () => enPantalla('Quedaron los cambios.'), 10_000);
  assert.equal(await tarjeta(), '', 'Esperando un permiso todavía no terminó');
  // Tokens por segundo: 300 tokens en 5 s desde lo anterior, con los datos que anota Claude Code.
  const hora = (mas) => new Date(Date.now() + mas).toISOString();
  suelto({ type: 'user', timestamp: hora(0), message: { role: 'user', content: 'medime' } });
  suelto({ type: 'assistant', timestamp: hora(5000), message: { id: 'msg_medido', role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: 'Medido.' }], usage: { input_tokens: 5, output_tokens: 300 } } });
  const velocidad = () => page.eval(`(() => { const v = document.querySelector('#code-dock .velocidad'); return v && !v.hidden ? v.innerText.trim() + ' | ' + v.title : ''; })()`);
  await until('velocímetro', async () => /^60 tok\/s \| Promedio de la respuesta: 60 tokens por segundo \(300 en 5 s, contando la espera\)$/.test(await velocidad()), 10_000).catch(async (error) => { throw new Error(`${error.message}: ${await velocidad()}`); });
  await foto(page, '13d-velocimetro');
  registrar({ status: 'idle', name: 'Saludo inicial' });
  await until('archivos modificados', async () => (await tarjeta()) === 'Se modificaron 4 archivos +1.006 −3 uno.js +1.002 −1 dos.js +2 −1 tres.js +2 −1 Mostrar 1 más', 10_000).catch(async (error) => { throw new Error(`${error.message}: ${await tarjeta()}`); });
  // Los pasos seguidos van en un solo renglón, con lo que editó cada uno adentro.
  const renglones = () => page.eval(`[...document.querySelectorAll('#code-messages .step-body, #code-messages .message-body')].filter((x) => x.matches('.message-body')).flatMap((x) => [...x.children]).filter((x) => x.matches('.step')).map((x) => x.querySelector('summary').innerText.replace(/\\s+/g, ' ').trim())`);
  assert.equal((await renglones()).at(-1), 'Editó 3 archivos +1.006 −3', JSON.stringify(await renglones()));
  await page.click('.hechos-mas');
  assert.match(await tarjeta(), /foto\.png Sin detalle Mostrar menos$/, 'Sin las líneas no se inventa un número');
  await page.click('.hecho-detalle:nth-of-type(2) > summary');
  await until('lo que cambió en el archivo', async () => (await tarjeta()).includes('-viejo +nuevo de dos.js +otra'), 10_000);
  await foto(page, '13b-archivos-modificados');
  // El chat y Code comparten dónde se desplazan: el inicio queda fijo y Code vuelve a donde estaba.
  const app = (que) => page.eval(`document.querySelector('#app').${que}`);
  assert.ok((await app('scrollHeight')) - (await app('clientHeight')) > 200, 'La sesión tiene que pasar de una pantalla');
  await app('scrollTop = 30');
  await page.click('.mode[data-mode="chat"]');
  await page.click('#side-normal [data-id="crear"]');
  await until('inicio', () => page.eval(`!document.querySelector('#view-home').hidden`));
  await sleep(450);
  assert.deepEqual(await page.eval(`(() => { const a = document.querySelector('#app'); a.scrollTop = 500; const r = document.querySelector('#view-home .artifacts').getBoundingClientRect(); return [a.scrollTop, a.scrollHeight - a.clientHeight, r.height > 100 && r.bottom <= innerHeight]; })()`), [0, 0, true], 'El inicio no se desplaza y entra entero');
  await foto(page, '13v-inicio-fijo');
  const portada = await page.eval(`(() => { const alto = (s) => [...document.querySelectorAll(s)].map((x) => Math.round(x.getBoundingClientRect().height)); return { saludo: document.querySelector('#greeting').getBoundingClientRect().top / innerHeight, tarjetas: [...new Set(alto('#home-artifacts .artifact'))], fila: document.querySelector('#home-artifacts').getBoundingClientRect() }; })()`);
  assert.ok(portada.saludo > 0.38, `Los artefactos no empujan el cuadro para arriba: ${JSON.stringify(portada)}`);
  assert.equal(portada.tarjetas.length, 1, `Todas las tarjetas del mismo alto: ${JSON.stringify(portada)}`);
  anotar('assistant', [{ type: 'text', text: 'Algo nuevo mientras se mira el chat.' }]);
  await sleep(1500);
  await page.click('.mode[data-mode="code"]');
  await until('la sesión de vuelta', () => enPantalla('Algo nuevo mientras se mira el chat.'));
  await sleep(300);
  assert.equal(await app('scrollTop'), 30, 'Code sigue donde estaba');
  await app('scrollTop = 1e6');
  await page.click('.mode[data-mode="chat"]');
  await page.click('.mode[data-mode="code"]');
  await sleep(300);
  assert.ok((await app('scrollHeight')) - (await app('clientHeight')) - (await app('scrollTop')) < 3, 'Si estaba al final, vuelve al final');
  // Un menú abierto en la terminal (/model): se avisa y no se escribe, para no elegir una opción.
  registrar({ status: 'waiting', waitingFor: 'dialog open', name: 'Saludo inicial' });
  await until('menú abierto avisado', async () => (await tira()).includes('un menú con opciones'), 10_000);
  assert.match((await page.ipc('codigo:enviar', { id: vivaId, texto: 'hola' })).error ?? '', /espera una respuesta/);
  rmSync(registro);
  await until('sesión terminada, historial conservado', async () => (await enVivo()) === '' && (await tira()) === '' && (await enPantalla('respuesta en vivo')), 10_000);

  paso('Control remoto de Claude Code: confianza, servidor, sesión activa y enlace');
  const rechazado = await page.ipc('remoto:iniciar', { carpeta: sinConfiar });
  assert.match(rechazado.error ?? '', /no confía en esa carpeta/, JSON.stringify(rechazado));
  await page.click('#btn-remote');
  await until('diálogo de Control remoto', async () => page.eval(`Boolean(document.querySelector('.remote-dialog[open]'))`));
  await page.see('Abrir en Klaud cada sesión que inicie en una terminal');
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
  await until('campo de la ventana rápida', async () => rapida.eval(`document.readyState === 'complete' && Boolean(document.querySelector('#quick-text'))`));
  await rapida.fill('#quick-text', 'Pregunta rápida de prueba');
  await rapida.click('#quick-send');
  await until('chat abierto en la ventana principal', async () => page.eval(`document.body.innerText.includes('Pregunta rápida de prueba') && document.body.innerText.includes('Hola, soy una respuesta de prueba.') && document.body.dataset.modo === 'chat'`), 20_000);
  const campoRapido = await until('ventana rápida limpia tras enviar', async () => (await rapida.eval(`document.querySelector('#quick-text').value`)) === '' ? 'vacío' : null);
  assert.equal(campoRapido, 'vacío');

  paso('Ventana Acerca de: nativa 306×421, versión, actualizaciones y cierre');
  const infoAcerca = await page.ipc('ventana:acerca');
  assert.equal(infoAcerca.titulo, 'Acerca de Klaud');
  // Con escala fraccionaria Windows redondea a píxeles físicos: al 150 % da 307×423.
  assert.ok(Math.abs(infoAcerca.ancho - 306) <= 2 && Math.abs(infoAcerca.alto - 421) <= 2, JSON.stringify(infoAcerca));
  assert.equal(infoAcerca.abierta, true);
  const acercaTarget = await targetDe('acerca.html');
  const acerca = await Remote.open(acercaTarget.webSocketDebuggerUrl);
  await until('versión de Klaud en Acerca de', async () => acerca.evalBasico(`document.querySelector('#version')?.innerText.includes('Versión 0.1.0')`));
  const textoAcerca = await acerca.evalBasico('document.body.innerText');
  for (const t of ['Claude', 'Buscar actualizaciones…', 'Ayuda de Claude', 'Obtener soporte', 'Copia local de Klaud']) assert.ok(textoAcerca.includes(t), textoAcerca);
  await foto(acerca, '30-acerca-de');
  await acerca.evalBasico(`document.querySelector('#buscar').click()`);
  const estadoBuscando = await acerca.evalBasico(`document.querySelector('#estado').innerText`);
  assert.ok(estadoBuscando.includes('Buscando…'), estadoBuscando);
  await until('estado de actualización honesto', async () => (await acerca.evalBasico('document.body.innerText')).includes('código fuente'));
  assert.deepEqual(acerca.problemas, [], acerca.problemas.join(' | '));
  // La ventana se cierra después de contestar: si no, la respuesta puede perderse con ella.
  await acerca.evalBasico('void setTimeout(() => window.acerca.cerrar(), 50)');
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
      ancho: d.offsetWidth, // sin la escala con la que entra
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
  await until('menú de orden de proyectos', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Alfabético')`));
  await page.clickTexto('#menu button', 'Alfabético');
  await until('proyectos ordenados por nombre', async () => page.eval(`(() => { const b = document.querySelector('#view-page button[title="Ordenar proyectos"]'); const t = [...document.querySelectorAll('#view-page .card[data-buscar] b')].map((e) => e.innerText); return Boolean(b) && b.dataset.orden === 'nombre' && t.length >= 1 && [...t].sort((a, c) => a.localeCompare(c, 'es', { sensitivity: 'base' })).every((v, i) => v === t[i]); })()`));
  await page.click('#view-page button[title="Buscar proyectos"]');
  await page.click('#btn-profile');
  await until('menú del perfil abierto', async () => page.eval(`document.querySelector('#menu').matches(':popover-open') && document.querySelector('#menu').innerText.includes('Configuración')`));
  const menuPerfil = await page.eval(`(() => {
    const m = document.querySelector('#menu');
    const botones = [...m.querySelectorAll('button')];
    return {
      ancho: m.offsetWidth, // sin la escala con la que entra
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
  await until('el renglón se resalta', async () => (await page.eval(`getComputedStyle([...document.querySelectorAll('#menu button')].find((n) => n.innerText.includes('Enviar comentarios'))).backgroundColor`)) === 'rgb(79, 79, 79)'); // entra con una transición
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
  assert.ok(textoDispositivos.includes('Claude Duet') && textoDispositivos.includes('Comparar modelos') && textoDispositivos.includes('Control remoto') && textoDispositivos.includes('Claude en Chrome') && textoDispositivos.includes('App móvil') && textoDispositivos.includes('Ventana rápida'));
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
  await until('sección Aplicación de escritorio', async () => page.eval(`document.querySelector('.cfg-pane').innerText.includes('Atajo de teclado de la Entrada Rápida') && document.querySelector('.cfg-pane').innerText.includes('Mantener Klaud en ejecución en la bandeja')`));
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
  await until('Recientes por día', async () => page.eval(`document.querySelector('.lib-tab[aria-selected="true"]').innerText === 'Recientes' && document.querySelector('.lib-grupo h2').innerText === 'Hoy' && new Set([...document.querySelectorAll('.lib-fila')].map((e) => e.dataset.clase)).size >= 2`));
  await page.clickTexto('.lib-tab', 'Artefactos');
  await until('biblioteca con estructura oficial', async () => page.eval(`document.querySelector('#view-page').innerText.includes('Crea algo nuevo') && [...document.querySelectorAll('.lib-tab')].map((b) => b.innerText).join(',') === 'Recientes,Artefactos,Chats,Programadas'`));
  await until('tarjetas de plantillas de la biblioteca', async () => page.eval(`document.querySelectorAll('.lib-tile').length >= 8 && [...document.querySelectorAll('.lib-tile-label')].some((e) => e.innerText === 'Documentos')`));
  await until('artefacto Demo en la biblioteca', async () => page.eval(`[...document.querySelectorAll('.library-info')].some((e) => e.innerText.includes('Demo'))`));
  await foto(page, '26-biblioteca');
  await page.fill('.library-search input', 'Demo');
  await until('el buscador de la biblioteca filtra', async () => page.eval(`(() => { const t = [...document.querySelectorAll('.library-item')].map((e) => e.innerText.toLowerCase()); return t.length > 0 && t.every((x) => x.includes('demo')); })()`));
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

  paso('Tu biblioteca en Code: se queda en Code, con sus sesiones y filtros reales');
  await page.click('.mode[data-mode="code"]');
  await page.click('.side-nav .side-item[data-id="biblioteca"]');
  await until('biblioteca de Code', async () => page.eval(`document.body.dataset.modo === 'code' && !document.querySelector('#view-page').hidden && document.querySelector('#code-view').offsetParent === null && [...document.querySelectorAll('.lib-tab')].map((b) => b.innerText).join(',') === 'Recientes,Artefactos,Code,Programadas' && document.querySelector('.side-nav .side-item[data-id="biblioteca"]').getAttribute('aria-current') === 'page'`));
  await page.clickTexto('.lib-tab', 'Code');
  const sesionesLib = (await page.ipcResultado('datos:todo')).codigo.sesiones.filter((s) => !s.archivada);
  assert.ok(sesionesLib.length > 0);
  await until('sesiones en la biblioteca', async () => (await page.eval(`document.querySelectorAll('.lib-fila[data-clase="code"]').length`)) === sesionesLib.length);
  await foto(page, '28-biblioteca-code');
  await page.ipcResultado('codigo:cambiar', { id: sesionesLib[0].id, archivada: true });
  await until('una sesión archivada sale de Activos', async () => (await page.eval(`document.querySelectorAll('.lib-fila[data-clase="code"]').length`)) === sesionesLib.length - 1);
  await page.clickTexto('.lib-filtros .option', 'Activos');
  await page.clickTexto('#menu button', 'Archivados');
  await until('filtro Archivados', async () => page.eval(`[...document.querySelectorAll('.lib-fila')].some((e) => e.innerText.includes(${JSON.stringify(sesionesLib[0].titulo)}))`));
  await page.ipcResultado('codigo:cambiar', { id: sesionesLib[0].id, archivada: false });
  await page.clickTexto('.lib-filtros .option', 'Archivados');
  await page.clickTexto('#menu button', 'Activos');
  await until('sesión de vuelta en Activos', async () => (await page.eval(`document.querySelectorAll('.lib-fila[data-clase="code"]').length`)) === sesionesLib.length);
  await page.click('.lib-fila[data-clase="code"] .lib-fila-abrir');
  await until('la sesión se abre desde la biblioteca', async () => page.eval(`document.querySelector('#view-page').hidden && !document.querySelector('#code-scroll').hidden && Boolean(document.body.dataset.sesion)`));
  await page.click('.side-nav .side-item[data-id="biblioteca"]');
  await page.click('.lib-crear');
  await until('Crear abre una sesión nueva', async () => page.eval(`document.querySelector('#view-page').hidden && !document.querySelector('#code-home').hidden`));
  await page.click('.mode[data-mode="chat"]');

  paso('Explorar: carrusel, ejemplos que funcionan y copias propias');
  await page.click('.side-nav .side-item[data-id="explorar"]');
  const comunidad = `document.querySelector('#web-claude webview.actual')`;
  await until('la comunidad de claude.ai', () => page.eval(`document.querySelector('#web-claude').classList.contains('visible') && ${comunidad}.getURL() === '${claudeWebUrl}/explore' && !${comunidad}.isLoading()`));
  assert.equal(await page.eval(`${comunidad}.getTitle()`), 'undefined,undefined', 'la página no llega a Klaud ni al sistema');
  const [zona, marco] = await page.eval(`['.web-zona', '#web-claude'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); })`);
  assert.deepEqual(marco, zona, 'la página ocupa justo su lugar');
  await page.eval(`${comunidad}.executeJavaScript('document.querySelector("#ajeno").click()', true).then(() => true)`);
  await page.see('Google y Apple no dejan iniciar sesión');
  assert.equal(await page.eval(`${comunidad}.getURL()`), `${claudeWebUrl}/explore`, 'no sale de claude.ai');
  await page.eval(`${comunidad}.executeJavaScript('document.querySelector("#propio").click()', true).then(() => true)`);
  await until('se navega adentro', () => page.eval(`${comunidad}.getURL().endsWith('/otra')`));
  await page.click('.web-botones [aria-label="Atrás"]');
  await until('vuelve atrás', () => page.eval(`${comunidad}.getURL().endsWith('/explore')`));
  await foto(page, '27-explorar-comunidad');
  await page.eval(`${comunidad}.executeJavaScript('document.querySelector("#nota").value = "sin mandar"').then(() => true)`);
  await page.clickTexto('.web-cabeza button', 'Ejemplos de Klaud');
  // Sin usar por cinco minutos se cierra para no ocupar memoria, pero nunca si tiene algo escrito.
  const sinUsar = (minutos) => page.eval(`import('./web-claude.js').then(({ cerrarSinUsar }) => cerrarSinUsar(Date.now() + ${minutos} * 60000)).then(() => [...document.querySelectorAll('#web-claude webview')].filter((m) => m.getURL().endsWith('/explore')).length)`);
  assert.equal(await sinUsar(6), 1, 'con algo escrito queda abierta');
  await page.eval(`[...document.querySelectorAll('#web-claude webview')].find((m) => m.getURL().endsWith('/explore')).executeJavaScript('document.querySelector("#nota").value = ""').then(() => true)`);
  assert.equal(await sinUsar(4), 1, 'todavía no pasaron los cinco minutos');
  assert.equal(await sinUsar(6), 0, 'sin nada que perder se cierra');
  // Al volver se abre donde estaba, y estando a la vista no se cierra. Desde el inicio, sí.
  await page.clickTexto('.lib-tabs button', 'Comunidad');
  await until('vuelve sola', () => page.eval(`${comunidad}?.getURL() === '${claudeWebUrl}/explore' && !${comunidad}.isLoading()`));
  assert.equal(await sinUsar(6), 1, 'a la vista no se cierra');
  await page.eval(`import('./store.js').then(({ navigate }) => navigate('home'))`);
  assert.equal(await sinUsar(20), 0, 'desde el inicio se cierra');
  await page.click('.side-nav .side-item[data-id="explorar"]');
  await until('se vuelve a abrir', () => page.eval(`${comunidad}?.getURL() === '${claudeWebUrl}/explore' && !${comunidad}.isLoading()`));
  await page.clickTexto('.web-cabeza button', 'Ejemplos de Klaud');
  await until('Explorar con estructura oficial', async () => page.eval(`document.querySelector('#view-page h1')?.innerText === 'Explorar' && [...document.querySelectorAll('#view-page .page-actions button')].map((b) => b.innerText.trim()).includes('Crear perfil') && document.querySelectorAll('.explore-card').length === 10`));
  const heroActual = () => page.eval(`document.querySelector('.hero-slide[aria-hidden="false"] h2').innerText`);
  const heroAntes = await heroActual();
  await foto(page, '27-explorar');
  await page.click('.hero-arrow.next');
  assert.notEqual(await heroActual(), heroAntes);
  await page.click('.hero-arrow.prev');
  assert.equal(await heroActual(), heroAntes);
  for (const ejemplo of await page.eval(`[...document.querySelectorAll('.explore-card')].map((e) => e.dataset.ejemplo)`)) {
    const { titulo, contenido } = await page.ipcResultado('galeria:abrir', ejemplo);
    assert.ok(contenido.includes('lang="es"') && titulo);
    await page.click(`.explore-card[data-ejemplo="${ejemplo}"] .explore-card-abrir`);
    await until(`ejemplo ${ejemplo} abierto`, async () => page.eval(`document.querySelector('#artifact-panel h2')?.innerText === ${JSON.stringify(titulo)} && Boolean(document.querySelector('.artifact-frame'))`));
    await sleep(350);
    assert.equal(await page.eval(`document.querySelector('.artifact-error')?.innerText ?? ''`), '', `${ejemplo} no tiene que fallar`);
  }
  await page.clickTexto('.hero-slide[aria-hidden="false"] button', 'Crear tu propia copia');
  await until('la copia queda en un chat y en la biblioteca', async () => (await page.ipcResultado('datos:todo')).artefactos.some(({ titulo }) => titulo === heroAntes) && page.eval(`!document.querySelector('#view-chat').hidden && document.querySelector('#view-chat').textContent.includes('Esta es tu copia')`));
  await page.click('.side-nav .side-item[data-id="explorar"]');
  await page.click('.explore-idea');
  await until('una idea escribe el pedido', async () => page.eval(`!document.querySelector('#view-home').hidden && document.querySelector('#prompt-chat').value.length > 20`));
  await page.eval(`(() => { const c = document.querySelector('#prompt-chat'); c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  paso('Los enlaces se ven azules y se cortan donde corresponde');
  assert.deepEqual(await page.eval(`import('./markdown.js').then(({ conEnlaces, renderMarkdown }) => {
    const caja = document.createElement('div');
    caja.append(...conEnlaces('Mirá https://a.com/x_(y), (https://b.com/z). <b>no</b> javascript:x'), renderMarkdown('Va \\\`https://c.com/d\\\` y https://e.com'));
    document.body.append(caja);
    const v = [[...caja.querySelectorAll('a')].map((a) => a.getAttribute('href')), new Set([...caja.querySelectorAll('a')].map((a) => getComputedStyle(a).color)).size, getComputedStyle(caja.querySelector('a')).color, caja.querySelector('b')];
    caja.remove();
    return v;
  })`), [['https://a.com/x_(y)', 'https://b.com/z', 'https://c.com/d', 'https://e.com'], 1, 'rgb(77, 163, 255)', null]);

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

  paso('Memoria de Claude: se usa en los chats, se consulta de a uno y se puede apagar');
  const conMemoria = async (texto) => {
    await page.click('.side-nav .side-item[data-id="crear"]');
    await page.fill('#prompt-chat', texto);
    await page.click('#btn-send');
    return until(`pedido «${texto}»`, async () => pedidosChat.find((p) => p.stream && JSON.stringify(p.messages[0]).includes(texto)));
  };
  const pedidoMemoria = await conMemoria('#memoria uno');
  const sistema = JSON.stringify(pedidoMemoria.system);
  assert.ok(sistema.includes('Memoria de conversaciones de prueba') && sistema.includes('- areas/prueba') && !sistema.includes('Archivo de memoria de prueba'), sistema);
  await page.see('Archivo de memoria de prueba');
  await page.see('No hay un recuerdo con ese nombre.');
  await page.see('Consultó tu memoria');
  await page.ipcResultado('chat:enviar', { texto: 'incognito tres', adjuntos: [], temporal: true });
  const deIncognito = await until('pedido de incógnito', async () => pedidosChat.find((p) => p.stream && JSON.stringify(p.messages[0]).includes('incognito tres')));
  assert.ok(!JSON.stringify([deIncognito.system, deIncognito.tools]).includes('memoria'));
  await page.ipcResultado('ajustes:cambiar', { usarMemoria: false });
  const sinMemoria = await conMemoria('sin memoria dos');
  assert.ok(!JSON.stringify([sinMemoria.system, sinMemoria.tools]).includes('memoria'), JSON.stringify(sinMemoria.system));
  await page.ipcResultado('ajustes:cambiar', { usarMemoria: true });
  await page.eval(`window.dispatchEvent(new CustomEvent('rusty-config', { detail: { seccion: 'tuclaude' } }))`);
  await page.see('3 recuerdos');
  await foto(page, '30-memoria');
  await page.clickTexto('.cfg-btn', 'Ver recuerdos');
  await page.see('areas__prueba.md');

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

  paso('Iconos centrados en todas las pantallas que se vieron');
  assert.deepEqual([...corridos], []);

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
  matarArbol(child);
  claudeWeb.closeAllConnections();
  claudeWeb.close();
  await new Promise((done) => api.close(done));
  console.log(exito ? 'Limpieza lista.' : 'Limpieza lista tras el fallo.');
}
