// CLI falsa de Claude Code para las pruebas: imita la salida NDJSON stream-json y el
// servidor de `claude remote-control`. No usa la red ni la cuenta del usuario.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const TODOS = ['low', 'medium', 'high', 'xhigh', 'max'];
const modeloFalso = (value, displayName, resto) => ({ value, resolvedModel: value, displayName, description: '', supportsEffort: true, supportedEffortLevels: TODOS, ...resto });
const MODELOS = [
  { value: 'default', displayName: 'Default', description: '' },
  modeloFalso('opus', 'Opus 5.6', { resolvedModel: 'claude-opus-5-6' }), modeloFalso('sonnet', 'Sonnet 5.6', { resolvedModel: 'claude-sonnet-5-6' }),
  modeloFalso('fable', 'Fable 5.2', { resolvedModel: 'claude-fable-5-2' }), modeloFalso('haiku', 'Haiku 5.5', { resolvedModel: 'claude-haiku-5-5' }),
  modeloFalso('claude-opus-5-5', 'Opus 5.5', { overflow: true }), modeloFalso('claude-haiku-4-5-20251001', 'Haiku 4.5', { overflow: true, supportsEffort: false, supportedEffortLevels: undefined }),
  modeloFalso('claude-opus-4-6', 'Opus 4.6', { overflow: true, supportedEffortLevels: ['low', 'medium', 'high', 'max'] }),
];

const args = process.argv.slice(2);
const send = (objeto) => process.stdout.write(`${JSON.stringify(objeto)}\n`);
const escribir = (linea) => process.stdout.write(`${linea}\n`);
const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `claude auth status` para la prueba: cuenta de suscripción con correo visible en el menú del perfil.
if (args[0] === 'auth' && args[1] === 'status') {
  escribir(JSON.stringify({
    loggedIn: true,
    authMethod: 'claude.ai',
    email: 'pruebas@example.com',
    planTier: 'pro',
    subscriptionType: 'pro',
    loginExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  }));
  process.exit(0);
}

// `claude plugin …`: catálogo de prueba con estado en la carpeta de usuario.
if (args[0] === 'plugin') {
  const archivo = join(homedir(), 'plugins-falsos.json');
  const estado = existsSync(archivo) ? JSON.parse(readFileSync(archivo, 'utf8')) : { 'revisor@tienda': true };
  const catalogo = ['revisor', 'code-tests', 'figma-sync', ...Array.from({ length: 30 }, (_, i) => `extra-${i + 1}`)];
  const [, accion, id] = args;
  // Alta de marketplaces: queda anotada donde la lee Clawst.
  if (accion === 'marketplace') {
    const lista = join(homedir(), '.claude', 'plugins', 'known_marketplaces.json');
    const antes = existsSync(lista) ? JSON.parse(readFileSync(lista, 'utf8')) : {};
    if (id === 'add') antes[args[3].split(/[\\/]/).at(-1)] = { source: { source: 'path', path: args[3] }, installLocation: args[3] };
    if (id === 'remove') delete antes[args[3]];
    mkdirSync(join(homedir(), '.claude', 'plugins'), { recursive: true });
    writeFileSync(lista, JSON.stringify(antes));
    process.exit(0);
  }
  if (accion === 'list') {
    escribir(JSON.stringify({
      installed: Object.entries(estado).map(([cual, enabled]) => ({ id: cual, version: '1.0.0', scope: 'user', enabled, installPath: join(homedir(), 'nada') })),
      available: catalogo.map((name, i) => ({ pluginId: `${name}@tienda`, name, description: `Plugin de prueba ${name}`, marketplaceName: 'tienda', version: '1.0.0', source: { url: `https://github.com/duenio-${name}/${name}.git` }, installCount: 5000 - i * 100 })),
    }));
    process.exit(0);
  }
  if ((!catalogo.includes(id?.split('@')[0]) && !id?.endsWith('@subidos-en-rusty')) || (accion !== 'install' && !(id in estado))) {
    process.stderr.write(`✘ Plugin "${id}" not found\n`);
    process.exit(1);
  }
  if (accion === 'uninstall') delete estado[id];
  else estado[id] = accion !== 'disable';
  writeFileSync(archivo, JSON.stringify(estado));
  escribir('✔ Listo');
  process.exit(0);
}

// Límites del plan: la prueba los cambia escribiendo uso-falso.json en su carpeta de usuario.
const enSegundos = (horas) => Math.floor(Date.now() / 1000) + horas * 3600;
const usoFalso = () => {
  try { return JSON.parse(readFileSync(join(homedir(), 'uso-falso.json'), 'utf8')); } catch { return {}; }
};

// `claude -p /usage`: el respaldo de texto que se usa si la consulta del SDK falla.
if (args[0] === '-p' && args[1] === '/usage') {
  const { errorTexto, error, horas = 8, semana = 6 } = usoFalso();
  if (errorTexto ?? error) {
    process.stderr.write(`${errorTexto ?? error}\n`);
    process.exit(1);
  }
  send({
    type: 'result', subtype: 'success', is_error: false, num_turns: 0, usage: { output_tokens: 0 },
    result: `You are currently using your subscription\n\nCurrent session: ${horas}% used · 52m of 5h · resets 11:59pm (UTC)\nCurrent week (all models): ${semana}% used · day 1 of 7 · resets Jan 6, 2099, 5pm (UTC)`,
  });
  process.exit(0);
}

// Rechaza lo mismo que la CLI 2.1.358 (comprobado con la real), para que un argumento
// inválido haga fallar la prueba en vez de pasar inadvertido.
function validarRemoto(lista) {
  const conValor = ['--name', '--spawn', '--capacity', '--permission-mode'];
  const modos = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan'];
  const vistos = {};
  for (let i = 0; i < lista.length; i += 1) {
    if (lista[i] === '--continue') vistos['--continue'] = true;
    else if (conValor.includes(lista[i])) vistos[lista[i]] = lista[i += 1];
    else return `Error: Unknown argument: ${lista[i]}`;
  }
  if (vistos['--permission-mode'] && !modos.includes(vistos['--permission-mode'])) {
    return `Error: Unknown permission mode '${vistos['--permission-mode']}'. Use one of: ${modos.join(', ')}`;
  }
  if (vistos['--continue'] && (vistos['--spawn'] || vistos['--capacity'])) {
    return 'Error: --session-id and --continue cannot be used with --spawn, --capacity, or --create-session-in-dir.';
  }
  if (vistos['--continue'] && !existsSync(join(homedir(), 'remoto-previo'))) return 'Error: nothing was recorded for this directory.';
  return null;
}

// Servidor de Control remoto (lo lanza src/remoto.js con el subcomando remote-control).
if (args[0] === 'remote-control') {
  const problema = validarRemoto(args.slice(1));
  if (problema) {
    process.stderr.write(`${problema}\n`);
    process.exit(1);
  }
  writeFileSync(join(homedir(), 'remoto-previo'), '');
  const entorno = `env_fake_${process.pid}`;
  const sesion = `session_fake${process.pid}`;
  escribir(`[2026-01-01T00:00:00.000Z] Serving ${process.cwd()} · Spawn mode: single-session · Max concurrent sessions: 1 · Environment ID: ${entorno}`);
  escribir(`[2026-01-01T00:00:00.010Z] Code anywhere with the Claude mobile app or https://claude.ai/code?environment=${entorno}`);
  setTimeout(() => {
    escribir(`[2026-01-01T00:00:01.000Z] Connected · https://claude.ai/code/${sesion}?from=cli`);
  }, 250);
  // Al reenganchar una sesión, simula un corte de red breve.
  if (args.includes('--continue')) {
    setTimeout(() => escribir('[2026-01-01T00:00:02.000Z] Reconnecting · retrying in 1s'), 900);
    setTimeout(() => escribir('[2026-01-01T00:00:03.000Z] Reconnected after 1s'), 2200);
  }
  setInterval(() => {}, 60_000);
  const salir = () => process.exit(0);
  process.on('SIGTERM', salir);
  process.on('SIGINT', salir);
} else if (args[0] === 'sandbox') {
  escribir(JSON.stringify({ available: false, installed: false, reasons: ['The Windows sandbox is not enabled on this build.'] }));
} else {
  // Modo SDK: pedidos de control (inicio, `/usage`, permisos, herramientas de Clawst) y mensajes.
  const valor = (nombre) => args.find((arg) => arg.startsWith(`${nombre}=`))?.slice(nombre.length + 1) ?? (args.includes(nombre) ? args[args.indexOf(nombre) + 1] : null);
  const sessionId = valor('--session-id') ?? valor('--resume') ?? '11111111-1111-4111-8111-111111111111';
  let inicio = null;
  let trabajo = Promise.resolve();
  let numero = 0;
  const esperas = new Map();
  const preguntar = (request) => new Promise((listo) => {
    const request_id = `falso-${numero += 1}`;
    esperas.set(request_id, listo);
    send({ type: 'control_request', request_id, request });
  });

  createInterface({ input: process.stdin }).on('line', (linea) => {
    let pedido;
    try { pedido = JSON.parse(linea); } catch { return; }
    if (pedido.type === 'control_response') {
      esperas.get(pedido.response.request_id)?.(pedido.response.response ?? { error: pedido.response.error });
      return;
    }
    if (pedido.type === 'user') {
      const contenido = pedido.message.content;
      const texto = typeof contenido === 'string' ? contenido : contenido.map((parte) => parte.text ?? '').join('');
      const imagenes = typeof contenido === 'string' ? [] : contenido.filter((parte) => parte.type === 'image').map(({ source }) => ({ tipo: source.media_type, bytes: Buffer.from(source.data, 'base64').length }));
      trabajo = trabajo.then(() => turno(texto, imagenes));
      return;
    }
    if (pedido.type !== 'control_request') return;
    const responder = (respuesta) => send({ type: 'control_response', response: { request_id: pedido.request_id, ...respuesta } });
    if (pedido.request?.subtype === 'initialize') {
      inicio = pedido.request;
      const comando = (name, description, resto) => ({ name, description, argumentHint: '', ...resto });
      return responder({ subtype: 'success', response: { commands: [
        comando('informe', 'Arma un informe de prueba', { argumentHint: '<tema>' }), comando('equipo:plan', 'Planifica con el equipo'),
        comando('context', 'Show current context usage', { builtin: true }), comando('focus', 'Toggle focus view', { builtin: true }),
        ...(valor('--setting-sources') === 'user' ? [] : [comando('de-la-carpeta', 'Viene con el proyecto')]),
      ], agents: [], models: MODELOS, account: {}, output_style: 'default', available_output_styles: [], mcp_servers_applied: Boolean(inicio.mcpServers) } });
    }
    // Conectores que trae un plugin: se conecta cuando la prueba avisa que la persona terminó en el navegador.
    if (pedido.request?.subtype === 'mcp_authenticate') return responder({ subtype: 'success', response: { authUrl: `https://ingreso.example.com/?conector=${pedido.request.serverName}`, requiresUserAction: true } });
    if (pedido.request?.subtype === 'mcp_status' && valor('--setting-sources') === 'user') {
      const ingreso = existsSync(join(homedir(), 'ingreso-listo'));
      return responder({ subtype: 'success', response: { mcpServers: [
        { name: 'plugin:revisor:tablero', status: ingreso ? 'connected' : 'needs-auth', scope: 'dynamic', config: { type: 'http', url: 'https://mcp.example.com/tablero' }, ...(ingreso && { tools: [{ name: 'ver_tablero' }] }) },
        { name: 'plugin:revisor:cerrado', status: 'failed', scope: 'dynamic', config: { type: 'http', url: 'https://mcp.example.com/cerrado' }, error: 'Dynamic Client Registration rejected (HTTP 404)' },
      ] } });
    }
    if (pedido.request?.subtype === 'mcp_status') {
      const cuenta = args.includes('--strict-mcp-config') ? [] : [['Agenda', 'connected', ['crear_evento', 'ver_eventos']], ['Correo', 'needs-auth', []]];
      return responder({ subtype: 'success', response: { mcpServers: cuenta.map(([name, status, tools]) => ({ name: `claude.ai ${name}`, status, scope: 'claudeai', config: { type: 'claudeai-proxy', url: `https://mcp.example.com/${name}`, id: `srv_${name}` }, tools: tools.map((tool) => ({ name: tool, annotations: { readOnly: tool.startsWith('ver_') } })) })) } });
    }
    if (pedido.request?.subtype === 'get_context_usage') {
      appendFileSync(join(homedir(), 'contexto.jsonl'), `${JSON.stringify({ args, carpeta: process.cwd() })}\n`);
      return responder({ subtype: 'success', response: contextoFalso() });
    }
    if (pedido.request?.subtype !== 'get_usage') return responder({ subtype: 'success', response: { commands: [], agents: [], models: [], account: {}, output_style: 'default', available_output_styles: [] } });
    const { error, horas = 8, semana = 6, opus = null, reinicioHoras = 3 } = usoFalso();
    if (error) return responder({ subtype: 'error', error });
    const ventana = (utilization, hs) => ({ utilization, resets_at: new Date(enSegundos(hs) * 1000).toISOString() });
    responder({
      subtype: 'success',
      response: {
        session: { total_cost_usd: 0, model_usage: {} }, subscription_type: 'pro', rate_limits_available: true, behaviors: null,
        rate_limits: {
          five_hour: ventana(horas, reinicioHoras), seven_day: ventana(semana, 24 * 6),
          seven_day_opus: opus === null ? null : ventana(opus, 24 * 6), seven_day_sonnet: null, model_scoped: [],
          extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null },
        },
      },
    });
  }).on('close', () => trabajo.then(() => process.exit()));

  const evento = (event) => send({ type: 'stream_event', event, session_id: sessionId, parent_tool_use_id: null });
  const bloque = (id, content) => send({ type: 'assistant', parent_tool_use_id: null, message: { id, role: 'assistant', model: 'fake-model', content, usage: { input_tokens: 1000, cache_read_input_tokens: 49_000 } }, session_id: sessionId });
  const resultado = (id, texto, falla = false, detalle = undefined) => send({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: texto }], is_error: falla }] }, tool_use_result: detalle, session_id: sessionId });

  // Pedidos especiales de las pruebas; devuelven el texto final.
  async function especial(prompt) {
    // «permiso: echo hola»: pide permiso para un comando, como hace Claude Code en el modo «Preguntar».
    const comando = /^permiso: (.+)$/m.exec(prompt)?.[1];
    if (comando) {
      const regla = `Bash(${comando})`;
      const permitidas = [...(valor('--allowedTools') ?? '').split(',')];
      bloque('p1', [{ type: 'tool_use', id: 'tu_p', name: 'Bash', input: { command: comando } }]);
      const respuesta = permitidas.includes(regla) ? { behavior: 'allow' } : await preguntar({
        subtype: 'can_use_tool', tool_name: 'Bash', tool_use_id: 'tu_p', input: { command: comando },
        permission_suggestions: [{ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: [{ toolName: 'Bash', ruleContent: comando }] }],
      });
      resultado('tu_p', respuesta.behavior === 'allow' ? 'hola' : respuesta.message, respuesta.behavior !== 'allow');
      return `Permiso: ${respuesta.behavior}`;
    }
    // «cuenta: Agenda ver_eventos» y «leer: ruta»: piden permiso como Claude Code dentro de un chat.
    const deCuenta = /^cuenta: (\S+) (\S+)$/m.exec(prompt);
    if (deCuenta) {
      const [, nombre, tool] = deCuenta;
      const servidor = inicio?.mcpServers?.[`claude.ai ${nombre}`];
      if (!servidor) return `Sin conector ${nombre}`;
      const tool_name = `mcp__claude_ai_${nombre}__${tool}`;
      bloque('c1', [{ type: 'tool_use', id: 'tu_c', name: tool_name, input: { dia: 'hoy' } }]);
      const { behavior } = await preguntar({ subtype: 'can_use_tool', tool_name, tool_use_id: 'tu_c', input: { dia: 'hoy' }, mcp_server: { name: `claude.ai ${nombre}`, source: 'dynamic' } });
      resultado('tu_c', behavior, behavior !== 'allow');
      return `Conector ${servidor.id}: ${behavior}`;
    }
    const leidas = [...prompt.matchAll(/^leer: (.+)$/gm)];
    if (leidas.length) {
      const salidas = [];
      for (const [, file_path] of leidas) salidas.push((await preguntar({ subtype: 'can_use_tool', tool_name: 'Read', tool_use_id: 'tu_l', input: { file_path } })).behavior);
      return `Lecturas: ${salidas.join(', ')}`;
    }
    // «herramienta: servidor nombre {json}», una por línea: usa las herramientas que ofrece Clawst.
    const llamadas = [...prompt.matchAll(/^herramienta: (\S+) (\S+) (.*)$/gm)];
    if (llamadas.length === 0) return null;
    const salidas = [];
    for (const [, servidor, nombre, crudo] of llamadas) {
      const input = JSON.parse(crudo);
      const id = `tu_h${salidas.length}`;
      bloque(id, [{ type: 'tool_use', id, name: `mcp__${servidor}__${nombre}`, input }]);
      // Las de Clawst están en --allowedTools; las de un conector, no: Claude Code pregunta.
      if (!servidor.startsWith('rusty_')) {
        const { behavior } = await preguntar({ subtype: 'can_use_tool', tool_name: `mcp__${servidor}__${nombre}`, tool_use_id: id, input, mcp_server: { name: servidor, source: 'sdk' } });
        if (behavior !== 'allow') { resultado(id, 'Rechazado', true); salidas.push('Rechazado'); continue; }
      }
      const { mcp_response: respuesta, error } = await preguntar({ subtype: 'mcp_message', server_name: servidor, message: { jsonrpc: '2.0', id: salidas.length + 1, method: 'tools/call', params: { name: nombre, arguments: input } } });
      const contenido = respuesta?.result?.content ?? [{ type: 'text', text: `SIN HERRAMIENTA ${error ?? JSON.stringify(respuesta)}` }];
      const texto = contenido.map((c) => c.text ?? `[${c.mimeType} ${c.data.length}]`).join('\n');
      appendFileSync(join(homedir(), 'herramientas.jsonl'), `${JSON.stringify({ nombre, texto, imagen: contenido.find((c) => c.data)?.data ?? null })}\n`);
      resultado(id, texto, Boolean(respuesta?.result?.isError));
      salidas.push(texto);
    }
    return salidas.some((texto) => /desde MCP|Rechazado/.test(texto)) ? `Conector: ${salidas.join(', ')}` : 'Usé las herramientas.';
  }

  // Igual que lo entrega Claude Code 2.1.358.
  function contextoFalso() {
    const compactada = existsSync(join(homedir(), 'compactada')); // la prueba compactó esta sesión
    const fila = (id, name, tokens, kind = 'used') => ({ id, name, tokens, kind, color: 'x' });
    return {
      categories: [
        fila('system_prompt', 'System prompt', 4000), fila('system_tools', 'System tools', 6000), fila('mcp_tools', 'MCP tools', 700), fila('memory_files', 'Memory files', 0),
        fila('mcp_tools_deferred', 'MCP tools (deferred)', 28_000, 'deferred'), fila('skills', 'Skills', 9300), fila('messages', 'Messages', compactada ? 12_000 : 30_000),
        fila('autocompact_buffer', 'Autocompact buffer', 33_000, 'buffer'), fila('free_space', 'Free space', 117_000, 'free'),
      ],
      totalTokens: compactada ? 32_000 : 50_000, maxTokens: 200_000, rawMaxTokens: 200_000, percentage: 25, isAutoCompactEnabled: true, lastCompactedAt: new Date(Date.now() - 13 * 60_000).toISOString(),
      mcpTools: [{ name: 'mcp__agenda__ver', serverName: 'agenda', tokens: 700, isLoaded: true }, { name: 'mcp__correo__leer', serverName: 'correo', tokens: 28_000, isLoaded: false }],
      agents: [], skills: { totalSkills: 2, tokens: 9300, skillFrontmatter: [{ name: 'corta', tokens: 300 }, { name: 'larga', tokens: 9000 }] }, memoryFiles: [],
    };
  }

  async function turno(prompt, imagenes = []) {
    const falla = prompt.includes('falla');
    const escribe = prompt.includes('escribe el informe');
    appendFileSync(join(homedir(), 'cli-args.jsonl'), `${JSON.stringify({ args, clave: process.env.ANTHROPIC_API_KEY ?? null, inicio, prompt, imagenes, carpeta: process.cwd() })}\n`);
    send({ type: 'system', subtype: 'init', session_id: sessionId, tools: ['Read', 'Bash'], model: 'fake-model' });
    if (prompt === '/compact') {
      writeFileSync(join(homedir(), 'compactada'), '');
      await dormir(100);
      send({ type: 'system', subtype: 'compact_boundary', session_id: sessionId, compact_metadata: { trigger: 'manual', pre_tokens: 50_000, post_tokens: 12_000 } });
      return send({ type: 'result', subtype: 'success', is_error: false, result: '', num_turns: 1, session_id: sessionId, modelUsage: { 'fake-model': { contextWindow: 200_000 } } });
    }
    if (prompt.startsWith('Esta es una consulta aparte')) {
      await dormir(150);
      return send({ type: 'result', subtype: 'success', is_error: false, result: `Respuesta lateral a: ${prompt.split('Pregunta: ').at(-1)}`, num_turns: 1, session_id: sessionId });
    }
    await dormir(20);
    evento({ type: 'message_start', message: { id: 'm1', role: 'assistant', content: [] } });
    evento({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    evento({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Trabajando en ' } });
    await dormir(30);
    evento({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'la tarea.' } });
    evento({ type: 'content_block_stop', index: 0 });
    bloque('m1', [{ type: 'text', text: 'Trabajando en la tarea.' }]);
    await dormir(30);

    let final = await especial(prompt);
    if (final === null) {
      if (escribe) writeFileSync('informe.md', 'Informe de prueba terminado\n');
      const nombreHerramienta = falla ? 'Bash' : escribe ? 'Write' : 'Read';
      const entrada = falla ? { command: 'echo falla' } : escribe ? { file_path: process.env.DESDE_SSH ? `${process.env.PWD}/informe.md` : join(process.cwd(), 'informe.md'), content: 'Informe de prueba terminado\n' } : { file_path: 'nota.txt' };
      evento({ type: 'message_start', message: { id: 'm2', role: 'assistant', content: [] } });
      evento({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu_1', name: nombreHerramienta, input: {} } });
      evento({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(entrada) } });
      evento({ type: 'content_block_stop', index: 0 });
      bloque('m2', [{ type: 'tool_use', id: 'tu_1', name: nombreHerramienta, input: entrada }]);
      await dormir(20);
      resultado('tu_1', 'Contenido de nota.txt', false, escribe ? { type: 'create', filePath: entrada.file_path, content: entrada.content, structuredPatch: [], originalFile: null } : undefined);
      await dormir(20);
      final = falla ? 'No pude completar la tarea.' : escribe ? `Listo. Mirá [la página](${process.env.PRUEBA_PAGINA ?? 'https://example.com'}).` : 'Hecho. Cambié el archivo.';
    }
    bloque('m3', [{ type: 'text', text: final }]);
    // Aviso de límites del plan, igual que lo entrega Claude Code con la suscripción.
    send({
      type: 'rate_limit_event',
      rate_limit_info: {
        status: 'allowed',
        rateLimitType: 'five_hour',
        isUsingOverage: false,
        unifiedWindows: {
          five_hour: { utilization: 0.08, resetsAt: enSegundos(3), status: 'allowed' },
          seven_day: { utilization: 0.06, resetsAt: enSegundos(24 * 6), status: 'allowed' },
        },
      },
    });
    send({
      type: 'result', subtype: falla ? 'error_during_execution' : 'success', is_error: falla, result: final,
      duration_ms: 1200, num_turns: 2, total_cost_usd: 0.0123, session_id: sessionId, modelUsage: { 'fake-model': { contextWindow: 200_000 } },
    });
    if (!falla && inicio?.promptSuggestions) send({ type: 'prompt_suggestion', suggestion: 'agregá una prueba', session_id: sessionId });
    if (falla) process.exitCode = 1;
  }
}
