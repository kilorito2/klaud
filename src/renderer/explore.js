// Explorar: la página de la comunidad de claude.ai, ejemplos terminados que se abren y se copian (src/galeria), e ideas para empezar un chat.
import { openArtifact } from './artifacts.js';
import { startDraft } from './composer.js';
import { locale, t } from './idioma.js';
import { conFoco, head, redibujar } from './pagina.js';
import { abrirPerfil, tienePerfil } from './profile.js';
import { attempt, navigate, refresh } from './store.js';
import { hayWebClaude, paginaClaude } from './web-claude.js';
import { h, icon, iconButton, openMenu, toast } from './ui.js';

const EJEMPLOS = {
  orbitas: { titulo: 'Órbitas', color: '#26345f', texto: 'El sistema solar en movimiento. Tocá un planeta para saber algo de él y mové la velocidad para ver pasar los años.' },
  ritmos: { titulo: 'Caja de ritmos', color: '#7a4a12', texto: 'Armá una base con cinco sonidos y dieciséis pasos. Todo suena en el momento, sin instalar nada.' },
  gastos: { titulo: 'Gastos del mes', color: '#1f5a3a', texto: 'Anotá en qué gastás y mirá cómo se reparte. Los montos que trae son de ejemplo: borralos y poné los tuyos.' },
  viborita: { titulo: 'Viborita', color: '#1d4a33', texto: 'El clásico, con récord guardado. Va cada vez más rápido.' },
  paletas: { titulo: 'Paletas', color: '#7b2f3c', texto: 'Elegí un tono y una combinación, y copiá los colores que te gusten con un clic.' },
  memoria: { titulo: 'Memoria', texto: 'Encontrá los ocho pares en la menor cantidad de intentos.' },
  habitos: { titulo: 'Mis hábitos', texto: 'Marcá lo que hiciste cada día de la semana.' },
  concentracion: { titulo: 'Concentración', texto: 'Bloques de 25 minutos con sus pausas y un aviso al terminar.' },
  ganancias: { titulo: 'Calculadora de ganancias', texto: 'Precio, costo y comisión: cuánto te queda por mes.' },
  pizarra: { titulo: 'Pizarra', texto: 'Dibujá a mano y guardá el resultado como imagen.' },
};
const DESTACADOS = ['orbitas', 'ritmos', 'gastos', 'viborita', 'paletas'];
const SECCIONES = [
  ['Jugar un rato', 'Juegos y música que andan apenas los abrís.', ['viborita', 'memoria', 'ritmos']],
  ['Para todos los días', 'Herramientas chicas que podés adaptar a lo tuyo.', ['gastos', 'habitos', 'concentracion', 'ganancias']],
  ['Crear y aprender', 'Para dibujar, elegir colores o mirar el cielo.', ['pizarra', 'paletas', 'orbitas']],
];
const IDEAS = [
  ['Crear', [
    ['Una página personal', 'Crea una página personal de una sola pantalla, en un artefacto. Antes de empezar, pregúntame mi nombre, a qué me dedico y qué estilo me gusta.'],
    ['Un juego propio', 'Quiero crear un juego simple en un artefacto. Preguntame de qué trata, cómo se gana y con qué teclas se juega.'],
    ['Una herramienta para mi trabajo', 'Quiero una herramienta para mi trabajo en un artefacto. Preguntame qué hago hoy a mano y qué datos uso.'],
  ]],
  ['Aprender', [
    ['Un tema desde cero', 'Quiero entender un tema desde cero. Pregúntame cuál y cuánto sé, y explícamelo con ejemplos y un ejercicio al final.'],
    ['Practicar un idioma', 'Conversemos en inglés para practicar. Corrígeme los errores importantes después de cada mensaje, en español.'],
    ['Preparar un examen', 'Ayúdame a preparar un examen: pregúntame la materia y los temas, y hazme preguntas de a una.'],
  ]],
  ['Escribir', [
    ['Mejorar un texto', 'Voy a pegarte un texto. Mejora la claridad sin cambiar mi forma de escribir y dime qué cambiaste.'],
    ['Un correo difícil', 'Ayúdame a escribir un correo difícil. Pregúntame a quién va, qué pasó y qué quiero lograr.'],
    ['Guion para un video', 'Escribe un guion para un video corto. Pregúntame el tema, la duración y a quién le hablo.'],
  ]],
  ['Investigar', [
    ['Comparar opciones', 'Quiero comparar opciones antes de comprar algo. Pregúntame qué busco y mi presupuesto, busca en la web y arma una tabla con las fuentes.'],
    ['Ponerme al día', 'Busca en la web las novedades de esta semana sobre un tema que te voy a decir y resúmelas con sus fuentes.'],
    ['Analizar un archivo', 'Voy a adjuntarte un archivo. Resúmelo, marca lo más importante y dime qué te parece raro.'],
  ]],
];

let destacado = 0;
let solapa = 'comunidad';

const imagen = (id) => h('img', { src: `assets/galeria/${id}-${locale() === 'en' ? 'en' : 'es'}.jpg`, alt: '', draggable: false });

async function abrir(id) {
  const ejemplo = await attempt('galeria:abrir', id);
  if (ejemplo) openArtifact(ejemplo);
}

async function copiar(id) {
  const copia = await attempt('galeria:copiar', id);
  if (!copia) return;
  await refresh();
  navigate('chat', copia.chat);
  toast('Tu copia quedó en Tu biblioteca. Pedile a Claude los cambios que quieras.');
}

function carrusel() {
  const diapositivas = DESTACADOS.map((id, i) => {
    const { titulo, texto, color } = EJEMPLOS[id];
    return h('article', { class: 'hero-slide', style: `--hero-color:${color}`, data: { ejemplo: id }, onclick: () => { if (i !== destacado) ir(i); } },
      h('div', { class: 'hero-copy' },
        h('h2', {}, titulo),
        h('p', {}, texto),
        h('span', { class: 'hero-autor' }, h('img', { src: 'assets/clawst.svg', alt: '' }), h('span', {}, 'Ejemplo de Clawst')),
        h('div', { class: 'hero-acciones' },
          h('button', { class: 'btn-light', onclick: () => abrir(id) }, 'Abrir'),
          h('button', { class: 'hero-copiar', onclick: () => copiar(id) }, 'Crear tu propia copia'))),
      h('div', { class: 'hero-arte' }, imagen(id)));
  });
  const total = diapositivas.length;
  const ir = (i) => {
    destacado = (i + total) % total;
    diapositivas.forEach((diapositiva, k) => {
      const lejos = ((k - destacado + total + Math.floor(total / 2)) % total) - Math.floor(total / 2);
      diapositiva.style.setProperty('--lejos', lejos);
      diapositiva.classList.toggle('fuera', Math.abs(lejos) > 1);
      // Las de los costados se ven, pero no se recorren con el teclado: para eso están las flechas.
      diapositiva.firstElementChild.inert = lejos !== 0;
      diapositiva.ariaHidden = String(lejos !== 0);
    });
  };
  ir(destacado);
  return h('section', { class: 'explore-hero', ariaRoleDescription: 'carrusel', ariaLabel: t('Destacados') }, diapositivas,
    iconButton('flecha-izq', 'Selección anterior', () => ir(destacado - 1), 'hero-arrow prev'),
    iconButton('flecha-derecha', 'Siguiente selección', () => ir(destacado + 1), 'hero-arrow next'));
}

const tarjeta = (id) => {
  const { titulo, texto } = EJEMPLOS[id];
  const mas = iconButton('puntos', `Opciones de ${t(titulo)}`, () => openMenu(mas, [
    { label: 'Abrir', icon: 'play', action: () => abrir(id) },
    { label: 'Crear tu propia copia', icon: 'copiar', action: () => copiar(id) },
  ]), 'icon-btn lib-mas');
  return h('div', { class: 'explore-card', data: { ejemplo: id } },
    h('button', { class: 'explore-card-abrir', onclick: () => abrir(id) }, h('span', { class: 'explore-card-art' }, imagen(id)), h('b', {}, titulo), h('small', {}, texto)), mas);
};

const seccion = (titulo, bajada, ...cuerpo) => h('section', { class: 'explore-section' }, h('h2', {}, titulo), h('p', { class: 'explore-bajada' }, bajada), cuerpo);

const solapas = () => h('div', { class: 'lib-tabs', role: 'tablist' }, [['comunidad', 'Comunidad'], ['ejemplos', 'Ejemplos de Clawst']].map(([id, label]) =>
  h('button', { class: 'lib-tab', role: 'tab', 'aria-selected': String(solapa === id), ...conFoco(`explorar-${id}`), onclick: () => { solapa = id; redibujar(); } }, label)));

export function explorePage() {
  if (hayWebClaude() && solapa === 'comunidad') {
    const { cuerpo, botones } = paginaClaude('/explore');
    return [h('section', { class: 'web-pagina' }, h('header', { class: 'web-cabeza' }, h('h1', {}, 'Explorar'), solapas(), h('div', { class: 'web-botones' }, botones)), cuerpo)];
  }
  return [
    hayWebClaude() && solapas(),
    head('Explorar', null, h('button', { class: 'btn-light', onclick: abrirPerfil }, tienePerfil() ? 'Ver perfil' : 'Crear perfil')),
    carrusel(),
    ...SECCIONES.map(([titulo, bajada, ids]) => seccion(titulo, bajada, h('div', { class: 'explore-cards', data: { cuantas: ids.length } }, ids.map(tarjeta)))),
    seccion('Ideas para empezar', 'Escriben el pedido en un chat nuevo: lo leés, lo cambiás y lo mandás.', h('div', { class: 'explore-ideas' }, IDEAS.map(([categoria, ideas]) =>
      h('div', {}, h('h3', {}, categoria), ideas.map(([titulo, pedido]) => h('button', { class: 'explore-idea', title: pedido, onclick: () => startDraft({ text: pedido }) }, titulo)))))),
  ];
}
