// Colorea el código de las respuestas. Alcanza con reconocer comentarios, textos, números y palabras
// clave: no entiende cada lenguaje, pero nunca cambia el texto (solo lo envuelve).
import { h } from './ui.js';

const CLAVES = new Set(('abstract and as async await begin bool boolean break case catch char class const continue def default defer del delete do double elif else end enum except export extends extern false final finally float fn for from func function go goto if impl implements import in include instanceof int interface is lambda let local long match mod module mut namespace new nil none not null or override package pass private protected pub public raise return self short static string struct super switch then this throw trait true try type typeof undefined union unsafe use using var void volatile when where while with yield '
  + 'select insert update delete into values join left right inner on group order by having limit create table alter drop').split(' '));
const CON_GATO = new Set(['py', 'python', 'sh', 'bash', 'shell', 'zsh', 'rb', 'ruby', 'yaml', 'yml', 'toml', 'r', 'perl', 'powershell', 'ps1', 'dockerfile', 'make', 'makefile', 'ini', 'conf', 'elixir']);
const CON_GUIONES = new Set(['sql', 'lua', 'haskell', 'hs', 'ada']);
const SIN_COLOR = new Set(['', 'text', 'txt', 'plain', 'plaintext', 'markdown', 'md', 'log', 'output']);
const MAXIMO = 40_000;

function patron(lenguaje) {
  const comentarios = ['\\/\\*[\\s\\S]*?(?:\\*\\/|$)', '<!--[\\s\\S]*?(?:-->|$)'];
  if (CON_GATO.has(lenguaje)) comentarios.push('(?<![\\w$&])#[^\\n]*');
  else if (CON_GUIONES.has(lenguaje)) comentarios.push('--[^\\n]*');
  else comentarios.push('(?<!:)\\/\\/[^\\n]*');
  return new RegExp(`(${comentarios.join('|')})|("""[\\s\\S]*?(?:"""|$)|"(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`?)|(\\b\\d[\\w.]*\\b)|([A-Za-z_$][\\w$]*)(\\s*\\()?`, 'g');
}

// Devuelve los trozos del código, listos para poner en un <code>.
export function colorear(texto, lenguaje) {
  const cual = lenguaje.toLowerCase();
  if (texto.length > MAXIMO) return [texto];
  if (cual === 'diff' || cual === 'patch') {
    return texto.split(/(?<=\n)/).map((linea) => (/^\+(?!\+\+)/.test(linea) ? h('span', { class: 'tk-mas' }, linea) : /^-(?!--)/.test(linea) ? h('span', { class: 'tk-menos' }, linea) : linea));
  }
  if (SIN_COLOR.has(cual)) return [texto];
  const trozos = [];
  let desde = 0;
  const poner = (clase, parte, en) => {
    if (en > desde) trozos.push(texto.slice(desde, en));
    trozos.push(h('span', { class: clase }, parte));
    desde = en + parte.length;
  };
  for (const hallado of texto.matchAll(patron(cual))) {
    const [, comentario, cadena, numero, palabra, llamada] = hallado;
    if (comentario) poner('tk-comentario', comentario, hallado.index);
    else if (cadena) poner('tk-texto', cadena, hallado.index);
    else if (numero) poner('tk-numero', numero, hallado.index);
    else if (CLAVES.has(cual === 'sql' ? palabra.toLowerCase() : palabra)) poner('tk-clave', palabra, hallado.index);
    else if (llamada) poner('tk-funcion', palabra, hallado.index);
  }
  trozos.push(texto.slice(desde));
  return trozos;
}

export const TEMAS_CODIGO = {
  claro: [['claude', 'Claude Light'], ['github', 'GitHub Light'], ['solarized', 'Solarized Light'], ['ninguno', 'Sin colores']],
  oscuro: [['claude', 'Claude Dark'], ['github', 'GitHub Dark'], ['monokai', 'Monokai'], ['ninguno', 'Sin colores']],
};
