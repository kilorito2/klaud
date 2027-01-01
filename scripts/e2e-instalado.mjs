// Prueba real del instalador: instala, abre en la bandeja, se actualiza solo, conserva los datos y
// se desinstala sin dejar rastros. Usa la edición para distribuir, que no comparte nada con la personal.
// Uso: npm run instalador -- distribuible --rapido --version=0.2.0 --origen=<publicado> --salida=<vieja>
//      npm run instalador -- distribuible --rapido --version=0.2.1 --salida=<publicado>
//      node scripts/e2e-instalado.mjs <carpeta-nueva> <vieja>/rusty-api-Setup-0.2.0.exe 0.2.1
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import { join, resolve } from 'node:path';
import { matarArbol, Remote, sleep, sockets, until } from './arnes.mjs';

const [trabajo, instalador, nueva] = process.argv.slice(2);
const work = resolve(trabajo ?? '');
if (!trabajo || !instalador || !nueva || existsSync(work)) {
  console.error('Uso: node scripts/e2e-instalado.mjs <carpeta que no exista> <instalador viejo> <versión nueva>');
  process.exit(2);
}
const ps = (guion) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', guion], { encoding: 'utf8', windowsHide: true }).trim();
const propios = join(process.env.APPDATA, 'Clawst API');
const registrada = () => ps("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object { $_.DisplayName -like 'Clawst API*' }).DisplayVersion");
const arranque = () => ps("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run').'com.rusty.api'");
if (registrada() || existsSync(propios)) {
  console.error('Ya tenés Clawst API instalada o con datos: no la toco.');
  process.exit(2);
}
mkdirSync(work);
const destino = join(work, 'app');
const exe = join(destino, 'Clawst API.exe');
const version = () => ps(`(Get-Item -LiteralPath '${exe}').VersionInfo.ProductVersion`);
const abiertos = () => ps(`(Get-Process | Where-Object { $_.Path -eq '${exe}' }).Id -join ','`);
const enPantalla = () => ps(`(Get-Process | Where-Object { $_.Path -eq '${exe}' -and $_.MainWindowHandle -ne 0 }).Id -join ','`);
const paso = (nombre) => console.log(`\n▶ ${nombre}`);
const entorno = { ...process.env };
delete entorno.ELECTRON_RUN_AS_NODE;
let child;

async function abrir() {
  const sonda = http.createServer();
  const puerto = await new Promise((listo) => sonda.listen(0, '127.0.0.1', () => listo(sonda.address().port)));
  await new Promise((listo) => sonda.close(listo));
  child = spawn(exe, ['--oculto', `--remote-debugging-port=${puerto}`, `--user-data-dir=${join(work, 'datos')}`], { env: entorno, stdio: 'ignore' });
  const objetivo = await until('ventana de Clawst instalada', async () => (await (await fetch(`http://127.0.0.1:${puerto}/json`)).json()).find((t) => t.type === 'page' && t.url.includes('index.html')), 90_000); // El antivirus revisa el programa la primera vez.
  const page = await Remote.open(objetivo.webSocketDebuggerUrl);
  await until('inicio', () => page.eval(`document.readyState === 'complete' && Boolean(document.querySelector('.side-nav .side-item'))`));
  return page;
}

let bien = false;
try {
  paso('Instala en silencio y abre sin mostrar la ventana');
  execFileSync(resolve(instalador), ['/S', `/D=${destino}`], { stdio: 'ignore', timeout: 120_000 });
  const vieja = version();
  assert.ok(registrada());
  let page = await abrir();
  await sleep(1500);
  assert.equal(enPantalla(), '', 'arrancó con la ventana a la vista');
  await page.ipcResultado('ventana:principal', {});
  await until('ventana a la vista', async () => enPantalla());
  let todo = await page.ipcResultado('datos:todo');
  assert.equal(todo.variante, 'distribuible');
  assert.equal(await page.eval(`[...document.images].filter((i) => i.getAttribute('src') && i.complete && !i.naturalWidth).length`), 0);
  await page.ipcResultado('ajustes:cambiar', { nombrePerfil: 'Prueba instalada', idioma: 'en' });

  paso(`Encuentra la ${nueva}, la comprueba, la instala y vuelve a abrirse`);
  await page.ipcResultado('actualizar:buscar');
  await until('versión nueva lista', async () => { todo = await page.ipcResultado('datos:todo'); return todo.actualizacion.fase === 'lista' && todo.actualizacion.version === nueva; }, 60_000);
  // La ventana se cierra sin contestar.
  await Promise.race([page.ipc('actualizar:instalar').catch(() => {}), sleep(5000)]);
  await until('programa actualizado', async () => version().startsWith(nueva), 90_000);
  assert.notEqual(vieja, nueva);
  await until('Clawst abierta otra vez por el instalador', async () => abiertos(), 60_000);
  await sleep(3000);
  ps(`Get-Process | Where-Object { $_.Path -eq '${exe}' } | Stop-Process -Force`);
  await until('cerrada', async () => !abiertos());

  paso('Conserva los datos después de actualizar');
  page = await abrir();
  todo = await page.ipcResultado('datos:todo');
  assert.equal(todo.actualizacion.actual, nueva);
  assert.equal(todo.ajustes.nombrePerfil, 'Prueba instalada');
  assert.equal(await page.eval('document.documentElement.lang'), 'en');
  assert.deepEqual(page.problemas, []);
  assert.equal(arranque(), '', 'la edición para distribuir no se agrega sola al arranque');
  bien = true;
} catch (error) {
  console.error('\n✘ Falló la prueba:', error.stack);
} finally {
  for (const socket of sockets) { try { socket.close(); } catch { /* nada */ } }
  if (child) matarArbol(child);
  paso('Desinstala');
  try {
    execFileSync(join(destino, 'Uninstall Clawst API.exe'), ['/S'], { stdio: 'ignore', timeout: 60_000 });
    await until('desinstalada', async () => !existsSync(exe) && !registrada(), 60_000);
    assert.equal(arranque(), '');
    await until('sin copia del instalador', async () => !existsSync(join(process.env.LOCALAPPDATA, 'rusty-api-updater')));
  } catch (error) { bien = false; console.error('✘ No se desinstaló bien:', error.message); }
  // La reapertura automática creó esta carpeta: antes de la prueba no existía.
  rmSync(propios, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  console.log(bien ? '\n✔ Todo pasó.' : '\n✘ Con fallas.');
  process.exit(bien ? 0 : 1);
}
