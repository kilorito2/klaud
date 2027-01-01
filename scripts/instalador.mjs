// Arma el instalador de Windows y el archivo que anuncia la versión a las copias instaladas.
//   npm run instalador                          edición personal (usa tu Claude Code)
//   npm run instalador -- distribuible          edición para dar a otras personas (solo clave de la API)
// Opciones: --version=1.2.0  --origen=<carpeta o https://… donde vas a publicar>  --novedades="…"  --salida=<carpeta>  --rapido (sin comprimir, para probar)
// Para publicar, copiá el .exe y actualizacion.json de la carpeta de salida al origen.
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { build, Platform } from 'electron-builder';
import { armarVentana } from './instalador/ventana.mjs';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const paquete = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8'));
const argumentos = process.argv.slice(2);
const opcion = (nombre) => argumentos.find((a) => a.startsWith(`--${nombre}=`))?.slice(nombre.length + 3);
const edicion = argumentos.find((a) => !a.startsWith('--')) ?? 'personal';
const version = opcion('version') ?? paquete.version;
const origen = opcion('origen') ?? '';
if (!['personal', 'distribuible'].includes(edicion)) throw new Error(`No conozco la edición «${edicion}»: usá personal o distribuible.`);
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) throw new Error('La versión tiene que ser como 1.2.0.');
if (origen && !/^https:\/\//i.test(origen) && !isAbsolute(origen)) throw new Error('El origen tiene que ser una dirección https o la ruta completa de una carpeta.');
const distribuible = edicion === 'distribuible';
// --publica: la edición personal para descargar, sin las páginas de claude.ai que piden iniciar sesión adentro.
const publica = argumentos.includes('--publica');
const salida = resolve(opcion('salida') ?? join(raiz, 'dist', edicion));

// Se arma fuera del proyecto: en algunos equipos no se puede ejecutar un programa recién creado
// adentro, y electron-builder lo necesita. A la salida van solo el instalador y su anuncio.
const taller = mkdtempSync(join(tmpdir(), 'rusty-instalador-'));
process.on('exit', () => { try { rmSync(taller, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* lo limpia Windows */ } });

const archivos = await build({
  targets: Platform.WINDOWS.createTarget('nsis'),
  publish: 'never',
  projectDir: raiz,
  config: {
    appId: distribuible ? 'com.rusty.api' : 'com.rusty.desktop',
    productName: distribuible ? 'Klaud API' : 'Klaud',
    directories: { output: taller, buildResources: join(raiz, 'scripts', 'instalador') },
    extraMetadata: {
      name: distribuible ? 'rusty-api' : 'rusty', version, author: 'Klaud',
      description: distribuible ? 'Klaud: chat de escritorio para la API de Claude' : 'Klaud',
      rusty: { variante: edicion, actualizaciones: origen, ...(publica && { cuentaWeb: false }) },
    },
    files: [
      'src/**/*', 'package.json',
      // El Claude Code que trae el SDK pesa 314 MB y no se usa: Klaud usa el que ya está instalado.
      '!node_modules/@anthropic-ai/claude-agent-sdk-win32-*/**',
      '!node_modules/**/*.{map,d.ts,d.mts,d.cts,md}',
      // La terminal: solo su parte para Windows, sin símbolos de depuración ni fuentes.
      '!node_modules/node-pty/{deps,src,scripts,third_party,typings,binding.gyp}', '!node_modules/node-pty/prebuilds/{darwin-*,win32-arm64}/**', '!node_modules/node-pty/**/*.pdb',
      '!node_modules/@xterm/*/{src,typings}/**', '!node_modules/@xterm/*/lib/*.js',
    ],
    electronLanguages: ['es', 'es-419', 'en-US'],
    npmRebuild: false,
    // Sus programas no se pueden ejecutar desde adentro del paquete.
    asarUnpack: ['node_modules/node-pty/**'],
    compression: argumentos.includes('--rapido') ? 'store' : 'normal',
    win: { icon: join(raiz, 'src', 'assets', 'icon.png'), artifactName: '${name}-Setup-${version}.${ext}' },
    nsis: {
      oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, differentialPackage: false,
      include: join(raiz, 'scripts', 'instalador', 'instalador.nsh'),
    },
  },
});

const armado = archivos.find((ruta) => ruta.endsWith('.exe'));
mkdirSync(salida, { recursive: true });
const instalador = join(salida, basename(armado));
copyFileSync(armado, instalador);
const huella = createHash('sha512');
await pipeline(createReadStream(instalador), huella);
const manifiesto = {
  version, archivo: basename(instalador), sha512: huella.digest('base64'), fecha: new Date().toISOString(), novedades: opcion('novedades') ?? '', variante: edicion,
};
writeFileSync(join(salida, 'actualizacion.json'), `${JSON.stringify(manifiesto, null, 2)}\n`);
// El que se le da a una persona. El otro queda para las actualizaciones, que se instalan solas.
const suelto = join(taller, 'win-unpacked');
const tamano = readdirSync(suelto, { recursive: true }).reduce((suma, nombre) => { const dato = statSync(join(suelto, nombre)); return suma + (dato.isFile() ? dato.size : 0); }, 0);
const producto = distribuible ? 'Klaud API' : 'Klaud';
const ventana = join(salida, `Instalar ${producto}.exe`);
await armarVentana({ paquete: instalador, salida: ventana, taller, producto, version, datos: distribuible ? 'Klaud API' : 'rusty', inicio: !distribuible, tamano });
console.log(`\nPara instalar: ${ventana}\nActualización: ${instalador}\nAnuncio:      ${join(salida, 'actualizacion.json')}`);
if (!origen) console.log('Sin --origen: las copias instaladas no van a buscar versiones nuevas hasta que elijas una carpeta en Configuración.');
