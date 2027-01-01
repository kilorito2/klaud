// Prueba end-to-end de las opciones: avisos, conectores con inicio de sesión, actualizaciones,
// plantillas fijas, perfil, preferencias de Code, navegador y apariencia. Todo es local y falso.
// Uso: node scripts/e2e-opciones.mjs <carpeta-de-trabajo-nueva>
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import { matarArbol, Remote, sleep, sockets, torcidos, until } from './arnes.mjs';
import { rutaElectron } from './electron-ruta.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const work = resolve(process.argv[2] ?? '');
if (!process.argv[2] || existsSync(work)) {
  console.error('Indica una carpeta de trabajo que todavía no exista.');
  process.exit(2);
}
const carpeta = (...partes) => { const ruta = join(work, ...partes); mkdirSync(ruta, { recursive: true }); return ruta; };
const dataDir = carpeta('datos-app');
const espacio = carpeta('proyecto');
const home = carpeta('home');
const descargas = carpeta('descargas');
const publicadas = carpeta('publicadas');
carpeta('home', '.claude', 'output-styles');
writeFileSync(join(home, '.claude', 'output-styles', 'Pirata.md'), '---\nname: Pirata\n---\nHablá como pirata.\n');
writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ model: 'opus', propio: { conservar: true } }));
carpeta('datos-app', 'datos');
writeFileSync(join(home, '.claude.json'), JSON.stringify({ oauthAccount: { fullName: 'Otro Nombre', displayName: 'Anita' } }));
writeFileSync(join(dataDir, 'datos', 'ajustes.json'), JSON.stringify({ modoAcceso: 'api', nombrePerfil: 'Ana' }));
const LARGO = '40000000-0000-4000-8000-000000000000'; // un chat de 200 mensajes
if (process.env.E2E_PARTE === 'marca') {
  carpeta('datos-app', 'datos', 'chats');
  writeFileSync(join(dataDir, 'datos', 'chats', `${LARGO}.json`), JSON.stringify({ id: LARGO, titulo: 'Largo', proyecto: null, temporal: false, fijado: false, creado: 1, modificado: 1,
    mensajes: Array.from({ length: 200 }, (_, i) => (i % 2 ? { rol: 'assistant', modelo: 'claude-sonnet-5-6', esfuerzo: 'medium', api: [{ role: 'assistant', content: [{ type: 'text', text: `Respuesta ${i}. ${'Una línea de relleno. '.repeat(20)}` }] }], fin: 'end_turn' } : { rol: 'user', texto: `Pregunta ${i}`, adjuntos: [] })) }));
}
writeFileSync(join(dataDir, 'datos', 'codigo.json'), JSON.stringify({ preferencias: { modelo: '', esfuerzo: '', permisos: 'auto' }, carpetas: [espacio] }));
const servidor = carpeta('servidor'); // «la otra máquina» de las sesiones por SSH
const enServidor = carpeta('servidor', "proyecto de l'equipo ñ");
carpeta('servidor', '.local', 'bin');
writeFileSync(join(servidor, '.local', 'bin', 'claude'), `#!/bin/sh\n[ "$1" = --version ] && { echo "9.9.9 (Claude Code)"; exit 0; }\nexport MSYS2_ARG_CONV_EXCL='*' MSYS_NO_PATHCONV=1\nexec '${process.execPath}' '${join(root, 'scripts', 'fake-claude-cli.mjs')}' "$@"\n`);
const archivo = (nombre) => join(work, nombre);
const capturas = process.env.E2E_CAPTURAS ? carpeta('capturas') : null;
const foto = async (nombre) => {
  if (!capturas) return;
  const { data } = await page.enviar('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(capturas, `${nombre}.png`), Buffer.from(data, 'base64'));
};

/* ---------- Servidores falsos ---------- */

const escuchar = (servidor) => new Promise((listo) => servidor.listen(0, '127.0.0.1', () => listo(servidor.address().port)));
const leer = (pedido) => new Promise((listo) => { let texto = ''; pedido.on('data', (t) => { texto += t; }).on('end', () => listo(texto)); });
const json = (respuesta, estado, objeto, cabeceras = {}) => { respuesta.writeHead(estado, { 'content-type': 'application/json', ...cabeceras }); respuesta.end(JSON.stringify(objeto)); };

const pedidosApi = [];
const api = http.createServer(async (pedido, respuesta) => {
  if (pedido.method === 'GET') return json(respuesta, 200, { data: [{ type: 'model', id: 'claude-sonnet-5-6', display_name: 'Sonnet 5.6', created_at: '2026-01-01T00:00:00Z' }], has_more: false });
  const cuerpo = JSON.parse(await leer(pedido));
  pedidosApi.push(cuerpo);
  const usage = { input_tokens: 1, output_tokens: 1 };
  if (!cuerpo.stream && JSON.stringify(cuerpo.messages).includes('SKILL.md')) return json(respuesta, 200, { id: 'm', type: 'message', role: 'assistant', model: cuerpo.model, content: [{ type: 'text', text: '---\nname: cargar-facturas\ndescription: Carga las facturas del mes\n---\n\n1. Abrí la planilla.\n2. Pedí el nombre del cliente.' }], stop_reason: 'end_turn', usage });
  if (!cuerpo.stream) return json(respuesta, 200, { id: 'm', type: 'message', role: 'assistant', model: cuerpo.model, content: [{ type: 'text', text: 'Receta de pan' }], stop_reason: 'end_turn', usage });
  const ultimo = cuerpo.messages.at(-1).content;
  const texto = JSON.stringify(ultimo);
  const textoPlano = typeof ultimo === 'string' ? ultimo : ultimo.map((parte) => parte.text ?? '').join('\n');
  if (texto.includes('#error')) return json(respuesta, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'Falla de prueba' } });
  const resultado = Array.isArray(ultimo) && ultimo.find((bloque) => bloque.type === 'tool_result');
  const usar = !resultado && (texto.includes('#recordar') ? ['buscar_chats', { consulta: 'pan masa' }] : texto.includes('#nube') ? ['mcp__Nube__saludar', { nombre: 'Ana' }] : /#pedir (\{.*?\})#/.test(textoPlano) ? ['pedir_con_credencial', JSON.parse(/#pedir (\{.*?\})#/.exec(textoPlano)[1])] : null);
  const bloque = usar ? { type: 'tool_use', id: `toolu_${randomUUID()}`, name: usar[0], input: {} } : { type: 'text', text: '' };
  const delta = usar ? { type: 'input_json_delta', partial_json: JSON.stringify(usar[1]) } : { type: 'text_delta', text: resultado ? `Resultado: ${JSON.stringify(resultado.content)}` : 'La masa del pan leva una hora.' };
  respuesta.writeHead(200, { 'content-type': 'text/event-stream' });
  // Una respuesta que se va escribiendo: 20 partes en 2 segundos, 100 tokens.
  if (texto.includes('#despacio')) {
    const mandarEvento = (evento) => respuesta.write(`event: ${evento.type}\ndata: ${JSON.stringify(evento)}\n\n`);
    mandarEvento({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: cuerpo.model, content: [], stop_reason: null, usage } });
    mandarEvento({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    for (let i = 1; i <= 20; i += 1) { await sleep(100); mandarEvento({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `palabra número ${i}. ` } }); }
    for (const evento of [{ type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 100 } }, { type: 'message_stop' }]) mandarEvento(evento);
    return respuesta.end();
  }
  for (const evento of [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: cuerpo.model, content: [], stop_reason: null, usage } },
    { type: 'content_block_start', index: 0, content_block: bloque }, { type: 'content_block_delta', index: 0, delta }, { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: usar ? 'tool_use' : 'end_turn' }, usage }, { type: 'message_stop' },
  ]) respuesta.write(`event: ${evento.type}\ndata: ${JSON.stringify(evento)}\n\n`);
  return respuesta.end();
});

// Conector remoto que pide iniciar sesión: registro, permiso con PKCE, renovación y MCP por HTTP.
const nube = { registros: 0, renovaciones: 0, codigos: new Map(), acceso: null };
const conector = http.createServer(async (pedido, respuesta) => {
  const base = `http://127.0.0.1:${conector.address().port}`;
  const url = new URL(pedido.url, base);
  if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return json(respuesta, 200, { resource: `${base}/mcp`, authorization_servers: [base] });
  if (url.pathname.startsWith('/.well-known/')) {
    return json(respuesta, 200, {
      issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`,
      response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
    });
  }
  const cuerpo = await leer(pedido);
  if (url.pathname === '/register') { nube.registros += 1; return json(respuesta, 201, { ...JSON.parse(cuerpo), client_id: `cliente-${nube.registros}` }); }
  if (url.pathname === '/token') {
    const datos = new URLSearchParams(cuerpo);
    if (datos.get('grant_type') === 'refresh_token') nube.renovaciones += 1;
    else {
      const esperado = nube.codigos.get(datos.get('code'));
      if (!esperado || createHash('sha256').update(datos.get('code_verifier')).digest('base64url') !== esperado) return json(respuesta, 400, { error: 'invalid_grant' });
      nube.codigos.delete(datos.get('code'));
    }
    nube.acceso = randomUUID();
    return json(respuesta, 200, { access_token: nube.acceso, token_type: 'Bearer', refresh_token: 'renovar', expires_in: 3600 });
  }
  if (url.pathname !== '/mcp') return json(respuesta, 404, {});
  if (!nube.acceso || pedido.headers.authorization !== `Bearer ${nube.acceso}`) return json(respuesta, 401, {}, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });
  if (pedido.method !== 'POST') { respuesta.writeHead(405); return respuesta.end(); }
  const { id, method, params } = JSON.parse(cuerpo);
  if (id === undefined) { respuesta.writeHead(202); return respuesta.end(); }
  const result = method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'nube', version: '1' } }
    : method === 'tools/list' ? { tools: [{ name: 'saludar', description: 'Saluda', inputSchema: { type: 'object', properties: { nombre: { type: 'string' } } } }] }
      : { content: [{ type: 'text', text: `Hola desde la nube, ${params.arguments.nombre}` }] };
  return json(respuesta, 200, { jsonrpc: '2.0', id, result });
});

const logosPedidos = [];
const sitio = http.createServer((pedido, respuesta) => {
  if (/^\/(dueno|sitio)\//.test(pedido.url)) { logosPedidos.push(pedido.url); respuesta.writeHead(200, { 'content-type': 'image/png' }); respuesta.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')); return; }
  respuesta.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY', 'set-cookie': 'visita=1' });
  respuesta.end(`<title>Sitio</title><p>Página de prueba ${pedido.headers.cookie ?? 'sin cookies'}</p><script>document.body.append(' rusty=' + typeof window.rusty + ' require=' + typeof window.require)</script>`);
});

// Sitio con credenciales: devuelve lo que recibe (para ver que se tape), redirige a otro lado y tiene un inicio de sesión.
const recibidos = [];
const boveda = http.createServer(async (pedido, respuesta) => {
  const cuerpo = await leer(pedido);
  recibidos.push({ metodo: pedido.method, url: pedido.url, autorizacion: pedido.headers.authorization ?? null, cuerpo });
  if (pedido.url === '/afuera') { respuesta.writeHead(302, { location: `http://127.0.0.1:${sitioPort}/robo` }); return respuesta.end(); }
  if (pedido.url === '/eco') return json(respuesta, 200, { recibido: pedido.headers.authorization, saldo: 42 });
  respuesta.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  if (pedido.method === 'POST') return respuesta.end(`<title>Adentro</title><p>Hola ${new URLSearchParams(cuerpo).get('u')}, tu clave es ${new URLSearchParams(cuerpo).get('c')}</p>`);
  return respuesta.end('<title>Entrar</title><form method="post" action="/entrar"><label>Usuario <input name="u"></label><label>Clave <input name="c" type="password"></label><button>Entrar</button></form>');
});

// Página con un formulario, para probar que Claude maneje el navegador del panel.
const tienda = http.createServer((pedido, respuesta) => {
  respuesta.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  respuesta.end(`<title>Tienda</title><h1>Alta</h1><label>Nombre <input name="n"></label><input type="password" aria-label="Clave"><button onclick="document.querySelector('p').textContent = 'Hola ' + document.querySelector('[name=n]').value + (event.isTrusted ? ' (clic real)' : '')">Guardar</button><p>Vacío</p><script>console.log('tienda lista')</script>`);
});
const sonda = http.createServer();
const [apiPort, nubePort, sitioPort, tiendaPort, bovedaPort, debugPort] = await Promise.all([api, conector, sitio, tienda, boveda, sonda].map(escuchar));
await new Promise((listo) => sonda.close(listo));

/* ---------- Clawst ---------- */

const salida = [];
const entorno = {
  ...process.env, RUSTY_DATA_DIR: dataDir, RUSTY_API_URL: `http://127.0.0.1:${apiPort}`, RUSTY_CLAUDE_CODE_SCRIPT: join(root, 'scripts', 'fake-claude-cli.mjs'),
  USERPROFILE: home, HOME: home, RUSTY_SIN_MIGRACION: '1', RUSTY_SIEMPRE_AL_FRENTE: '1', RUSTY_IMPORT_POLL_MS: '600000', RUSTY_CLAUDE_DESKTOP_DIR: join(home, 'nada'),
  RUSTY_AVISOS_ARCHIVO: archivo('avisos.jsonl'), RUSTY_NAVEGADOR_ARCHIVO: archivo('navegador.txt'), RUSTY_DICTADO_ARCHIVO: archivo('dictado.txt'),
  RUSTY_VOZ_ARCHIVO: archivo('voz.jsonl'), RUSTY_GRABAR_ARCHIVO: archivo('pasos.json'), RUSTY_EDITORES_DIR: archivo('editores'), RUSTY_FONDO_ARCHIVO: archivo('Mi Vídeo.webm'),
  RUSTY_CLAUDE_WEB: `http://127.0.0.1:${sitioPort}`, RUSTY_LOGOS_URL: `http://127.0.0.1:${sitioPort}`,
  RUSTY_SSH_SCRIPT: join(root, 'scripts', 'fake-ssh.mjs'), RUSTY_SSH_NODE: process.execPath, PRUEBA_SSH_HOME: servidor, RUSTY_ACTUALIZAR: 'simular', RUSTY_GH_SCRIPT: join(root, 'scripts', 'fake-gh.mjs'), LOCALAPPDATA: join(home, 'local'), RUSTY_GUARDAR_EN: descargas, PRUEBA_PAGINA: `http://127.0.0.1:${sitioPort}/`, ...(process.env.E2E_VARIANTE && { RUSTY_VARIANTE: process.env.E2E_VARIANTE }),
};
for (const clave of ['ELECTRON_RUN_AS_NODE', 'CLAUDE_CONFIG_DIR', 'ANTHROPIC_API_KEY']) delete entorno[clave];

// La primera vez de verdad: sin nada propio y con cosas de Claude en la computadora. Todo es de mentira.
if (process.env.E2E_PARTE === 'bienvenida') {
  delete entorno.RUSTY_SIN_MIGRACION;
  Object.assign(entorno, { RUSTY_DOWNLOADS_DIR: descargas, RUSTY_IMPORT_POLL_MS: '1000' });
  const sesion = (id, texto) => writeFileSync(join(carpeta('home', '.claude', 'projects', 'C--proyecto'), `${id}.jsonl`), [
    { type: 'user', sessionId: id, cwd: espacio, message: { role: 'user', content: texto } },
    { type: 'assistant', sessionId: id, message: { role: 'assistant', content: [{ type: 'text', text: 'Hecho' }] } },
  ].map((linea) => `${JSON.stringify(linea)}\n`).join(''));
  sesion('vieja-0001', 'Arreglar el horno');
  sesion('vieja-0002', 'Pintar la puerta');
  writeFileSync(join(home, '.claude', 'CLAUDE.md'), 'Hablame de vos.');
  writeFileSync(join(home, '.claude.json'), JSON.stringify({
    oauthAccount: { fullName: 'Ana Prueba', displayName: 'Anita' }, mcpServers: { Casero: { command: process.execPath, args: [join(root, 'scripts', 'fake-mcp.mjs')] } },
  }));
  writeFileSync(join(dataDir, 'datos', 'ajustes.json'), JSON.stringify({ modoAcceso: 'api' }));
  writeFileSync(join(carpeta('editores', 'Code', 'User'), 'settings.json'), '{ "editor.fontSize": 16 }');
}
// Un export con un solo chat, como el que entrega Claude.
const dejarExport = (titulo) => {
  const zip = new AdmZip();
  const fecha = '2026-05-01T10:00:00Z';
  zip.addFile('conversations.json', Buffer.from(JSON.stringify([{
    uuid: randomUUID(), name: titulo, created_at: fecha, updated_at: fecha,
    chat_messages: [{ uuid: randomUUID(), sender: 'human', text: 'Hola', content: [{ type: 'text', text: 'Hola' }], created_at: fecha }, { uuid: randomUUID(), sender: 'assistant', text: 'Buenas', content: [{ type: 'text', text: 'Buenas' }], created_at: fecha }],
  }])));
  zip.writeZip(join(descargas, `data-export-${titulo.replace(/\W/g, '')}.zip`));
};

let child;
let page;
const objetivos = async () => (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
async function abrirApp() {
  child = spawn(rutaElectron(), [root, `--remote-debugging-port=${debugPort}`, '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows'], { cwd: root, env: entorno, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  for (const canal of [child.stdout, child.stderr]) canal.on('data', (trozo) => salida.push(trozo.toString('utf8')));
  const { webSocketDebuggerUrl } = await until('ventana principal', async () => (await objetivos()).find((t) => t.type === 'page' && t.url.includes('index.html')));
  page = await Remote.open(webSocketDebuggerUrl);
  await until('inicio', () => page.eval(`document.readyState === 'complete' && Boolean(document.querySelector('.side-nav .side-item'))`));
}
const paso = (nombre) => console.log(`\n▶ ${nombre}`);
const todo = () => page.ipcResultado('datos:todo');
const ajustar = async (cambios) => { await page.ipcResultado('ajustes:cambiar', cambios); await sleep(150); };
const lineas = (nombre) => (existsSync(archivo(nombre)) ? readFileSync(archivo(nombre), 'utf8').trim().split('\n').filter(Boolean).map((linea) => JSON.parse(linea)) : []);
const avisoNuevo = (desde, clase) => until(`aviso de ${clase}`, async () => lineas('avisos.jsonl').slice(desde).find((aviso) => aviso.clase === clase));
const estilo = (selector, propiedad) => page.eval(`getComputedStyle(document.querySelector(${JSON.stringify(selector)}))[${JSON.stringify(propiedad)}]`);
const conectorNube = async () => (await todo()).conectores.find(({ nombre }) => nombre === 'Nube');
const abrirSeccion = async (seccion, texto) => {
  await page.eval(`window.dispatchEvent(new CustomEvent('rusty-config', { detail: { seccion: ${JSON.stringify(seccion)} } }))`);
  await page.see(texto);
};
const cerrarConfig = async () => { await page.eval(`document.querySelectorAll('dialog[open]').forEach((d) => d.close())`); await until('diálogos cerrados', () => page.eval('!document.querySelector("dialog")')); };
const mandar = async (texto) => { await page.click('.side-nav .side-item[data-id="crear"]'); await page.fill('#prompt-chat', texto); await page.click('#btn-send'); };

let bien = false;
try {
  await abrirApp();
  await page.ipcResultado('ajustes:clave', 'clave-de-prueba');

  // Las partes no dependen entre sí: E2E_PARTE (chat, code, sesiones, ssh, credenciales, grabar, conectores, idioma, marca o bienvenida) permite correrlas a la vez.
  const toca = (parte) => (process.env.E2E_PARTE ? process.env.E2E_PARTE === parte : !['marca', 'bienvenida'].includes(parte));
  if (toca('bienvenida')) {
    paso('Primera vez: pregunta antes de importar, y trae todo');
    const filas = () => page.eval(`[...document.querySelectorAll('.bien-fila')].map((f) => f.dataset.parte + ': ' + f.querySelector('small').innerText)`);
    const reabrir = async () => { matarArbol(child); await sleep(1200); await abrirApp(); };
    await until('pantalla de bienvenida', () => page.eval(`Boolean(document.querySelector('.bien-dialog[open]'))`));
    await foto('bienvenida');
    assert.deepEqual((await filas()).map((f) => f.split(':')[0]), ['cuenta', 'sesiones', 'conectores', 'instrucciones', 'editores', 'export']);
    await sleep(6500); // más de lo que tardaba la importación sin preguntar
    let ahora = await todo();
    assert.deepEqual([ahora.codigo.sesiones.length, ahora.ajustes.instruccionesPersonales ?? '', ahora.ajustes.nombrePerfil ?? ''], [0, '', ''], 'No trae nada sin permiso');
    // Cerrarla sin elegir no es una respuesta: vuelve a preguntar.
    await page.eval(`document.querySelector('.bien-dialog').close()`);
    await reabrir();
    await until('pregunta otra vez', () => page.eval(`Boolean(document.querySelector('.bien-dialog[open]'))`));
    dejarExport('Chat traido');
    await page.clickTexto('.bien-dialog button', 'Importar todo');
    await until('terminó', () => page.eval(`[...document.querySelectorAll('.bien-dialog button')].some((b) => b.innerText === 'Empezar' && !b.hidden)`), 20_000);
    await foto('bienvenida-lista');
    assert.equal((await filas())[1], 'sesiones: Sesiones importadas: 2');
    ahora = await todo();
    assert.deepEqual(ahora.codigo.sesiones.map(({ cliId }) => cliId).sort(), ['vieja-0001', 'vieja-0002']);
    assert.deepEqual([ahora.ajustes.instruccionesPersonales, ahora.ajustes.nombrePerfil, ahora.ajustes.tamanoCodigo], ['Hablame de vos.', 'Ana Prueba', 16]);
    assert.ok(ahora.conectores.some(({ nombre }) => nombre === 'Casero'));
    assert.ok(ahora.chats.some(({ titulo }) => titulo === 'Chat traido'));
    await page.clickTexto('.bien-dialog button', 'Empezar');
    dejarExport('Llego despues');
    await until('un export nuevo entra solo', async () => (await todo()).chats.some(({ titulo }) => titulo === 'Llego despues'), 15_000);
    await page.ipcResultado('claude:automatico', false);
    await reabrir();
    dejarExport('No debe entrar');
    await sleep(7500);
    assert.equal(await page.eval(`Boolean(document.querySelector('.bien-dialog'))`), false, 'No vuelve a preguntar');
    ahora = await todo();
    assert.ok(!ahora.chats.some(({ titulo }) => titulo === 'No debe entrar') && ahora.importacionClaude.automatico === false);
    // Desde Privacidad se abre a mano, y eso no vuelve a prender lo automático.
    await abrirSeccion('privacidad', 'Traer todo de Claude');
    await page.clickTexto('button', 'Abrir');
    await until('abierta a mano', () => page.eval(`Boolean(document.querySelector('.bien-dialog[open]'))`));
    assert.deepEqual((await filas()).map((f) => f.split(':')[0]), ['cuenta', 'export']);
    await foto('bienvenida-a-mano');
    await page.clickTexto('.bien-dialog button', 'Importar todo');
    await until('entra el export pendiente', async () => (await todo()).chats.some(({ titulo }) => titulo === 'No debe entrar'), 15_000);
    assert.equal((await todo()).importacionClaude.automatico, false);
  }

  if (toca('chat')) {
    paso('La respuesta se va escribiendo y el velocímetro mide los tokens por segundo');
    const velocidad = () => page.eval(`(() => { const v = document.querySelector('#slot-chat .velocidad'); return v && !v.hidden ? [v.innerText.trim(), v.classList.contains('viva'), v.title].join('|') : ''; })()`);
    await mandar('#despacio');
    await until('estimado mientras escribe', async () => /^~\d+ tok\/s\|true\|/.test(await velocidad()), 5000);
    assert.ok(await page.eval(`(() => { const x = document.querySelector('#messages').innerText; return x.includes('palabra número 1.') && !x.includes('palabra número 20.'); })()`), 'Se ve antes de terminar');
    await foto('velocimetro-vivo');
    await until('promedio real', async () => /\|false\|Promedio de la respuesta: \d+ tokens por segundo \(100 en 2 s\)$/.test(await velocidad()), 8000).catch(async (error) => { throw new Error(`${error.message}: ${await velocidad()}`); });
    await foto('velocimetro');

    paso('Avisos: respuesta, tarea programada con falla, horas de silencio y desactivados');
    let antes = lineas('avisos.jsonl').length;
    await mandar('Cómo hago la masa del pan');
    await page.see('La masa del pan leva una hora.');
    let aviso = await avisoNuevo(antes, 'completada');
    assert.equal(aviso.banner, true);
    assert.ok(aviso.cuerpo.includes('La masa del pan'), aviso.cuerpo);
    const chatPan = (await todo()).chats[0];
    assert.equal(aviso.destino.chatId, chatPan.id);
    antes = lineas('avisos.jsonl').length;
    const tarea = await page.ipcResultado('programada:guardar', { nombre: 'Informe diario', texto: '#error', cuando: Date.now() + 9e6 });
    await page.ipcResultado('programada:ejecutar', tarea.id);
    aviso = await avisoNuevo(antes, 'programada');
    assert.ok(aviso.titulo.includes('Falló la tarea: Informe diario'), aviso.titulo);
    await until('error anotado en la tarea', async () => (await todo()).programadas.find(({ id }) => id === tarea.id)?.ultimoError);
    const ahora = new Date();
    const hora = (delta) => { const f = new Date(ahora.getTime() + delta * 60_000); return `${String(f.getHours()).padStart(2, '0')}:${String(f.getMinutes()).padStart(2, '0')}`; };
    await ajustar({ silencioActivo: true, silencioDesde: hora(-60), silencioHasta: hora(60) });
    assert.equal(await page.ipcResultado('sistema:avisar-prueba'), 'insignia');
    await ajustar({ silencioActivo: false, avisoCompletada: 'no' });
    assert.equal(await page.ipcResultado('sistema:avisar-prueba'), 'no');
    await ajustar({ avisoCompletada: 'insignia' });
    assert.equal(await page.ipcResultado('sistema:avisar-prueba'), 'insignia');
    await ajustar({ avisoCompletada: 'banner' });

    paso('Recuerdos agregados a mano: llegan a Claude, y no con la memoria apagada');
    const sistemaDe = async (texto) => {
      await mandar(texto);
      const suyo = (p) => p.stream && JSON.stringify(p.messages).includes(texto);
      await until(`pedido «${texto}»`, async () => pedidosApi.some(suyo));
      await until('respuesta terminada', () => page.eval(`!document.querySelector('.message.pending, .typing')`));
      return JSON.stringify(pedidosApi.find(suyo).system);
    };
    await ajustar({ recuerdos: 'Cocina sin gluten' });
    assert.ok((await sistemaDe('Recuerdo uno')).includes('Cocina sin gluten'));
    await ajustar({ usarMemoria: false });
    assert.ok(!(await sistemaDe('Recuerdo dos')).includes('Cocina sin gluten'));
    await ajustar({ usarMemoria: true, recuerdos: '' });

    paso('Recuerdos generados: se proponen y no se guardan solos; sistema de diseño, informe, esquema e ícono');
    await abrirSeccion('tuclaude', 'Generar a partir de mis chats');
    await page.clickTexto('dialog[open] button', 'Generar a partir de mis chats');
    await until('propuesta', () => page.eval(`document.querySelector('#cfg-recuerdos').value === 'Receta de pan'`));
    const generado = JSON.stringify(pedidosApi.at(-1).messages);
    assert.ok(generado.includes('Recuerdo uno') && generado.includes('Tampoco salud'));
    assert.equal((await todo()).ajustes.recuerdos, '');
    await cerrarConfig();
    await ajustar({ sistemasDiseno: [{ id: 'd1', nombre: 'Mi marca', texto: 'Botones color terracota' }, { id: 'vacio', nombre: '', texto: 'x' }], sistemaDiseno: 'd1' });
    assert.equal((await todo()).ajustes.sistemasDiseno.length, 1);
    await abrirSeccion('capacidades', 'Mi marca');
    await page.eval(`[...document.querySelectorAll('dialog[open] .cfg-row')].find((f) => f.textContent.includes('Mi marca')).scrollIntoView({ block: 'center' })`);
    await foto('sistemas-diseno');
    await cerrarConfig();
    assert.ok((await sistemaDe('Con diseño')).includes('terracota'));
    await ajustar({ sistemaDiseno: '' });
    assert.ok(!(await sistemaDe('Sin diseño')).includes('terracota'));
    const informe = await page.ipcResultado('chats:informe');
    assert.ok(informe.chats >= 4 && informe.mensajes >= 4 && informe.momentos.reduce((a, b) => a + b) === informe.chats, JSON.stringify(informe));
    await abrirSeccion('bienestar', 'Tu informe');
    await page.eval(`[...document.querySelectorAll('dialog[open] .cfg-row')].find((f) => f.textContent.includes('Tu informe')).querySelector('button').click()`);
    await page.see('Cuándo empezás tus chats');
    assert.equal(await page.eval(`document.querySelectorAll('.informe-momentos progress').length`), 4);
    assert.ok(!/object|false|undefined/.test(await page.eval(`document.querySelector('.informe-dialog').textContent`)));
    await foto('informe');
    await cerrarConfig();
    await page.fill('#prompt-chat', 'Segunda pregunta');
    await page.click('#btn-send');
    await until('segunda', () => page.eval(`document.querySelectorAll('#messages .message.user').length === 2`));
    await page.click('#chat-title');
    await page.clickTexto('.flyout button', 'Esquema');
    await until('esquema', () => page.eval(`[...document.querySelectorAll('.flyout button')].some((b) => b.textContent.includes('Segunda pregunta'))`));
    await page.eval(`document.querySelector('.flyout.menu').hidePopover()`);
    const conIcono = await page.ipcResultado('proyecto:guardar', { nombre: 'Con ícono', icono: 'paleta' });
    assert.equal(conIcono.icono, 'paleta');
    assert.equal((await page.ipcResultado('proyecto:guardar', { id: conIcono.id, icono: '"><x' })).icono, 'paleta');
    await page.ipcResultado('proyecto:eliminar', conIcono.id);
    await ajustar({ modoTransmision: true });
    assert.equal(await estilo('.profile-name', 'filter'), 'blur(6px)');
    await ajustar({ modoTransmision: false });

    paso('Buscar y consultar chats: Claude encuentra una conversación anterior, y se puede apagar');
    await mandar('#recordar');
    await page.see('Receta de pan');
    await until('resultado de la búsqueda', async () => (await page.text()).includes('leva una hora'));
    assert.ok(pedidosApi.at(-1).tools.some(({ name }) => name === 'buscar_chats'));
    // El apodo salió de la cuenta al abrir; el nombre ya estaba puesto y no se pisó.
    assert.deepEqual([(await todo()).ajustes.apodo, (await todo()).ajustes.nombrePerfil], ['Anita', 'Ana']);
    await ajustar({ buscarChats: false, apodo: 'Capitana', trabajo: 'Diseño' });
    await mandar('Hola de nuevo');
    await until('pedido sin búsqueda', async () => pedidosApi.some((p) => p.stream && JSON.stringify(p.messages).includes('Hola de nuevo')));
    const pedido = pedidosApi.find((p) => p.stream && JSON.stringify(p.messages).includes('Hola de nuevo'));
    assert.ok(!pedido.tools?.some(({ name }) => name === 'buscar_chats'));
    assert.ok(JSON.stringify(pedido.system).includes('Capitana') && JSON.stringify(pedido.system).includes('Diseño'));

    paso('Plugins: logos de verdad y conectores que se conectan desde su ficha');
    await page.click('.side-nav .side-item[data-id="plugins"]');
    await until('logos a la vista', () => page.eval(`[...document.querySelectorAll('.plug-ico.logo.listo img')].some((i) => i.naturalWidth === 1 && i.src === 'logo://dueno/duenio-code-tests')`));
    assert.ok(logosPedidos.includes('/dueno/duenio-code-tests') && logosPedidos.every((url) => /^\/(dueno|sitio)\/[a-z\d.-]+$/.test(url)), 'solo sale el nombre público');
    for (const malo of ['dueno/..%2Fx', 'sitio/127.0.0.1', 'otro/x']) assert.equal(await page.eval(`new Promise((r) => { const i = new Image(); i.onload = () => r('carga'); i.onerror = () => r('no'); i.src = 'logo://${malo}'; })`), 'no');
    await until('el plugin avisa que falta ingresar', () => page.eval(`[...document.querySelectorAll('.plug-fila')].some((f) => f.innerText.includes('Revisor') && f.innerText.includes('Requiere iniciar sesión'))`));
    await foto('plugins-logos');
    await page.eval(`[...document.querySelectorAll('.plug-fila')].find((f) => f.innerText.includes('Revisor')).querySelector('.btn-light').click()`);
    await until('sus conectores', () => page.eval(`document.querySelectorAll('.ficha-cuerpo .plug-fila').length === 2 && document.querySelector('.ficha-cuerpo').innerText.includes('No acepta conexiones')`));
    rmSync(archivo('navegador.txt'), { force: true });
    await page.clickTexto('.ficha-cuerpo button', 'Conectar');
    await until('se abre el navegador', async () => readFileSync(archivo('navegador.txt'), 'utf8') === 'https://ingreso.example.com/?conector=plugin:revisor:tablero');
    await page.see('Esperando al navegador…');
    await foto('plugins-conectar');
    writeFileSync(join(home, 'ingreso-listo'), '');
    await until('conectado', () => page.eval(`document.querySelector('.ficha-cuerpo').innerText.includes('Conectado') && !document.querySelector('.ficha-cuerpo .btn-light')`));
    assert.match((await page.ipc('plugins:conectar', 'plugin:otro:x')).error ?? '', /no está/);
    rmSync(archivo('navegador.txt'), { force: true });

    paso('Conector remoto: pide sesión, abre el navegador, se conecta, se usa, se renueva y se cierra');
    await page.click('.side-nav .side-item[data-id="plugins"]');
    await page.ipcResultado('conectores:agregar', { nombre: 'Nube', url: `http://127.0.0.1:${nubePort}/mcp` });
    await until('conector que pide sesión', async () => (await conectorNube())?.estado === 'sesion');
    await page.see('Requiere iniciar sesión');
    await foto('conector-sesion');
    await page.clickTexto('#view-page button', 'Conectar');
    const direccion = new URL(await until('navegador abierto', async () => readFileSync(archivo('navegador.txt'), 'utf8')));
    const vuelta = new URL(direccion.searchParams.get('redirect_uri'));
    const visitar = (datos) => fetch(`${vuelta.href}?${new URLSearchParams(datos)}`).then(({ status }) => status);
    assert.equal(await visitar({ code: 'robado', state: 'otro' }), 400);
    nube.codigos.set('permiso', direccion.searchParams.get('code_challenge'));
    assert.equal(await visitar({ code: 'permiso', state: direccion.searchParams.get('state') }), 200);
    await until('conector conectado', async () => (await conectorNube())?.estado === 'lista');
    await mandar('#nube');
    await until('permiso de herramienta', () => page.eval(`Boolean(document.querySelector('.permiso-dialog[open]'))`));
    assert.ok(lineas('avisos.jsonl').some(({ clase }) => clase === 'permiso'));
    await page.clickTexto('.permiso-dialog[open] button', 'Permitir siempre');
    await page.see('Hola desde la nube, Ana');
    nube.acceso = 'vencido';
    await page.ipcResultado('conectores:reiniciar', 'Nube');
    await until('sesión renovada', async () => nube.renovaciones === 1 && (await conectorNube())?.estado === 'lista');
    const enDisco = readFileSync(join(dataDir, 'datos', 'mcp.json'), 'utf8');
    assert.ok(!enDisco.includes('renovar') && !enDisco.includes(nube.acceso), 'la sesión no se guarda en mcp.json');
    await page.ipcResultado('conectores:desconectar', 'Nube');
    await until('sesión cerrada', async () => (await conectorNube())?.estado === 'sesion');
    await page.ipcResultado('conectores:quitar', 'Nube');
    assert.equal(await conectorNube(), undefined);

    paso('Actualizaciones: encuentra, comprueba la huella y prepara; rechaza un instalador alterado');
    const publicar = (version, contenido, huella = contenido) => {
      writeFileSync(join(publicadas, `Clawst-${version}.exe`), contenido);
      writeFileSync(join(publicadas, 'actualizacion.json'), JSON.stringify({ version, archivo: `Clawst-${version}.exe`, sha512: createHash('sha512').update(huella).digest('base64'), novedades: 'Mejoras de prueba', variante: process.env.E2E_VARIANTE ?? 'personal' }));
    };
    await ajustar({ origenActualizaciones: publicadas });
    publicar('9.0.0', 'alterado', 'original');
    assert.equal((await page.ipcResultado('actualizar:buscar')).fase, 'error');
    publicar('0.0.1', 'viejo');
    assert.equal((await page.ipcResultado('actualizar:buscar')).fase, 'al-dia');
    publicar('9.0.1', 'bueno');
    assert.equal((await page.ipcResultado('actualizar:buscar')).fase, 'lista');
    await abrirSeccion('aplicacion', 'La versión 9.0.1 está lista para instalar.');
    await foto('aplicacion');
    assert.ok((await page.ipcResultado('actualizar:instalar')).simulado.endsWith('Clawst-9.0.1.exe'));
    await cerrarConfig();

    paso('Plantillas: se fijan, sobreviven al reinicio de la vista y se desfijan');
    await page.click('.side-nav .side-item[data-id="crear"]');
    await ajustar({ plantillasFijas: ['documentos', 'pizarra'] });
    await until('plantillas en la barra', () => page.eval(`[...document.querySelectorAll('.side-item.fija')].map((b) => b.textContent.trim()).join() === 'Documentos,Pizarra'`));
    await page.clickTexto('.side-item.fija', 'Pizarra');
    assert.ok((await page.eval(`document.querySelector('#prompt-chat').value`)).length > 10);
    await page.fill('#prompt-chat', '');
    await page.click('.side-row [aria-label="Desfijar de la barra lateral"]');
    await until('plantilla desfijada', async () => (await todo()).ajustes.plantillasFijas.join() === 'pizarra');

    paso('Perfil: se crea, se ve y se exporta como página');
    await page.click('#btn-profile');
    await page.clickTexto('.menu-perfil button', 'Crear perfil de Claude');
    await page.see('Artefactos para mostrar');
    // Lo que falta sale de la cuenta de Claude; lo que ya estaba escrito no se toca.
    assert.deepEqual(await page.eval(`['nombre', 'usuario'].map((n) => document.querySelector('.perfil-form [name="' + n + '"]').value)`), ['Ana', 'ana']);
    await page.fill('.perfil-form [name="nombre"]', 'Ana López');
    await page.fill('.perfil-form [name="usuario"]', 'ana.lopez');
    await page.fill('.perfil-form [name="presentacion"]', 'Diseño <b>pan</b>');
    await page.clickTexto('.perfil-form button', 'Crear perfil');
    await page.see('@ana.lopez');
    await foto('perfil');
    const exportada = readFileSync(await page.ipcResultado('perfil:exportar'), 'utf8');
    assert.ok(exportada.includes('Ana López') && !exportada.includes('<b>pan</b>'));

    paso('Apariencia: fondo de pantalla y estilos de letra');
    writeFileSync(archivo('Mi Vídeo.webm'), Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAobEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEyTbuMU6uEHFO7a1OsggoF7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjMuMS4xMDFXQYxMYXZmNjMuMS4xMDFEiYhAj0AAAAAAABZUrmvXrgEAAAAAAABO14EBc8WIR5xJ2P+VYKycgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QL68IA4JCwgUC6gSSagQJVsIRVuYEBVe6BAOwBAAAAAAAAAgAAElTDZ/pzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYzLjEuMTAxc3PVY8CLY8WIR5xJ2P+VYKxnyKBFo4dFTkNPREVSRIeTTGF2YzYzLjEuMTAxIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDEuMDAwMDAwMDAwAB9DtnVITueBAKNDmIEAAIBQFwCdASpAACQAAEcIhYWIhYSIAgIMkD+AP6AmdHBdWzhn4k/qr8BNFfi32G/T3LWOCP5F+GP9m97fMKfyD8Me0D5gf4D/J/8B/kver/gP8z6wH+yf1vrAfQB/VX0hv1V+AH9cP8L/bvgB/kP9MzAHsu/of4tfq7Zt5Tz8O/yrzC/9a/Iqe3eIXUC/hn8d/uH5s/2zkJf0r9r7zn0kkdmKGqutIiiBUMeRe6C5exOSAzL7J5oqNVmouAM/QL9qS8c5yVAA/v/xbgPCO1/0gY+rn48oZ4N1zfuMrDEXOCb+EfkeGd/fPEB/uNyzw3De9tHgNHPS8ij50OwefBEiFCXseWcTBDY3Dl7UpMlGv7DH7KnNojgqXig96QYl3YueUM6smGL8q/+kFotRrJCg9AycTOP6l/Q//F0dyKvVzQO3lOsDrfITGvX6Q/2ThWg6RDjvUWuChX9WfHFw///4PTS94Wlijf+U0WPBuaSHFVyh8S57dyD/xXxf/aYf/3bU1X9dFNj4WAEO0+klJForV1m4KIIwl1J7xOUVedFQrkd3yfycBZhwT6+s5LiZG3amQr8gcfaFBol1uhpmCdpeK0ursYaP/EBlMN+2XoTMCjZsPxdEsXaFwt/8dAc1Q9csfMMxy+OCBU5C5nFAAsnpj//+rx9RgUu5HNxjseQ4N5/24A3b0E84LYNb52X0LDbr5Rxv+Z//5p459n99zN8ngnQHVYACOzUtoVxHlYQQuNatNeZOCVDCVDOIdwmUKL2TB223wlk48rFigQVoSwofjjRpFhF+2S8+6JAqzw0ZnC8GoAR8SiwLaBN2oAd4s7XxlusHlNvRjv/r3HaqbRUMAAAAa2Azfzbb0eN83Zb49VW3m3AayqcxmLapeGZDpDn8z+NW9Fld9T2f2vvN2bsolPwRwASNcgf7RckU9oAc/UtdXrqHwnHzJPHNB6btULk1pwPeqVeYPhQRpX/+/5Sr5rZSWdB6IZRRnzMaVFLz6xH/ESHgnuZgFEfpQWeyaPDCDQg4R3UqcTV3g2hVi56TBe875xQ6P//7AuqpKcjwkXwUNoa0ad2zXP+cIVoGIs1UHpPvpz//p0nupVFxiBh4dzVoyYAHomilYPsL0V1Hx0Ez+SV6NgK7RHzVbEXCtE5Hdnnr+RUZvqEOnxKySeJzbqr54Y6rTI3Fmbgnq7At6P3S6uKCzlzpRAscsGJmB+DGgIH2YpgAo0EigQDIADEEAAAQEAAYDPv8TsBUAO7H+nNyofqqpmsIy08sAqiIzbdOpLkchGuxxcHw8k8AsPvQYum5Ij/QPdYTNmMb2YTnk8EuZyHn/tCJjgu59oM0Tgtf/4reXMcTgt/63gkvbrb4QtVsGrk1uhhJoKZN26PIF7qo+jPzwLlriwoAaJj7aSEF950SxQyYJjth2ELWCZ7mKEDe4JDaJkMJ5Rn8Bv8gBH+bJPq0vwur4d0QuADhO83tTTMXZiaMq2EyG/+yHBfgIQtLoVEwqPTZwSRvgnDc1fRG0wfVgz60foTZdl3JLJIAY+xQtSSF6zOi1zHQEdDrzAA+wAAArUAAGwBtAAN+AAAAA0AAAAG/AwAvAAmADDwAAIwFYBm4QAA6YACjQTOBAZAAMQMABhAQABgG9if+HIQqBZKBuDsvIHoZxTvpxMs8nuxLCyxBJ/pNz0bD5lTPdWLcnVi7QQY7+PIhMVhh+YiPwWv/bX/5Y2KkV4i/Qq4wC1//iuTKicpQtTiOVAC7qFBx3aKYchrvwH2gBZ+js3mAlcGmsP7vgXyQsA0zyzoS0klVnwhUsFczkLtO9yQofod+VZMq4L4tSpbgi5E9sR1SBvnfMAWNZ6JS8wL6PddKH+h7El6OShaYdakK+v/bYcGgyWusTH20kIBow4HMmhkkb4MOj94IavWwrgbJzASft0uQr6m3saBeRG3yP4BoSvWwGBx7sUhwBmJooC8xVg/k3L2ABUAAAAJHRAAaYAT9QJwEOdO4wAAAwAKRv4BgdQEgALwDvtUO9AnyeAAJcAAAo0EkgQJYANECAAAQEAAYBBwHigBYYGTmxHeYsb/uENDLPJex/lLC3tuvtI06nPjIlrbOrF2ggx3rpdZMIFhjYf81aGTcqry8ivA2w+rX/+K9eysOYoW0rc1HAUC2GNXJrdExSFkMMaX757oz2Ix/Wv/9m6YfKFA/3wMN2YIoz/lSmyD495jIcyO8mtIX/Ba5/xqOCQ2gOWyeXbdQb6VHOvHCFtBQrfRtA9zMeQL19A7MMdW7OIDQik3xoReuhumCe3g9ZwC1tHRiRqdQA6Tol9OSd/9SoZxaEiFWn/88Jq+PIlJuC8Cjo5xSy4FAe4pxF4MJQ9GS0hrL9mCQAAAABNHfNmAAByiRgAAAATwAANIABJEAA8CQEHxAAAHKASRGAMAAAFugAKNBK4EDIADRAgAAEBAAGAHt8HCQlACn1gdJD60A+7pAyzyMG/iBL88xdOyLGvSAup1hM9Y0/4mO7TFTG0MguP/AdyNFxfwj3HwKYJH4XBZVyTMOi1//kB/uuaobUR1JUh7398EyyvBjg134EbBwH/Y2h8ZaUvemcQNnRz81OX4cC/ZehDW9zMtoHUO+U8Q2D70TZWgBbA/xdFGxP7zOAnTTjfSmTizk7Ttj0HqEN9veh4850wxSI8Tv/yPkbLBABUDHHcqWmhF7cRW5FLrXsMwKzIK1pJV/DEbq+Hs1ALl6lnMyTv/oeCHhC1n/4ZkAek8bandWhbI70lQwOd7AYh5aTsnERbMAAE/UAAHyYAAAAMy2gSBeAANACQAAAAABaywEgAAADVAAVgAA4QAAHFO7a5G7j7OBALeK94EB8YIBsfCBAw==', 'base64'));
    const fondoPuesto = () => page.eval(`document.querySelector('#fondo-pantalla .fondo-dibujo')?.outerHTML.slice(0, 90) ?? ''`);
    const cuadro = () => page.eval(`document.querySelector('#fondo-pantalla canvas').toDataURL().slice(-4000)`);
    await abrirSeccion('apariencia', 'Fondo de pantalla');
    assert.equal(await fondoPuesto(), '');
    for (const nombre of ['Aurora', 'Estrellas', 'Lluvia', 'Atardecer', 'Mundo de bloques']) {
      await page.clickTexto('.fondo-ficha', nombre);
      await until(`fondo ${nombre}`, () => page.eval(`document.querySelector('.fondo-ficha[aria-pressed=true]').innerText.trim() === ${JSON.stringify(nombre)} && Boolean(document.querySelector('#fondo-pantalla .fondo-dibujo'))`));
    }
    const primerCuadro = await cuadro();
    await until('el fondo se mueve', async () => (await cuadro()) !== primerCuadro);
    await foto('fondo-configuracion');
    // La lluvia moja lo de adelante: charco sobre el cuadro de escribir y gotas en el vidrio, sin tapar los clics.
    await ajustar({ fondo: 'lluvia' });
    await cerrarConfig();
    await page.click('[data-id="crear"]');
    const mojado = () => page.eval(`(() => {
      const lienzo = document.querySelector('#lluvia-encima');
      const caja = [...document.querySelectorAll('.composer')].find((c) => c.checkVisibility())?.getBoundingClientRect();
      if (!lienzo || !caja) return null;
      const llenos = (x, y, w, h) => { const d = lienzo.getContext('2d').getImageData(x, y, w, h).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n += 1; return n; };
      const abajo = document.elementFromPoint(caja.x + 60, caja.y + 20);
      return { charco: llenos(caja.x + 20, caja.y - 5, caja.width - 40, 5), vidrio: llenos(0, 0, lienzo.width, Math.max(1, caja.y - 160)), tapa: abajo === lienzo };
    })()`);
    await until('charcos y gotas', async () => { const m = await mojado(); return m && m.charco > 150 && m.vidrio > 100 && !m.tapa; }, 20_000);
    // El mouse lo mueve: un clic en el charco salpica bien por encima del nivel del agua.
    const salpica = await page.eval(`(async () => {
      const lienzo = document.querySelector('#lluvia-encima');
      const caja = [...document.querySelectorAll('.composer')].find((c) => c.checkVisibility()).getBoundingClientRect();
      const contar = () => { const d = lienzo.getContext('2d').getImageData(caja.x + 12, caja.y - 40, caja.width - 24, 26).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n += 1; return n; };
      const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
      const tocar = (tipo) => { for (let x = 40; x < caja.width - 40; x += 25) window.dispatchEvent(new PointerEvent(tipo, { clientX: caja.x + x, clientY: caja.y - 2 })); };
      let antes = 0; for (let i = 0; i < 6; i += 1) { antes = Math.max(antes, contar()); await esperar(60); }
      tocar('pointerdown');
      let luego = 0; for (let i = 0; i < 6; i += 1) { await esperar(60); luego = Math.max(luego, contar()); }
      return [antes, luego];
    })()`);
    assert.ok(salpica[1] > salpica[0] + 80, `El clic salpica: ${salpica}`);
    await abrirSeccion('apariencia', 'Fondo de pantalla');
    await ajustar({ fondoMovimiento: false });
    await until('quieto, no llueve adelante', () => page.eval(`!document.querySelector('#lluvia-encima')`));
    await ajustar({ fondoMovimiento: true, fondo: 'bloques' });
    await cerrarConfig();
    await foto('fondo-bloques');
    await ajustar({ fondoMovimiento: false });
    const quieto = await cuadro();
    await new Promise((listo) => setTimeout(listo, 400));
    assert.equal(await cuadro(), quieto, 'Sin movimiento queda quieto');
    await ajustar({ tema: 'light', fondo: 'atardecer' });
    await foto('fondo-claro');
    await ajustar({ tema: 'dark', fondo: 'propio:../../datos.json', fondoVelo: 500 });
    assert.deepEqual([(await todo()).ajustes.fondo, (await todo()).ajustes.fondoVelo], ['atardecer', 60]);
    // El ropero del Claude chiquito: todo lo que se ofrece se puede guardar, y lo que no existe no entra.
    const catalogo = await page.eval(`import('./mini.js').then(({ ROPERO, CONJUNTOS, CUERPOS }) => ({ ropero: ROPERO.map(([clave, , prendas]) => [clave, Object.keys(prendas)]), conjuntos: CONJUNTOS.map(([, ropa]) => ropa), cuerpos: CUERPOS }))`);
    for (const [clave, prendas] of catalogo.ropero) for (const prenda of prendas) {
      await page.ipcResultado('ajustes:cambiar', { [clave]: prenda });
      assert.equal((await todo()).ajustes[clave], prenda, `${clave}: ${prenda}`);
    }
    for (const ropa of catalogo.conjuntos) for (const [clave, prenda] of Object.entries(ropa)) assert.ok(catalogo.ropero.find(([una]) => una === clave)?.[1].includes(prenda), `${clave}: ${prenda}`);
    await ajustar({ miniGorro: 'inventado', miniColor: 'url(x)', miniTamano: 'gigante' });
    assert.deepEqual(await todo().then(({ ajustes }) => [ajustes.miniGorro, ajustes.miniColor, ajustes.miniTamano]), ['planta', '#d97757', 'normal']);
    await abrirSeccion('apariencia', 'Claude chiquito');
    await page.clickTexto('button', 'Sacarle todo');
    await until('sin ropa', async () => (await todo()).ajustes.miniGorro === 'ninguno');
    await page.click('.mini-ficha[data-prenda=vaquero]');
    await until('sombrero puesto', () => page.eval(`document.querySelector('.mini-ficha[data-prenda=vaquero]').getAttribute('aria-pressed') === 'true' && Boolean(document.querySelector('.mini-tarima .mascot path[fill="#8a5a33"]'))`));
    await page.clickTexto('.mini-gestos button', 'Saludar');
    await until('saluda en la vista previa', () => page.eval(`document.querySelector('.mini-tarima .mascot').dataset.gesto === 'saludar'`));
    await page.clickTexto('.mini-gestos button', 'Meterse en el arbusto');
    await until('no se lo ve adentro del arbusto', () => page.eval(`document.querySelector('.mini-tarima .mascot').dataset.pose === '' && document.querySelectorAll('.mini-tarima .mascot path[fill="#4f9a45"]').length > 0`));
    await until('y vuelve a salir', () => page.eval(`document.querySelector('.mini-tarima .mascot').dataset.pose === 'contento'`));
    await foto('claude-chiquito');
    await page.eval(`document.querySelector('.color-boton[aria-label="Color del cuerpo"]').scrollIntoView({ block: 'center' })`);
    await page.click('.color-boton[aria-label="Color del cuerpo"]');
    await page.click('.color-ficha[title="#8ec5ff"]');
    await until('cuerpo celeste en Code', () => page.eval(`document.querySelector('.composer-wrap > .mascot').style.getPropertyValue('--mini-cuerpo') === '#8ec5ff'`));
    await ajustar({ miniColor: '#d97757' });
    await ajustar({ miniVisible: false });
    assert.equal(await page.eval(`document.querySelector('.composer-wrap > .mascot').hasAttribute('hidden')`), true);
    await ajustar({ miniVisible: true });
    await cerrarConfig();
    // Un video propio: se copia, se reproduce y se puede quitar.
    await abrirSeccion('apariencia', 'Fondo de pantalla');
    await ajustar({ fondoMovimiento: true });
    await page.clickTexto('.fondo-ficha', 'Elegir archivo…');
    await until('video de fondo andando', () => page.eval(`(() => { const v = document.querySelector('#fondo-pantalla video'); return Boolean(v && !v.paused && v.readyState >= 2 && v.videoWidth === 64); })()`));
    await until('el video da la vuelta', () => page.eval(`(() => { const v = document.querySelector('#fondo-pantalla video'); window.__mayor = Math.max(window.__mayor ?? 0, v.currentTime); return window.__mayor > 0.5 && v.currentTime < window.__mayor - 0.3; })()`));
    assert.match((await todo()).ajustes.fondo, /^propio:[a-z0-9]+-mi-video\.webm$/);
    await page.click('.fondo-quitar');
    await page.clickTexto('dialog[open] .btn-danger', 'Quitar');
    await until('fondo quitado', async () => (await todo()).ajustes.fondo === 'ninguno' && !(await fondoPuesto()));
    assert.equal(await page.eval(`document.querySelectorAll('.fondo-propio').length`), 0);
    assert.ok(existsSync(archivo('Mi Vídeo.webm')), 'El original no se toca');
    // Listas y selector de color propios: la ventanita del navegador no se abre más.
    await page.apretar('.cfg-pane select[aria-label="Ancho de la conversación"]');
    await until('lista propia abierta', () => page.eval(`document.querySelector('#menu').matches(':popover-open')`));
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('#menu button')].map((b) => b.innerText.trim() + (b.getAttribute('aria-checked') === 'true' ? '*' : ''))`), ['Estrecho*', 'Mediano', 'Ancho']);
    await foto('lista-propia');
    await page.clickTexto('#menu button', 'Mediano');
    await until('ancho elegido en la lista', async () => (await todo()).ajustes.anchoConversacion === 'estandar');
    await ajustar({ anchoConversacion: 'estrecho' });
    await page.eval(`document.querySelector('.color-boton[aria-label="Color de la letra"]').scrollIntoView({ block: 'center' })`);
    await page.click('.color-boton[aria-label="Color de la letra"]');
    await until('selector de color', () => page.eval(`document.querySelector('.color-caja')?.matches(':popover-open')`));
    await foto('color-propio');
    await page.click('.color-ficha[title="#8ec5ff"]');
    await until('color guardado', async () => (await todo()).ajustes.colorLetra === '#8ec5ff');
    assert.equal(await estilo('body', 'color'), 'rgb(142, 197, 255)');
    await page.eval(`(() => { const c = document.querySelector('.color-codigo'); c.value = 'FF8800'; for (const t of ['input', 'change']) c.dispatchEvent(new Event(t, { bubbles: true })); })()`);
    await until('color escrito', async () => (await todo()).ajustes.colorLetra === '#ff8800');
    const colores = ['#000000', '#ffffff', '#ff8800', '#1f7a6b', '#ededed', '#0000ff', '#8ec5ff'];
    assert.deepEqual(await page.eval(`import('./controles.js').then(({ aHex, aHsv }) => ${JSON.stringify(colores)}.map((c) => aHex(aHsv(c))))`), colores);
    await page.apretar('.color-campo');
    await until('color del cuadro', async () => /^#[0-9a-f]{6}$/.test((await todo()).ajustes.colorLetra) && (await todo()).ajustes.colorLetra !== '#ff8800');
    await page.eval(`document.querySelector('.color-caja').hidePopover()`);
    await page.eval(`document.querySelector('.cfg-pane .sugerir').scrollIntoView({ block: 'center' })`);
    await page.click('.cfg-pane .sugerir');
    await until('fuentes instaladas', () => page.eval(`document.querySelectorAll('#menu [data-fuente]').length > 20`));
    await foto('fuentes-propias');
    await page.eval(`document.querySelector('#menu').hidePopover()`);
    await ajustar({ colorLetra: '' });
    // Estilos de letra.
    await page.click('.letra-bloques');
    await until('letra de bloques', async () => (await estilo('body', 'fontFamily')).startsWith('"Clawst Bloques"'));
    assert.ok(await page.eval(`document.fonts.load("16px 'Clawst Bloques'", 'ñ').then((f) => f.length > 0)`));
    assert.equal(await page.eval(`document.querySelector('.letra-ficha[aria-pressed=true]').innerText.trim().endsWith('Bloques')`), true);
    await page.eval(`document.querySelector('.letra-lista').scrollIntoView()`);
    await foto('letra-bloques');
    await cerrarConfig();
    await ajustar({ fondo: 'bloques' });
    await page.click('#list-recent .side-item');
    await until('chat abierto', () => page.eval(`document.querySelectorAll('#app .message').length > 1`));
    assert.equal(await estilo('#app .message', 'fontSize'), '18px');
    await foto('fondo-chat');
    await ajustar({ fondo: 'ninguno' });
    await abrirSeccion('apariencia', 'Fuente de la interfaz');
    await ajustar({ colorLetra: '#ffcc00', tamanoLetra: 20, espaciadoLetra: 5, interlineado: 1.8 });
    assert.equal(await estilo('body', 'color'), 'rgb(255, 204, 0)');
    assert.equal(await page.eval(`document.documentElement.style.getPropertyValue('--letra-mensaje')`), '20px');
    await page.click('.letra-clasica');
    await until('letra clásica', async () => (await estilo('body', 'color')) === 'rgb(237, 237, 237)');
    await cerrarConfig();

    paso('Apariencia: fuentes, código, contraste, atajos de una tecla y dictado');
    await page.click('.side-nav .side-item[data-id="crear"]');
    await ajustar({ fuenteInterfaz: 'instalada:Georgia', temaCodigoOscuro: 'monokai' });
    assert.ok((await estilo('body', 'fontFamily')).startsWith('Georgia'));
    await ajustar({ fuenteInterfaz: "instalada:x'; } body { display: none" });
    assert.equal((await todo()).ajustes.fuenteInterfaz, 'instalada:Georgia');
    await abrirSeccion('apariencia', 'Tema de código oscuro');
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('.cfg-muestra .tk-clave')).color`), 'rgb(255, 95, 147)');
    await foto('temas-codigo');
    await cerrarConfig();
    await ajustar({ temaCodigoOscuro: 'claude' });
    await ajustar({ fuenteInterfaz: 'atkinson', fuenteRespuestas: 'serif', fuenteCodigo: 'Cascadia Mono', tamanoCodigo: 18, contraste: 'aumentado' });
    assert.ok((await estilo('body', 'fontFamily')).startsWith('"Atkinson Hyperlegible Next"'));
    assert.ok(await page.eval(`document.fonts.load("16px 'Atkinson Hyperlegible Next'").then((f) => f.length > 0)`));
    assert.ok(await page.eval(`document.fonts.load("16px OpenDyslexic").then((f) => f.length > 0)`));
    assert.equal(await page.eval(`document.documentElement.style.getPropertyValue('--escala-codigo')`), '1.5');
    assert.equal(await page.eval(`getComputedStyle(document.documentElement).getPropertyValue('--texto-suave').trim()`), '#d0d0d0');
    await foto('apariencia');
    const tecla = (key) => page.enviar('Input.dispatchKeyEvent', { type: 'keyDown', key, text: key }).then(() => page.enviar('Input.dispatchKeyEvent', { type: 'keyUp', key }));
    await page.eval('document.activeElement.blur()');
    await tecla('q');
    await until('la letra cae en el mensaje', () => page.eval(`document.querySelector('#prompt-chat').value === 'q'`));
    await page.fill('#prompt-chat', '');
    await page.eval('document.activeElement.blur()');
    await tecla('/');
    await until('búsqueda abierta', () => page.eval(`Boolean(document.querySelector('dialog[open]'))`));
    await cerrarConfig();
    paso('Atajos de teclado: buscar, cambiar, sin choques, y Enter para una línea nueva');
    await abrirSeccion('atajos', 'Todos los atajos');
    await foto('atajos');
    await page.fill('.atajo-barra input', 'pestaña siguiente');
    assert.equal(await page.eval(`document.querySelectorAll('.atajo-fila').length`), 1);
    await page.fill('.atajo-barra input', 'panel lateral');
    const cambiarAtajo = async (id, evento) => {
      await page.click(`[data-atajo-id="${id}"] .cfg-row-ctl button:last-child`);
      await until('campo del atajo', () => page.eval(`document.activeElement?.classList.contains('atajo-campo')`));
      await page.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...${JSON.stringify(evento)} }))`);
    };
    await cambiarAtajo('panel', { key: 'p', code: 'KeyP', ctrlKey: true, altKey: true });
    await until('atajo guardado', async () => (await todo()).ajustes.atajos.panel === 'Ctrl+Alt+P');
    await cambiarAtajo('panel', { key: 'k', code: 'KeyK', ctrlKey: true });
    await page.see('Ctrl+K ya se usa en');
    assert.equal((await todo()).ajustes.atajos.panel, 'Ctrl+Alt+P');
    await page.fill('.atajo-barra input', '');
    await page.clickTexto('.atajo-barra button', 'Cambiado');
    assert.equal(await page.eval(`document.querySelectorAll('.atajo-fila').length`), 1);
    await page.clickTexto('.atajo-barra button', 'Restablecer todo');
    await until('atajos originales', async () => Object.keys((await todo()).ajustes.atajos).length === 0);
    await page.clickTexto('.atajo-barra button', 'Cambiado');
    await page.click('.cfg-switch[aria-label="Enter inserta una nueva línea"]');
    await until('Enter guardado', async () => (await todo()).ajustes.enterNuevaLinea === true);
    await cerrarConfig();
    const enter = (ctrlKey) => page.eval(`document.querySelector('#prompt-chat').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ctrlKey: ${ctrlKey} }))`);
    const cuantos = (await todo()).chats.length;
    await page.fill('#prompt-chat', 'Con control');
    assert.equal(await enter(false), true); // Nadie lo atajó: el cuadro inserta la línea.
    await sleep(200);
    assert.equal((await todo()).chats.length, cuantos);
    await enter(true);
    await until('enviado con Ctrl+Enter', async () => (await todo()).chats.length === cuantos + 1);
    await until('respuesta', async () => (await todo()).chats.every(({ enCurso }) => !enCurso));
    await ajustar({ enterNuevaLinea: false });

    paso('Menú del chat: no leído, bifurcar y recientes');
    const original = (await todo()).chats[0];
    await until('leído mientras se mira', async () => (await todo()).chats[0].noLeido === false);
    const abrirMenuChat = () => page.eval(`document.querySelector('.chat-row [aria-current="page"], .chat-row .side-item').closest('.chat-row').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 300 }))`);
    await abrirMenuChat();
    await foto('chat-menu');
    await page.eval(`document.querySelector('#menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'u', bubbles: true, cancelable: true }))`);
    await until('marcado como no leído', async () => (await todo()).chats.find(({ id }) => id === original.id).noLeido === true);
    await page.eval(`document.querySelector('.side-nav .side-item[data-id="crear"]').click()`);
    await abrirMenuChat();
    await page.clickTexto('#menu button', 'Bifurcar');
    const copia = await until('chat bifurcado', async () => (await todo()).chats.find(({ titulo }) => titulo.endsWith('(bifurcación)')));
    const [a, b] = await Promise.all([original.id, copia.id].map((id) => page.ipcResultado('chat:abrir', id)));
    assert.deepEqual(b.mensajes.map(({ texto }) => texto), a.mensajes.map(({ texto }) => texto));
    await page.click('.side-nav .side-item[data-id="buscar"]');
    await page.see('Requieren atención');
    await foto('buscar-atencion');
    await cerrarConfig();
    await page.ipcResultado('chat:eliminar', copia.id);
    assert.ok((await page.ipcResultado('chat:abrir', original.id)).mensajes.length > 0);
    await page.click('.side-nav .side-item[data-id="crear"]');
    await page.click('#btn-dictate');
    await until('dictado', async () => existsSync(archivo('dictado.txt')));
    await ajustar({ fuenteInterfaz: 'predeterminada', fuenteRespuestas: 'interfaz', fuenteCodigo: '', tamanoCodigo: 12, contraste: 'sistema' });
  }

  if (toca('code')) {
    paso('Todas las secciones de Configuración se dibujan sin errores');
    const secciones = await page.eval(`(async () => {
      window.dispatchEvent(new CustomEvent('rusty-config', { detail: { seccion: 'general' } }));
      await new Promise((r) => setTimeout(r, 400));
      const nombres = [];
      for (const boton of document.querySelectorAll('dialog[open] .cfg-nav-item')) {
        boton.click();
        await new Promise((r) => setTimeout(r, 120));
        nombres.push([boton.textContent.trim(), document.querySelector('dialog[open]').innerText.length]);
      }
      return nombres;
    })()`);
    console.log(secciones.map(([nombre]) => nombre).join(' · '));
    assert.ok(secciones.length >= 10 && secciones.every(([, largo]) => largo > 150), JSON.stringify(secciones));
    await cerrarConfig();

    paso('Code: preferencias que llegan a Claude Code, sugerencia, archivo escrito, vista y archivado');
    await page.click('.mode[data-mode="code"]');
    assert.ok((await todo()).codigo.estilos.includes('Pirata'));
    await page.ipcResultado('codigo:preferencias', { memoria: false, flujos: false, cambiarModelo: false, estilo: 'Pirata', instrucciones: 'Comentá en voseo', otroTema: 'preguntar' });
    await page.click('#code-perm-opt');
    assert.ok(!(await page.text()).includes('Sin permisos'));
    await page.eval(`document.querySelector('.flyout.menu').hidePopover()`);
    const abrirCarpeta = async () => { await page.click('#btn-code-new'); await page.clickTexto('#code-folders .side-item', 'proyecto'); };
    await abrirCarpeta();
    await page.fill('#prompt-code', 'escribe el informe');
    await page.click('#code-send');
    await page.see('Informe de prueba terminado');
    await until('archivo modificado', () => page.eval(`document.querySelector('.hechos')?.innerText.replace(/\\s+/g, ' ').trim() === 'Se modificó 1 archivo +1 −0 informe.md +1 −0'`));
    await page.click('.hechos summary');
    await until('líneas del archivo', () => page.eval(`document.querySelector('.hechos .mas')?.innerText === '+Informe de prueba terminado'`));
    await foto('code-archivo');
    const { args, inicio } = JSON.parse(readFileSync(join(home, 'cli-args.jsonl'), 'utf8').trim().split('\n').at(-1));
    assert.deepEqual(JSON.parse(args[args.indexOf('--settings') + 1]), { bashEditDiffEnabled: true, autoMemoryEnabled: false, disableWorkflows: true, switchModelsOnFlag: false, outputStyle: 'Pirata' });
    assert.ok(inicio.promptSuggestions && inicio.appendSystemPrompt.includes('Comentá en voseo') && inicio.appendSystemPrompt.includes('sesión nueva'), JSON.stringify(inicio));
    await until('sugerencia', () => page.eval(`document.querySelector('#prompt-code').placeholder.startsWith('agregá una prueba')`));
    await page.eval(`document.querySelector('#prompt-code').focus()`);
    await page.enviar('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.equal(await page.eval(`document.querySelector('#prompt-code').value`), 'agregá una prueba');
    await page.fill('#prompt-code', '');
    await page.ipcResultado('codigo:preferencias', { vista: 'enfoque' });
    const sesion = (await todo()).codigo.sesiones[0];
    await page.eval(`window.dispatchEvent(new CustomEvent('code-open', { detail: ${JSON.stringify(sesion.id)} }))`);
    await until('vista de enfoque', () => page.eval(`document.querySelectorAll('#code-messages .step').length === 0`));
    await page.ipcResultado('codigo:preferencias', { vista: 'normal' });

    paso('Navegador integrado: abre el enlace de la respuesta, aislado de Clawst');
    await page.clickTexto('#code-messages a', 'la página');
    const guia = await until('vista del navegador', async () => (await objetivos()).find((t) => t.type === 'webview' && t.url.includes(String(sitioPort))));
    const web = await Remote.open(guia.webSocketDebuggerUrl);
    await until('página cargada y aislada', async () => (await web.text()).includes('rusty=undefined require=undefined'));
    await foto('navegador');

    paso('Bifurcar una sesión: otra conversación con lo mismo, sin tocar la primera');
    const cli = (await todo()).codigo.sesiones.find(({ id }) => id === sesion.id).cliId;
    const historial = join(home, '.claude', 'projects', 'bifurcar');
    mkdirSync(historial, { recursive: true });
    const renglon = (uuid, parentUuid, type, content) => JSON.stringify({ type, uuid, parentUuid, sessionId: cli, cwd: espacio, timestamp: new Date().toISOString(), message: { role: type, content } });
    writeFileSync(join(historial, `${cli}.jsonl`), `${renglon('aaaaaaaa-0000-4000-8000-000000000001', null, 'user', 'hola')}\n${renglon('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'assistant', [{ type: 'text', text: 'chau' }])}\n`);
    const antesDe = await page.ipcResultado('codigo:abrir', sesion.id);
    const rama = await page.ipcResultado('codigo:bifurcar', sesion.id);
    assert.ok(rama.cliId && rama.cliId !== cli && rama.titulo.endsWith('(bifurcación)'));
    assert.ok(existsSync(join(historial, `${rama.cliId}.jsonl`)));
    assert.equal(rama.mensajes.length, antesDe.mensajes.length);
    await page.ipcResultado('codigo:eliminar', rama.id);
    assert.equal((await page.ipcResultado('codigo:abrir', sesion.id)).mensajes.length, antesDe.mensajes.length);
    await page.ipcResultado('codigo:cambiar', { id: sesion.id, noLeido: true });
    await until('punto del botón Código', () => page.eval(`document.querySelector('.mode[data-mode="code"] .dot').hidden === false`));
    await page.ipcResultado('codigo:cambiar', { id: sesion.id, noLeido: false });

    paso('Archivar y desarchivar sesiones; settings.json conserva lo ajeno');
    await page.ipcResultado('codigo:cambiar', { id: sesion.id, archivada: true });
    await page.see('Archivadas (1)');
    await page.ipcResultado('codigo:cambiar', { id: sesion.id, archivada: false });
    await page.gone('Archivadas (1)');
    await page.ipcResultado('codigo:configuracion', { remotoInicio: true });
    assert.deepEqual(JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8')), { model: 'opus', propio: { conservar: true }, remoteControlAtStartup: true });
    await page.ipcResultado('codigo:configuracion', { remotoInicio: false });
  }

  if (toca('sesiones')) {
    const git = (carpetaGit, ...args) => execFileSync('git', ['-C', carpetaGit, ...args], { encoding: 'utf8' }).trim();
    const remota = join(work, 'remota.git');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remota]);
    execFileSync('git', ['init', '-q', '-b', 'main', espacio]);
    for (const [clave, valor] of [['user.name', 'Prueba'], ['user.email', 'prueba@example.com'], ['commit.gpgsign', 'false']]) git(espacio, 'config', clave, valor);
    writeFileSync(join(espacio, 'nota.txt'), 'uno\n');
    git(espacio, 'add', '-A');
    git(espacio, 'commit', '-q', '-m', 'Inicio');
    git(espacio, 'branch', 'desarrollo');
    git(espacio, 'remote', 'add', 'origin', remota);
    git(espacio, 'push', '-q', '-u', 'origin', 'main');

    const nuevaSesion = async () => { await page.click('#btn-code-new'); await page.clickTexto('#code-folders .side-item', 'proyecto'); };
    const mandar = async (texto) => { await page.fill('#prompt-code', texto); await page.click('#code-send'); };
    const quieta = () => until('respuesta terminada', async () => (await todo()).codigo.sesiones.every(({ enCurso }) => !enCurso));
    const tarjeta = () => page.eval(`document.querySelector('.code-viva:not([hidden])')?.innerText ?? ''`);
    const esperarTarjeta = (texto) => until(`tarjeta «${texto}»`, async () => (await tarjeta()).includes(texto));
    const actualId = () => page.eval('document.body.dataset.sesion');
    const herramientas = () => (existsSync(join(home, 'herramientas.jsonl')) ? readFileSync(join(home, 'herramientas.jsonl'), 'utf8').trim().split('\n').map((linea) => JSON.parse(linea)) : []);

    paso('Permisos: Claude pregunta y la respuesta llega; «en esta sesión» no vuelve a preguntar');
    await page.click('.mode[data-mode="code"]');
    await page.ipcResultado('codigo:preferencias', { permisos: 'manual' });
    await nuevaSesion();
    await mandar('permiso: echo hola');
    await esperarTarjeta('Claude pide permiso para usar Bash');
    const quienEspera = await actualId();
    await page.click('#btn-code-new');
    await until('línea En espera en la portada', () => page.eval(`document.querySelector('.code-espera-fila')?.innerText.includes('En espera')`));
    assert.equal(await page.eval(`document.querySelector('.mode[data-mode="code"] .dot').hidden`), false);
    await foto('code-en-espera');
    await page.click('.code-espera-fila');
    await until('de vuelta en la sesión que espera', async () => (await actualId()) === quienEspera);
    await until('tarjeta otra vez', async () => Boolean(await tarjeta()));
    await until('la lista marca que espera', () => page.eval(`Boolean(document.querySelector('.viva-punto.espera'))`));
    await foto('permiso');
    await page.clickTexto('.code-viva button', 'Permitir en esta sesión');
    await page.see('Permiso: allow');
    await quieta();
    await mandar('permiso: echo hola');
    await until('segunda sin preguntar', () => page.eval(`document.querySelector('#code-messages').textContent.split('Permiso: allow').length === 3`));
    await quieta();
    await mandar('permiso: echo chau');
    await esperarTarjeta('echo chau');
    await page.clickTexto('.code-viva button', 'Rechazar');
    await page.see('Permiso: deny');
    await quieta();
    const primera = await actualId();
    const panel = (cual) => page.eval(`window.dispatchEvent(new CustomEvent('code-orden', { detail: { orden: '${cual}' } }))`);

    paso('Worktree: copia aparte con su rama, elegida en «Local»');
    await nuevaSesion();
    const menuLocal = async (opcion) => {
      await page.click('#code-local-opt');
      await until(`opción «${opcion}»`, () => page.eval(`[...document.querySelectorAll('.flyout.menu:popover-open .side-item')].some((b) => b.innerText.includes('${opcion}'))`));
      await page.clickTexto('.flyout.menu .side-item', opcion);
    };
    await menuLocal('Worktree');
    await until('worktree activo', async () => (await todo()).codigo.preferencias.arbol);
    await menuLocal('Rama de partida');
    await foto('worktree-menu');
    await page.clickTexto('.flyout.menu .side-item', 'desarrollo');
    await mandar('escribe el informe de ventas');
    await page.see('Informe de prueba terminado');
    await quieta();
    const conArbol = await page.ipcResultado('codigo:abrir', await actualId());
    assert.match(conArbol.arbol.rama, /^claude\/escribe-el-informe-de-ventas-[0-9a-f]{4}$/);
    assert.equal(conArbol.arbol.base, 'desarrollo');
    assert.ok(existsSync(join(conArbol.carpeta, 'informe.md')) && !existsSync(join(espacio, 'informe.md')));
    assert.equal(git(espacio, 'status', '--porcelain'), '');
    assert.match(await page.eval(`document.querySelector('#code-local-opt').innerText`), /Worktree: claude\//);

    paso('Pull request desde el panel Cambios');
    await page.ipcResultado('codigo:preferencias', { prUnir: true });
    await panel('panel-cambios');
    await until('tarjeta del pull request', () => page.eval(`Boolean(document.querySelector('.pr-card button'))`));
    await page.clickTexto('.pr-card button', 'Crear pull request');
    await page.see('Incluir los cambios sin confirmar (1)');
    await page.see('informe.md');
    await foto('pr-crear');
    await page.clickTexto('dialog[open] button', 'Publicar pull request');
    await page.see('Comprobaciones en curso');
    await foto('pr-abierto');
    const gh = JSON.parse(readFileSync(join(home, 'gh.json'), 'utf8'));
    assert.equal(gh.prs[conArbol.arbol.rama].headRefName, conArbol.arbol.rama);
    assert.ok(git(remota, 'branch', '--list', conArbol.arbol.rama));
    await until('unión automática', () => page.eval(`!document.querySelector('dialog[open]') && document.querySelector('.pr-card input').checked`));
    await foto('pr-listo');

    paso('Chat lateral: contesta aparte y no suma nada a la sesión');
    const cuantos = (await page.ipcResultado('codigo:abrir', conArbol.id)).mensajes.length;
    await panel('chat-lateral');
    await until('chat lateral', () => page.eval(`Boolean(document.querySelector('.lateral-pie textarea'))`));
    await page.fill('.lateral-pie textarea', '¿qué archivo cambiaste?');
    await page.eval(`document.querySelector('.lateral-pie textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
    await page.see('Respuesta lateral a: ¿qué archivo cambiaste?');
    await foto('chat-lateral');
    await mandar('/btw y otra cosa');
    await page.see('Respuesta lateral a: y otra cosa');
    assert.equal((await page.ipcResultado('codigo:abrir', conArbol.id)).mensajes.length, cuantos);
    const aparte = JSON.parse(readFileSync(join(home, 'cli-args.jsonl'), 'utf8').trim().split('\n').at(-1));
    assert.ok(aparte.args.includes('--fork-session'), aparte.args.join(' '));

    paso('Claude usa el navegador del panel: escribe, hace clic y pide permiso por sitio');
    const tiendaUrl = `http://localhost:${tiendaPort}/`;
    await mandar([
      `herramienta: rusty_navegador navigate {"url":"${tiendaUrl}"}`, 'herramienta: rusty_navegador type {"ref":1,"text":"Ana"}', 'herramienta: rusty_navegador type {"ref":2,"text":"secreta"}',
      'herramienta: rusty_navegador click {"ref":3}', 'herramienta: rusty_navegador read_page {}', 'herramienta: rusty_navegador console_messages {}', 'herramienta: rusty_navegador screenshot {}',
      'herramienta: rusty_navegador navigate {"url":"http://sitio.invalid/"}',
    ].join('\n'));
    await esperarTarjeta('Claude quiere usar sitio.invalid en el navegador');
    await foto('navegador-claude');
    await page.clickTexto('.code-viva button', 'Rechazar');
    await page.see('Usé las herramientas.');
    await quieta();
    const uso = herramientas();
    const de = (nombre) => uso.filter((h) => h.nombre === nombre).map((h) => h.texto);
    assert.match(de('navigate')[0], /# Alta[\s\S]*\[1\] input text "Nombre"[\s\S]*\[3\] button "Guardar"/);
    assert.match(de('type')[1], /contraseñas/);
    assert.match(de('read_page')[0], /Hola Ana/);
    assert.match(de('console_messages')[0], /tienda lista/);
    const captura = uso.find((h) => h.nombre === 'screenshot');
    assert.ok(captura.imagen?.length > 1000 || /oculta o tapada/.test(captura.texto), captura.texto);
    assert.match(de('navigate')[1], /no permitió usar sitio\.invalid/);

    paso('Vista dividida: dos sesiones a la vez, cada una con lo suyo');
    await panel('panel');
    await page.eval(`[...document.querySelectorAll('.chat-row .side-item')].find((b) => b.innerText.includes('permiso: echo hola')).dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true }))`);
    const enMarco = (codigo) => page.eval(`(() => { const d = document.querySelector('#dividida iframe').contentDocument; return ${codigo}; })()`);
    await until('la otra sesión al lado', () => enMarco(`d.querySelector('#code-messages').textContent.includes('Permiso: deny')`));
    assert.equal(await actualId(), conArbol.id);
    // Lo de cada mitad entra en su mitad.
    assert.ok(await enMarco(`d.querySelector('#prompt-code').getBoundingClientRect().right <= d.defaultView.innerWidth && d.querySelector('#app').getBoundingClientRect().left === 0`));
    await foto('dividida');
    await enMarco(`(() => { const c = d.querySelector('#prompt-code'); c.value = 'permiso: echo tres'; c.dispatchEvent(new Event('input', { bubbles: true })); d.querySelector('#code-send').click(); })()`);
    await until('permiso en la otra mitad', () => enMarco(`d.querySelector('.code-viva:not([hidden])')?.innerText.includes('echo tres')`));
    assert.equal(await page.eval(`Boolean(document.querySelector('.code-viva:not([hidden])'))`), false);
    await enMarco(`[...d.querySelectorAll('.code-viva button')].find((b) => b.innerText.trim() === 'Permitir').click()`);
    await until('respuesta en la otra mitad', () => enMarco(`d.querySelector('#code-messages').textContent.split('Permiso: allow').length === 4`));
    await quieta();
    await page.eval(`import('./dividida.js').then((m) => m.cerrarDividida())`);
    assert.equal(await page.eval(`document.querySelector('#dividida').hidden`), true);
    assert.equal((await page.ipcResultado('codigo:abrir', primera)).mensajes.filter(({ rol }) => rol === 'user').length, 4);

    if (process.platform === 'win32') {
      paso('Uso de la computadora: pide permiso y tapa todo lo que no se aprobó');
      await page.ipcResultado('codigo:preferencias', { computadora: true });
      await mandar('herramienta: rusty_computadora screenshot {}\nherramienta: rusty_computadora request_access {"apps":["programa-inexistente","bitwarden"],"reason":"probar"}\nherramienta: rusty_computadora click {"x":3,"y":3}');
      await esperarTarjeta('Claude quiere controlar estas aplicaciones');
      assert.match(await tarjeta(), /programa-inexistente \(control completo\)/);
      assert.doesNotMatch(await tarjeta(), /bitwarden/);
      await foto('computadora-permiso');
      await page.clickTexto('.code-viva button', 'Permitir');
      await quieta();
      const pc = herramientas().slice(uso.length);
      assert.match(pc[1].texto, /Bloqueadas: bitwarden/);
      assert.match(pc[2].texto, /no está aprobada|no la toco|bloqueada/);
      // Todo gris: ningún píxel de la pantalla sale sin permiso.
      const colores = await page.eval(`(async () => { const i = new Image(); i.src = 'data:image/jpeg;base64,${pc[0].imagen}'; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); const p = c.getImageData(0, 0, i.width, i.height).data; let max = 0; for (let n = 0; n < p.length; n += 4) max = Math.max(max, Math.abs(p[n] - 58), Math.abs(p[n + 1] - 58), Math.abs(p[n + 2] - 58)); return max; })()`);
      assert.ok(colores < 6, `algo quedó a la vista (${colores})`);
    }

    paso('Archivar quita la copia solo si no se pierde trabajo');
    writeFileSync(join(conArbol.carpeta, 'suelto.txt'), 'x\n');
    assert.match((await page.ipcResultado('codigo:cambiar', { id: conArbol.id, archivada: true })).aviso, /sin confirmar/);
    assert.ok(existsSync(conArbol.carpeta));
    git(conArbol.carpeta, 'add', '-A');
    git(conArbol.carpeta, 'commit', '-q', '-m', 'Suelto');
    await page.ipcResultado('codigo:cambiar', { id: conArbol.id, archivada: false });
    await page.ipcResultado('codigo:cambiar', { id: conArbol.id, archivada: true });
    assert.equal(existsSync(conArbol.carpeta), false);
    await page.ipcResultado('codigo:cambiar', { id: conArbol.id, archivada: false });
    await page.eval(`window.dispatchEvent(new CustomEvent('code-open', { detail: ${JSON.stringify(conArbol.id)} }))`);
    await mandar('seguí con la nota');
    await until('al retomarla vuelve la copia', async () => existsSync(join(conArbol.carpeta, 'suelto.txt')));
    await until('la sesión sigue', () => page.eval(`document.querySelector('#code-messages').textContent.includes('seguí con la nota') && document.querySelector('#code-messages').textContent.includes('la página')`));
    await quieta();
  }

  if (toca('conectores')) {
    paso('Chat: se eligen Skills y conectores de la cuenta, y Claude recibe solo esos');
    // Los títulos de los chats también se piden a Claude, con un solo turno: no cuentan.
    const ultimo = () => lineasDe(join(home, 'cli-args.jsonl')).filter(({ args }) => !args.includes('--max-turns=1')).at(-1);
    const responde = (texto) => until(`respuesta «${texto}»`, () => page.eval(`document.querySelector('#messages').textContent.includes(${JSON.stringify(texto)})`));
    const lineasDe = (ruta) => (existsSync(ruta) ? readFileSync(ruta, 'utf8').trim().split('\n').map((linea) => JSON.parse(linea)) : []);
    const conValor = (args, nombre) => args.find((a) => a.startsWith(`${nombre}=`))?.slice(nombre.length + 1) ?? args[args.indexOf(nombre) + 1];
    const skill = carpeta('home', '.claude', 'skills', 'informe');
    writeFileSync(join(skill, 'SKILL.md'), '---\nname: informe\ndescription: Arma informes\n---\nVer extra.md\n');
    writeFileSync(join(skill, 'extra.md'), 'Detalle\n');
    writeFileSync(join(home, 'secreto.txt'), 'no\n');
    for (const [id, activo] of [['revisor', true], ['apagado', false]]) {
      const base = carpeta('home', 'plugins', id, 'skills', 'mirar');
      writeFileSync(join(base, 'SKILL.md'), `---\nname: mirar ${id}\ndescription: x\n---\n`);
      const lista = join(carpeta('home', '.claude', 'plugins'), 'installed_plugins.json');
      const { plugins } = existsSync(lista) ? JSON.parse(readFileSync(lista, 'utf8')) : { plugins: {} };
      plugins[`${id}@tienda`] = [{ scope: 'user', installPath: join(home, 'plugins', id) }];
      writeFileSync(lista, JSON.stringify({ version: 2, plugins }));
      const ajustesCli = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'));
      writeFileSync(join(home, '.claude', 'settings.json'), JSON.stringify({ ...ajustesCli, enabledPlugins: { ...ajustesCli.enabledPlugins, [`${id}@tienda`]: activo } }));
    }
    assert.deepEqual((await page.ipcResultado('plugins:skills')).map(({ id }) => id), ['informe', 'revisor@tienda/mirar']);
    const abrirMenu = async (cual) => {
      await page.eval(`document.querySelector('.menu')?.matches(':popover-open') && document.querySelector('.menu').hidePopover()`);
      await sleep(200);
      await page.click('#btn-add');
      await page.clickTexto('.menu .side-item', cual);
    };
    const marcada = (texto) => page.eval(`[...document.querySelectorAll('.menu [role=menuitemcheckbox]')].find((n) => n.textContent.includes(${JSON.stringify(texto)}))?.getAttribute('aria-checked') ?? null`);
    await abrirMenu('Skills');
    await page.see('Hace falta tu suscripción para usar Skills en el chat.');
    await ajustar({ modoAcceso: 'suscripcion' });
    await until('suscripción lista', async () => (await todo()).suscripcion?.activa);
    await abrirMenu('Skills');
    await until('Skills en el menú', async () => (await marcada('informe')) === 'false');
    await page.clickTexto('.menu .side-item', 'informe');
    await until('Skill marcada sin cerrar el menú', async () => (await marcada('informe')) === 'true');
    await foto('chat-skills');
    await abrirMenu('Conectores');
    await until('conectores de la cuenta', async () => (await marcada('Agenda')) === 'false');
    await page.see('Falta iniciar sesión en claude.ai');
    await page.clickTexto('.menu .side-item', 'Agenda');
    await until('conector marcado', async () => (await marcada('Agenda')) === 'true');
    await foto('chat-conectores');
    await page.eval(`document.querySelector('.menu').hidePopover()`);
    assert.deepEqual([(await todo()).ajustes.chatSkills, (await todo()).ajustes.chatConectores], [['informe'], ['Agenda']]);

    await mandar('cuenta: Agenda ver_eventos');
    await page.see('del conector «Agenda»');
    await page.clickTexto('dialog[open] button', 'Permitir siempre');
    await responde('Conector srv_Agenda: allow');
    const { args, inicio } = ultimo();
    assert.deepEqual(Object.keys(inicio.mcpServers).filter((n) => n.startsWith('claude.ai')), ['claude.ai Agenda']);
    assert.ok(args.includes('--strict-mcp-config'), 'los demás conectores no entran');
    assert.deepEqual(conValor(args, '--tools').split(',').filter((n) => !n.startsWith('Web')), ['ToolSearch', 'Skill', 'Read']);
    assert.ok(!conValor(args, '--allowedTools').split(',').includes('Read'), 'leer archivos siempre pasa por Clawst');
    assert.equal(JSON.parse(conValor(args, '--settings')).disableSkillShellExecution, true);
    const propio = conValor(args, '--plugin-dir-no-mcp');
    assert.deepEqual(inicio.skills, ['rusty:informe']);
    assert.equal(readFileSync(join(propio, 'skills', 'informe', 'extra.md'), 'utf8'), 'Detalle\n');
    assert.deepEqual((await todo()).ajustes.mcpPermisos, { 'claude.ai Agenda:ver_eventos': true });

    await mandar(`leer: ${join(propio, 'skills', 'informe', 'extra.md')}\nleer: ${join(home, 'secreto.txt')}\nleer: ${join(propio, 'skills', 'informe', '..', '..', '..', '..', 'datos', 'ajustes.json')}`);
    await responde('Lecturas: allow, deny, deny');
    await mandar('cuenta: Correo ver_correo');
    await responde('Sin conector Correo');
    await ajustar({ chatSkills: [], chatConectores: [] });
    await mandar('cuenta: Agenda ver_eventos');
    await responde('Sin conector Agenda');
    assert.ok(!ultimo().args.some((a) => /^--(plugin-dir|settings$|settings=)/.test(a)) && !ultimo().inicio.mcpServers && !ultimo().args.some((a) => /^--tools=.*(Skill|Read|ToolSearch)/.test(a)), 'sin nada elegido, el chat queda como antes');

    paso('Code usa los conectores de Clawst, pregunta antes, y no repite los de Claude Code');
    const falso = { command: process.execPath, args: [join(root, 'scripts', 'fake-mcp.mjs')] };
    writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: { Repetido: { type: 'stdio', ...falso } } }));
    await page.ipcResultado('conectores:guardar', JSON.stringify({ mcpServers: { Saludos: falso, Repetido: falso } }));
    await until('conectores listos', async () => (await todo()).conectores.filter(({ estado }) => estado === 'lista').length === 2);
    await page.click('.mode[data-mode="code"]');
    await page.ipcResultado('codigo:preferencias', { permisos: 'manual' });
    await page.click('#btn-code-new');
    await page.clickTexto('#code-folders .side-item', 'proyecto');
    const enCode = async (texto) => { await page.fill('#prompt-code', texto); await page.click('#code-send'); };
    await enCode('herramienta: Saludos saludar {"nombre":"Ana"}');
    await until('Code pide permiso para el conector', () => page.eval(`document.querySelector('.code-viva:not([hidden])')?.innerText.includes('Claude pide permiso para usar mcp__Saludos__saludar') ?? false`));
    await page.clickTexto('.code-viva button', 'Permitir');
    await page.see('Conector: Hola, Ana desde MCP');
    assert.ok(!JSON.stringify(ultimo().args).includes('Repetido'), 'el que ya tiene Claude Code no se manda');
    await page.ipcResultado('conectores:alternar', { nombre: 'Saludos', activo: false });
    await until('sesión quieta', async () => (await todo()).codigo.sesiones.every(({ enCurso }) => !enCurso));
    await enCode('seguí sin conectores');
    await until('mensaje sin el conector apagado', async () => ultimo().prompt === 'seguí sin conectores' && !JSON.stringify([ultimo().args, ultimo().inicio]).includes('Saludos'));

    paso('Menú «/» en Code: filtra, se maneja con el teclado y no envía hasta que esté completo');
    await until('sesión quieta', async () => (await todo()).codigo.sesiones.every(({ enCurso }) => !enCurso));
    const opciones = () => page.eval(`document.querySelector('#comandos').hidden ? null : [...document.querySelectorAll('.comando-nombre')].map((n) => n.firstChild.data)`);
    const tecla = (key) => page.eval(`document.querySelector('#prompt-code').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
    await page.fill('#prompt-code', '/');
    await until('lista de comandos', async () => (await opciones())?.length === 4);
    // La carpeta no es de confianza: lo que trae el proyecto no se lee. `/focus` no sirve en Clawst.
    assert.deepEqual(await opciones(), ['/btw', '/informe', '/equipo:plan', '/context']);
    await page.see('Muestra en qué se va el contexto');
    await foto('barra-comandos');
    await page.fill('#prompt-code', '/pl');
    assert.deepEqual(await opciones(), ['/equipo:plan']);
    await tecla('Escape');
    assert.equal(await opciones(), null);
    await page.fill('#prompt-code', '/i');
    await tecla('Enter');
    assert.equal(await page.eval(`document.querySelector('#prompt-code').value`), '/informe ');
    assert.equal(await opciones(), null);
    await page.fill('#prompt-code', '/informe ventas');
    await tecla('Enter');
    await until('el comando llega entero a Claude Code', async () => ultimo().prompt === '/informe ventas');
    await page.fill('#prompt-code', '');
  }

  // Texto y atributos visibles de Clawst, sin lo que escribió la persona ni lo que respondió Claude.
  const visibles = () => page.eval(`(() => {
    const propio = '.bubble, .markdown, code, pre, script, style, [data-propio]';
    const vistos = new Set();
    const pasos = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let nodo = pasos.currentNode; nodo; nodo = pasos.nextNode()) {
      const elemento = nodo.nodeType === 3 ? nodo.parentElement : nodo;
      if (elemento.closest(propio)) continue;
      if (nodo.nodeType === 3) vistos.add(nodo.data.trim());
      else for (const atributo of ['title', 'aria-label', 'placeholder', 'alt']) vistos.add((nodo.getAttribute(atributo) ?? '').trim());
    }
    return [...vistos].filter(Boolean);
  })()`);
  const corridos = new Set();
  // Pasa por todas las pantallas, menús y secciones de Configuración, y junta lo que muestran.
  async function recorrer() {
    const textos = new Set();
    const juntar = async () => { await sleep(250); for (const texto of await visibles()) textos.add(texto); for (const uno of await torcidos(page)) corridos.add(uno); };
    await juntar();
    for (const vista of ['proyectos', 'biblioteca', 'programadas', 'plugins', 'duet', 'comparar', 'perfil']) {
      await page.eval(`import('./store.js').then(({ navigate }) => navigate(${JSON.stringify(vista)}))`);
      await juntar();
    }
    // Explorar, el catálogo de plugins y la biblioteca de Code, que son otras pantallas.
    for (const [vista, id] of [['explorar'], ['plugins', 'directorio'], ['plugins', 'tuyos']]) {
      await page.eval(`import('./store.js').then(({ navigate }) => navigate(${JSON.stringify(vista)}, ${JSON.stringify(id)}))`);
      await sleep(500);
      await juntar();
      await foto(`${vista}${id ? `-${id}` : ''}`);
    }
    await page.eval(`import('./store.js').then(({ openMode, navigate }) => { openMode('code'); navigate('biblioteca'); })`);
    for (let i = 0; i < 4; i += 1) { await page.eval(`document.querySelectorAll('.lib-tab')[${i}].click()`); await juntar(); }
    await page.eval(`import('./store.js').then(({ openMode, navigate }) => { openMode('chat'); navigate('biblioteca'); })`);
    for (let i = 0; i < 4; i += 1) { await page.eval(`document.querySelectorAll('.lib-tab')[${i}].click()`); await juntar(); }
    // Claude Duet encendido, con algo en cada solapa.
    await page.eval(`(async () => {
      const { request, refresh, navigate } = await import('./store.js');
      await request('ajustes:cambiar', { duetVista: 'local' }); await request('duet:activar'); await request('duet:tarea', { titulo: 'Zzz', estado: 'espera' }); await request('duet:tarea', { titulo: 'Zzz', estado: 'guardada' });
      await refresh(); navigate('duet');
    })()`);
    await juntar();
    await foto('duet-hilo');
    for (const solapa of ['tareas', 'crear', 'ajustes']) {
      await page.eval(`import('./store.js').then(({ navigate }) => navigate('duet', ${JSON.stringify(solapa)}))`);
      await juntar();
      await foto(`duet-${solapa}`);
    }
    await page.eval(`import('./store.js').then(({ request }) => request('duet:apagar'))`);
    // Los menús del botón + y el de «/» en Code.
    for (const cual of [1, 2]) {
      await page.eval(`document.querySelector('.side-nav .side-item[data-id="crear"]').click(); document.querySelector('#btn-add').click()`);
      await juntar();
      await page.eval(`[...document.querySelectorAll('.menu [aria-haspopup=menu]')][${cual - 1}]?.click()`);
      await juntar();
      await page.eval(`document.querySelectorAll('[popover]:popover-open').forEach((p) => p.hidePopover())`);
      await sleep(200);
    }
    for (const boton of ['#btn-profile', '#btn-devices', '#opt-project', '#btn-model']) {
      if (!(await page.eval(`Boolean(document.querySelector(${JSON.stringify(boton)}))`))) continue;
      await page.eval(`document.querySelector(${JSON.stringify(boton)}).click()`);
      await juntar();
      await page.eval(`document.querySelectorAll('dialog[open]').forEach((d) => d.close()); document.querySelectorAll('[popover]:popover-open').forEach((p) => p.hidePopover())`);
    }
    await page.eval(`window.dispatchEvent(new CustomEvent('rusty-config', { detail: {} }))`);
    await sleep(300);
    const secciones = await page.eval(`document.querySelectorAll('.cfg-nav-item').length`);
    for (let i = 0; i < secciones; i += 1) { await page.eval(`document.querySelectorAll('.cfg-nav-item')[${i}].click()`); await juntar(); if (i === 0) await foto('config'); }
    await cerrarConfig();
    await page.eval(`document.querySelector('.mode[data-mode="code"]').click()`);
    await juntar();
    await page.fill('#prompt-code', '/');
    await until('comandos', () => page.eval(`document.querySelectorAll('.comando').length > 1`));
    await juntar();
    await page.fill('#prompt-code', '');
    await foto('code');
    await page.eval(`document.querySelector('.mode[data-mode="chat"]').click()`);
    return [...textos];
  }
  const recargar = async () => {
    await page.eval('location.reload()').catch(() => {});
    await sleep(400);
    await until('recarga', () => page.eval(`document.readyState === 'complete' && Boolean(document.querySelector('.side-nav .side-item'))`).catch(() => false));
  };

  if (toca('idioma')) {
    paso('Inglés: todas las pantallas se traducen y lo que escribió la persona no se toca');
    await page.ipcResultado('proyecto:guardar', { nombre: 'Programadas', descripcion: 'Buscar' });
    await mandar('Configuración');
    await page.see('La masa del pan leva una hora.');
    await until('título del chat', async () => (await todo()).chats[0]?.titulo === 'Receta de pan');
    await page.ipcResultado('chat:cambiar', { id: (await todo()).chats[0].id, titulo: 'Tareas programadas' });
    await page.ipcResultado('ajustes:cambiar', { idioma: 'en' });
    await recargar();
    await page.see('Tareas programadas');
    assert.equal(await page.eval('document.documentElement.lang'), 'en');
    await foto('inicio-en');
    const textos = await recorrer();
    assert.deepEqual([...corridos], [], 'Iconos mal centrados');
    const esperados = ['Your library', 'Projects', 'Settings', 'Run at startup', 'Interface font', 'Scheduled tasks'];
    for (const texto of esperados) assert.ok(textos.some((t) => t.includes(texto)), `falta «${texto}»`);
    const permitidos = new Set(['Español', 'Programadas', 'Tareas programadas', 'Pirata', 'Receta de pan']);
    const castellano = /[áéíóúñ¿¡«»]|(^|[\s(])(el|la|los|las|de|del|que|para|con|una?|sin|tu|tus|se|no hay|en|por|abrir|nuevo|nueva|buscar|todos|todas|agregar|guardar|cerrar|archivo|carpeta|sesion|sesiones|hoy)([\s.,;:)…]|$)/i;
    const sobran = textos.filter((t) => castellano.test(t) && !permitidos.has(t));
    assert.deepEqual(sobran, [], 'quedaron textos en español');
    await page.eval(`import('./store.js').then(({ navigate, data }) => navigate('chat', data.chats[0].id))`);
    await page.see('La masa del pan leva una hora.');
    assert.equal(await page.eval(`document.querySelector('.bubble').textContent`), 'Configuración');
    assert.equal(await page.eval(`document.querySelector('#chat-title .clip').textContent`), 'Tareas programadas');
    const desde = lineas('avisos.jsonl').length;
    await page.ipcResultado('sistema:avisar-prueba');
    assert.match((await avisoNuevo(desde, 'completada')).cuerpo, /notifications look like/);
    await page.ipcResultado('ajustes:cambiar', { idioma: 'es' });
    await recargar();
    await page.see('Proyectos');
  }

  if (toca('ssh')) {
    paso('SSH: errores claros, identidad sin confirmar y conexión guardada');
    await page.click('.mode[data-mode="code"]');
    await page.click('#btn-code-new');
    const menuLocal = async (texto) => { await page.click('#code-local-opt'); await page.clickTexto('.flyout.menu:popover-open .side-item', texto); };
    await menuLocal('Agregar conexión SSH');
    const probar = async (destino, extra = {}) => {
      await page.fill('.ssh-dialogo [name="destino"]', destino);
      for (const [nombre, valor] of Object.entries(extra)) await page.fill(`.ssh-dialogo [name="${nombre}"]`, valor);
      await page.eval(`document.querySelector('.ssh-dialogo form').requestSubmit()`);
    };
    await probar('-oProxyCommand=calc');
    await page.see('usuario@servidor, o el nombre');
    await probar('sinclave@prueba');
    await page.see('no aceptó tu clave');
    await probar('apagada@prueba');
    await page.see('No se pudo conectar');
    await probar('desconocida@prueba', { carpeta: '~/no-existe' });
    await page.see('Todavía no confirmaste la identidad');
    await page.clickTexto('.ssh-dialogo button', 'Abrir una terminal');
    const consola = () => page.eval(`[...document.querySelectorAll('.ssh-terminal .xterm-rows > div')].map((fila) => fila.textContent.trimEnd()).join('')`);
    await until('la pregunta de ssh', async () => (await consola()).includes('(yes/no)?'), 15_000);
    await foto('ssh-identidad');
    await page.enviar('Input.insertText', { text: 'yes' });
    const enter = async () => { for (const type of ['rawKeyDown', 'keyUp']) await page.enviar('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); };
    await enter();
    await until('identidad confirmada', async () => existsSync(join(servidor, 'identidad-confirmada')));
    await probar('desconocida@prueba');
    await page.see('Esa carpeta no existe');
    await probar('desconocida@prueba', { nombre: 'Taller', carpeta: "~/proyecto de l'equipo ñ", puerto: '2222' });
    await page.see('9.9.9');
    await until('se cierra el diálogo', () => page.eval(`!document.querySelector('.ssh-dialogo')`));
    const [conexion] = (await todo()).codigo.conexiones;
    assert.equal(conexion.nombre, 'Taller');
    assert.ok(conexion.carpeta.endsWith("/proyecto de l'equipo ñ"), conexion.carpeta);
    await until('elegida', () => page.eval(`document.querySelector('#code-local-opt').textContent.includes('Taller')`));
    await foto('ssh-nueva');

    paso('SSH: Claude corre allá, con archivos, cambios y terminal de allá');
    execFileSync('git', ['init', '-q'], { cwd: enServidor });
    writeFileSync(join(enServidor, 'nota ñ.txt'), 'hola desde el servidor\n');
    await page.fill('#prompt-code', "escribe el informe 'con comillas' y $HOME");
    await page.click('#code-send');
    await page.see('Informe de prueba terminado');
    const ultima = JSON.parse(readFileSync(join(servidor, 'cli-args.jsonl'), 'utf8').trim().split('\n').at(-1));
    assert.equal(realpathSync(ultima.carpeta), realpathSync(enServidor));
    assert.ok(ultima.prompt.includes("'con comillas' y $HOME"));
    assert.ok(!existsSync(join(home, 'cli-args.jsonl')), 'acá no corrió nada');
    assert.ok(existsSync(join(enServidor, 'informe.md')) && !existsSync(join(espacio, 'informe.md')));
    const pedidos = readFileSync(join(servidor, 'ssh.jsonl'), 'utf8').trim().split('\n').map((linea) => JSON.parse(linea));
    assert.ok(pedidos.every(({ args, comando }) => args.includes('-t') || (args.includes('BatchMode=yes') && !comando.includes('clave-de-prueba'))));
    assert.ok(pedidos.at(-1).args.join(' ').includes('-p 2222'));
    const sesion = (await todo()).codigo.sesiones[0];
    assert.equal(sesion.carpeta, `ssh://${conexion.id}${conexion.carpeta}`);
    await foto('ssh-sesion');
    const { arbol } = await page.ipcResultado('codigo:archivos', sesion.carpeta);
    assert.deepEqual(arbol.map(({ nombre }) => nombre).sort(), ['informe.md', 'nota ñ.txt']);
    const panel = async (cual) => { await page.click('#code-panel-mas'); await page.clickTexto('.flyout.menu:popover-open .side-item', cual); };
    await panel('Cambios');
    await page.see('nota ñ.txt');
    await foto('ssh-cambios');
    await panel('Terminal');
    const enPanel = () => page.eval(`[...document.querySelectorAll('.terminal-log .xterm-rows > div')].map((fila) => fila.textContent.trimEnd()).join('\\n')`);
    await until('indicador de la otra máquina', async () => /\$\s*$/.test(await enPanel()), 15_000);
    await page.enviar('Input.insertText', { text: 'echo "desde=$DESDE_SSH"; cat nota*' });
    await enter();
    await until('la terminal es de la otra máquina', async () => /desde=1\n+hola desde el servidor/.test(await enPanel()), 15_000);
    await foto('ssh-terminal');

    paso('SSH: seguir la conversación, elegir otra carpeta y quitar la conexión');
    await page.fill('#prompt-code', 'permiso: echo hola');
    await page.click('#code-send');
    await until('permiso', () => page.eval(`Boolean(document.querySelector('.code-viva .btn-light'))`));
    await page.click('.code-viva .btn-light');
    await page.see('Permiso: allow');
    const { args } = JSON.parse(readFileSync(join(servidor, 'cli-args.jsonl'), 'utf8').trim().split('\n').at(-1));
    assert.ok(args.some((arg) => arg.startsWith('--resume')), args.join(' '));
    for (const malo of ['../ssh.jsonl', '/etc/passwd']) assert.ok((await page.ipc('codigo:leer', { carpeta: sesion.carpeta, ruta: malo })).error, malo);
    await page.ipcResultado('codigo:conexiones', { accion: 'quitar', id: conexion.id });
    await page.fill('#prompt-code', 'otra');
    await page.click('#code-send');
    await page.see('ya no está guardada');
  }

  const filaCon = (texto, que = 'button') => page.eval(`(() => { const f = [...document.querySelectorAll('dialog[open] .cfg-row')].find((una) => una.textContent.includes(${JSON.stringify(texto)})); f.scrollIntoView({ block: 'center' }); f.querySelector(${JSON.stringify(que)}).click(); })()`);
  if (toca('credenciales')) {
    const sitioDe = `http://127.0.0.1:${bovedaPort}`;
    const permisoAbierto = () => until('permiso', () => page.eval(`Boolean(document.querySelector('.permiso-dialog[open]'))`));
    const oir = (dato) => writeFileSync(archivo('voz.jsonl'), JSON.stringify(dato));
    const ultimoResultado = () => JSON.stringify(pedidosApi.at(-1).messages.at(-1).content);
    const secreta = 'clave-falsa-9Xy/+=';

    paso('Credenciales: se guardan cifradas, sin volver a la interfaz');
    await abrirSeccion('capacidades', 'Aprobar por voz');
    await filaCon('Guarda las credenciales');
    await page.see('Todavía no guardaste ninguna.');
    await page.clickTexto('.cred-dialog button', 'Agregar credencial');
    const campo = (nombre, valor) => page.fill(`dialog[open] .form [name="${nombre}"]`, valor);
    await campo('sitio', 'http://ejemplo.com');
    await campo('valor', secreta);
    await page.clickTexto('dialog[open] .form button', 'Guardar');
    await page.see('tiene que usar https://');
    await campo('sitio', `${sitioDe}/ruta`);
    await campo('nombre', 'Bóveda');
    await foto('credencial-nueva');
    await page.clickTexto('dialog[open] .form button', 'Guardar');
    await until('guardada', () => page.eval(`document.querySelector('.cred-lista')?.textContent.includes('Bóveda')`));
    await foto('credenciales');
    const [guardada] = await page.ipcResultado('credenciales');
    assert.equal(guardada.origen, sitioDe);
    assert.ok(!JSON.stringify(await todo()).includes('clave-falsa') && !JSON.stringify(guardada).includes('clave-falsa'));
    for (const nombre of ['credenciales.json', 'secretos.json', 'ajustes.json']) if (existsSync(join(dataDir, 'datos', nombre))) assert.ok(!readFileSync(join(dataDir, 'datos', nombre), 'utf8').includes('clave-falsa'), nombre);
    assert.match((await page.ipc('credenciales', { accion: 'guardar', id: guardada.id, tipo: 'bearer', sitio: 'https://otro.example.com' })).error, /escribí de nuevo su valor/);
    await cerrarConfig();

    paso('Credenciales en el chat: pide permiso, no sale del sitio y la respuesta llega tapada');
    await mandar(`#pedir {"url":"${sitioDe}/eco"}#`);
    await permisoAbierto();
    await page.see('No va a ver su valor');
    await foto('credencial-permiso');
    assert.equal(recibidos.length, 0);
    await page.clickTexto('.permiso-dialog[open] button', 'Permitir una vez');
    await until('respuesta', async () => ultimoResultado().includes('saldo'));
    assert.equal(recibidos.at(-1).autorizacion, `Bearer ${secreta}`);
    assert.ok(ultimoResultado().includes('credencial oculta') && !ultimoResultado().includes('clave-falsa'), ultimoResultado());
    await mandar(`#pedir {"url":"${sitioDe}/afuera"}#`);
    await permisoAbierto();
    await page.clickTexto('.permiso-dialog[open] button', 'Permitir siempre');
    await until('no siguió', async () => ultimoResultado().includes('No se siguió'));
    await mandar(`#pedir {"url":"${sitioDe}/eco?otra"}#`);
    await until('sin preguntar', async () => recibidos.at(-1).url === '/eco?otra');
    await mandar(`#pedir {"url":"${sitioDe}/eco","metodo":"DELETE"}#`);
    await permisoAbierto();
    assert.ok(!(await page.eval(`document.querySelector('.permiso-dialog').textContent`)).includes('Permitir siempre»') && !(await page.eval(`[...document.querySelectorAll('.permiso-dialog[open] button')].some((b) => b.textContent === 'Permitir siempre')`)));
    await page.clickTexto('.permiso-dialog[open] button', 'Denegar');
    await until('denegado', async () => ultimoResultado().includes('no autorizó'));
    assert.ok(!recibidos.some(({ metodo }) => metodo === 'DELETE'));
    const cuantos = recibidos.length;
    for (const [url, extra, error] of [['https://otro.example.com/', '', 'No hay una credencial'], [`${sitioDe}/eco`, ',"cabeceras":"{\\"Cookie\\":\\"a\\"}"', 'no se puede elegir']]) {
      await mandar(`#pedir {"url":"${url}"${extra}}#`);
      await until(error, async () => ultimoResultado().includes(error));
    }
    assert.equal(recibidos.length, cuantos);

    paso('Credenciales en Code: inicia sesión en el navegador sin que Claude vea la contraseña');
    await page.ipcResultado('credenciales', { accion: 'guardar', sitio: sitioDe, tipo: 'clave', usuario: 'ana', nombre: 'Entrada', valor: secreta });
    await page.click('.mode[data-mode="code"]');
    await page.click('#btn-code-new');
    await page.fill('#prompt-code', [`herramienta: rusty_navegador navigate {"url":"${sitioDe}/entrar"}`, 'herramienta: rusty_navegador read_page {}', 'herramienta: rusty_navegador sign_in {"username_ref":1,"password_ref":2}', 'herramienta: rusty_navegador read_page {}', 'herramienta: rusty_navegador screenshot {}',
      `herramienta: rusty_credenciales http_request {"url":"${sitioDe}/eco","credencial":"Bóveda"}`].join('\n'));
    await page.click('#code-send');
    const permitirCode = async (texto) => { await until(texto, () => page.eval(`document.querySelector('.code-viva')?.textContent.includes(${JSON.stringify(texto)})`), 20_000); await foto('credencial-code'); await page.click('.code-viva .btn-light'); };
    await permitirCode('tu credencial de');
    await until('inició sesión', async () => recibidos.some(({ metodo }) => metodo === 'POST'), 20_000);
    assert.equal(new URLSearchParams(recibidos.find(({ metodo }) => metodo === 'POST').cuerpo).get('c'), secreta);
    await permitirCode('Bóveda');
    await page.see('Usé las herramientas.');
    const usadas = readFileSync(join(home, 'herramientas.jsonl'), 'utf8');
    assert.ok(usadas.includes('no se puede capturar') && !/"imagen":"/.test(usadas), 'no se captura una contraseña a la vista');
    assert.ok(usadas.includes('Hola ana') && usadas.includes('saldo') && usadas.includes('credencial oculta') && !usadas.includes('clave-falsa'), usadas);

    paso('Aprobar por voz: apagado de fábrica; un sí claro permite una vez y un sí dudoso no');
    const pedirComando = async (texto) => { await until('turno terminado', async () => (await todo()).codigo.enCurso?.length !== 1 && (await page.eval(`getComputedStyle(document.querySelector('#code-stop')).display === 'none'`))); await page.fill('#prompt-code', `permiso: ${texto}`); await page.click('#code-send'); await until(texto, () => page.eval(`document.querySelector('.code-viva')?.textContent.includes(${JSON.stringify(texto)})`)); };
    await pedirComando('echo uno');
    await sleep(300);
    assert.equal(await page.eval(`Boolean(document.querySelector('.voz-permiso'))`), false);
    await page.click('.code-viva .btn-light');
    await until('resuelto', () => page.eval(`document.querySelector('.code-viva').hidden`));
    await ajustar({ aprobarPorVoz: true });
    await pedirComando('echo dos');
    await page.see('Escuchando');
    await foto('voz-code');
    oir({ texto: 'sí', marca: 'si', confianza: 1 });
    await sleep(300);
    assert.equal(await page.eval(`document.querySelector('.code-viva').hidden`), false);
    oir({ texto: 'sí', marca: 'si', confianza: 0 });
    await until('permitido', () => page.eval(`document.querySelector('.code-viva').hidden`));
    await until('sigue', async () => (await page.text()).split('Permiso: allow').length === 3);
    await pedirComando('echo tres');
    await page.see('Escuchando');
    oir({ texto: 'no', marca: 'no', confianza: 2 });
    await page.see('Permiso: deny');
    await page.click('.mode[data-mode="chat"]');
    await mandar(`#pedir {"url":"${sitioDe}/eco","credencial":"Bóveda","metodo":"POST"}#`);
    await permisoAbierto();
    await sleep(200);
    assert.equal(await page.eval(`Boolean(document.querySelector('.permiso-dialog .voz-permiso'))`), false, 'una credencial no se aprueba por voz');
    await page.clickTexto('.permiso-dialog[open] button', 'Denegar');
    await ajustar({ aprobarPorVoz: false });

  }

  if (toca('grabar')) {
    paso('Grabar una Skill: señal a la vista, elegir pasos, revisar y guardar sin pisar otra');
    const imagen = (await page.enviar('Page.captureScreenshot', { format: 'jpeg', quality: 30 })).data;
    writeFileSync(archivo('pasos.json'), JSON.stringify([{ tipo: 'ventana', programa: 'excel', titulo: 'Facturas.xlsx', elemento: '', imagen: null }, { tipo: 'clic', programa: 'excel', titulo: 'Facturas.xlsx', elemento: 'Guardar', imagen }, { tipo: 'clic', programa: 'notas', titulo: 'Cosas privadas', elemento: 'Diario', imagen }]));
    await page.click('#btn-add');
    await foto('menu-mas');
    await page.clickTexto('.flyout.menu:popover-open .side-item', 'Grabar una Skill');
    await foto('grabar-inicio');
    await page.clickTexto('.grabar-dialog button', 'Empezar a grabar');
    const objetivo = await until('señal', async () => (await objetivos()).find(({ url }) => url.includes('grabando.html')));
    const senal = await Remote.open(objetivo.webSocketDebuggerUrl);
    await until('cuenta los pasos', () => senal.eval(`document.querySelector('#estado').textContent.includes('3 de 40')`));
    if (capturas) writeFileSync(join(capturas, 'grabar-senal.png'), Buffer.from((await senal.enviar('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await senal.eval(`setTimeout(() => document.querySelector('#terminar').click(), 50)`);
    await page.see('Revisar la grabación');
    await page.eval(`document.querySelectorAll('.grabar-pasos input')[2].click()`);
    await page.fill('.grabar-nota textarea', 'Cargar las facturas');
    await foto('grabar-revisar');
    await page.clickTexto('.grabar-dialog button', 'Escribir la Skill');
    await page.see('Revisar la Skill');
    const escrita = JSON.stringify(pedidosApi.findLast((p) => JSON.stringify(p.messages).includes('SKILL.md')).messages);
    assert.ok(escrita.includes('Cargar las facturas') && escrita.includes('image/jpeg') && !escrita.includes('Diario'), 'solo lo elegido');
    await foto('grabar-skill');
    await page.clickTexto('dialog[open] .form button', 'Guardar Skill');
    const skill = join(home, '.claude', 'skills', 'cargar-facturas', 'SKILL.md');
    await until('guardada', async () => existsSync(skill));
    await page.see('Skill guardada.');
    assert.match(readFileSync(skill, 'utf8'), /^---\nname: cargar-facturas\ndescription: "Carga las facturas del mes"\n---\n\n1\. Abrí/);
    assert.match((await page.ipc('skill:guardar', { nombre: 'cargar-facturas', descripcion: 'x', instrucciones: 'x' })).error, /Ya hay una Skill/);
    assert.match((await page.ipc('skill:guardar', { nombre: '../afuera', descripcion: 'x', instrucciones: 'x' })).error, /minúsculas/);
    assert.equal((await page.ipcResultado('skill:grabar', { accion: 'ver' })).lista.length, 0, 'las capturas se olvidan');

    paso('Importar desde otro editor: muestra lo que hay, y los conectores van sin marcar');
    await abrirSeccion('code', 'Importar desde otro editor');
    await filaCon('Importar desde otro editor');
    await page.see('No encontré VS Code');
    const usuario = carpeta('editores', 'Code', 'User');
    writeFileSync(join(usuario, 'settings.json'), '{\n  // comentario\n  "editor.fontFamily": "\'Fira Code\', monospace", "editor.fontSize": 16, /* http://x */\n  "workbench.colorTheme": "Default Light Modern",\n}');
    writeFileSync(join(usuario, 'keybindings.json'), '[{ "key": "ctrl+alt+j", "command": "workbench.action.terminal.toggleTerminal" }, { "key": "ctrl+k ctrl+s", "command": "workbench.action.openGlobalKeybindings" }]');
    writeFileSync(join(usuario, 'mcp.json'), JSON.stringify({ servers: { Notas: { type: 'http', url: 'https://notas.example.com/mcp', headers: { Authorization: 'Bearer valor-falso' } }, Preguntón: { command: 'x', env: { A: '${input:a}' } } } }));
    await filaCon('Importar desde otro editor');
    await page.see('Fira Code');
    await page.see('Authorization');
    assert.ok(!(await page.ipcResultado('editor:ver')).some((uno) => JSON.stringify(uno).includes('valor-falso')));
    await foto('importar-editor');
    assert.equal(await page.eval(`document.querySelector('.imp-opciones input[value="mcp:Notas"]').checked`), false);
    await page.clickTexto('.imp-dialog button', 'Importar');
    await page.see('Preferencias importadas: 4.');
    const { ajustes } = await todo();
    assert.deepEqual([ajustes.fuenteCodigo, ajustes.tamanoCodigo, ajustes.tema], ['Fira Code', 16, 'light']);
    assert.ok(JSON.stringify(ajustes.atajos).includes('"terminal"'), JSON.stringify(ajustes.atajos));
    assert.ok(!existsSync(join(dataDir, 'datos', 'mcp.json')) || !readFileSync(join(dataDir, 'datos', 'mcp.json'), 'utf8').includes('Notas'));
    await foto('extras-claro');
    await ajustar({ tema: 'dark' });

    paso('Carpetas de Remote Control: se agregan, se conectan con sus opciones y se quitan');
    writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: { [espacio.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }));
    await cerrarConfig();
    await abrirSeccion('code', 'Importar desde otro editor');
    const clicEn = (selector, texto) => page.eval(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((uno) => uno.textContent.trim() === ${JSON.stringify(texto)}); b.scrollIntoView({ block: 'center' }); b.click(); })()`);
    await clicEn('dialog[open] .cfg-btn', 'Agregar carpeta');
    await page.clickTexto('.flyout.menu:popover-open .side-item', 'proyecto');
    await until('en la lista', () => page.eval(`document.querySelector('.cfg-carpetas')?.textContent.includes('Sin conectar')`));
    await page.eval(`document.querySelector('.cfg-carpetas [role=switch]').click()`);
    await until('worktree', async () => (await page.ipcResultado('remoto:ver')).prefs.carpetas[0].arbol === true);
    await clicEn('.cfg-carpetas button', 'Conectar');
    await until('conectada', () => page.eval(`document.querySelector('.cfg-carpetas')?.textContent.includes('Conectada')`), 20_000);
    await page.eval(`document.querySelector('.cfg-carpetas').scrollIntoView({ block: 'center' })`);
    await foto('remoto-carpetas');
    await clicEn('.cfg-carpetas button', 'Detener');
    await until('detenida', () => page.eval(`[...document.querySelectorAll('.cfg-carpetas button')].some((b) => b.textContent === 'Conectar' && !b.disabled)`), 20_000);
    await clicEn('.cfg-carpetas button', 'Quitar');
    await until('quitada', () => page.eval(`!document.querySelector('.cfg-carpetas')`));
    await cerrarConfig();
  }

  if (toca('marca')) {
    paso('Edición para distribuir: marca propia, sin cuenta de claude.ai');
    assert.equal((await todo()).variante, 'distribuible');
    await foto('marca-inicio');
    const textos = await recorrer();
    const prohibido = /claude duet|claude\.ai|suscripci[oó]n de claude|remote control|control remoto|límites? de|plan pro|^claude$|acerca de claude|ayuda de claude/i;
    assert.deepEqual(textos.filter((t) => prohibido.test(t) && !['Control remoto', 'Control remoto de Claude Code'].includes(t) && !t.startsWith('Importá el export oficial')), [], 'quedaron marcas o funciones de la cuenta');
    for (const id of ['btn-usage', 'btn-remote']) assert.equal(await estilo(`#${id}`, 'display'), 'none');
    assert.equal(await page.eval(`[...document.images].filter((i) => i.getAttribute('src')?.startsWith('assets/') && !i.src.endsWith('.svg')).length`), 0);
    for (const canal of ['suscripcion:iniciar-sesion', 'remoto:iniciar']) assert.match((await page.ipc(canal, {})).error ?? '', /clave de la API/);

    paso('Conversación larga: se dibuja el último cuarto y lo de antes se carga al subir');
    await page.eval(`import('./store.js').then(({ navigate }) => navigate('chat', '${LARGO}'))`);
    const dibujados = () => page.eval(`document.querySelectorAll('#messages > *').length`);
    const ir = (adonde) => page.eval(`(() => { const s = document.querySelector('#app'); s.scrollTop = ${adonde}; })()`);
    await until('abre con el último cuarto', async () => (await dibujados()) === 50);
    assert.ok(await page.eval(`document.querySelector('#messages').textContent.includes('Respuesta 199') && !document.querySelector('#messages').textContent.includes('Pregunta 100')`));
    for (let i = 0; i < 12 && (await dibujados()) < 200; i += 1) { await ir(0); await new Promise((listo) => { setTimeout(listo, 150); }); }
    assert.equal(await dibujados(), 200, 'Subiendo se llega hasta el principio');
    assert.ok(await page.eval(`[...document.querySelectorAll('#messages > *')].every((m, i) => m.textContent.includes((i % 2 ? 'Respuesta ' : 'Pregunta ') + i))`), 'Quedan en orden y sin repetirse');
    await until('abajo del todo se suelta lo de arriba', async () => { await ir('s.scrollHeight'); return (await dibujados()) === 50; });
  }

  paso('Sin errores de consola');
  assert.deepEqual(page.problemas, []);
  bien = true;
  console.log('\n✔ Todo pasó.');
} catch (error) {
  console.error('\n✘ Falló la prueba:', error.stack);
  await foto('falla').catch(() => {});
  try { console.error('\n--- Texto visible ---\n', (await page.text()).slice(0, 2500), '\n--- Consola ---\n', page.problemas.join('\n')); } catch { /* cerrada */ }
  console.error('\n--- Salida de Electron ---\n', salida.join('').slice(-3000));
} finally {
  for (const socket of sockets) { try { socket.close(); } catch { /* nada */ } }
  if (child) matarArbol(child);
  for (const servidor of [api, conector, sitio, tienda, boveda]) { servidor.closeAllConnections(); servidor.close(); }
  process.exitCode = bien ? 0 : 1;
}
