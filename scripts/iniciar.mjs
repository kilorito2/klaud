// Lanza Electron como aplicación aunque el entorno tenga ELECTRON_RUN_AS_NODE=1.
import { spawn } from 'node:child_process';
import { rutaElectron } from './electron-ruta.mjs';

const entorno = { ...process.env };
delete entorno.ELECTRON_RUN_AS_NODE;
const hijo = spawn(rutaElectron(), ['.', ...process.argv.slice(2)], { stdio: 'inherit', env: entorno });
hijo.on('exit', (codigo) => process.exit(codigo ?? 0));
