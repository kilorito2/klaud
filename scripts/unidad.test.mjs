// Pruebas rápidas de uso, Control remoto y terminal, sin abrir la app ni usar la red.
// Uso: npm run unidad
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const base = mkdtempSync(join(tmpdir(), 'rusty-unidad-'));
const casa = join(base, 'home');
const datos = join(base, 'datos');
mkdirSync(casa);
mkdirSync(datos);
Object.assign(process.env, { USERPROFILE: casa, HOME: casa, RUSTY_CLAUDE_CODE_SCRIPT: join(raiz, 'scripts', 'fake-claude-cli.mjs') });
after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

// Los módulos piden `electron` solo para rutas y para saber si la app está empaquetada.
const cargar = Module._load;
Module._load = function cargarConDoble(nombre, ...resto) {
  if (nombre === 'electron') return { app: { isPackaged: false, getPath: () => base, getVersion: () => '0.0.0' }, dialog: {} };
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
  await esperar('la consola ejecutó el comando', () => existsSync(salida) && readFileSync(salida, 'utf8').trim().length > 0, 30_000);
  assert.equal(readFileSync(salida, 'utf8').replace(/^\uFEFF/, '').trim(), `False False ${carpeta}`);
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
