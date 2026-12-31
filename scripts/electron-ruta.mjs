// Resuelve el ejecutable de Electron. En algunos entornos (sandboxes, unidades de red)
// lanzar electron.exe desde node_modules falla al instante; por eso se puede usar una
// copia del mismo runtime en %LOCALAPPDATA%\rusty-runtime\electron o RUSTY_ELECTRON_EXE.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const leerVersion = (archivo) => {
  try { return readFileSync(archivo, 'utf8').trim(); } catch { return null; }
};

export function rutaElectron() {
  if (process.env.RUSTY_ELECTRON_EXE) return process.env.RUSTY_ELECTRON_EXE;
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const copia = join(process.env.LOCALAPPDATA, 'rusty-runtime', 'electron');
    const exe = join(copia, 'electron.exe');
    const versionCopia = leerVersion(join(copia, 'version'));
    const versionPaquete = leerVersion(join(raiz, 'node_modules', 'electron', 'dist', 'version'));
    if (existsSync(exe) && versionCopia && versionCopia === versionPaquete) return exe;
  }
  return electron;
}
