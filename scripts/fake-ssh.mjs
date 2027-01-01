// `ssh` falso para las pruebas: «la otra máquina» es una carpeta temporal (PRUEBA_SSH_HOME) y sus
// comandos los corre el `sh` de Git para Windows. No abre ninguna conexión.
//   desconocida@…  su identidad no está confirmada hasta contestar «yes» en la terminal
//   sinclave@…     no acepta la clave        apagada@…  no responde
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

const args = process.argv.slice(2);
const corte = args.indexOf('--');
const [destino, comando] = args.slice(corte + 1);
const casa = process.env.PRUEBA_SSH_HOME;
const interactiva = args.includes('-t');
const salir = (texto) => { process.stderr.write(`${texto}\r\n`); process.exit(255); };
appendFileSync(join(casa, 'ssh.jsonl'), `${JSON.stringify({ args: args.slice(0, corte), destino, comando, clave: process.env.ANTHROPIC_API_KEY ?? null })}\n`);

if (destino.startsWith('sinclave@')) salir(`${destino}: Permission denied (publickey).`);
if (destino.startsWith('apagada@')) salir('ssh: connect to host apagada port 22: Connection timed out');
const confirmada = join(casa, 'identidad-confirmada');
if (destino.startsWith('desconocida@') && !existsSync(confirmada)) {
  if (!interactiva) salir('No ED25519 host key is known for desconocida and you have requested strict checking.\r\nHost key verification failed.');
  const consola = createInterface({ input: process.stdin, output: process.stdout });
  const respuesta = await consola.question('ED25519 key fingerprint is SHA256:prueba.\r\nAre you sure you want to continue connecting (yes/no)? ');
  consola.close();
  if (respuesta.trim() !== 'yes') salir('Host key verification failed.');
  writeFileSync(confirmada, '');
}

const unix = (ruta) => ruta.replace(/^([A-Za-z]):/, (_, letra) => `/${letra.toLowerCase()}`).replaceAll('\\', '/');
const env = { ...process.env, HOME: unix(casa), USERPROFILE: casa, SHELL: '/usr/bin/sh', DESDE_SSH: '1' };
// El Git de Windows no entiende rutas como /c/carpeta.
const paraGit = comando.replace(/(git -C \S*?)\/([a-z])\//, '$1$2:/')
  + (comando.includes('--show-toplevel') ? " | sed -E 's#^([A-Za-z]):/#/\\L\\1/#'" : '');
const proceso = spawn('C:\\Program Files\\Git\\usr\\bin\\sh.exe', ['-c', `PATH="/usr/bin:/mingw64/bin:$PATH"\n${paraGit}`], { env, stdio: 'inherit' });
proceso.on('exit', (codigo) => process.exit(codigo ?? 1));
