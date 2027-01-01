// Filtro, agrupación y orden de la lista de sesiones de Code. Sin pantalla: solo decide qué va y dónde.
const DIA = 86_400_000;

export const VACIO = { estados: [], carpetas: [], actividad: null, texto: '' };
export const hayFiltro = ({ estados, carpetas, actividad, texto }) => Boolean(estados.length || carpetas.length || actividad || texto.trim());

// Cómo está una sesión ahora: es lo mismo que dice su icono.
export function estadoDe(sesion, remota) {
  if (sesion.esperando) return 'espera';
  if (sesion.enCurso || remota?.estado === 'busy') return 'trabajando';
  if (sesion.sinNube) return 'sin-nube';
  return sesion.viva || remota ? 'activa' : 'cerrada';
}

// «Activas» son todas las abiertas, también las que trabajan, esperan o quedaron sin nube.
export const CUMPLE = {
  activas: (sesion, estado) => estado !== 'cerrada',
  trabajando: (sesion, estado) => estado === 'trabajando',
  espera: (sesion, estado) => estado === 'espera',
  'sin-nube': (sesion, estado) => estado === 'sin-nube',
  cerradas: (sesion, estado) => estado === 'cerrada',
  sinleer: (sesion) => sesion.noLeido,
};

// Un worktree cuenta como la carpeta de la que salió, y Windows no distingue mayúsculas.
export const carpetaDe = (sesion) => sesion.arbol?.raiz ?? sesion.carpeta ?? '';
export const claveCarpeta = (ruta) => (/^([a-z]:|\\\\)/i.test(ruta) ? ruta.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase() : ruta.replace(/(.)\/+$/, '$1'));

const inicioDelDia = (ahora) => new Date(ahora).setHours(0, 0, 0, 0);
const DESDE = { hoy: inicioDelDia, semana: (ahora) => inicioDelDia(ahora) - 6 * DIA, mes: (ahora) => inicioDelDia(ahora) - 29 * DIA };
const sinAcentos = (texto) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const ORDEN = {
  actividad: (a, b) => b.modificado - a.modificado,
  creacion: (a, b) => (b.creado ?? 0) - (a.creado ?? 0),
  nombre: (a, b) => a.titulo.localeCompare(b.titulo, undefined, { numeric: true, sensitivity: 'base' }),
};

// `estado(sesion)` dice cómo está. Entre opciones de un mismo grupo alcanza con cumplir una; entre grupos, todas.
export function filtrar(sesiones, filtro, { estado, orden = 'actividad', ahora = Date.now() }) {
  const palabras = sinAcentos(filtro.texto).split(/\s+/).filter(Boolean);
  const desde = DESDE[filtro.actividad]?.(ahora) ?? 0;
  return sesiones.filter((sesion) => {
    const actual = estado(sesion);
    return (!filtro.estados.length || filtro.estados.some((cual) => CUMPLE[cual](sesion, actual)))
      && (!filtro.carpetas.length || filtro.carpetas.includes(claveCarpeta(carpetaDe(sesion))))
      && sesion.modificado >= desde
      && palabras.every((palabra) => sinAcentos(sesion.titulo).includes(palabra));
  }).sort((a, b) => Number(Boolean(b.fijado)) - Number(Boolean(a.fijado)) || (ORDEN[orden] ?? ORDEN.actividad)(a, b));
}

const ESTADOS = ['espera', 'trabajando', 'activa', 'sin-nube', 'cerrada'];
function tramo(momento, ahora) {
  const hoy = inicioDelDia(ahora);
  if (momento >= hoy) return 'hoy';
  if (momento >= hoy - DIA) return 'ayer';
  if (momento >= hoy - 6 * DIA) return 'semana';
  return momento >= hoy - 29 * DIA ? 'mes' : 'antes';
}

// [{ clave, sesiones }] en el orden en que se muestran. Cada sesión va en un solo grupo.
export function agrupar(sesiones, por, { estado, orden, ahora = Date.now() }) {
  if (!['fecha', 'estado', 'carpeta'].includes(por)) return [{ clave: null, sesiones }];
  const clave = { fecha: (s) => tramo(orden === 'creacion' ? s.creado ?? 0 : s.modificado, ahora), estado, carpeta: (s) => claveCarpeta(carpetaDe(s)) }[por];
  const grupos = new Map();
  for (const sesion of sesiones) {
    const cual = clave(sesion);
    if (!grupos.has(cual)) grupos.set(cual, { clave: cual, sesiones: [] });
    grupos.get(cual).sesiones.push(sesion);
  }
  const fijos = { fecha: ['hoy', 'ayer', 'semana', 'mes', 'antes'], estado: ESTADOS }[por];
  return fijos ? fijos.filter((cual) => grupos.has(cual)).map((cual) => grupos.get(cual)) : [...grupos.values()];
}
