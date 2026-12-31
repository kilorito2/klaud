// `gh` falsa para las pruebas: guarda los pull requests en un archivo y no publica nada.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const archivo = join(homedir(), 'gh.json');
const estado = existsSync(archivo) ? JSON.parse(readFileSync(archivo, 'utf8')) : { prs: {}, llamadas: [] };
const guardar = () => writeFileSync(archivo, JSON.stringify(estado, null, 1));
const git = (...resto) => execFileSync('git', resto, { encoding: 'utf8' }).trim();
const opcion = (nombre) => (args.includes(nombre) ? args[args.indexOf(nombre) + 1] : null);
const fallar = (texto) => { console.error(texto); guardar(); process.exit(1); };
const rama = git('branch', '--show-current');
const orden = args.slice(0, 2).join(' ');
estado.llamadas.push(args);

if (orden === 'repo view') console.log(JSON.stringify({ defaultBranchRef: { name: 'main' }, nameWithOwner: 'prueba/proyecto' }));
else if (orden === 'pr view') {
  const pr = estado.prs[rama];
  if (!pr) fallar(`no pull requests found for branch "${rama}"`);
  // El último commit de la rama publicada, como lo ve GitHub.
  pr.headRefOid = git('rev-parse', `origin/${rama}`);
  if (pr.arreglaEn && pr.headRefOid !== pr.arreglaEn) { pr.statusCheckRollup = [{ name: 'pruebas', conclusion: 'SUCCESS' }]; delete pr.arreglaEn; }
  console.log(JSON.stringify(pr));
} else if (orden === 'pr create') {
  if (estado.prs[rama]) fallar('a pull request already exists');
  estado.prs[rama] = {
    number: Object.keys(estado.prs).length + 7, url: 'https://github.com/prueba/proyecto/pull/7', title: opcion('--title'), cuerpo: opcion('--body'), state: 'OPEN',
    isDraft: args.includes('--draft'), headRefName: opcion('--head'), baseRefName: opcion('--base'), statusCheckRollup: [{ name: 'pruebas', status: 'IN_PROGRESS' }], autoMergeRequest: null,
  };
  console.log(estado.prs[rama].url);
} else if (orden === 'pr merge') estado.prs[rama].autoMergeRequest = args.includes('--auto') ? {} : null;
else if (orden === 'run view') console.log('FALLA: se esperaba 2 y llegó 3');
else fallar(`comando desconocido: ${args.join(' ')}`);
guardar();
