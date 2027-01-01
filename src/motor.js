// Ejecuta Claude Code con el SDK oficial: el mismo programa y la misma cuenta que en la terminal,
// pero Clawst puede contestar los pedidos de permiso y ofrecerle herramientas propias.
const { app } = require('electron');
const { spawn } = require('node:child_process');
const suscripcion = require('./suscripcion');

const SIN_CLAUDE = 'No encontré Claude Code. Instálalo y comprueba que el comando `claude` funcione en una terminal.';

// Termina también los comandos que Claude Code haya dejado corriendo.
function matarArbol(proceso, listo) {
  if (!proceso || proceso.exitCode !== null) return listo();
  if (process.platform !== 'win32') { try { proceso.kill('SIGTERM'); } catch { /* ya cerró */ } return listo(); }
  const matar = spawn('taskkill', ['/pid', String(proceso.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  matar.on('error', () => { try { proceso.kill(); } catch { /* ya cerró */ } listo(); });
  matar.on('exit', listo);
  return undefined;
}

// `texto`: el mensaje, como texto o como bloques de contenido (con imágenes).
// `cli`: lo que devuelve codigo.comandoCli(). Llama a `alEvento` con cada mensaje y devuelve lo que
// haya que explicar si no hubo resultado. `lanzar` lo inicia en otro lado (una máquina por SSH).
async function correr({ cli, carpeta, texto, clave = null, opciones, senal, alEvento, lanzar = null }) {
  if (cli.falta && !lanzar) return { vioResultado: false, motivo: SIN_CLAUDE };
  const { query } = await suscripcion.cargarSdk();
  if (senal.aborted) return { vioResultado: false, motivo: null };
  const aborter = new AbortController();
  let proceso = null;
  let salidaError = '';
  let motivo = null;
  let vioResultado = false;
  // En otra máquina se le cierra la entrada, para que termine ella; cortar la conexión la dejaría trabajando.
  const cortar = () => (lanzar ? aborter.abort() : matarArbol(proceso, () => aborter.abort()));
  senal.addEventListener('abort', cortar, { once: true });
  try {
    const consulta = query({
      prompt: (async function* mensaje() { yield { type: 'user', message: { role: 'user', content: texto }, parent_tool_use_id: null }; })(),
      options: {
        cwd: carpeta,
        pathToClaudeCodeExecutable: lanzar ? 'claude' : cli.prefijo[0] ?? cli.exe,
        settingsDelivery: 'argv',
        includePartialMessages: true,
        abortController: aborter,
        env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: `rusty/${app.getVersion()}`, ...cli.env, ...(clave && { ANTHROPIC_API_KEY: clave }) },
        spawnClaudeCodeProcess: ({ command, args, cwd, env, signal }) => {
          proceso = lanzar ? lanzar({ args, env, signal }) : spawn(cli.prefijo.length ? cli.exe : command, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
          proceso.stderr.on('data', (trozo) => { salidaError = `${salidaError}${trozo}`.slice(-4000); });
          proceso.stdin.on('error', () => {}); // Se cortó mientras se le escribía.
          proceso.on('error', (error) => { if (error.name === 'AbortError') return; motivo = error.code === 'ENOENT' ? SIN_CLAUDE : `No se pudo iniciar Claude Code: ${error.message}`; });
          return proceso;
        },
        ...opciones,
      },
    });
    for await (const evento of consulta) {
      if (evento.type === 'result') vioResultado = true;
      alEvento(evento);
    }
  } catch (error) {
    // Después de un resultado con error, el SDK lanza un aviso genérico que no agrega nada.
    if (!vioResultado && !senal.aborted) motivo ??= salidaError.trim().slice(-2000) || error.message;
  } finally {
    senal.removeEventListener('abort', cortar);
  }
  return { vioResultado, motivo: motivo ?? (salidaError.trim().slice(-2000) || null) };
}

module.exports = { correr };
