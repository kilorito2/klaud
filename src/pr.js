// Pull requests de GitHub con la CLI oficial (`gh`): crear, seguir las comprobaciones y unir.
const { app } = require('electron');
const { correr, git, exigir, sinConfirmar } = require('./arboles');

const CAMPOS = 'number,url,title,state,isDraft,headRefName,headRefOid,baseRefName,statusCheckRollup,autoMergeRequest';
const FALLAS = new Set(['FAILURE', 'TIMED_OUT', 'STARTUP_FAILURE', 'ERROR', 'ACTION_REQUIRED']);

function gh(carpeta, args, opciones = {}) {
  // Solo en desarrollo: una `gh` falsa para las pruebas, que no publica nada.
  const guion = !app.isPackaged && process.env.RUSTY_GH_SCRIPT;
  return guion
    ? correr(process.execPath, [guion, ...args], { cwd: carpeta, ...opciones, env: { ELECTRON_RUN_AS_NODE: '1' } })
    : correr('gh', args, { cwd: carpeta, ...opciones });
}

function explicar({ falta, error }) {
  if (falta) return 'Falta la CLI de GitHub (gh). Instalala desde cli.github.com y ejecutá «gh auth login».';
  if (/auth login|not logged|authentication/i.test(error)) return 'La CLI de GitHub no tiene la sesión iniciada. Ejecutá «gh auth login» en una terminal.';
  return `GitHub: ${error.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 400)}`;
}

// Resume las comprobaciones: 'falla' gana, después 'pendiente', después 'bien'.
function resumirChecks(lista = []) {
  const checks = lista.map((c) => {
    const final = String(c.conclusion || c.state || '').toUpperCase();
    const estado = FALLAS.has(final) ? 'falla' : ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(final) ? 'bien' : final === 'CANCELLED' ? 'cancelada' : 'pendiente';
    return { nombre: c.name || c.context || 'comprobación', estado, url: c.detailsUrl || c.targetUrl || null };
  });
  const hay = (estado) => checks.some((c) => c.estado === estado);
  return { checks, estado: checks.length === 0 ? 'ninguna' : hay('pendiente') ? 'pendiente' : hay('falla') ? 'falla' : 'bien' };
}

function leer(crudo) {
  const pr = JSON.parse(crudo);
  const { checks, estado } = resumirChecks(pr.statusCheckRollup ?? []);
  return {
    numero: pr.number, url: pr.url, titulo: pr.title, estado: pr.state, borrador: Boolean(pr.isDraft),
    rama: pr.headRefName, base: pr.baseRefName, commit: pr.headRefOid, unir: Boolean(pr.autoMergeRequest), checks, comprobaciones: estado,
  };
}

// null si la rama no tiene pull request.
async function ver(carpeta) {
  const respuesta = await gh(carpeta, ['pr', 'view', '--json', CAMPOS]);
  if (respuesta.ok) return leer(respuesta.salida);
  if (/no pull requests? found|no open pull requests/i.test(respuesta.error)) return null;
  throw new Error(explicar(respuesta));
}

// Qué iría en el pull request, para mostrarlo antes de publicar nada.
async function preparar(carpeta, arbol) {
  const rama = await exigir(carpeta, ['branch', '--show-current']);
  if (!rama) throw new Error('La carpeta no está en ninguna rama.');
  const remoto = await git(carpeta, ['remote', 'get-url', 'origin']);
  if (!remoto.ok) throw new Error('El repositorio no tiene un remoto «origin» en GitHub.');
  const vista = await gh(carpeta, ['repo', 'view', '--json', 'defaultBranchRef,nameWithOwner']);
  if (!vista.ok) throw new Error(explicar(vista));
  const { defaultBranchRef, nameWithOwner } = JSON.parse(vista.salida);
  const principal = defaultBranchRef?.name ?? 'main';
  if (rama === principal) throw new Error(`Estás en la rama principal (${principal}). Usá una sesión con worktree o cambiá de rama para abrir un pull request.`);
  const publicada = arbol?.base && arbol.base !== principal ? await git(carpeta, ['ls-remote', '--exit-code', '--heads', 'origin', arbol.base]) : { ok: false };
  const base = publicada.ok ? arbol.base : principal;
  const local = await git(carpeta, ['rev-parse', '--verify', `origin/${base}`]);
  const desde = local.ok ? `origin/${base}` : base;
  const commits = (await git(carpeta, ['log', '--format=%s', `${desde}..HEAD`, '-n', '50'])).salida.split('\n').filter(Boolean);
  return { rama, base, repositorio: nameWithOwner, commits, pendientes: await sinConfirmar(carpeta) };
}

async function confirmarTodo(carpeta, mensaje) {
  if ((await sinConfirmar(carpeta)).length === 0) return false;
  await exigir(carpeta, ['add', '-A']);
  await exigir(carpeta, ['commit', '-m', mensaje], { timeout: 120_000 });
  return true;
}

const subir = (carpeta) => exigir(carpeta, ['push', '-u', 'origin', 'HEAD'], { timeout: 180_000 });

async function crear(carpeta, arbol, { titulo, cuerpo = '', borrador = false, confirmar = false }) {
  titulo = String(titulo ?? '').trim().slice(0, 200);
  if (!titulo) throw new Error('Escribí un título para el pull request.');
  const plan = await preparar(carpeta, arbol);
  if (plan.commits.length === 0 && !(confirmar && plan.pendientes.length)) throw new Error('No hay commits para el pull request.');
  if (confirmar) await confirmarTodo(carpeta, titulo);
  await subir(carpeta);
  const respuesta = await gh(carpeta, ['pr', 'create', '--title', titulo, '--body', String(cuerpo), '--base', plan.base, '--head', plan.rama, ...(borrador ? ['--draft'] : [])], { timeout: 60_000 });
  if (!respuesta.ok) throw new Error(explicar(respuesta));
  return ver(carpeta);
}

// «Unir cuando esté listo»: lo hace GitHub, cuando pasen las comprobaciones y revisiones.
async function unirAlEstarListo(carpeta, activo) {
  const respuesta = await gh(carpeta, activo ? ['pr', 'merge', '--auto', '--squash'] : ['pr', 'merge', '--disable-auto']);
  if (!respuesta.ok) throw new Error(explicar(respuesta));
  return ver(carpeta);
}

// Registro de lo que falló, recortado, para que Claude lo corrija.
async function registroFallas(carpeta, pr) {
  const partes = [];
  const vistos = new Set();
  for (const check of pr.checks.filter(({ estado }) => estado === 'falla').slice(0, 5)) {
    const corrida = /\/actions\/runs\/(\d+)/.exec(check.url ?? '')?.[1];
    let detalle = '';
    if (corrida && !vistos.has(corrida)) {
      vistos.add(corrida);
      detalle = (await gh(carpeta, ['run', 'view', corrida, '--log-failed'], { timeout: 60_000 })).salida.slice(-6000);
    }
    partes.push(`## ${check.nombre}\n${detalle || check.url || 'Sin registro disponible.'}`);
  }
  return partes.join('\n\n').slice(-16_000);
}

module.exports = { ver, preparar, crear, subir, confirmarTodo, unirAlEstarListo, registroFallas, resumirChecks };
