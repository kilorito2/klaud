// Pruebas rápidas de uso, Control remoto y terminal, sin abrir la app ni usar la red.
// Uso: npm run unidad
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const base = mkdtempSync(join(tmpdir(), 'rusty-unidad-'));
const casa = join(base, 'home');
const datos = join(base, 'datos');
mkdirSync(casa);
mkdirSync(datos);
Object.assign(process.env, { USERPROFILE: casa, HOME: casa, RUSTY_CLAUDE_CODE_SCRIPT: join(raiz, 'scripts', 'fake-claude-cli.mjs') });
// Un Claude Code falso que se está cerrando puede retener su carpeta un momento.
after(async () => {
  for (let i = 0; i < 40; i += 1) {
    try { return rmSync(base, { recursive: true, force: true }); } catch { await new Promise((listo) => setTimeout(listo, 250)); }
  }
  return rmSync(base, { recursive: true, force: true });
});

// Los módulos piden `electron` solo para rutas y para saber si la app está empaquetada.
const cargar = Module._load;
Module._load = function cargarConDoble(nombre, ...resto) {
  if (nombre === 'electron') return { app: { isPackaged: false, getPath: () => base, getVersion: () => '0.0.0' }, dialog: {}, globalShortcut: {}, BrowserWindow: { getAllWindows: () => [] } };
  return cargar.call(this, nombre, ...resto);
};
const pedir = createRequire(import.meta.url);
const uso = pedir('../src/uso.js');
const remoto = pedir('../src/remoto.js');
const { abrirTerminal, escribirEnConsola } = pedir('../src/terminal.js');

const esperar = async (que, condicion, tope = 20_000) => {
  const limite = Date.now() + tope;
  while (!(await condicion())) {
    if (Date.now() > limite) throw new Error(`No ocurrió a tiempo: ${que}`);
    await new Promise((listo) => setTimeout(listo, 50));
  }
};
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe('uso del plan', () => {
  let avisos = 0;
  uso.iniciar(datos, { alCambiar: () => { avisos += 1; } });

  test('aviso con todas las ventanas', () => {
    assert.equal(uso.registrar({ rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.08, resetsAt: 10, status: 'allowed' } } } }), true);
    assert.equal(uso.ver().ventanas.five_hour.utilization, 0.08);
    assert.equal(avisos, 1);
  });
  test('aviso con una sola ventana, según el contrato público del SDK, conserva las demás', () => {
    assert.equal(uso.registrar({ rate_limit_info: { status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.8, resetsAt: 20 } }), true);
    const { ventanas } = uso.ver();
    assert.equal(ventanas.seven_day.utilization, 0.8);
    assert.equal(ventanas.seven_day.status, 'allowed_warning');
    assert.equal(ventanas.five_hour.utilization, 0.08);
  });
  test('ignora avisos sin datos o de sobreconsumo', () => {
    assert.equal(uso.registrar({ rate_limit_info: { status: 'allowed', rateLimitType: 'overage', utilization: 0.5 } }), false);
    assert.equal(uso.registrar({ rate_limit_info: { status: 'allowed' } }), false);
    assert.equal(uso.registrar(null), false);
  });
  test('la consulta convierte unidades y reemplaza lo anterior', () => {
    const { ventanas, porModelo, extra, fuente } = uso.registrarConsulta({
      rate_limits_available: true,
      rate_limits: {
        five_hour: { utilization: 3, resets_at: '2026-12-31T13:20:00+00:00' }, seven_day: null,
        seven_day_opus: { utilization: 100, resets_at: null },
        model_scoped: [{ display_name: 'Fable', utilization: 12, resets_at: null }],
        extra_usage: { is_enabled: true, utilization: 25 },
      },
    });
    assert.equal(fuente, 'consulta');
    assert.deepEqual([ventanas.five_hour.utilization, ventanas.five_hour.resetsAt], [0.03, Date.parse('2026-12-31T13:20:00Z') / 1000]);
    assert.equal(ventanas.seven_day, undefined, 'no arrastra una ventana que el plan ya no informa');
    assert.equal(ventanas.seven_day_opus.status, 'rejected');
    assert.deepEqual([porModelo[0].nombre, porModelo[0].utilization], ['Fable', 0.12]);
    assert.deepEqual(extra, { activo: true, usado: 0.25 });
  });
  test('respaldo: entiende el texto de /usage con su zona horaria', () => {
    const ahora = Date.parse('2026-12-31T12:00:00Z');
    const { ventanas, porModelo, fuente } = uso.registrarTexto([
      'You are currently using your subscription to power your Claude Code usage', '',
      'Current session: 34% used · 52m of 5h · resets Dec 31, 10:20am (America/Argentina/Buenos_Aires)',
      'Current week (all models): 10% used · day 1 of 7 · resets Jan 6, 2027, 5pm (America/Argentina/Buenos_Aires)',
      'Current week (Opus): 100% used · resets 3pm (Zona/Inventada)', 'Current week (Fable): 2.5% used',
    ].join('\n'), ahora);
    assert.equal(fuente, 'texto');
    assert.deepEqual([ventanas.five_hour.utilization, ventanas.five_hour.resetsAt], [0.34, Date.parse('2026-12-31T13:20:00Z') / 1000]);
    assert.deepEqual([ventanas.seven_day.utilization, ventanas.seven_day.resetsAt], [0.1, Date.parse('2027-01-06T20:00:00Z') / 1000]);
    assert.deepEqual([ventanas.seven_day_opus.status, ventanas.seven_day_opus.resetsAt], ['rejected', null], 'sin zona conocida no inventa la hora');
    assert.deepEqual([porModelo[0].nombre, porModelo[0].utilization], ['Fable', 0.025]);
    // Sin año, un reinicio de enero visto en diciembre es del año siguiente; sin día, es el próximo.
    const otro = uso.registrarTexto('Current session: 1% used · resets 9am (UTC)\nCurrent week (all models): 1% used · resets Jan 2, 9am (UTC)', ahora).ventanas;
    assert.equal(otro.five_hour.resetsAt, Date.parse('2027-01-01T09:00:00Z') / 1000);
    assert.equal(otro.seven_day.resetsAt, Date.parse('2027-01-02T09:00:00Z') / 1000);
  });
  test('respaldo: un texto desconocido no pisa lo guardado', () => {
    const antes = uso.ver();
    assert.throws(() => uso.registrarTexto('Usage is unavailable'), /formato conocido/);
    assert.deepEqual(uso.ver(), antes);
  });
  test('una consulta fallida no borra ni inventa datos', () => {
    const antes = uso.ver();
    assert.throws(() => uso.registrarConsulta({ rate_limits_available: true, rate_limits: null }), /no devolvió los límites/);
    assert.throws(() => uso.registrarConsulta({ rate_limits_available: false, rate_limits: null }), /no tiene límites de plan/);
    assert.deepEqual(uso.ver(), antes);
  });
  test('al cerrar sesión se borran los límites, también del disco', () => {
    assert.ok(existsSync(join(datos, 'uso.json')));
    uso.limpiar();
    assert.equal(uso.ver(), null);
    assert.equal(existsSync(join(datos, 'uso.json')), false);
  });
});

describe('control remoto', () => {
  const carpeta = join(base, 'proyecto');
  mkdirSync(carpeta);
  writeFileSync(join(casa, '.claude.json'), JSON.stringify({ projects: { [carpeta]: { hasTrustDialogAccepted: true } } }));

  test('--continue nunca va con --spawn ni --capacity', () => {
    for (const modo of ['same-dir', 'worktree', 'session']) {
      const args = remoto.argumentos({ modo, capacidad: 4, permiso: 'auto', nombre: 'x', continuar: true });
      assert.deepEqual(args, ['remote-control', '--name', 'x', '--permission-mode', 'auto', '--continue']);
    }
    assert.equal(remoto.argumentos({ modo: 'session', capacidad: 4 }).includes('--capacity'), false);
  });
  test('confiar una carpeta alcanza a las de adentro, y a ninguna otra', () => {
    const interna = join(carpeta, 'a', 'b');
    mkdirSync(interna, { recursive: true });
    mkdirSync(`${carpeta}-otra`);
    assert.equal(remoto.confianza(interna), true);
    assert.equal(remoto.confianza(`${carpeta}-otra`), false);
    assert.equal(remoto.confianza(base), false);
  });
  test('los errores de la CLI se explican', () => {
    assert.match(remoto.explicarFallo('Error: You must be logged in to use Remote Control.'), /Iniciá sesión/);
    assert.equal(remoto.explicarFallo('Error: algo nuevo'), 'algo nuevo');
  });
  test('solo cuenta como activa una sesión viva, y al salir no queda ningún servidor', async () => {
    mkdirSync(join(casa, '.claude', 'sessions'), { recursive: true });
    const sesion = (extra) => JSON.stringify({ pid: process.pid, bridgeSessionId: 'session_x', cwd: carpeta, startedAt: Date.now(), ...extra });
    writeFileSync(join(casa, '.claude', 'sessions', 'vieja.json'), sesion({ bridgeSessionId: 'session_vieja', startedAt: 1_000 }));
    writeFileSync(join(casa, '.claude', 'sessions', 'viva.json'), sesion({ bridgeSessionId: 'session_viva' }));
    remoto.iniciar({ rutaDatos: datos, avisar: () => {}, avisarCambio: () => {} });
    assert.deepEqual(remoto.ver().sesiones.map((s) => s.bridgeSessionId), ['session_viva']);

    const { pid } = remoto.iniciarServidor({ carpeta, modo: 'same-dir', capacidad: 2, permiso: 'plan' });
    await esperar('servidor conectado', () => remoto.ver().servidores[0].estado === 'conectado');
    assert.equal(remoto.ver().sesiones.length, 2);
    await remoto.cerrar();
    assert.equal(vivo(pid), false, 'cerrar() debe esperar a que el servidor termine');
    assert.deepEqual(remoto.ver().sesiones.map((s) => s.bridgeSessionId), ['session_viva']);
  });
});

test('la terminal se abre con entrada y salida propias, aun con rutas raras', { skip: process.platform !== 'win32' }, async () => {
  const carpeta = join(base, "it's a & b (100%) ñ");
  mkdirSync(carpeta);
  const guion = join(carpeta, 'sonda.ps1');
  writeFileSync(guion, "\"$([Console]::IsInputRedirected) $([Console]::IsOutputRedirected) $((Get-Location).Path)\" | Set-Content -Encoding utf8 -LiteralPath 'salida.txt'\n");
  await abrirTerminal({ exe: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', guion], carpeta, mantener: false });
  const salida = join(carpeta, 'salida.txt');
  // Mientras PowerShell lo escribe, Windows no deja leerlo: se vuelve a intentar.
  const leido = () => { try { return readFileSync(salida, 'utf8').replace(/^\uFEFF/, '').trim(); } catch (error) { if (['ENOENT', 'EBUSY', 'EPERM'].includes(error.code)) return ''; throw error; } };
  let texto = '';
  await esperar('la consola ejecutó el comando', () => { texto = leido(); return texto.length > 0; }, 30_000);
  assert.equal(texto, `False False ${carpeta}`);
});

test('escribe en una consola ya abierta, sin alterar el texto', { skip: process.platform !== 'win32' }, async () => {
  const guion = join(base, 'lector.cjs');
  const salida = join(base, 'leido.json');
  const pid = join(base, 'lector.pid');
  // Lee tecla a tecla, como Claude Code, hasta que llega Enter.
  writeFileSync(guion, `const fs = require('fs'); let t = ''; process.stdin.setRawMode(true); process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { t += d; if (t.endsWith('\\r')) { fs.writeFileSync(process.argv[2], JSON.stringify(t)); process.exit(0); } });
setTimeout(() => process.exit(1), 25000); fs.writeFileSync(process.argv[3], String(process.pid));`);
  await abrirTerminal({ exe: process.execPath, args: [guion, salida, pid], carpeta: base, mantener: false });
  await esperar('lector listo', () => existsSync(pid) && readFileSync(pid, 'utf8').length > 0);
  const texto = `Primera línea: ñandú "comillas" $HOME %PATH% 😀\n${'relleno largo ñ '.repeat(40)}\núltima`;
  await escribirEnConsola(Number(readFileSync(pid, 'utf8')), { texto, tecla: 'enter', apartar: true });
  await esperar('texto recibido', () => existsSync(salida) && readFileSync(salida, 'utf8').endsWith('"'));
  assert.equal(JSON.parse(readFileSync(salida, 'utf8')).replace(/\u001b\[20[01]~/g, ''), `\u0013${texto}\r`, 'Ctrl+S, texto intacto y Enter');
  await assert.rejects(escribirEnConsola(999_999, { texto: 'x' }), /No se pudo escribir en la terminal/);
});

describe('opciones', () => {
  const { enSilencio } = pedir('../src/avisos.js');
  const { crearTraductor } = pedir('../src/renderer/idiomas/motor.mjs');
  const en = pedir('../src/renderer/idiomas/en.json');

  test('las horas de silencio que cruzan la medianoche son del día en que empezaron', () => {
    const viernes = { silencioActivo: true, silencioDesde: '22:00', silencioHasta: '08:00', silencioDias: [5] };
    const a = (texto) => enSilencio(viernes, new Date(texto));
    assert.equal(a('2026-10-02T21:59:00'), false); // viernes
    assert.equal(a('2026-10-02T22:00:00'), true);
    assert.equal(a('2026-10-03T07:59:00'), true); // madrugada del sábado
    assert.equal(a('2026-10-03T08:00:00'), false);
    assert.equal(a('2026-10-02T03:00:00'), false); // esa madrugada es del jueves
    assert.equal(enSilencio({ ...viernes, silencioActivo: false }, new Date('2026-10-02T23:00:00')), false);
  });

  test('importar historiales de Claude Code suelta la app entre uno y otro', async () => {
    const codigo = pedir('../src/codigo.js');
    const proyecto = join(base, 'importar');
    const historiales = join(casa, '.claude', 'projects', 'importar');
    for (const carpeta of [proyecto, historiales, join(base, 'datos', 'codigo')]) mkdirSync(carpeta, { recursive: true });
    const relleno = 'x'.repeat(2000);
    for (let i = 0; i < 12; i += 1) {
      const sessionId = `00000000-0000-4000-8000-0000000000${10 + i}`;
      const linea = (n) => JSON.stringify({ type: 'user', sessionId, cwd: proyecto, timestamp: '2026-10-01T10:00:00Z', message: { role: 'user', content: `pedido ${n} ${relleno}` } });
      writeFileSync(join(historiales, `${sessionId}.jsonl`), Array.from({ length: 1500 }, (_, n) => linea(n)).join('\n'));
    }
    codigo.iniciar({ avisar: () => {}, avisarCambio: () => {} });
    let latidos = 0;
    const reloj = setInterval(() => { latidos += 1; }, 5);
    reloj.unref();
    const ids = await codigo.importarTodasCli({ saltar: new Set(['00000000-0000-4000-8000-000000000010']) });
    clearInterval(reloj);
    assert.equal(ids.length, 11);
    assert.ok(latidos >= 10, `solo hubo ${latidos} respiros`);
    assert.equal((await codigo.importarTodasCli({ saltar: new Set(['00000000-0000-4000-8000-000000000010']) })).length, 0);
  });

  test('compara versiones', () => {
    const { comparar } = pedir('../src/actualizador.js');
    assert.equal(comparar('1.10.0', '1.9.9'), 1);
    assert.equal(comparar('1.0.0-beta', '1.0.0'), -1);
    assert.equal(comparar('v2.0.0', '2.0.0'), 0);
    assert.throws(() => comparar('última', '1.0.0'));
  });

  test('traduce textos exactos, con huecos y con cantidades, y deja igual lo que no conoce', () => {
    const t = crearTraductor(en);
    assert.equal(t(' Configuración '), ' Settings ');
    assert.equal(t('Importé 1 sesión de Claude Code.'), 'Imported 1 Claude Code session.');
    assert.equal(t('Importé 3 sesiones de Claude Code.'), 'Imported 3 Claude Code sessions.');
    assert.equal(t('Última ejecución: recién'), 'Last run: just now');
    assert.equal(t('Falló la tarea: x', { patrones: false }), 'Falló la tarea: x');
    assert.equal(t('Mi receta de pan'), 'Mi receta de pan');
    assert.equal(crearTraductor({}, { marcaPropia: true })('Acerca de Claude'), 'Acerca de Clawst');
  });

  test('cada traducción usa solo los huecos de su texto', () => {
    for (const [original, traducido] of Object.entries(en)) {
      const huecos = new Set([...original.matchAll(/\{(\d+)\}/g)].map((m) => m[1]));
      for (const [, numero] of traducido.matchAll(/\{(\d+)/g)) assert.ok(huecos.has(numero), original);
    }
  });
});

/* ---------- Worktrees, pull requests, navegador, Chrome y computadora ---------- */

const git = (carpeta, ...args) => execFileSync('git', ['-C', carpeta, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
// Repositorio con un remoto local: nada sale de esta computadora.
function repositorio(nombre) {
  const carpeta = join(base, nombre);
  const remota = join(base, `${nombre}.git`);
  mkdirSync(join(carpeta, 'web'), { recursive: true });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remota]);
  execFileSync('git', ['init', '-q', '-b', 'main', carpeta]);
  for (const [clave, valor] of [['user.name', 'Prueba'], ['user.email', 'prueba@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git(carpeta, 'config', clave, valor);
  writeFileSync(join(carpeta, 'nota.txt'), 'uno\n');
  writeFileSync(join(carpeta, 'web', 'index.html'), 'hola\n');
  writeFileSync(join(carpeta, '.gitignore'), '.env\nsecreto.txt\n');
  writeFileSync(join(carpeta, '.worktreeinclude'), '.env\nnota.txt\n');
  writeFileSync(join(carpeta, '.env'), 'CLAVE=1\n');
  writeFileSync(join(carpeta, 'secreto.txt'), 'no copiar\n');
  git(carpeta, 'add', '-A');
  git(carpeta, 'commit', '-q', '-m', 'Inicio');
  git(carpeta, 'remote', 'add', 'origin', remota);
  git(carpeta, 'push', '-q', '-u', 'origin', 'main');
  return carpeta;
}

describe('worktrees', () => {
  const arboles = pedir('../src/arboles.js');
  test('informa por qué una carpeta no sirve', async () => {
    const suelta = join(base, 'suelta');
    mkdirSync(suelta);
    assert.equal((await arboles.informacion(suelta)).repo, false);
    execFileSync('git', ['init', '-q', suelta]);
    assert.match((await arboles.informacion(suelta)).motivo, /ningún commit/);
  });
  test('crea la copia con su rama, lleva solo lo pedido y no ensucia el proyecto', async () => {
    const repo = repositorio('uno');
    const { carpeta, arbol } = await arboles.crear({ carpeta: join(repo, 'web'), nombre: 'Arreglá el botón «Más»', prefijo: 'claude/' });
    assert.match(arbol.rama, /^claude\/arregla-el-boton-mas-[0-9a-f]{4}$/);
    assert.equal(carpeta, join(arbol.ruta, 'web'));
    assert.equal(readFileSync(join(arbol.ruta, '.env'), 'utf8'), 'CLAVE=1\n');
    assert.equal(existsSync(join(arbol.ruta, 'secreto.txt')), false);
    assert.equal(git(repo, 'status', '--porcelain'), '');
    assert.equal(git(arbol.ruta, 'status', '--porcelain'), '');
  });
  test('no borra una copia con trabajo sin confirmar, ni una rama con commits', async () => {
    const repo = repositorio('dos');
    const { arbol } = await arboles.crear({ carpeta: repo, nombre: 'x', prefijo: '', ubicacion: join(base, 'copias') });
    assert.ok(arbol.ruta.startsWith(join(base, 'copias', 'dos')));
    writeFileSync(join(arbol.ruta, 'nuevo.txt'), 'trabajo\n');
    const intento = await arboles.quitar(arbol);
    assert.equal(intento.quitado, false);
    assert.match(intento.motivo, /sin confirmar/);
    assert.ok(existsSync(join(arbol.ruta, 'nuevo.txt')));
    git(arbol.ruta, 'add', '-A');
    git(arbol.ruta, 'commit', '-q', '-m', 'Trabajo');
    assert.equal((await arboles.quitar(arbol)).quitado, true);
    assert.equal(existsSync(arbol.ruta), false);
    assert.ok(git(repo, 'branch', '--list', arbol.rama));
    await arboles.restaurar(arbol);
    assert.ok(existsSync(join(arbol.ruta, 'nuevo.txt')));
  });
  test('sin commits propios se lleva también la rama', async () => {
    const repo = repositorio('tres');
    const { arbol } = await arboles.crear({ carpeta: repo, nombre: 'y', prefijo: 'claude/' });
    assert.equal((await arboles.quitar(arbol)).quitado, true);
    assert.equal(git(repo, 'branch', '--list', arbol.rama), '');
  });
  test('rechaza ramas de partida y prefijos que no sirven', async () => {
    const repo = repositorio('cuatro');
    await assert.rejects(arboles.crear({ carpeta: repo, nombre: 'z', base: '--orphan', prefijo: '' }), /No existe la rama/);
    assert.equal(arboles.limpiarPrefijo(' -/mi equipo/'), 'mi-equipo/');
  });
});

describe('pull requests', () => {
  process.env.RUSTY_GH_SCRIPT = join(raiz, 'scripts', 'fake-gh.mjs');
  const arboles = pedir('../src/arboles.js');
  const pr = pedir('../src/pr.js');
  const entregas = pedir('../src/entregas.js');
  const estadoGh = (cambiar) => {
    const archivo = join(casa, 'gh.json');
    const estado = JSON.parse(readFileSync(archivo, 'utf8'));
    if (cambiar) { cambiar(estado); writeFileSync(archivo, JSON.stringify(estado)); }
    return estado;
  };
  const prefs = { prAuto: true, prCorregir: true, prUnir: true, prArchivar: true };
  const enviados = [];
  const archivadas = [];
  let sesiones = [];
  // Al empezar este grupo: el módulo de Código, que otra prueba usa, registra lo suyo.
  before(() => entregas.iniciar({
    sesiones: () => sesiones, guardar: () => {}, preferencias: () => prefs, ocupada: () => false, avisar: () => {},
    enviar: async (pedido) => enviados.push(pedido), archivar: async (sesion) => { sesion.archivada = true; archivadas.push(sesion.id); },
  }));
  after(() => entregas.cerrar());
  const nueva = async (nombre) => {
    const { carpeta, arbol } = await arboles.crear({ carpeta: repositorio(nombre), nombre, prefijo: 'claude/' });
    return { id: nombre, titulo: `Título de ${nombre}`, carpeta, arbol, mensajes: [{ rol: 'user', texto: 'cambiá la nota' }] };
  };
  const listo = { fin: 'listo', bloques: [{ t: 'texto', texto: 'Cambié la nota.' }] };

  test('resume las comprobaciones: esperar gana a fallar, y sin datos no inventa', () => {
    assert.equal(pr.resumirChecks([{ name: 'a', conclusion: 'FAILURE' }, { name: 'b', status: 'IN_PROGRESS' }]).estado, 'pendiente');
    assert.equal(pr.resumirChecks([{ name: 'a', conclusion: 'FAILURE' }, { name: 'b', conclusion: 'SUCCESS' }]).estado, 'falla');
    assert.equal(pr.resumirChecks([{ context: 'a', state: 'SUCCESS' }]).estado, 'bien');
    assert.equal(pr.resumirChecks([]).estado, 'ninguna');
  });
  test('automático: abre el pull request, corrige lo que falla y archiva al unirse', async () => {
    const sesion = await nueva('auto');
    sesiones = [sesion];
    await entregas.alTerminar(sesion, listo);
    assert.equal(sesion.pr ?? null, null, 'sin cambios no hay pull request');
    writeFileSync(join(sesion.carpeta, 'nota.txt'), 'dos\n');
    await entregas.alTerminar(sesion, { ...listo, fin: 'error' });
    assert.equal(sesion.pr ?? null, null, 'si la respuesta falló no se publica');
    await entregas.alTerminar(sesion, listo);
    assert.equal(sesion.pr.error, null);
    assert.equal(sesion.pr.estado, 'OPEN');
    assert.equal(sesion.pr.unir, true);
    assert.equal(git(sesion.carpeta, 'status', '--porcelain'), '');
    const { rama } = sesion.arbol;
    assert.equal(estadoGh().prs[rama].cuerpo, 'Cambié la nota.');
    assert.equal(estadoGh().prs[rama].baseRefName, 'main');

    const fallado = git(sesion.carpeta, 'rev-parse', 'HEAD');
    estadoGh((e) => { Object.assign(e.prs[rama], { statusCheckRollup: [{ name: 'pruebas', conclusion: 'FAILURE', detailsUrl: 'https://github.com/prueba/proyecto/actions/runs/123/job/4' }], arreglaEn: fallado }); });
    await entregas.revisarTodo();
    await entregas.revisarTodo();
    assert.equal(enviados.length, 1, 'un solo intento por commit');
    assert.match(enviados[0].texto, /se esperaba 2 y llegó 3/);
    writeFileSync(join(sesion.carpeta, 'nota.txt'), 'tres\n');
    await entregas.alTerminar(sesion, listo);
    assert.equal(sesion.pr.comprobaciones, 'bien');
    assert.equal(git(sesion.carpeta, 'log', '-1', '--format=%s'), 'Corregir las comprobaciones que fallaban');

    estadoGh((e) => { e.prs[rama].state = 'MERGED'; });
    await entregas.revisarTodo();
    assert.deepEqual(archivadas, ['auto']);
  });
  test('a mano: muestra qué se publica y no toca la rama principal', async () => {
    const sesion = await nueva('mano');
    writeFileSync(join(sesion.carpeta, 'extra.txt'), 'x\n');
    const plan = await entregas.atender(sesion, { accion: 'preparar' });
    assert.deepEqual([plan.repositorio, plan.base, plan.pendientes], ['prueba/proyecto', 'main', ['extra.txt']]);
    await assert.rejects(entregas.atender(sesion, { accion: 'crear', titulo: 'X' }), /No hay commits/);
    await entregas.atender(sesion, { accion: 'crear', titulo: 'X', borrador: true, confirmar: true });
    assert.equal(sesion.pr.borrador, true);
    assert.equal(sesion.pr.unir, false, 'un borrador no se une solo');
    await assert.rejects(pr.preparar(sesion.arbol.raiz, null), /rama principal/);
  });
  test('sin worktree nunca actúa solo', async () => {
    const carpeta = repositorio('directa');
    git(carpeta, 'switch', '-q', '-c', 'otra');
    writeFileSync(join(carpeta, 'nota.txt'), 'dos\n');
    const sesion = { id: 'directa', titulo: 'x', carpeta, mensajes: [] };
    await entregas.alTerminar(sesion, listo);
    assert.equal(sesion.pr, undefined);
    assert.notEqual(git(carpeta, 'status', '--porcelain'), '');
  });
});

describe('navegador, Chrome y computadora', () => {
  const navegador = pedir('../src/navegador.js');
  const chrome = pedir('../src/chrome.js');
  const pc = pedir('../src/computadora.js');
  test('sitios permitidos: incluye subdominios, no parecidos ni dominios enteros', () => {
    const lista = navegador.normalizarSitios(['https://Example.com/x', '*.github.com', 'com', 'exa mple.com', 'example.com']);
    assert.deepEqual(lista, ['example.com', 'github.com']);
    assert.equal(navegador.enLista('docs.example.com', lista), true);
    assert.equal(navegador.enLista('malexample.com', lista), false);
    assert.equal(navegador.enLista('example.com.malo.net', lista), false);
    assert.equal(navegador.esLocal('localhost'), true);
    assert.equal(navegador.esLocal('localhost.malo.net'), false);
    assert.equal(navegador.esLocal('127.0.0.1.malo.net'), false);
  });
  test('detecta la extensión de Claude y si está vieja', () => {
    const perfil = join(base, 'chrome');
    assert.equal(chrome.detectar([['Chrome', perfil]]).instalada, false);
    const extension = join(perfil, 'Default', 'Extensions', 'fcoeoabgfenejglbffodgkkbkcdhcgfn');
    mkdirSync(join(extension, '1.0.9_0'), { recursive: true });
    assert.equal(chrome.detectar([['Chrome', perfil]]).vieja, true);
    mkdirSync(join(extension, '1.0.40_0'));
    assert.deepEqual(chrome.detectar([['Chrome', perfil]]).navegadores, ['Chrome']);
    assert.equal(chrome.detectar([['Chrome', perfil]]).vieja, false);
  });
  test('la captura tapa lo que no se aprobó, respetando qué ventana está adelante', () => {
    const [ancho, alto] = [4, 2];
    const pixeles = Buffer.alloc(ancho * alto * 4, 0xee);
    const ventanas = [{ x: 1, y: 0, ancho: 1, alto: 2, ok: false }, { x: 0, y: 0, ancho: 3, alto: 1, ok: true }];
    const salida = pc.tapar(pixeles, ancho, alto, ventanas, (v) => v.ok);
    const ver = Array.from({ length: 8 }, (_, i) => (salida.readUInt32LE(i * 4) === 0xeeeeeeee ? 'V' : '-')).join('');
    assert.equal(ver, 'V-V-----');
  });
  test('teclas y niveles por aplicación', () => {
    assert.deepEqual(pc.leerTeclas('ctrl+S'), [17, 83]);
    for (const mala of ['win+r', 'alt+tab', 'ctrl+shift+esc', 'ctrl+ñ', '']) assert.throws(() => pc.leerTeclas(mala));
    assert.deepEqual(['chrome', 'windowsterminal', 'notepad', 'bitwarden'].map(pc.nivel), ['ver', 'clic', 'todo', 'nunca']);
    assert.equal(pc.nombrePrograma(' Notepad.EXE '), 'notepad');
  });
  test('el ayudante de Windows responde (solo mira)', { skip: process.platform !== 'win32' }, async () => {
    const ventanas = await pc.pedir('ventanas');
    assert.ok(Array.isArray(ventanas) && ventanas.every((v) => 'programa' in v && v.ancho > 0));
    pc.cerrar();
  });
});

/* ---------- Artefactos ---------- */

const artefactosChat = pedir('../src/artefactos-chat.js');
let numeroUso = 0;
const respuesta = (llamadas, extra = {}) => ({
  rol: 'assistant', ...extra,
  api: llamadas.flatMap(([name, input, falla]) => {
    const id = `uso${++numeroUso}`;
    return [{ role: 'assistant', content: [{ type: 'tool_use', id, name, input }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok', is_error: Boolean(falla) }] }];
  }),
});
const deRusty = (identificador, contenido) => ['crear_artefacto', { identificador, titulo: 'T', tipo: 'html', contenido }];

describe('artefactos de una conversación', () => {
  test('crear, editar y rehacer dejan una versión cada uno', () => {
    const r = artefactosChat.recorrer([
      respuesta([deRusty('a', 'uno dos')]),
      respuesta([['editar_artefacto', { identificador: 'a', cambios: [{ buscar: 'dos', reemplazo: '$& tres' }] }], ['editar_artefacto', { identificador: 'a', cambios: [] }, true]]),
      respuesta([deRusty('a', 'final')]),
    ]);
    assert.deepEqual(r.versiones.get('a').map(({ contenido }) => contenido), ['uno dos', 'uno $& tres', 'final']);
  });

  test('una edición ambigua o que no coincide se rechaza', () => {
    assert.throws(() => artefactosChat.reemplazar('a a', [{ buscar: 'a', reemplazo: 'b' }]), /2 veces/);
    assert.throws(() => artefactosChat.reemplazar('a', [{ buscar: 'z', reemplazo: 'b' }]), /No encontré/);
  });

  test('si la persona lo había cambiado a mano, vale la edición guardada', () => {
    const r = artefactosChat.recorrer([
      respuesta([deRusty('a', 'x')]),
      respuesta([['editar_artefacto', { identificador: 'a', cambios: [{ buscar: 'a mano', reemplazo: 'y' }] }]], { ediciones: { 0: { identificador: 'a', titulo: 'T', tipo: 'html', contenido: 'y' } } }),
    ]);
    assert.equal(r.actuales.get('a').contenido, 'y');
  });

  test('entiende los artefactos y archivos de claude.ai', () => {
    const r = artefactosChat.recorrer([respuesta([
      ['artifacts', { command: 'create', id: 'c', type: 'application/vnd.ant.react', title: 'Comp', content: 'v1' }],
      ['artifacts', { command: 'update', id: 'c', old_str: 'v1', new_str: 'v2' }],
      ['artifacts', { command: 'update', id: 'c', old_str: 'no está', new_str: '-' }],
      ['create_file', { path: '/mnt/outputs/informe.md', file_text: '# Hola' }],
      ['create_file', { path: '/home/paso.py', file_text: 'print()' }],
      ['create_file', { path: '/src/Pieza.jsx', file_text: 'const Pieza = ({ a }) => a;\nexport default Pieza;' }],
      ['create_file', { path: '/src/Sola.jsx', file_text: 'export default function Sola() { return 1; }' }],
      ['str_replace', { path: '/mnt/outputs/informe.md', old_str: 'Hola', new_str: 'Chau' }],
    ])]);
    assert.deepEqual([...r.actuales.values()].map(({ titulo, tipo, contenido }) => [titulo, tipo, contenido]), [['Comp', 'react', 'v2'], ['informe.md', 'markdown', '# Chau'], ['Pieza.jsx', 'codigo', 'const Pieza = ({ a }) => a;\nexport default Pieza;'], ['Sola.jsx', 'react', 'export default function Sola() { return 1; }']]);
  });
});

describe('biblioteca de artefactos', () => {
  const almacen = pedir('../src/datos.js');
  before(() => almacen.iniciar());
  const chat = { id: 'chat-imp', origen: 'claude-export', modificado: 5, mensajes: [respuesta([['artifacts', { command: 'create', id: 'x', type: 'text/html', title: 'Viejo', content: '<b>1</b>' }]])] };

  test('recupera los del export una sola vez y suma versiones nuevas', () => {
    almacen.chats.set(chat.id, chat);
    assert.equal(almacen.recuperarArtefactos(artefactosChat.recorrer), 1);
    assert.equal(almacen.recuperarArtefactos(artefactosChat.recorrer), 0);
    chat.mensajes.push(respuesta([['artifacts', { command: 'rewrite', id: 'x', content: '<b>2</b>' }]]));
    assert.equal(almacen.recuperarArtefactos(artefactosChat.recorrer), 1);
    assert.deepEqual(almacen.artefactos.get('chat-imp:x').versiones.map(({ contenido }) => contenido), ['<b>1</b>', '<b>2</b>']);
    almacen.eliminarArtefacto('chat-imp:x');
    assert.equal(almacen.recuperarArtefactos(artefactosChat.recorrer), 0, 'lo eliminado no vuelve');
    almacen.chats.delete(chat.id);
  });

  test('versiones con tope, cambios a mano y datos guardados', () => {
    const propio = { id: 'propio' };
    for (let i = 1; i <= 35; i += 1) almacen.guardarArtefacto(propio, { identificador: 'p', titulo: 'P', tipo: 'html', contenido: `v${i}` });
    const id = 'propio:p';
    assert.equal(almacen.artefactos.get(id).versiones.length, 30);
    assert.equal(almacen.cambiarArtefacto(id, { contenido: 'a mano' }).versiones.at(-1).propia, true);
    assert.throws(() => almacen.cambiarArtefacto(id, { contenido: ' ' }), /vacío/);
    almacen.escribirGuardado(id, { local: { k: '1' } });
    assert.equal(almacen.leerGuardado(id).local.k, '1');
    assert.throws(() => almacen.escribirGuardado(id, { datos: { k: 'x'.repeat(5_000_001) } }), /5 MB/);
    almacen.eliminarArtefacto(id);
    assert.equal(almacen.leerGuardado(id), null);
  });
});

/* ---------- Claude Duet ---------- */

describe('Claude Duet', () => {
  const duet = pedir('../src/duet.js');
  const enviados = [];
  let error = null;
  let silencio = false;
  let conConectores = true;
  const carpeta = join(base, 'duet');
  const usar = (nombre, entrada) => duet.HERRAMIENTAS.find(({ name }) => name === nombre).atender(entrada);
  before(() => {
    mkdirSync(carpeta);
    duet.iniciar({
      ruta: carpeta, latido: 3_600_000, crearChat: () => 'c1', existe: () => true, borrarChat: () => {}, ocupado: () => false,
      hayConectores: () => conConectores, enSilencio: () => silencio, avisarCambio: () => {},
      enviar: async (mensaje) => { enviados.push(mensaje.clase); return { error }; },
    });
  });
  after(() => duet.cerrar());
  const hoyA = (horas, dias = 0) => { const f = new Date(); f.setDate(f.getDate() + dias); return f.setHours(horas, 0, 0, 0); };

  test('apagado no hace nada y recién activado no interrumpe', () => {
    assert.equal(duet.pendiente(hoyA(9, 1)), null);
    duet.activar();
    assert.equal(duet.pendiente(), null);
  });

  test('el resumen sale una vez por día, a su hora, y las revisiones después', async () => {
    assert.equal(await duet.revisar(hoyA(9, 1)), 'resumen');
    assert.equal(await duet.revisar(hoyA(10, 1)), null);
    assert.equal(await duet.revisar(hoyA(13, 1)), 'revision');
    duet.cambiar({ resumen: { activo: false } });
    assert.equal(duet.pendiente(hoyA(14, 1)), null);
  });

  test('sin conectores ni tareas la revisión no gasta', async () => {
    conConectores = false;
    const antes = enviados.length;
    assert.equal(await duet.revisar(hoyA(18, 1)), null);
    assert.equal(enviados.length, antes);
    conConectores = true;
  });

  test('las horas de silencio y la pausa se respetan', () => {
    silencio = true;
    assert.equal(duet.pendiente(hoyA(23, 1)), null);
    silencio = false;
    duet.cambiar({ pausado: true });
    assert.equal(duet.pendiente(hoyA(23, 1)), null);
    duet.cambiar({ pausado: false });
    assert.equal(duet.pendiente(hoyA(23, 1)).clase, 'revision');
  });

  test('un recordatorio que falla se reintenta y mantiene su horario', async () => {
    const cuando = hoyA(8, 3);
    usar('duet_recordatorio', { texto: 'Regar', cuando: new Date(cuando - new Date(cuando).getTimezoneOffset() * 60_000).toISOString().slice(0, 16), repetir: 'diaria' });
    error = 'sin red';
    assert.equal(await duet.revisar(cuando + 1000), 'recordatorio');
    assert.equal(duet.ver().recordatorios[0].avisado, true);
    assert.equal(duet.ver().ultimoError, 'sin red');
    error = null;
    assert.equal(await duet.revisar(cuando + 31 * 60_000), 'recordatorio');
    assert.equal(duet.ver().recordatorios[0].cuando, hoyA(8, 4));
    assert.equal(duet.ver().recordatorios[0].avisado, undefined);
  });

  test('solo la persona da una tarea por hecha', () => {
    usar('duet_tarea', { titulo: 'Llamar', estado: 'espera' });
    const { id } = duet.ver().tareas[0];
    assert.throws(() => usar('duet_tarea', { id, estado: 'hecha' }), /Solo el usuario/);
    duet.tarea({ id, estado: 'hecha' });
    assert.equal(duet.ver().tareas[0].estado, 'hecha');
  });

  test('el día 31 no se corre en los meses cortos', () => {
    const dias = (n) => new Date(duet.siguiente(new Date(2027, 0, 31, 9).getTime(), 'mensual', new Date(2027, n, 15).getTime())).getDate();
    assert.deepEqual([dias(1), dias(2), dias(3)], [28, 31, 30]);
  });

  test('NADA se reconoce solo cuando es toda la respuesta', () => {
    assert.ok(duet.esNada(' **NADA.** '));
    assert.ok(!duet.esNada('Nada nuevo en el correo, pero vence la factura.'));
  });

  test('canales y grupos: se crean, se agrupan y al borrar el grupo quedan sueltos', () => {
    duet.grupo({ nombre: 'Trabajo' });
    const [{ id: grupo }] = duet.ver().grupos;
    duet.canal({ nombre: 'Sitio', grupo });
    const [canal] = duet.ver().canales;
    assert.deepEqual([canal.nombre, canal.grupo, canal.chat], ['Sitio', grupo, 'c1']);
    assert.match(duet.contexto({ chat: canal.chat }), /canal «Sitio»/);
    duet.canal({ id: canal.id, nombre: 'Sitio web' });
    duet.grupo({ id: grupo, borrar: true });
    assert.deepEqual([duet.ver().canales[0].nombre, duet.ver().canales[0].grupo], ['Sitio web', null]);
    duet.canal({ id: canal.id, borrar: true });
    assert.equal(duet.ver().canales.length, 0);
    assert.throws(() => duet.canal({ nombre: '  ' }), /nombre/);
  });

  test('un recordatorio a mano se crea, se cambia y no acepta fechas pasadas', () => {
    duet.recordatorio({ texto: 'Pagar', cuando: new Date(Date.now() + 3_600_000).toISOString() });
    const { id } = duet.ver().recordatorios.at(-1);
    duet.recordatorio({ id, repetir: 'semanal' });
    assert.deepEqual([duet.ver().recordatorios.at(-1).texto, duet.ver().recordatorios.at(-1).repetir], ['Pagar', 'semanal']);
    assert.throws(() => duet.recordatorio({ texto: 'Ayer', cuando: new Date(Date.now() - 1000).toISOString() }), /ya pasó/);
  });

  test('sugerir cuenta solo lo nuevo, informa el error y no queda trabado', async () => {
    assert.deepEqual(await duet.sugerir(), { nuevas: 0 });
    error = 'sin red';
    await assert.rejects(duet.sugerir(), /sin red/);
    error = null;
    assert.equal(duet.ver().trabajando, null);
  });

  test('apagar borra todo', () => {
    duet.apagar();
    assert.deepEqual([duet.ver().activo, duet.ver().tareas.length, duet.ver().recordatorios.length], [false, 0, 0]);
  });
});

describe('plugins y ejemplos', () => {
  const plugins = pedir('../src/plugins.js');
  const galeria = pedir('../src/galeria.js');

  test('el encabezado de una Skill se lee en una o varias líneas, con o sin comillas', () => {
    const archivo = join(base, 'SKILL.md');
    const leer = (texto) => { writeFileSync(archivo, texto); return plugins.encabezado(archivo); };
    assert.deepEqual(leer('---\nname: uno\ndescription: "Hace: algo"\n---\nname: otro'), { nombre: 'uno', descripcion: 'Hace: algo' });
    assert.equal(leer('---\r\nname: dos\r\ndescription: >-\r\n  Primera\r\n  segunda\r\nlicense: MIT\r\n---\r\n').descripcion.replace(/\s+/g, ' '), 'Primera segunda');
    assert.deepEqual(leer('sin encabezado'), { nombre: '', descripcion: '' });
  });

  test('un cambio pedido mientras se lee el catálogo se ve apenas termina', async () => {
    const [, despues] = await Promise.all([plugins.ver(), plugins.cambiar({ id: 'code-tests@tienda', accion: 'instalar' })]);
    assert.ok(despues.instalados.some(({ id }) => id === 'code-tests@tienda'));
    assert.ok(!(await plugins.buscar({ texto: 'code tests' })).plugins.some(({ id }) => id === 'code-tests@tienda'));
  });

  test('cambios que no son de un plugin se rechazan', async () => {
    for (const id of ['--scope', 'sin-marketplace', '../x@y z', undefined]) await assert.rejects(plugins.cambiar({ id, accion: 'instalar' }), /no es válido/);
    await assert.rejects(plugins.cambiar({ id: 'revisor@tienda', accion: 'constructor' }), /no es válido/);
  });

  test('las Skills del chat se arman con accesos: borrar o leer de más no toca las originales', () => {
    const original = join(casa, '.claude', 'skills', 'prueba');
    mkdirSync(original, { recursive: true });
    writeFileSync(join(original, 'SKILL.md'), '---\nname: prueba\ndescription: d\n---\n');
    const armada = plugins.prepararSkills(['prueba', 'no-existe']);
    assert.deepEqual([armada.titulos, armada.nombres], [['prueba'], ['rusty:prueba']]);
    assert.equal(plugins.prepararSkills(['prueba']).carpeta, armada.carpeta, 'se reutiliza');
    assert.ok(armada.contiene(join(armada.carpeta, 'skills', 'prueba', 'SKILL.md')) && armada.contiene(join(original, 'SKILL.md')));
    for (const ajeno of [join(armada.carpeta, 'skills', 'prueba', '..', '..', '.claude-plugin', 'plugin.json'), join(casa, '.claude', 'skills', 'prueba-2'), casa, undefined]) assert.ok(!armada.contiene(ajeno));
    assert.equal(plugins.prepararSkills(['no-existe']), null);
  });

  test('a Code van solo los conectores listos que Claude Code no tiene', () => {
    const proyecto = join(base, 'con-mcp');
    mkdirSync(proyecto, { recursive: true });
    writeFileSync(join(proyecto, '.mcp.json'), JSON.stringify({ mcpServers: { Otro: { url: 'https://dos.example.com/mcp/' } } }));
    const uno = (nombre, url = null, estado = 'lista') => ({ nombre, url, estado });
    assert.deepEqual(plugins.conectoresParaCode([uno('Libre'), uno('otro'), uno('Mismo', 'https://dos.example.com/mcp'), uno('Caido', null, 'error'), uno('rusty_navegador')], proyecto), ['Libre']);
  });

  test('subir un plugin: se lee antes de instalar, y un ZIP no escribe fuera de su carpeta', async () => {
    const AdmZip = pedir('adm-zip');
    const zipCon = (nombre, archivos) => {
      const zip = new AdmZip();
      Object.entries(archivos).forEach(([ruta, texto], i) => { zip.addFile(`x${i}`, Buffer.from(texto)).entryName = ruta; });
      const destino = join(base, nombre);
      zip.writeZip(destino);
      return destino;
    };
    const ficha = JSON.stringify({ name: 'mio', description: 'De prueba', author: { name: 'Ana' } });
    const vista = plugins.prepararSubida(zipCon('bueno.zip', { 'mio/.claude-plugin/plugin.json': ficha, 'mio/skills/uno/SKILL.md': '---\nname: uno\n---\n' }));
    assert.deepEqual([vista.nombre, vista.descripcion, vista.autor], ['mio', 'De prueba', 'Ana']);
    await assert.rejects(plugins.subir('otro'), /de nuevo/);
    await plugins.subir('mio');
    assert.ok(existsSync(join(base, 'subidos-en-rusty', 'plugins', 'mio', 'skills', 'uno', 'SKILL.md')));
    assert.ok(plugins.marketplaces().some(({ nombre }) => nombre === 'subidos-en-rusty'));
    await assert.rejects(plugins.subir('mio'), /de nuevo/, 'una subida sirve una sola vez');
    assert.throws(() => plugins.prepararSubida(zipCon('malo.zip', { '../../escapado.txt': 'x', '.claude-plugin/plugin.json': ficha })), /no es seguro/);
    assert.ok(!existsSync(join(base, '..', 'escapado.txt')) && !existsSync(join(base, 'escapado.txt')));
    assert.throws(() => plugins.prepararSubida(zipCon('vacio.zip', { 'leeme.txt': 'x' })), /falta .claude-plugin/);
    writeFileSync(join(base, 'roto.zip'), 'esto no es un zip');
    assert.throws(() => plugins.prepararSubida(join(base, 'roto.zip')), /No pude leer/);
  });

  test('cada ejemplo de Explorar tiene su página y su imagen en los dos idiomas', () => {
    for (const id of Object.keys(galeria.TITULOS)) {
      assert.match(galeria.abrir(id).contenido, /<html lang="es">/);
      for (const idioma of ['es', 'en']) assert.ok(existsSync(join(raiz, 'src', 'renderer', 'assets', 'galeria', `${id}-${idioma}.jpg`)), id);
    }
    assert.throws(() => galeria.abrir('../main'), /no existe/);
  });
});

describe('memoria de Claude', () => {
  const memoria = pedir('../src/memoria.js');
  const guardado = pedir('../src/datos.js');

  test('lo principal va entero, el resto como índice, y se lee por nombre', () => {
    guardado.iniciar?.();
    assert.equal(memoria.contexto({ conHerramientas: true }), null);
    const archivo = (nombre, texto) => ({ ...guardado.guardarAdjunto(nombre, Buffer.from(texto)), nombre });
    guardado.importarProyectoOficial({
      id: 'memo', nombre: 'Memoria de Claude', descripcion: '', instrucciones: '', creado: 1, modificado: 2,
      archivos: [
        archivo('areas__gato.md', '---\nname: gato\ndescription: "Un gato: Michi"\nsources: [chat]\n---\n- [stated] Come mucho [s:46e2f31d9db981b4]\n'),
        archivo('profile.md', '---\r\nname: profile\r\ndescription: d\r\n---\r\nEstudia [s:0a]'),
        archivo('memoria-conversaciones.md', 'Resumen general'),
      ],
    });
    const texto = memoria.contexto({ conHerramientas: true });
    assert.ok(texto.indexOf('Resumen general') < texto.indexOf('Estudia'));
    assert.match(texto, /- areas\/gato: Un gato: Michi/);
    assert.doesNotMatch(texto, /Come mucho|\[s:|sources/);
    assert.doesNotMatch(memoria.contexto({ conHerramientas: false }), /indice_memoria|leer_memoria/);
    const [{ atender }] = memoria.HERRAMIENTAS;
    assert.match(atender({ recuerdos: ['Areas/Gato.md'] }), /Come mucho$/);
    assert.match(atender({ recuerdos: ['../ajustes'] }), /No hay un recuerdo/);
    assert.equal(memoria.ver().cantidad, 3);
  });
});

describe('archivos en Code', () => {
  const adjuntosCode = pedir('../src/adjuntos-code.js');
  const guardado = pedir('../src/datos.js');
  const imagen = { id: '12345678-1234-4234-8234-123456789abc', nombre: 'image.png', clase: 'imagen', tipo: 'image/png' };

  test('en una sesión de Clawst la imagen viaja dentro del mensaje', () => {
    guardado.iniciar();
    writeFileSync(guardado.rutaAdjunto(imagen), 'datos');
    const [validada] = adjuntosCode.validos([imagen]);
    assert.equal(adjuntosCode.contenido('hola', []), 'hola');
    assert.deepEqual(adjuntosCode.contenido('hola', [validada]), [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: Buffer.from('datos').toString('base64') } }, { type: 'text', text: 'hola' },
    ]);
    assert.throws(() => adjuntosCode.validos([{ ...imagen, id: '00000000-1234-4234-8234-123456789abc' }]), /ya no está disponible/);
    assert.throws(() => adjuntosCode.validos([{ ...imagen, id: '../ajustes' }]), /no válido/);
  });
  test('en una terminal se escribe una mención, y al leerla vuelve a ser la imagen', () => {
    const escrito = adjuntosCode.paraTerminal('¿qué ves?', [imagen]);
    assert.match(escrito, /^@".+123456789abc\.png"\n¿qué ves\?$/);
    assert.ok(existsSync(`${guardado.rutaAdjunto(imagen)}.png`));
    const leido = adjuntosCode.deTerminal(escrito);
    assert.equal(leido.texto, '¿qué ves?');
    assert.deepEqual(leido.adjuntos.map(({ id, clase, tipo }) => ({ id, clase, tipo })), [{ id: imagen.id, clase: 'imagen', tipo: 'image/png' }]);
    assert.doesNotMatch(adjuntosCode.paraTerminal('', [imagen]), /"$/, 'nunca termina en una mención');
    const ajena = `@"C:\\otra\\adjuntos\\${imagen.id}.png"\nhola`;
    assert.deepEqual(adjuntosCode.deTerminal(ajena), { texto: ajena });
  });
  test('al abrir se conserva lo que usa Code y se borra lo suelto', () => {
    const suelta = guardado.rutaAdjunto({ id: '99999999-1234-4234-8234-123456789abc' });
    writeFileSync(suelta, 'x');
    mkdirSync(guardado.rutaDatos('codigo'), { recursive: true });
    const sesion = guardado.rutaDatos('codigo', 'prueba.json');
    writeFileSync(sesion, JSON.stringify({ id: 'prueba', mensajes: [{ rol: 'user', texto: '', adjuntos: [imagen] }] }));
    guardado.iniciar();
    assert.ok(existsSync(guardado.rutaAdjunto(imagen)) && existsSync(`${guardado.rutaAdjunto(imagen)}.png`));
    assert.equal(existsSync(suelta), false);
    rmSync(sesion);
    guardado.iniciar();
    assert.equal(existsSync(`${guardado.rutaAdjunto(imagen)}.png`), false);
  });
});

describe('contexto y modelo en Code', () => {
  const contexto = pedir('../src/contexto.js');
  const vivas = pedir('../src/vivas.js');
  const MODELO = 'claude-opus-5-6';

  test('el límite de una terminal sale de su configuración o de cuando compactó sola', () => {
    const ficha = { modelo: MODELO, contexto: 1000 };
    assert.deepEqual(contexto.limiteTerminal(ficha), { limite: null, estimado: true });
    assert.deepEqual(contexto.limiteTerminal(ficha, { modelSettings: { [MODELO]: { autoCompactWindow: 200_000 } } }), { limite: 200_000, estimado: false });
    assert.deepEqual(contexto.limiteTerminal(ficha, { modelSettings: { otro: { autoCompactWindow: 200_000 }, [MODELO]: { autoCompactWindow: 'auto' } } }), { limite: null, estimado: true });
    for (const compactoCon of [355_000, 366_100, 377_000]) assert.equal(contexto.limiteTerminal({ ...ficha, compactoCon }).limite, 400_000);
    assert.equal(contexto.limiteTerminal(ficha, {}, [null, { modelo: 'otro', compactoCon: 167_000 }, { modelo: MODELO, compactoCon: 367_000 }]).limite, 400_000);
  });
  test('con el límite de la terminal, el espacio libre se vuelve a calcular', () => {
    const respuesta = { totalTokens: 100_000, rawMaxTokens: 1_000_000, categories: [
      { id: 'messages', name: 'Messages', tokens: 90_000, kind: 'used' }, { id: 'skills', name: 'Skills', tokens: 10_000, kind: 'used' },
      { id: 'autocompact_buffer', name: 'x', tokens: 33_000, kind: 'buffer' }, { id: 'free_space', name: 'x', tokens: 867_000, kind: 'free' }] };
    assert.equal(contexto.resumir(respuesta).libre, 867_000);
    const real = contexto.resumir(respuesta, 400_000);
    assert.deepEqual([real.limite, real.libre, real.compactado, real.usado[0].id], [400_000, 267_000, null, 'messages']);
    assert.equal(contexto.resumir(respuesta, 120_000).libre, 0);
  });
  test('a la terminal solo se le escriben comandos conocidos', () => {
    // Con algo corriendo en segundo plano, la terminal informa otro estado y acepta mensajes.
    assert.deepEqual(['idle', 'busy', 'shell', 'waiting'].map((estado) => vivas.pregunta({ estado, esperando: null })), [false, false, false, true]);
    assert.ok(vivas.pregunta({ estado: 'nuevo', esperando: 'dialog open' }));
    assert.deepEqual(vivas.comandosDe({ modelo: MODELO }), [`/model ${MODELO}`]);
    assert.deepEqual(vivas.comandosDe({ esfuerzo: 'high' }), ['/effort high']);
    assert.deepEqual([true, false].flatMap((ultracode) => vivas.comandosDe({ ultracode })), ['/effort ultracode', '/effort ultracode off']);
    assert.deepEqual([400_000, 1_000_000, 0].flatMap((compactar) => vivas.comandosDe({ compactar })), ['/autocompact 400k', '/autocompact 1000k', '/autocompact auto']);
    for (const malo of [{ modelo: 'x\n!borrar' }, { modelo: `${MODELO} hola` }, { modelo: '' }, { esfuerzo: 'high\nhola' }, { compactar: 123 }, {}]) assert.deepEqual(vivas.comandosDe(malo), []);
  });
  test('los modelos son los de Claude Code, sin el predeterminado', async () => {
    const lista = await contexto.modelos();
    assert.deepEqual(lista.filter(({ mas }) => !mas).map(({ id }) => id), [MODELO, 'claude-sonnet-5-6', 'claude-fable-5-2', 'claude-haiku-5-5']);
    assert.deepEqual(lista.find(({ nombre }) => nombre === 'Haiku 4.5').esfuerzos, []);
  });
});

describe('archivos que cambió cada respuesta', () => {
  const cambios = pedir('../src/cambios-turno.js');
  const trozo = (...lines) => ({ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines });
  const linea = (objeto) => `${JSON.stringify(objeto)}\n`;
  const persona = (content, extra) => linea({ type: 'user', message: { role: 'user', content }, ...extra });
  const hizo = (id, toolUseResult) => linea({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, toolUseResult });
  const mensaje = (...ids) => ({ rol: 'assistant', bloques: ids.map((id) => ({ t: 'herramienta', id })) });

  test('suma todas las ediciones, también a través de una compactación, y no mezcla respuestas', () => {
    const archivo = join(base, 'turnos.jsonl');
    writeFileSync(archivo, persona('primero')
      + hizo('a', { filePath: 'C:/p/uno.js', structuredPatch: [trozo('-x', '+y', ' z')] })
      + persona('resumen interno', { isCompactSummary: true })
      + hizo('b', { bashEditDiff: { files: [{ filePath: 'C:\\p\\uno.js', hunks: [trozo('+1', '+2')] }], changedFiles: ['C:\\p\\uno.js', 'C:\\p\\foto.png'], moreFiles: 1 } })
      + hizo('b', { filePath: 'C:/p/uno.js', structuredPatch: [trozo('+repetida')] })
      + persona('segundo')
      + hizo('c', { type: 'create', filePath: 'C:/p/dos.js', content: 'uno\ndos\n', structuredPatch: [] })
      + hizo('d', 'Error: no se pudo'));
    const leer = () => cambios.anotar([{ rol: 'user' }, mensaje('a'), { rol: 'nota' }, mensaje('b'), { rol: 'user' }, mensaje('c', 'd')], archivo).map(({ cambios: c }) => c && [c.total, c.mas, c.menos]);
    assert.deepEqual(leer(), [undefined, undefined, undefined, [2, 3, 1], undefined, [1, 2, 0]]);
    // Solo se lee lo nuevo, y una línea a medio escribir espera.
    const nueva = hizo('e', { filePath: 'C:/p/dos.js', structuredPatch: [trozo('-dos')] });
    writeFileSync(archivo, readFileSync(archivo, 'utf8') + nueva.slice(0, 40));
    assert.deepEqual(leer().at(-1), [1, 2, 0]);
    writeFileSync(archivo, readFileSync(archivo, 'utf8') + nueva.slice(40));
    assert.deepEqual(leer().at(-1), [1, 2, 1]);
    assert.match(cambios.diffDe(archivo, 'a', 'C:\\p\\uno.js').diff, /-x\n\+y\n z\n@@ .* @@\n\+1\n\+2\n$/);
    assert.equal(cambios.diffDe(archivo, 'a', 'C:\\p\\foto.png'), null, 'sin líneas no hay diff');
    assert.ok(!cambios.diffDe(archivo, 'a', 'C:\\p\\dos.js'), 'otra respuesta');
  });

  test('en las sesiones de Clawst el diff se guarda con tope y no viaja a la ventana', () => {
    let suma;
    suma = cambios.sumarGuardando(suma, 'a', { type: 'create', filePath: '/home/x/A.js', content: 'hola\n', structuredPatch: [] });
    suma = cambios.sumarGuardando(suma, 'b', { filePath: '/home/x/a.js', structuredPatch: [trozo(`+${'x'.repeat(90_000)}`)] });
    assert.equal(suma.total, 2, 'en Linux las mayúsculas distinguen');
    assert.deepEqual([suma.archivos[1].diff.length, suma.archivos[1].cortado], [60_000, true]);
    assert.deepEqual(cambios.visibles(suma).archivos, [{ ruta: '/home/x/A.js', nuevo: true, mas: 1, menos: 0 }, { ruta: '/home/x/a.js', mas: 1, menos: 0 }]);
    assert.equal(cambios.sumarGuardando(undefined, 'c', { stdout: 'nada' }), undefined);
  });
});

describe('fondo de pantalla', () => {
  const { rango } = pedir('../src/fondo.js');
  test('un video se sirve por partes', () => {
    assert.equal(rango(null, 100), null);
    assert.deepEqual(rango('bytes=0-', 100), { desde: 0, hasta: 99 });
    assert.deepEqual(rango('bytes=10-19', 100), { desde: 10, hasta: 19 });
    assert.deepEqual(rango('bytes=90-500', 100), { desde: 90, hasta: 99 });
    assert.deepEqual(rango('bytes=-20', 100), { desde: 80, hasta: 99 });
    assert.deepEqual(rango('bytes=100-', 100), { invalido: true });
  });
});

describe('filtro de sesiones', async () => {
  const f = await import('../src/renderer/filtro-sesiones.js');
  const ahora = new Date(2027, 0, 15, 12).getTime();
  const hace = (dias) => ahora - dias * 86_400_000;
  const sesion = (titulo, extra) => ({ id: titulo, titulo, carpeta: 'C:\\Uno', modificado: ahora, creado: ahora, ...extra });
  const lista = [
    sesion('Árbol', { viva: true }), sesion('beta', { viva: true, enCurso: true, modificado: hace(1) }), sesion('caida', { viva: true, sinNube: true, modificado: hace(3) }),
    sesion('vieja', { modificado: hace(40), carpeta: 'c:/uno/' }), sesion('otra', { modificado: hace(20), carpeta: 'C:\\Dos', noLeido: true }), sesion('rama', { carpeta: 'C:\\wt\\x', arbol: { raiz: 'C:\\Dos' }, fijado: true, modificado: hace(6) }),
  ];
  const opciones = { estado: (s) => f.estadoDe(s, null), ahora };
  const ver = (filtro, mas) => f.filtrar(lista, { ...f.VACIO, ...filtro }, { ...opciones, ...mas }).map(({ id }) => id).join();

  test('estados: «activas» son todas las abiertas y se pueden combinar', () => {
    assert.equal(ver({}), 'rama,Árbol,beta,caida,otra,vieja');
    assert.equal(ver({ estados: ['activas'] }), 'Árbol,beta,caida');
    assert.equal(ver({ estados: ['trabajando', 'sin-nube'] }), 'beta,caida');
    assert.equal(ver({ estados: ['cerradas'] }), 'rama,otra,vieja');
    assert.equal(ver({ estados: ['sinleer'] }), 'otra');
    assert.equal(f.estadoDe({}, { estado: 'busy' }), 'trabajando');
  });

  test('carpeta, actividad, nombre y orden', () => {
    assert.equal(ver({ carpetas: [f.claveCarpeta('C:\\uno')] }), 'Árbol,beta,caida,vieja');
    assert.equal(ver({ carpetas: [f.claveCarpeta('C:\\Dos')] }), 'rama,otra', 'Un worktree va con su proyecto');
    assert.equal(ver({ actividad: 'hoy' }), 'Árbol');
    assert.equal(ver({ actividad: 'semana' }), 'rama,Árbol,beta,caida');
    assert.equal(ver({ texto: ' arbol ' }), 'Árbol');
    assert.equal(ver({ estados: ['activas'], actividad: 'hoy', texto: 'beta' }), '');
    assert.equal(ver({}, { orden: 'nombre' }), 'rama,Árbol,beta,caida,otra,vieja');
    assert.ok(!f.hayFiltro({ ...f.VACIO, texto: '  ' }) && f.hayFiltro({ ...f.VACIO, actividad: 'hoy' }));
    assert.notEqual(f.claveCarpeta('/srv/App'), f.claveCarpeta('/srv/app'));
  });

  test('grupos en orden y sin repetir', () => {
    const grupos = (por) => f.agrupar(f.filtrar(lista, f.VACIO, opciones), por, opciones).map(({ clave, sesiones }) => `${clave}:${sesiones.map(({ id }) => id)}`);
    assert.deepEqual(grupos('fecha'), ['hoy:Árbol', 'ayer:beta', 'semana:rama,caida', 'mes:otra', 'antes:vieja']);
    assert.deepEqual(grupos('estado'), ['trabajando:beta', 'activa:Árbol', 'sin-nube:caida', 'cerrada:rama,otra,vieja']);
    assert.deepEqual(grupos('carpeta'), ['c:\\dos:rama,otra', 'c:\\uno:Árbol,beta,caida,vieja']);
    assert.equal(grupos('nada').length, 1);
  });
});

describe('tokens por segundo', () => {
  const velocidad = pedir('../src/velocidad.js');

  test('mientras escribe estima; al cerrar cada mensaje usa los tokens reales y suma los pasos', () => {
    let reloj = 0;
    const turno = {};
    const medir = velocidad.medidor(turno, () => reloj);
    const mensaje = (tokens, ms) => {
      medir({ type: 'message_start' });
      const pasos = 10;
      for (let i = 0; i < pasos; i += 1) { reloj += ms / pasos; medir({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'x'.repeat(36) } }); }
      assert.ok(turno.velocidad.ahora > 0);
      medir({ type: 'message_delta', usage: { output_tokens: tokens } });
      medir({ type: 'message_stop' });
    };
    mensaje(100, 2000);
    assert.deepEqual(turno.velocidad, { tokens: 100, ms: 2000 });
    mensaje(50, 1000);
    assert.deepEqual(turno, { velocidad: { tokens: 150, ms: 3000 } });
  });

  test('el estimado mira el último rato y no inventa con una sola llegada', () => {
    assert.equal(velocidad.estimar([{ t: 0, letras: 500 }]), undefined);
    const ritmo = velocidad.estimar([{ t: 0, letras: 900 }, { t: 10_000, letras: 400 }, { t: 11_000, letras: 360 }]);
    assert.ok(ritmo > 60 && ritmo < 180, String(ritmo));
  });

  test('desde la transcripción: un mensaje partido en varias líneas se cuenta una vez', () => {
    const medir = velocidad.lector();
    const turno = {};
    const linea = (s, id, tokens) => ({ timestamp: new Date(s * 1000).toISOString(), message: id ? { id, usage: { output_tokens: tokens } } : {} });
    medir(linea(0));
    medir(linea(2, 'a', 200), turno);
    medir(linea(4, 'a', 200), turno);
    medir(linea(30)); // lo que tardó la herramienta no cuenta
    medir(linea(31, 'b', 100), turno);
    assert.deepEqual(turno.velocidad, { tokens: 300, ms: 5000, conEspera: true });
  });
});

describe('respuesta en vivo de una terminal', () => {
  const enVivo = pedir('../src/en-vivo.js');

  test('el aviso se agrega y se quita sin tocar los de la persona', () => {
    const propio = { matcher: '', hooks: [{ type: 'command', command: 'mio' }] };
    const ajustes = { model: 'opus', hooks: { Stop: [propio], MessageDisplay: [propio] } };
    const original = structuredClone(ajustes);
    enVivo.poner(ajustes, { puerto: 1, clave: 'a' });
    enVivo.poner(ajustes, { puerto: 2, clave: 'b' });
    assert.deepEqual([ajustes.hooks.MessageDisplay.length, enVivo.leer(ajustes).url], [2, 'http://127.0.0.1:2/rusty-en-vivo']);
    enVivo.quitar(ajustes);
    assert.deepEqual(ajustes, original);
    const limpio = { model: 'opus' };
    enVivo.poner(limpio, { puerto: 1, clave: 'a' });
    enVivo.quitar(limpio);
    assert.deepEqual(limpio, { model: 'opus' });
  });

  test('solo entra lo que trae la clave, y no lo de los subagentes', async () => {
    const llego = [];
    const { puerto, clave } = await enVivo.abrir(null, (aviso) => llego.push(aviso));
    const mandar = (cuerpo, valor = clave, ruta = '/rusty-en-vivo') => fetch(`http://127.0.0.1:${puerto}${ruta}`, { method: 'POST', headers: { 'X-Rusty': valor }, body: JSON.stringify(cuerpo) }).then((r) => r.status);
    const aviso = { hook_event_name: 'MessageDisplay', session_id: 's', message_id: 'm', index: 0, delta: 'Hola ñ\n' };
    assert.deepEqual([await mandar(aviso), await mandar(aviso, 'otra'), await mandar(aviso, clave, '/'), await mandar({ ...aviso, agent_id: 'x' }), await mandar('basura')], [200, 404, 404, 200, 200]);
    assert.deepEqual(llego, [{ sesion: 's', mensaje: 'm', indice: 0, texto: 'Hola ñ\n' }]);
    enVivo.cerrar();
  });

  test('lo que se escribe aparece una sola vez', () => {
    const dijo = (...textos) => ({ rol: 'assistant', bloques: textos.map((texto) => ({ t: 'texto', texto })), fin: 'listo' });
    const ver = (mensajes) => enVivo.conPendiente('x', mensajes).flatMap((m) => m.bloques ?? []).map((b) => b.texto);
    const pregunta = { rol: 'user', texto: 'hola' };
    enVivo.sumar('x', { mensaje: 'a', indice: 1, texto: 'dos\n' }, [pregunta]);
    enVivo.sumar('x', { mensaje: 'a', indice: 0, texto: 'uno\n' }, [pregunta]); // pueden llegar cruzados
    assert.deepEqual(ver([pregunta]), ['uno\ndos']);
    assert.deepEqual(ver([pregunta, dijo('uno\ndos\ntres')]), ['uno\ndos\ntres']);
    enVivo.sumar('x', { mensaje: 'b', indice: 0, texto: 'otro' }, [pregunta, dijo('uno\ndos\ntres')]);
    assert.deepEqual(ver([pregunta, dijo('uno\ndos\ntres')]), ['uno\ndos\ntres', 'otro']);
    enVivo.olvidar('x');
    assert.deepEqual(ver([pregunta]), []);
  });
});

describe('cambios y terminal de Code', () => {
  const codigo = pedir('../src/codigo.js');
  const consola = pedir('../src/consola.js');

  test('los cambios y el diff salen de git, también con espacios y archivos nuevos', async () => {
    const repo = join(base, 'repo-diff');
    mkdirSync(repo);
    const git = (...args) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: repo });
    git('init', '-q');
    writeFileSync(join(repo, 'con espacio.txt'), 'uno\ndos\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    writeFileSync(join(repo, 'con espacio.txt'), 'uno\ntres\n');
    writeFileSync(join(repo, 'nuevo.txt'), 'hola\n');
    const { disponible, archivos } = await codigo.cambiosGit(repo);
    assert.ok(disponible);
    assert.deepEqual(archivos.map(({ ruta, estado }) => [ruta, estado]).sort(), [['con espacio.txt', 'modificado'], ['nuevo.txt', 'nuevo']]);
    assert.match((await codigo.diffArchivo({ carpeta: repo, ruta: 'con espacio.txt' })).diff, /-dos\n\+tres/);
    assert.match((await codigo.diffArchivo({ carpeta: repo, ruta: 'nuevo.txt' })).diff, /\+hola/);
    await assert.rejects(codigo.diffArchivo({ carpeta: repo, ruta: '../fuera.txt' }));
  });

  test('la terminal es una consola de verdad: carpeta, variables, acentos, tamaño y cierre', async () => {
    const carpeta = join(base, 'consola');
    mkdirSync(join(carpeta, 'adentro'), { recursive: true });
    let texto = '';
    let fin = null;
    consola.conectar((id, avance) => { if (id !== 't') return; if (avance.fin) fin = avance.codigo; else texto += avance.datos; });
    const escribir = (linea) => consola.atender({ id: 't', accion: 'teclear', texto: `${linea}\r` });
    try {
      process.env.RUSTY_SECRETO = 'no-tiene-que-verse';
      const estado = await consola.atender({ id: 't', carpeta, accion: 'ver', cols: 100, filas: 30 });
      assert.ok(estado.abierta);
      await esperar('el indicador', () => texto.includes('consola>'));
      await escribir('set RUSTY_Y=valor');
      await escribir('echo [%RUSTY_Y%] año nuevo [%RUSTY_SECRETO%]');
      await esperar('variables y acentos', () => texto.includes('[valor] año nuevo [%RUSTY_SECRETO%]'));
      await escribir('cd adentro');
      await esperar('la carpeta', () => texto.includes('adentro>'));
      await consola.atender({ id: 't', accion: 'medir', cols: 132, filas: 40 });
      await escribir('mode con');
      await esperar('el tamaño', () => /\b132\b/.test(texto));
      assert.ok((await consola.atender({ id: 't', accion: 'ver' })).historial.includes('[valor]'), 'recuerda lo que mostró');
      await escribir('exit 3');
      await esperar('el cierre', () => fin === 3);
      await assert.rejects(consola.atender({ id: 'otra', carpeta: join(base, 'no-existe'), accion: 'ver' }), /ya no existe/);
    } finally {
      delete process.env.RUSTY_SECRETO;
      await consola.cerrar('t');
    }
  });
});

describe('atajos de teclado', () => {
  const atajos = pedir('../src/atajos.js');
  const deId = (propios, id) => atajos.ver(propios).find((accion) => accion.id === id);

  test('ningún atajo original se repite ni pisa uno reservado', () => {
    const todas = atajos.ACCIONES.flatMap(({ teclas }) => teclas);
    assert.equal(new Set(todas).size, todas.length);
    for (const { id, teclas } of atajos.ACCIONES) for (const tecla of teclas) if (tecla !== 'Ctrl+`') assert.deepEqual(Object.keys(atajos.combinar({}, { [id]: tecla })), [id]);
  });
  test('se escriben siempre igual y se rechaza lo que no sirve', () => {
    assert.equal(atajos.normalizar('shift+ctrl+p'), 'Ctrl+Shift+P');
    assert.equal(atajos.normalizar('Control+Alt+T'), 'Ctrl+Alt+T');
    assert.equal(atajos.normalizar('F7'), 'F7');
    for (const malo of ['P', 'Shift+P', 'Ctrl+', 'Ctrl', 'Ctrl+Ctrl+P', 'Super+P', '', null, 'Ctrl+ñ']) assert.equal(atajos.normalizar(malo), null, String(malo));
  });
  test('cambiar, quitar y volver al original; sin choques', () => {
    let propios = atajos.combinar({}, { panel: 'Ctrl+Alt+P' });
    assert.deepEqual([deId(propios, 'panel').teclas, deId(propios, 'panel').cambiado], [['Ctrl+Alt+P'], true]);
    assert.throws(() => atajos.combinar(propios, { lateral: 'Ctrl+Alt+P' }), /ya se usa/);
    assert.throws(() => atajos.combinar(propios, { lateral: 'Ctrl+C' }), /no se puede cambiar/);
    // El que quedó libre se puede usar en otra acción, y entonces el original no puede volver.
    propios = atajos.combinar(propios, { lateral: 'Ctrl+.' });
    assert.throws(() => atajos.combinar(propios, { panel: null }), /ya se usa/);
    propios = atajos.combinar(propios, { lateral: '' });
    assert.deepEqual(deId(propios, 'lateral').teclas, []);
    propios = atajos.combinar(propios, { lateral: null, panel: null });
    assert.deepEqual(propios, {});
  });
  test('un archivo editado a mano no rompe nada', () => {
    assert.deepEqual(atajos.limpiar({ panel: 'x', nada: 'Ctrl+P', lateral: 'Ctrl+Alt+L', cambios: 4 }), { lateral: 'Ctrl+Alt+L' });
    assert.deepEqual(atajos.limpiar(null), {});
  });
});

describe('logos de plugins', () => {
  const { logoDePlugin, dominio, tipoDe, iconosDe } = pedir('../src/logos.js');
  test('sale del dueño del repositorio, del sitio o del marketplace', () => {
    assert.equal(logoDePlugin({ nombre: 'x', fuente: { url: 'https://github.com/Obra/x.git' } }), 'logo://dueno/obra');
    assert.equal(logoDePlugin({ nombre: 'x', fuente: { repo: 'addyosmani/agent-skills' } }), 'logo://dueno/addyosmani');
    assert.equal(logoDePlugin({ nombre: 'context7', fuente: './external_plugins/context7', sitio: 'https://github.com/anthropics/claude-plugins-public/tree/main/external_plugins/context7' }), 'logo://dueno/upstash');
    assert.equal(logoDePlugin({ nombre: 'unity', fuente: './', sitio: 'https://unity.com' }), 'logo://sitio/unity.com');
    assert.equal(logoDePlugin({ nombre: 'y', fuente: './', delMarketplace: 'gente/juegos' }), 'logo://dueno/gente');
    assert.equal(logoDePlugin({ nombre: 'y', fuente: './', sitio: 'https://192.168.0.1' }), null);
  });
  test('dominio, tipo e íconos declarados', () => {
    assert.deepEqual(['mcp.linear.app', 'a.b.com.ar', 'huggingface.co'].map(dominio), ['linear.app', 'b.com.ar', 'huggingface.co']);
    assert.equal(tipoDe(Buffer.from('<!doctype html><svg>')), null);
    assert.equal(tipoDe(Buffer.from('<svg xmlns="x">')), 'image/svg+xml');
    assert.deepEqual(iconosDe('<link rel="stylesheet" href="/a.css"><link href="/i.png?a=1&amp;b=2" rel="shortcut icon"><link rel=icon href=http://127.0.0.1/x>', 'https://x.com/es/'), ['https://x.com/i.png?a=1&b=2']);
  });
});
