// CLI falsa de Claude Code para las pruebas: imita la salida NDJSON stream-json y el
// servidor de `claude remote-control`. No usa la red ni la cuenta del usuario.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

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
} else if (args.includes('--input-format')) {
  // Modo SDK sin mensajes: solo responde los pedidos de control (inicio y `/usage`).
  createInterface({ input: process.stdin }).on('line', (linea) => {
    let pedido;
    try { pedido = JSON.parse(linea); } catch { return; }
    if (pedido.type !== 'control_request') return;
    const responder = (respuesta) => send({ type: 'control_response', response: { request_id: pedido.request_id, ...respuesta } });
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
  }).on('close', () => process.exit(0));
} else {
  let sessionId = '11111111-1111-4111-8111-111111111111';
  const i = args.indexOf('--session-id');
  if (i >= 0) sessionId = args[i + 1];
  const r = args.indexOf('--resume');
  if (r >= 0) sessionId = args[r + 1];
  const prompt = args[args.length - 1] ?? '';
  const falla = prompt.includes('falla');
  const escribe = prompt.includes('escribe el informe');
  appendFileSync(join(homedir(), 'cli-args.jsonl'), `${JSON.stringify({ args, clave: process.env.ANTHROPIC_API_KEY ?? null })}\n`);

  const evento = (event) => send({ type: 'stream_event', event, session_id: sessionId, parent_tool_use_id: null });

  (async () => {
    send({ type: 'system', subtype: 'init', session_id: sessionId, tools: ['Read', 'Bash'], model: 'fake-model' });
    await dormir(20);
    evento({ type: 'message_start', message: { id: 'm1', role: 'assistant', content: [] } });
    evento({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    evento({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Trabajando en ' } });
    await dormir(30);
    evento({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'la tarea.' } });
    evento({ type: 'content_block_stop', index: 0 });
    send({ type: 'assistant', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Trabajando en la tarea.' }] }, session_id: sessionId });
    await dormir(30);

    if (escribe) writeFileSync('informe.md', 'Informe de prueba terminado\n');
    const nombreHerramienta = falla ? 'Bash' : escribe ? 'Write' : 'Read';
    const entrada = falla ? { command: 'echo falla' } : escribe ? { file_path: join(process.cwd(), 'informe.md'), content: 'Informe de prueba terminado\n' } : { file_path: 'nota.txt' };
    evento({ type: 'message_start', message: { id: 'm2', role: 'assistant', content: [] } });
    evento({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu_1', name: nombreHerramienta, input: {} } });
    evento({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(entrada) } });
    evento({ type: 'content_block_stop', index: 0 });
    send({ type: 'assistant', message: { id: 'm2', role: 'assistant', content: [{ type: 'tool_use', id: 'tu_1', name: nombreHerramienta, input: entrada }] }, session_id: sessionId });
    await dormir(20);
    send({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: [{ type: 'text', text: 'Contenido de nota.txt' }] }] }, session_id: sessionId });
    await dormir(20);

    const final = falla ? 'No pude completar la tarea.' : escribe ? `Listo. Mirá [la página](${process.env.PRUEBA_PAGINA ?? 'https://example.com'}).` : 'Hecho. Cambié el archivo.';
    send({ type: 'assistant', message: { id: 'm3', role: 'assistant', content: [{ type: 'text', text: final }] }, session_id: sessionId });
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
      duration_ms: 1200, num_turns: 2, total_cost_usd: 0.0123, session_id: sessionId,
    });
    if (!falla && args.includes('--prompt-suggestions')) send({ type: 'prompt_suggestion', suggestion: 'agregá una prueba', session_id: sessionId });
    process.exit(falla ? 1 : 0);
  })();
}
