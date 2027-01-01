// Arma «Instalar Klaud.exe»: la ventana con mini Claude que lleva adentro el instalador de siempre.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aca = fileURLToPath(new URL('ventana/', import.meta.url));
// Viene con Windows: no hace falta instalar nada para compilar.
const NET = join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const INGLES = { Mago: 'Wizard', Pirata: 'Pirate', Elegante: 'Fancy', Superhéroe: 'Superhero', Rockero: 'Rocker', Invierno: 'Winter', Hincha: 'Soccer fan', Ninja: 'Ninja', Angelito: 'Little angel', Cumpleaños: 'Birthday' };
export const FONDOS = ['bloques', 'aurora', 'estrellas', 'lluvia', 'atardecer', 'oceano', 'bosque', 'noche'];

// Los dibujos, la ropa y los gestos salen del mismo archivo que usa la app.
export async function textoMini() {
  globalThis.matchMedia ??= () => ({ matches: false });
  globalThis.document ??= { documentElement: { classList: { contains: () => false } }, body: { classList: { contains: () => false } } };
  const { amigo, CONJUNTOS, GESTOS, piezas, SIN_ROPA } = await import('../../src/renderer/mini.js');
  const conjuntos = [['Sin ropa', {}], ...CONJUNTOS];
  const gestos = { ...Object.fromEntries(Object.entries(GESTOS).map(([id, [, pasos]]) => [id, pasos])), festejito: [['festeja', 90, 0, -3], ['festeja', 90, 0, -5], ['festeja', 90, 0, -2], ['contento', 500]] };
  const plano = (lista) => lista.map((p) => p.map((v) => (typeof v === 'number' ? +v.toFixed(2) : v)).join(',')).join(';');
  const lineas = conjuntos.map(([nombre, ropa]) => `ropa\t${nombre}/${INGLES[nombre] ?? 'No outfit'}\t${JSON.stringify({ ...SIN_ROPA, ...ropa }).slice(1, -1)}`);
  const poses = new Set(['frente', ...Object.values(gestos).flat().map(([pose]) => pose).filter(Boolean)]);
  conjuntos.forEach(([, ropa], n) => { for (const pose of poses) lineas.push(`pose\t${n}\t${pose}\t${plano([...piezas(pose, ropa), ...amigo(ropa)])}`); });
  const extras = new Map();
  const extra = (lista) => {
    if (!lista?.length) return -1;
    const texto = plano(lista);
    if (!extras.has(texto)) extras.set(texto, extras.size);
    return extras.get(texto);
  };
  for (const [id, pasos] of Object.entries(gestos)) {
    lineas.push(`gesto\t${id}\t${pasos.map(([pose, ms, dx = 0, dy = 0, delante, atras]) => [pose ?? '', ms, dx, dy, extra(delante), extra(atras)].join(',')).join(';')}`);
  }
  return [...lineas, ...[...extras.keys()].map((texto) => `extra\t${texto}`)].join('\n');
}

export async function armarVentana({ paquete, salida, taller, producto, version, datos, inicio, tamano }) {
  const compilador = join(NET, 'csc.exe');
  if (!existsSync(compilador)) throw new Error('No encontré el compilador de .NET Framework 4 que trae Windows: sin él no se arma la ventana del instalador.');
  const ficha = { producto, version, datos, inicio: inicio ? 1 : 0, tamano, letra: 'Rusty Bloques', huella: createHash('sha512').update(readFileSync(paquete)).digest('base64') };
  writeFileSync(join(taller, 'ficha.txt'), Object.entries(ficha).map(([clave, valor]) => `${clave}=${valor}`).join('\n'));
  writeFileSync(join(taller, 'mini.txt'), await textoMini());
  // Sin esto Windows la agranda como una foto y se ve borrosa; tampoco tiene que pedir permisos de administrador.
  writeFileSync(join(taller, 'ventana.manifest'), `<?xml version="1.0" encoding="utf-8"?><assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1"><assemblyIdentity version="1.0.0.0" name="Klaud.Instalador"/><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo><application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware></windowsSettings></application></assembly>`);
  writeFileSync(join(taller, 'version.cs'), `[assembly: System.Reflection.AssemblyVersion("${version.split('-')[0]}.0")]`);
  const recursos = { ficha: join(taller, 'ficha.txt'), mini: join(taller, 'mini.txt'), paquete, icono: join(aca, 'klaud.ico'), 'bloques-400': join(aca, 'bloques-400.ttf'), 'bloques-700': join(aca, 'bloques-700.ttf'), ...Object.fromEntries(FONDOS.map((id) => [`fondo-${id}`, join(aca, 'fondos', `${id}.jpg`)])) };
  const wpf = ['PresentationCore', 'PresentationFramework', 'WindowsBase'].map((n) => `/reference:${join(NET, 'WPF', `${n}.dll`)}`);
  try {
    execFileSync(compilador, ['/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/utf8output', '/codepage:65001', `/out:${salida}`, `/win32icon:${recursos.icono}`, `/win32manifest:${join(taller, 'ventana.manifest')}`, ...wpf, '/reference:System.Xaml.dll',
      ...Object.entries(recursos).map(([nombre, ruta]) => `/resource:${ruta},${nombre}`), join(taller, 'version.cs'), join(aca, 'Instalador.cs')], { encoding: 'utf8', windowsHide: true });
  } catch (error) { throw new Error(`No se pudo compilar la ventana del instalador:\n${error.stdout}`); }
}
