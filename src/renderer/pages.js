// Pantallas de Proyectos, Tu biblioteca, Explorar, Plugins y Claude Duet.
import { createThumbnail } from './artifacts.js';
import { chatMenu } from './chat-actions.js';
import { accionesConector, agregarConector, ESTADOS_CONECTOR } from './connectors.js';
import { abrirPerfil, perfilPage, tienePerfil } from './profile.js';
import { importFolder, readFiles, startDraft } from './composer.js';
import { editProject, newProject, removeProject } from './projects.js';
import { attempt, data, findProject, navigate, onData, onRoute, request, route } from './store.js';
import { confirmDialog, createDialog, h, icon, iconButton, openMenu, showDialog, timeAgo, toast, $ } from './ui.js';
import { openSettings } from './settings.js';
import { renderMarkdown } from './markdown.js';

const page = $('#view-page');

const head = (title, subtitle, ...actions) =>
  h('header', { class: 'page-head' }, h('div', {}, h('h1', {}, title), subtitle && h('p', {}, subtitle)), h('div', { class: 'page-actions' }, actions));

const empty = (text) => h('p', { class: 'empty' }, text);

/* ---------- Proyectos ---------- */

// Estado local de la página Proyectos: búsqueda plegable y orden, como en la oficial.
let proyectosBuscando = false;
let proyectosFiltro = '';
let proyectosOrden = 'recientes';

function refrescarProyectos() {
  drawn = null;
  render();
}

function filtrarProyectos() {
  const texto = proyectosFiltro.trim().toLowerCase();
  let visibles = 0;
  for (const tarjeta of page.querySelectorAll('.card[data-buscar]')) {
    const oculta = Boolean(texto) && !tarjeta.dataset.buscar.toLowerCase().includes(texto);
    tarjeta.hidden = oculta;
    if (!oculta) visibles += 1;
  }
  const sinResultados = page.querySelector('.proj-sin-resultados');
  if (sinResultados) sinResultados.hidden = visibles > 0;
}

function projectsPage() {
  const open = (project) => project && navigate('proyecto', project.id);
  const nuevo = async () => open(await newProject());
  const buscar = iconButton('buscar', 'Buscar proyectos', () => {
    proyectosBuscando = !proyectosBuscando;
    proyectosFiltro = '';
    refrescarProyectos();
  });
  const ordenar = iconButton('cambios', 'Ordenar proyectos', () =>
    openMenu(ordenar, [
      { label: 'Más recientes', icon: 'refrescar', action: () => { proyectosOrden = 'recientes'; refrescarProyectos(); } },
      { label: 'Nombre (A–Z)', icon: 'proyectos', action: () => { proyectosOrden = 'nombre'; refrescarProyectos(); } },
    ]),
  );
  ordenar.dataset.orden = proyectosOrden;
  const mas = iconButton('puntos', 'Más opciones', () =>
    openMenu(mas, [
      { label: 'Desde una carpeta…', icon: 'carpeta', action: async () => open(await importFolder()) },
    ]),
  );
  const campo = proyectosBuscando
    ? h('label', { class: 'library-search proj-search' }, icon('buscar'),
        h('input', {
          type: 'search', value: proyectosFiltro, placeholder: 'Buscar proyectos', ariaLabel: 'Buscar proyectos',
          oninput: (event) => { proyectosFiltro = event.target.value; filtrarProyectos(); },
        }))
    : null;
  const cabecera = head('Proyectos', null, campo, buscar, ordenar, mas,
    h('button', { class: 'btn-light', onclick: nuevo }, 'Nuevo proyecto'));
  if (data.proyectos.length === 0) {
    return [
      cabecera,
      h('div', { class: 'empty-state proj-empty' },
        h('span', { class: 'empty-icon' }, icon('proyectos')),
        h('b', {}, '¿Quieres comenzar un proyecto?'),
        h('p', {}, 'Reúne chats que comparten instrucciones y archivos. Pide las cosas a medida que surjan y cada chat del proyecto las tendrá en cuenta.'),
        h('button', { class: 'btn-gray', onclick: nuevo }, 'Nuevo proyecto')),
    ];
  }
  const lista = [...data.proyectos].sort((a, b) => (proyectosOrden === 'nombre'
    ? String(a.nombre).localeCompare(String(b.nombre), 'es', { sensitivity: 'base' })
    : (b.modificado ?? 0) - (a.modificado ?? 0)));
  requestAnimationFrame(() => {
    filtrarProyectos();
    if (proyectosBuscando) page.querySelector('.proj-search input')?.focus();
  });
  return [
    cabecera,
    h('div', { class: 'cards' }, lista.map((project) =>
      h('button', { class: 'card', 'data-buscar': `${project.nombre} ${project.descripcion ?? ''}`, onclick: () => open(project) },
        h('b', { class: 'clip' }, project.nombre),
        h('span', { class: 'card-text' }, project.descripcion),
        h('small', {}, `Actualizado ${timeAgo(project.modificado)}`)))),
    h('p', { class: 'empty proj-sin-resultados', hidden: true }, 'No hay proyectos que coincidan.'),
  ];
}

function projectPage(id) {
  const project = findProject(id);
  if (!project) return [head('Proyecto'), empty('Este proyecto ya no existe.')];
  const chats = data.chats.filter((chat) => chat.proyecto === id);
  const files = h('input', {
    type: 'file', multiple: true, hidden: true,
    onchange: async () => {
      const agregar = await readFiles([...files.files]);
      if (agregar.length) await attempt('proyecto:archivos', { id, agregar });
    },
  });
  const instructions = h('textarea', {
    class: 'field', rows: 6, value: project.instrucciones, ariaLabel: 'Instrucciones',
    placeholder: 'Cómo quieres que responda Claude en los chats de este proyecto. Se guarda solo.',
    onchange: () => attempt('proyecto:guardar', { id, instrucciones: instructions.value }),
  });
  const more = iconButton('puntos', 'Más opciones', () =>
    openMenu(more, [
      { label: 'Editar…', icon: 'nuevo', action: () => editProject(project) },
      'hr',
      { label: 'Eliminar…', icon: 'papelera', danger: true, action: () => removeProject(project) },
    ]),
  );
  return [
    head(project.nombre, project.descripcion, more, h('button', { class: 'btn-light', onclick: () => startDraft({ project: id }) }, 'Nuevo chat')),
    h('h2', {}, 'Instrucciones'),
    instructions,
    h('div', { class: 'section-head' }, h('h2', {}, 'Archivos'), h('button', { class: 'btn-quiet', onclick: () => files.click() }, 'Agregar'), files),
    project.archivos.length === 0
      ? empty('Claude va a tener en cuenta los archivos que agregues en todos los chats del proyecto.')
      : h(
          'ul',
          { class: 'rows' },
          project.archivos.map((file) =>
            h(
              'li',
              { class: 'row' },
              icon('archivo'),
              h('span', { class: 'clip', title: file.nombre }, file.nombre),
              iconButton('cerrar', `Quitar ${file.nombre}`, () => attempt('proyecto:archivos', { id, quitar: file.id })),
            ),
          ),
        ),
    h('h2', {}, 'Chats'),
    chats.length === 0
      ? empty('Todavía no hay chats en este proyecto.')
      : h(
          'ul',
          { class: 'rows' },
          chats.map((chat) => {
            const button = iconButton('puntos', `Opciones de ${chat.titulo}`, () => openMenu(button, chatMenu(chat)));
            return h(
              'li',
              { class: 'row' },
              h('button', { class: 'row-main', onclick: () => navigate('chat', chat.id) }, h('span', { class: 'clip' }, chat.titulo), h('small', {}, timeAgo(chat.modificado))),
              button,
            );
          }),
        ),
  ];
}

/* ---------- Tu biblioteca ---------- */

// Más allá de estas, las miniaturas muestran el texto en vez de una vista en vivo.
const LIVE_THUMBNAILS = 40;

// Estado local de «Tu biblioteca» (pestaña, filtros, vista) como en la app oficial.
let bibliotecaTab = 'artefactos';
let bibliotecaFiltro = '';
let bibliotecaTipo = '';
let bibliotecaPersona = 'todas';
let bibliotecaVista = 'grid';
const TIPOS_ARTEFACTO = { html: 'HTML', svg: 'SVG', markdown: 'Markdown', codigo: 'Código', code: 'Código' };
const PLANTILLAS_BIB = [
  ['Documentos', 'archivo', '#1f4f9c', 'Crea un documento en un artefacto, con título, secciones y una buena jerarquía visual. Preguntame el tema y el tono antes de empezar.'],
  ['Diapositivas', 'biblioteca', '#6b3a1e', 'Crea una presentación de diapositivas en un artefacto HTML, con portada, secciones y diapositivas navegables. Preguntame el tema y la audiencia.'],
  ['Hoja de cálculo', 'cambios', '#1e5a2a', 'Crea una hoja de cálculo en un artefacto HTML con columnas, filas, totales y fórmulas útiles. Preguntame qué datos quiero organizar.'],
  ['Diseño', 'explorar', '#4a2a7a', 'Crea una propuesta de diseño visual en un artefacto HTML: una pantalla completa, moderna y responsive. Preguntame qué producto o marca es.'],
  ['Datos', 'programadas', '#7a1f2b', 'Analiza datos y crea un panel visual en un artefacto HTML con gráficos y conclusiones. Preguntame qué datos voy a usar.'],
  ['Pizarra', 'web', '#6b2456', 'Crea una pizarra interactiva en un artefacto HTML para organizar ideas con notas y conexiones. Preguntame sobre qué tema quiero trabajar.'],
  ['Crea el tuyo', 'codigo', '#3a3a3a', 'Quiero crear un artefacto propio. Preguntame qué página, herramienta o visualización necesito.'],
  ['Webflow Home · Webflow', 'web', '#1d4a6b', 'Ayudame a diseñar la página de inicio de un sitio para Webflow: estructura, secciones, textos y estilo. Preguntame de qué negocio se trata.'],
];

function abrirPlantillaBiblioteca(prompt) {
  navigate('home');
  const campo = $('#prompt-chat');
  if (!campo) return;
  campo.value = prompt;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  campo.focus();
}

function refrescarBiblioteca() {
  // `drawn` y `render` se declaran más abajo; aquí ya existen cuando se pulsa un control.
  drawn = null;
  render();
}

function filtrarBiblioteca() {
  const texto = bibliotecaFiltro.trim().toLowerCase();
  for (const elemento of page.querySelectorAll('[data-buscar]')) {
    elemento.hidden = Boolean(texto) && !elemento.dataset.buscar.toLowerCase().includes(texto);
  }
}

function tarjetaBiblioteca(artifact, index, remove) {
  const chat = data.chats.find(({ id }) => id === artifact.chat);
  const more = iconButton('puntos', `Opciones de ${artifact.titulo}`, () =>
    openMenu(more, [
      ...(chat ? [{ label: 'Ir al chat', icon: 'espera', action: () => navigate('chat', chat.id) }] : []),
      { label: 'Descargar…', icon: 'bajar', action: () => attempt('artefacto:descargar', artifact) },
      'hr',
      { label: 'Eliminar…', icon: 'papelera', danger: true, action: () => remove(artifact) },
    ]),
  );
  return h(
    'div',
    { class: 'library-item', 'data-buscar': artifact.titulo },
    createThumbnail(artifact, index < LIVE_THUMBNAILS),
    h('div', { class: 'library-info' }, h('span', { class: 'clip' }, artifact.titulo), more),
  );
}

function libraryPage() {
  const remove = async ({ id, titulo }) => {
    const accepted = await confirmDialog('Eliminar artefacto', `Se va a eliminar «${titulo}» de tu biblioteca. No se puede deshacer.`, 'Eliminar');
    if (accepted) attempt('artefacto:eliminar', id);
  };
  const tabs = [['recientes', 'Recientes'], ['artefactos', 'Artefactos'], ['chats', 'Chats'], ['programadas', 'Programadas']];
  const tipos = [...new Set(data.artefactos.map((a) => a.tipo).filter(Boolean))];
  const filtrados = data.artefactos
    .filter((a) => !bibliotecaTipo || a.tipo === bibliotecaTipo)
    .map((artifact, index) => ({ artifact, index }));
  const filtros = h('div', { class: 'lib-filtros' },
    h('button', { class: 'option with-icon', type: 'button', onclick: (event) => openMenu(event.currentTarget, [
      { label: 'Todos los tipos', checked: !bibliotecaTipo, action: () => { bibliotecaTipo = ''; refrescarBiblioteca(); } },
      ...tipos.map((tipo) => ({ label: TIPOS_ARTEFACTO[tipo] ?? tipo, checked: bibliotecaTipo === tipo, action: () => { bibliotecaTipo = tipo; refrescarBiblioteca(); } })),
    ]) }, h('span', {}, bibliotecaTipo ? (TIPOS_ARTEFACTO[bibliotecaTipo] ?? bibliotecaTipo) : 'Tipo'), icon('abajo')),
    h('button', { class: 'option with-icon', type: 'button', onclick: (event) => openMenu(event.currentTarget, [
      { label: 'Cualquier persona', checked: bibliotecaPersona === 'todas', action: () => { bibliotecaPersona = 'todas'; refrescarBiblioteca(); } },
      { label: 'Creadas por mí', checked: bibliotecaPersona === 'mias', action: () => { bibliotecaPersona = 'mias'; refrescarBiblioteca(); } },
    ]) }, h('span', {}, bibliotecaPersona === 'mias' ? 'Creadas por mí' : 'Cualquier persona'), icon('abajo')),
    h('div', { class: 'lib-vistas' },
      h('button', { class: 'icon-btn', type: 'button', title: 'Vista de cuadrícula', ariaLabel: 'Vista de cuadrícula', 'aria-pressed': String(bibliotecaVista === 'grid'), onclick: () => { bibliotecaVista = 'grid'; refrescarBiblioteca(); } }, icon('explorar')),
      h('button', { class: 'icon-btn', type: 'button', title: 'Vista de lista', ariaLabel: 'Vista de lista', 'aria-pressed': String(bibliotecaVista === 'lista'), onclick: () => { bibliotecaVista = 'lista'; refrescarBiblioteca(); } }, icon('grip')),
    ),
    h('button', { class: 'btn-light lib-crear', type: 'button', onclick: (event) => openMenu(event.currentTarget, PLANTILLAS_BIB.map(([label, icono, , prompt]) => ({ label, icon: icono, action: () => abrirPlantillaBiblioteca(prompt) }))) }, 'Crear ', icon('abajo')),
  );
  const tiles = h('section', { class: 'lib-nuevo' },
    h('h2', {}, 'Crea algo nuevo'),
    h('div', { class: 'lib-tiles' },
      ...PLANTILLAS_BIB.map(([label, icono, color, prompt]) =>
        h('button', { class: 'lib-tile', type: 'button', style: `--tile-color:${color}`, title: label, onclick: () => abrirPlantillaBiblioteca(prompt) },
          h('span', { class: 'lib-tile-ico' }, icon(icono)), h('span', { class: 'lib-tile-label' }, label))),
    ),
  );
  const cabecera = h('header', { class: 'page-head library-head' },
    h('div', {}, h('h1', {}, 'Tu biblioteca')),
    h('label', { class: 'library-search' }, icon('buscar'), h('input', { type: 'search', value: bibliotecaFiltro, placeholder: 'Buscar', ariaLabel: 'Buscar en la biblioteca', oninput: (event) => { bibliotecaFiltro = event.target.value; filtrarBiblioteca(); } })),
  );
  const pestanas = h('div', { class: 'lib-tabs', role: 'tablist' },
    ...tabs.map(([id, label]) => h('button', { class: 'lib-tab', type: 'button', role: 'tab', 'aria-selected': String(bibliotecaTab === id), onclick: () => { bibliotecaTab = id; refrescarBiblioteca(); } }, label)),
  );
  const barra = h('div', { class: 'lib-toolbar' }, pestanas, bibliotecaTab === 'artefactos' ? filtros : null);
  const filaChat = (chat) => h('li', { class: 'row', 'data-buscar': chat.titulo },
    icon('espera'),
    h('button', { class: 'row-main', onclick: () => navigate('chat', chat.id) },
      h('span', { class: 'clip' }, chat.titulo),
      h('small', {}, timeAgo(chat.modificado))));
  let contenido;
  if (bibliotecaTab === 'chats') {
    contenido = data.chats.length === 0 ? empty('Todavía no hay chats.') : h('ul', { class: 'rows' }, ...data.chats.map(filaChat));
  } else if (bibliotecaTab === 'programadas') {
    const filas = (data.programadas ?? []).map((tarea) => h('li', { class: 'row', 'data-buscar': tarea.nombre },
      icon('programadas'),
      h('button', { class: 'row-main', onclick: () => navigate('programadas') },
        h('span', { class: 'clip' }, tarea.nombre),
        h('small', {}, tarea.activa === false ? 'Pausada' : 'Activa'))));
    contenido = (data.programadas ?? []).length === 0 ? empty('No hay tareas programadas.') : h('ul', { class: 'rows' }, ...filas);
  } else {
    const artefactos = bibliotecaTab === 'recientes' ? [...filtrados].sort((a, b) => (b.artifact.modificado ?? 0) - (a.artifact.modificado ?? 0)) : filtrados;
    const chatsRecientes = data.chats.slice(0, 8).map(filaChat);
    const archivosRecientes = data.archivos.map((file) => h('li', { class: 'row', 'data-buscar': file.nombre },
      icon('archivo'),
      h('button', { class: 'row-main', onclick: () => navigate('chat', file.chat) },
        h('span', { class: 'clip' }, file.nombre),
        h('small', { class: 'clip' }, file.tituloChat))));
    contenido = [
      bibliotecaTab === 'artefactos' ? tiles : null,
      artefactos.length === 0
        ? empty('Pídele a Claude una página, un documento o un gráfico y va a aparecer acá.')
        : h('div', { class: `library${bibliotecaVista === 'lista' ? ' vista-lista' : ''}` }, ...artefactos.map(({ artifact, index }) => tarjetaBiblioteca(artifact, index, remove))),
      bibliotecaTab === 'recientes' && data.chats.length > 0 ? h('h2', {}, 'Chats recientes') : null,
      bibliotecaTab === 'recientes' && data.chats.length > 0 ? h('ul', { class: 'rows' }, ...chatsRecientes) : null,
      bibliotecaTab === 'recientes' && data.archivos.length > 0 ? h('h2', {}, 'Archivos') : null,
      bibliotecaTab === 'recientes' && data.archivos.length > 0 ? h('ul', { class: 'rows' }, ...archivosRecientes) : null,
    ];
  }
  requestAnimationFrame(filtrarBiblioteca);
  return [cabecera, barra, ...(Array.isArray(contenido) ? contenido.flat().filter(Boolean) : [contenido])];
}

/* ---------- Explorar ---------- */

const IDEAS = [
  ['Crear', [
    ['Una página personal', 'Crea una página personal de una sola pantalla, en un artefacto. Antes de empezar, pregúntame mi nombre, a qué me dedico y qué estilo me gusta.'],
    ['Un juego simple', 'Crea un juego de la viborita en un artefacto, con puntaje y dificultad que aumente.'],
    ['Una calculadora de ganancias', 'Crea en un artefacto una calculadora de ganancias: precio de venta, costo, comisiones y cantidad por mes, con el resultado mensual y anual.'],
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

// Estado local de Explorar: carrusel destacado y secciones desplegables.
let explorarDestacada = 0;
const explorarCompletas = new Set();
const EXPLORAR_DESTACADAS = [
  { title: 'Una página personal', text: IDEAS[0][1][0][1], color: '#8a2f2a', icono: 'explorar' },
  { title: 'Un juego simple', text: IDEAS[0][1][1][1], color: '#1f4f6b', icono: 'codigo' },
  { title: 'Comparar opciones', text: IDEAS[3][1][0][1], color: '#2a4a33', icono: 'web' },
];

function refrescarExplorar() {
  drawn = null;
  render();
}

function explorePage() {
  const hero = EXPLORAR_DESTACADAS[explorarDestacada % EXPLORAR_DESTACADAS.length];
  const abrir = (text) => startDraft({ text });
  const girar = (paso) => {
    explorarDestacada = (explorarDestacada + paso + EXPLORAR_DESTACADAS.length) % EXPLORAR_DESTACADAS.length;
    refrescarExplorar();
  };
  const seccion = ([category, ideas]) => {
    const abierta = explorarCompletas.has(category);
    const visibles = abierta ? ideas : ideas.slice(0, 2);
    return h('section', { class: 'explore-section' },
      h('div', { class: 'explore-section-head' },
        h('h3', {}, category),
        ideas.length > 2 && h('button', {
          class: 'btn-link', type: 'button',
          onclick: () => { if (abierta) explorarCompletas.delete(category); else explorarCompletas.add(category); refrescarExplorar(); },
        }, abierta ? 'Mostrar menos' : 'Mostrar todo')),
      h('div', { class: 'cards explore-cards' }, visibles.map(([title, text]) =>
        h('button', { class: 'card explore-card', onclick: () => abrir(text) },
          h('span', { class: 'explore-card-art', 'aria-hidden': 'true' }, icon('explorar')),
          h('b', {}, title), h('span', { class: 'card-text' }, text)))));
  };
  return [
    head('Explorar', null, h('button', {
      class: 'btn-light',
      onclick: abrirPerfil,
    }, tienePerfil() ? 'Ver perfil' : 'Crear perfil')),
    h('div', { class: 'explore-hero', style: `--hero-color:${hero.color}` },
      h('div', { class: 'explore-hero-copy' },
        h('h2', {}, hero.title),
        h('p', {}, hero.text),
        h('span', { class: 'explore-hero-author' },
          h('span', { class: 'explore-hero-avatar', 'aria-hidden': 'true' }, icon('usuario-mas')), 'Plantilla local'),
        h('div', { class: 'explore-hero-actions' },
          h('button', { class: 'btn-light', onclick: () => abrir(hero.text) }, 'Abrir'),
          h('button', { class: 'btn-quiet', onclick: () => abrir(hero.text) }, 'Crear tu propia copia'))),
      h('div', { class: 'explore-hero-art', 'aria-hidden': 'true' }, icon(hero.icono), h('b', {}, hero.title)),
      h('div', { class: 'explore-hero-nav' },
        h('button', { class: 'hero-arrow prev', type: 'button', title: 'Selección anterior', ariaLabel: 'Selección anterior', onclick: () => girar(-1) }, '‹'),
        h('button', { class: 'hero-arrow next', type: 'button', title: 'Siguiente selección', ariaLabel: 'Siguiente selección', onclick: () => girar(1) }, '›'))),
    ...IDEAS.map(seccion),
  ];
}

/* ---------- Plugins ---------- */

const PLUGINS = [
  ['web', 'web', 'Búsqueda web', 'Busca información actual y cita las fuentes. La API cobra 10 dólares cada 1.000 búsquedas, además del uso normal.'],
  ['leer', 'archivo', 'Leer páginas', 'Abre los enlaces que aparecen en el chat y lee su contenido.'],
  ['codigo', 'codigo', 'Ejecutar código', 'Hace cálculos y analiza datos con código, en un entorno aislado de Anthropic. No toca tu computadora.'],
  ['artefactos', 'biblioteca', 'Artefactos', 'Crea páginas, documentos y gráficos que se abren al lado del chat y quedan en Tu biblioteca.'],
];

export function editarMcp() {
  request('conectores:leer').then(({ ruta, texto }) => {
    const area = h('textarea', { class: 'field config-json', rows: 16, value: texto, spellcheck: false, 'aria-label': 'Configuración de conectores MCP' });
    const mensaje = h('p', { class: 'form-error', role: 'alert' });
    const guardar = h('button', { class: 'btn-light', type: 'submit' }, 'Guardar y recargar');
    const form = h(
      'form',
      {
        class: 'form',
        onsubmit: async (event) => {
          event.preventDefault();
          mensaje.textContent = '';
          guardar.disabled = true;
          try {
            await request('conectores:guardar', area.value);
            dialog.close();
            toast('Conectores guardados. Los servidores se están iniciando.');
          } catch (error) {
            mensaje.textContent = error.message;
            guardar.disabled = false;
          }
        },
      },
      h('p', { class: 'hint' }, 'Formato de claude_desktop_config.json: ', h('code', {}, '{ "mcpServers": { "nombre": { "command": "…", "args": [], "env": {} } } }'), '. Archivo: ', ruta),
      area,
      mensaje,
      h('footer', { class: 'dialog-foot' }, h('button', { class: 'btn-quiet', type: 'button', onclick: () => request('sistema:abrir', { que: 'mcp' }).catch((error) => toast(error.message)) }, 'Abrir archivo'), h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'), guardar),
    );
    const dialog = createDialog('Conectores MCP', form, { className: 'mcp-dialog' });
    showDialog(dialog);
    area.focus();
  }).catch((error) => toast(error.message));
}

function conectoresSection() {
  const servidores = data.conectores ?? [];
  const permisos = Object.keys(data.ajustes.mcpPermisos ?? {});
  return [
    h(
      'div',
      { class: 'section-head' },
      h('h2', {}, 'Conectores MCP'),
      h(
        'div',
        { class: 'page-actions' },
        h('button', { class: 'btn-quiet', onclick: () => attempt('conectores:recargar').then(() => toast('Recargando conectores…')) }, 'Recargar'),
        h('button', { class: 'btn-quiet', onclick: () => request('sistema:abrir', { que: 'mcp' }).catch((error) => toast(error.message)) }, 'Abrir mcp.json'),
        h('button', { class: 'btn-light', onclick: editarMcp }, 'Editar configuración'),
      ),
    ),
    h('p', { class: 'hint' }, 'Servidores remotos o programas de esta computadora, con el mismo formato que claude_desktop_config.json. Sus herramientas se ofrecen a Claude en el chat y piden permiso la primera vez.'),
    servidores.length === 0
      ? empty('No hay conectores configurados todavía.')
      : h(
          'ul',
          { class: 'rows connectors' },
          servidores.map((servidor) =>
            h(
              'li',
              { class: 'connector', 'data-buscar': `${servidor.nombre} ${servidor.comando ?? ''} ${(servidor.herramientas ?? []).map((tool) => tool.nombre).join(' ')}` },
              h(
                'div',
                { class: 'connector-head' },
                h('span', { class: 'plug-ico', 'aria-hidden': 'true' }, icon('plugins')),
                h('b', {}, servidor.nombre),
                h('span', { class: `estado estado-${servidor.estado}` }, ESTADOS_CONECTOR[servidor.estado] ?? servidor.estado),
                ...accionesConector(servidor),
              ),
              h('small', { class: 'connector-cmd' }, servidor.comando ? [servidor.comando, ...(servidor.argumentos ?? [])].join(' ') : `${servidor.transporte === 'sse' ? 'SSE' : 'HTTP'} · ${servidor.url}`),
              servidor.error && h('pre', { class: 'connector-error' }, servidor.error),
              servidor.herramientas.length > 0 && h(
                'div',
                { class: 'connector-tools' },
                servidor.herramientas.map((tool) => h('span', { class: 'tool-chip', title: tool.descripcion || tool.nombre }, tool.nombre)),
              ),
            ),
          ),
        ),
    permisos.length > 0 && h(
      'div',
      { class: 'connector-permissions' },
      h('h3', {}, 'Permisos recordados'),
      h(
        'ul',
        { class: 'rows' },
        permisos.map((clave) =>
          h(
            'li',
            { class: 'row' },
            icon('listo'),
            h('span', { class: 'clip' }, clave.replace(':', ' · ')),
            iconButton('cerrar', `Quitar permiso de ${clave}`, () => attempt('conectores:revocar', { clave })),
          ),
        ),
      ),
    ),
  ];
}

// Estado local de Plugins: pestañas Todo/Conectores/Skills y buscador.
let pluginsTab = 'todo';
let pluginsFiltro = '';

function refrescarPlugins() {
  drawn = null;
  render();
}

function filtrarPlugins() {
  const texto = pluginsFiltro.trim().toLowerCase();
  for (const fila of page.querySelectorAll('[data-buscar]')) {
    fila.hidden = Boolean(texto) && !fila.dataset.buscar.toLowerCase().includes(texto);
  }
}

const pluginsPage = () => {
  const porSuscripcion = data.suscripcion?.activa && (data.ajustes.modoAcceso ?? 'auto') !== 'api';
  const pestanas = [['todo', 'Todo'], ['conectores', 'Conectores'], ['skills', 'Skills']];
  const mas = iconButton('puntos', 'Más opciones', () =>
    openMenu(mas, [
      { label: 'Editar configuración…', icon: 'ajustes', action: editarMcp },
      { label: 'Abrir mcp.json', icon: 'archivo', action: () => request('sistema:abrir', { que: 'mcp' }).catch((error) => toast(error.message)) },
      'hr',
      { label: 'Recargar conectores', icon: 'refrescar', action: () => attempt('conectores:recargar').then(() => toast('Recargando conectores…')) },
    ]),
  );
  const agregar = h('button', { class: 'btn-light plug-add', type: 'button' }, 'Agregar');
  agregar.onclick = () => openMenu(agregar, [
    { label: 'Conector personalizado…', detail: 'Servidor remoto, con su dirección', icon: 'web', action: agregarConector },
    { label: 'Servidor local…', detail: 'Un programa de esta computadora', icon: 'plugins', action: editarMcp },
    { label: 'Abrir mcp.json', icon: 'archivo', action: () => request('sistema:abrir', { que: 'mcp' }).catch((error) => toast(error.message)) },
    { label: 'Recargar conectores', icon: 'refrescar', action: () => attempt('conectores:recargar').then(() => toast('Recargando conectores…')) },
  ]);
  const barra = h('div', { class: 'plug-toolbar' },
    h('label', { class: 'library-search plug-search' }, icon('buscar'),
      h('input', {
        type: 'search', value: pluginsFiltro, placeholder: 'Buscar', ariaLabel: 'Buscar plugins',
        oninput: (event) => { pluginsFiltro = event.target.value; filtrarPlugins(); },
      })),
    h('div', { class: 'plug-tabs', role: 'tablist' },
      ...pestanas.map(([id, label]) => h('button', {
        class: 'plug-tab', type: 'button', role: 'tab', 'aria-selected': String(pluginsTab === id),
        onclick: () => { pluginsTab = id; refrescarPlugins(); },
      }, label))),
    agregar,
  );
  const herramientas = [
    porSuscripcion && h(
      'p',
      { class: 'hint' },
      'Con tu suscripción de Claude, la búsqueda web, la lectura de páginas, los artefactos y los conectores MCP funcionan a través de Claude Code. ' +
        '«Ejecutar código» usa un intérprete de JavaScript aislado para cálculos (sin archivos ni red), no el sandbox de Anthropic. ' +
        'La ejecución de código en el sandbox de Anthropic y las herramientas del servidor se usan con clave de API.',
    ),
    h('h2', {}, 'Herramientas integradas'),
    h('ul', { class: 'rows' }, PLUGINS.map(([id, iconId, name, text]) =>
      h('li', { 'data-buscar': `${name} ${text}` }, h(
        'label',
        { class: 'plugin' },
        icon(iconId),
        h('span', { class: 'plugin-text' }, h('b', {}, name), h('small', {}, text)),
        h('input', {
          type: 'checkbox', class: 'switch', role: 'switch', checked: data.ajustes.plugins[id], data: { plugin: id },
          onchange: (event) => attempt('ajustes:cambiar', { plugins: { [id]: event.target.checked } }),
        }),
      )),
    )),
  ].filter(Boolean);
  const conectores = conectoresSection();
  const cuerpo = [
    pluginsTab !== 'conectores' ? herramientas : [],
    pluginsTab !== 'skills' ? conectores : [],
  ].flat();
  requestAnimationFrame(() => { filtrarPlugins(); });
  return [head('Plugins', null, mas), barra, ...cuerpo];
};

/* ---------- Tareas programadas ---------- */

const REPETIR = { no: 'Una vez', diaria: 'Todos los días', semanal: 'Todas las semanas', mensual: 'Todos los meses' };
const fmtFecha = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });

function valorLocal(ms) {
  const fecha = new Date(ms);
  return new Date(ms - fecha.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function tareaDialog(tarea) {
  const nombre = h('input', { class: 'field', value: tarea?.nombre ?? '', required: true, placeholder: 'Ej. Resumen diario de noticias' });
  const texto = h('textarea', { class: 'field', rows: 5, value: tarea?.texto ?? '', required: true, placeholder: 'Escribe el pedido que se enviará como si lo escribieras vos.' });
  const cuando = h('input', { class: 'field', type: 'datetime-local', value: valorLocal(tarea?.proxima ?? tarea?.cuando ?? Date.now() + 3600_000), required: true });
  const repetir = h('select', { class: 'field' }, ...Object.entries(REPETIR).map(([id, label]) => h('option', { value: id, selected: (tarea?.repetir ?? 'no') === id }, label)));
  const proyecto = h('select', { class: 'field' },
    h('option', { value: '', selected: !tarea?.proyecto }, 'Sin proyecto'),
    ...data.proyectos.map((p) => h('option', { value: p.id, selected: tarea?.proyecto === p.id }, p.nombre)),
  );
  const mensaje = h('p', { class: 'form-error', role: 'alert' });
  const guardar = h('button', { class: 'btn-light', type: 'submit' }, tarea ? 'Guardar' : 'Crear tarea');
  const form = h(
    'form',
    {
      class: 'form',
      onsubmit: async (event) => {
        event.preventDefault();
        mensaje.textContent = '';
        guardar.disabled = true;
        try {
          const fecha = new Date(cuando.value);
          if (Number.isNaN(fecha.getTime())) throw new Error('Elige una fecha y hora válidas.');
          await request('programada:guardar', {
            id: tarea?.id, nombre: nombre.value, texto: texto.value, cuando: fecha.toISOString(),
            repetir: repetir.value, proyecto: proyecto.value || null,
          });
          dialog.close();
          toast(tarea ? 'Tarea actualizada.' : 'Tarea programada creada.');
        } catch (error) {
          mensaje.textContent = error.message;
          guardar.disabled = false;
        }
      },
    },
    h('label', {}, h('span', {}, 'Nombre'), nombre),
    h('label', {}, h('span', {}, 'Pedido'), texto),
    h('div', { class: 'row' },
      h('label', {}, h('span', {}, 'Fecha y hora'), cuando),
      h('label', {}, h('span', {}, 'Repetir'), repetir),
    ),
    h('label', {}, h('span', {}, 'Proyecto'), proyecto),
    mensaje,
    h('footer', { class: 'dialog-foot' },
      h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'),
      guardar,
    ),
  );
  const dialog = createDialog(tarea ? 'Editar tarea programada' : 'Nueva tarea programada', form, { className: 'tarea-dialog' });
  showDialog(dialog);
  nombre.focus();
}

function programadasPage() {
  const tareas = data.programadas ?? [];
  return [
    head(
      'Programadas',
      'Pedidos que Rusty envía solo a la hora indicada, mientras la aplicación esté abierta.',
      h('button', { class: 'btn-light', onclick: () => tareaDialog() }, 'Nueva tarea'),
    ),
    tareas.length === 0
      ? empty('Todavía no tienes tareas programadas. Crea una para que Rusty trabaje por su cuenta.')
      : h(
          'div',
          { class: 'task-list' },
          tareas.map((tarea) =>
            h(
              'article',
              { class: 'task' },
              h(
                'div',
                { class: 'task-head' },
                h('b', { class: 'clip' }, tarea.nombre),
                h('input', {
                  type: 'checkbox', class: 'switch', role: 'switch', checked: tarea.activa,
                  'aria-label': `Activar ${tarea.nombre}`,
                  onchange: (event) => attempt('programada:alternar', { id: tarea.id, activa: event.target.checked }),
                }),
              ),
              h('p', { class: 'task-text' }, tarea.texto),
              h(
                'div',
                { class: 'task-meta' },
                h('span', {}, tarea.activa ? (tarea.proxima ? `Próxima: ${fmtFecha.format(tarea.proxima)}` : 'Sin próxima ejecución') : 'Pausada'),
                tarea.repetir !== 'no' && h('span', {}, REPETIR[tarea.repetir] ?? tarea.repetir),
                tarea.proyecto && h('span', { class: 'clip' }, data.proyectos.find((p) => p.id === tarea.proyecto)?.nombre ?? ''),
                iconButton('play', 'Ejecutar ahora', () => attempt('programada:ejecutar', tarea.id)),
                iconButton('nuevo', 'Editar tarea', () => tareaDialog(tarea)),
                iconButton('papelera', 'Eliminar tarea', async () => {
                  const aceptado = await confirmDialog('Eliminar tarea', `Se va a eliminar «${tarea.nombre}».`, 'Eliminar');
                  if (aceptado) attempt('programada:eliminar', tarea.id);
                }),
              ),
              tarea.ultimoError && h('p', { class: 'form-error' }, `Último error: ${tarea.ultimoError}`),
              tarea.ultima && !tarea.ultimoError && h('small', {}, `Última ejecución: ${fmtFecha.format(tarea.ultima)}`),
            ),
          ),
        ),
  ];
}

/* ---------- Claude Duet ---------- */

const duet = { a: null, b: null, resultado: null, cargando: false };

function duetPage() {
  const modelos = data.modelos;
  duet.a ??= data.ajustes.modelo;
  duet.b ??= modelos.find((m) => m.id !== duet.a)?.id ?? data.ajustes.modelo;
  const selA = h('select', { class: 'field' }, ...modelos.map((m) => h('option', { value: m.id, selected: m.id === duet.a }, m.nombre)));
  const selB = h('select', { class: 'field' }, ...modelos.map((m) => h('option', { value: m.id, selected: m.id === duet.b }, m.nombre)));
  const campo = h('textarea', { class: 'field', rows: 4, placeholder: 'Escribe el pedido que van a responder los dos modelos…', 'aria-label': 'Pedido para el dúo' });
  const salida = h('div', { class: 'duet-results' });
  let boton;
  const pintar = () => {
    if (duet.cargando) {
      salida.replaceChildren(h('p', { class: 'empty' }, 'Los dos modelos están pensando…'));
      return;
    }
    if (!duet.resultado) {
      salida.replaceChildren();
      return;
    }
    const tarjeta = (titulo, respuesta) =>
      h(
        'article',
        { class: 'duet-card' },
        h('header', {}, h('b', {}, titulo)),
        h('div', { class: 'duet-body' }, respuesta.ok ? renderMarkdown(respuesta.texto) : h('p', { class: 'form-error' }, respuesta.error)),
      );
    salida.replaceChildren(
      tarjeta(duet.resultado.aName, duet.resultado.a),
      tarjeta(duet.resultado.bName, duet.resultado.b),
    );
  };
  boton = h('button', {
    class: 'btn-light',
    onclick: async () => {
      const texto = campo.value.trim();
      if (!texto) return toast('Escribe un pedido para el dúo.');
      duet.a = selA.value;
      duet.b = selB.value;
      duet.cargando = true;
      duet.resultado = null;
      pintar();
      boton.disabled = true;
      const respuesta = await attempt('dueto:enviar', { modeloA: duet.a, modeloB: duet.b, texto });
      boton.disabled = false;
      duet.cargando = false;
      if (respuesta?.faltaClave) openSettings('Para usar Claude Duet, iniciá sesión con tu suscripción de Claude Code o guardá una clave de la API.');
      else if (respuesta) {
        duet.resultado = {
          ...respuesta,
          aName: modelos.find((m) => m.id === duet.a)?.nombre ?? duet.a,
          bName: modelos.find((m) => m.id === duet.b)?.nombre ?? duet.b,
        };
      }
      pintar();
    },
  }, 'Iniciar dúo');
  pintar();
  return [
    head('Claude Duet', 'Dos modelos responden en paralelo al mismo pedido, lado a lado.'),
    h(
      'div',
      { class: 'duet-form' },
      h('div', { class: 'row' }, h('label', {}, h('span', {}, 'Modelo A'), selA), h('label', {}, h('span', {}, 'Modelo B'), selB)),
      h('label', {}, h('span', {}, 'Pedido'), campo),
      h('div', { class: 'duet-actions' }, boton),
    ),
    salida,
  ];
}

/* ---------- Dibujo ---------- */

const PAGES = {
  proyectos: { draw: projectsPage, uses: () => data.proyectos },
  proyecto: { draw: projectPage, uses: (id) => [findProject(id), data.chats.filter(({ proyecto }) => proyecto === id), data.proyectos.length] },
  biblioteca: { draw: libraryPage, uses: () => [data.artefactos, data.archivos, data.chats, data.programadas] },
  explorar: { draw: explorePage, uses: () => tienePerfil() },
  perfil: { draw: perfilPage, uses: () => [data.perfil, data.ajustes.nombrePerfil, data.artefactos] },
  plugins: { draw: pluginsPage, uses: () => [data.ajustes.plugins, data.conectores, data.ajustes.mcpPermisos] },
  programadas: { draw: programadasPage, uses: () => data.programadas },
  duet: { draw: duetPage, uses: () => null },
};

let drawn = null;

function render() {
  const { mode, view, id } = route();
  if (mode !== 'chat' || !PAGES[view]) {
    drawn = null;
    return;
  }
  // Solo se redibuja si cambió algo de lo que muestra, y nunca mientras se escribe.
  const signature = JSON.stringify([view, id, PAGES[view].uses(id)]);
  if (signature === drawn) return;
  const changedPage = drawn === null || page.dataset.page !== `${view} ${id}`;
  if (!changedPage && page.contains(document.activeElement) && document.activeElement.matches('textarea')) return;
  const focused = changedPage ? null : document.activeElement?.dataset?.plugin;
  page.dataset.page = `${view} ${id}`;
  page.replaceChildren(...PAGES[view].draw(id));
  drawn = signature;
  if (focused) page.querySelector(`[data-plugin="${focused}"]`)?.focus();
  if (changedPage) $('#app').scrollTop = 0;
}

page.addEventListener('focusout', () => setTimeout(render));
onRoute(render);
onData(render);
