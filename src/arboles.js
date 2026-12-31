// Worktrees de Git: una copia de trabajo aparte para cada sesión de Código, con su propia rama.
const { execFile } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function correr(exe, args, { cwd, timeout = 30_000, env = {} } = {}) {
  return new Promise((resolve) => {
    execFile(exe, args, {
      cwd, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024,
      // Sin esto, git o gh podrían quedarse esperando una contraseña que nadie ve.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1', NO_COLOR: '1', ...env },
    }, (error, stdout, stderr) => resolve({
      ok: !error, salida: String(stdout ?? '').trimEnd(), error: String(stderr ?? '').trim() || error?.message || '', falta: error?.code === 'ENOENT',
    }));
  });
}

const git = (carpeta, args, opciones) => correr('git', ['-C', carpeta, ...args], opciones);
async function exigir(carpeta, args, opciones) {
  const { ok, salida, error } = await git(carpeta, args, opciones);
  if (!ok) throw new Error(`Git: ${error.split('\n').slice(-3).join(' ').slice(0, 400)}`);
  return salida;
}

// Lo que hace falta saber de una carpeta para ofrecer un worktree.
async function informacion(carpeta) {
  const raiz = await git(carpeta, ['rev-parse', '--show-toplevel']);
  if (!raiz.ok) return { repo: false, motivo: raiz.falta ? 'Git no está instalado.' : 'Esta carpeta no es un repositorio de Git.' };
  const [actual, ramas, commit] = await Promise.all([
    git(carpeta, ['branch', '--show-current']),
    git(carpeta, ['for-each-ref', '--sort=-committerdate', '--count=40', '--format=%(refname:short)', 'refs/heads']),
    git(carpeta, ['rev-parse', '--verify', 'HEAD']),
  ]);
  return {
    repo: commit.ok, motivo: commit.ok ? null : 'El repositorio todavía no tiene ningún commit.',
    raiz: path.resolve(raiz.salida), rama: actual.salida || null, ramas: ramas.salida.split('\n').filter(Boolean),
  };
}

const simple = (texto) => String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');

function limpiarPrefijo(prefijo) {
  return String(prefijo ?? '').trim().replace(/\\/g, '/').replace(/[^\w./-]/g, '-').replace(/^[/.-]+/, '').slice(0, 40);
}

const resolverUbicacion = (ubicacion) => path.resolve(String(ubicacion).replace(/^~(?=$|[\\/])/, os.homedir()));

// Copia los archivos que Git ignora y que el proyecto pide llevar en `.worktreeinclude` (como .env).
async function copiarIncluidos(raiz, destino) {
  if (!fs.existsSync(path.join(raiz, '.worktreeinclude'))) return 0;
  const [pedidos, ignorados] = await Promise.all([
    git(raiz, ['ls-files', '-z', '--others', '--ignored', '--exclude-from=.worktreeinclude']),
    git(raiz, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard']),
  ]);
  const permitidos = new Set(ignorados.salida.split('\0'));
  let copiados = 0;
  for (const relativa of pedidos.salida.split('\0')) {
    if (!relativa || !permitidos.has(relativa) || relativa.startsWith('.claude/worktrees/')) continue;
    const origen = path.join(raiz, relativa);
    if (!fs.lstatSync(origen).isFile()) continue;
    const final = path.join(destino, relativa);
    fs.mkdirSync(path.dirname(final), { recursive: true });
    fs.copyFileSync(origen, final);
    copiados += 1;
  }
  return copiados;
}

// Crea la copia y devuelve dónde trabajar. Si la carpeta elegida está dentro del repositorio, la
// sesión arranca en la misma subcarpeta.
async function crear({ carpeta, nombre, base, prefijo, ubicacion }) {
  const info = await informacion(carpeta);
  if (!info.repo) throw new Error(info.motivo);
  if (base && !info.ramas.includes(base)) throw new Error(`No existe la rama «${base}».`);
  const corto = `${simple(nombre) || 'sesion'}-${randomBytes(2).toString('hex')}`;
  const rama = `${limpiarPrefijo(prefijo)}${corto}`;
  if (!(await git(info.raiz, ['check-ref-format', '--branch', rama])).ok) throw new Error(`«${rama}» no sirve como nombre de rama. Revisá el prefijo en Configuración → Code.`);
  const padre = ubicacion ? path.join(resolverUbicacion(ubicacion), path.basename(info.raiz)) : path.join(info.raiz, '.claude', 'worktrees');
  const ruta = path.join(padre, corto);
  fs.mkdirSync(padre, { recursive: true });
  if (!ubicacion) {
    // Que las copias no aparezcan como archivos nuevos del proyecto. Es local: no toca .gitignore.
    const comun = await exigir(info.raiz, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    const excluir = path.join(comun, 'info', 'exclude');
    const previo = fs.existsSync(excluir) ? fs.readFileSync(excluir, 'utf8') : '';
    if (!previo.split(/\r?\n/).includes('/.claude/worktrees/')) {
      fs.mkdirSync(path.dirname(excluir), { recursive: true });
      fs.appendFileSync(excluir, `${previo && !previo.endsWith('\n') ? '\n' : ''}/.claude/worktrees/\n`);
    }
  }
  const desde = base || info.rama || 'HEAD';
  await exigir(info.raiz, ['worktree', 'add', '-b', rama, ruta, desde], { timeout: 180_000 });
  await copiarIncluidos(info.raiz, ruta).catch((error) => console.error('[Worktree]', error));
  const inicial = await exigir(ruta, ['rev-parse', 'HEAD']);
  const interna = path.relative(info.raiz, fs.realpathSync.native(carpeta));
  const trabajo = interna && !interna.startsWith('..') && !path.isAbsolute(interna) ? path.join(ruta, interna) : ruta;
  return { carpeta: fs.existsSync(trabajo) ? trabajo : ruta, arbol: { ruta, rama, raiz: info.raiz, base: info.rama === desde || info.ramas.includes(desde) ? desde : null, inicial } };
}

// Vuelve a poner la copia de una sesión archivada que se retoma.
async function restaurar(arbol) {
  await git(arbol.raiz, ['worktree', 'prune']);
  const existe = (await git(arbol.raiz, ['rev-parse', '--verify', `refs/heads/${arbol.rama}`])).ok;
  await exigir(arbol.raiz, ['worktree', 'add', ...(existe ? [arbol.ruta, arbol.rama] : ['-b', arbol.rama, arbol.ruta, arbol.inicial])], { timeout: 180_000 });
  await copiarIncluidos(arbol.raiz, arbol.ruta).catch((error) => console.error('[Worktree]', error));
}

async function sinConfirmar(carpeta) {
  return (await exigir(carpeta, ['status', '--porcelain'])).split('\n').filter(Boolean).map((linea) => linea.slice(3));
}

// Quita la copia solo si no se pierde trabajo. Nunca usa --force; la rama con commits propios queda.
async function quitar(arbol) {
  if (!fs.existsSync(arbol.ruta)) {
    await git(arbol.raiz, ['worktree', 'prune']);
    return { quitado: true };
  }
  const pendientes = await sinConfirmar(arbol.ruta);
  if (pendientes.length) return { quitado: false, motivo: `La copia de trabajo quedó en ${arbol.ruta} porque tiene cambios sin confirmar.` };
  const { ok, error } = await git(arbol.raiz, ['worktree', 'remove', arbol.ruta], { timeout: 120_000 });
  if (!ok) return { quitado: false, motivo: `La copia de trabajo quedó en ${arbol.ruta}: ${error.slice(0, 200)}` };
  // Sin commits propios, la rama no guarda nada.
  const punta = await git(arbol.raiz, ['rev-parse', '--verify', `refs/heads/${arbol.rama}`]);
  if (punta.ok && punta.salida === arbol.inicial) await git(arbol.raiz, ['branch', '-D', arbol.rama]);
  return { quitado: true };
}

module.exports = { correr, git, exigir, informacion, crear, quitar, restaurar, sinConfirmar, limpiarPrefijo, resolverUbicacion };
