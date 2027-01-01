// Qué pantalla se ve en la zona principal, más las de Proyectos y Comparar modelos.
import { duetPage } from './duet.js';
import { chatMenu } from './chat-actions.js';
import { libraryPage } from './library.js';
import { empty, head, page, redibujar } from './pagina.js';
import { programadasPage } from './programadas.js';
import { perfilPage, tienePerfil } from './profile.js';
import { readFiles } from './adjuntos.js';
import { importFolder, startDraft } from './composer.js';
import { editProject, iconoProyecto, newProject, removeProject } from './projects.js';
import { attempt, data, enPagina, findProject, navigate, onData, onRoute, request, route } from './store.js';
import { h, icon, iconButton, openMenu, timeAgo, toast, $ } from './ui.js';
import { openSettings } from './configuracion.js';
import { renderMarkdown } from './markdown.js';
import { enFila } from './movimiento.js';

/* ---------- Proyectos ---------- */

// Estado local de la página Proyectos: búsqueda plegable y orden, como en la oficial.
let proyectosBuscando = false;
let proyectosFiltro = '';
let proyectosOrden = 'recientes';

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
    redibujar();
  });
  const ordenar = iconButton('cambios', 'Ordenar proyectos', () =>
    openMenu(ordenar, [
      ...[['recientes', 'Última actualización'], ['creacion', 'Fecha de creación'], ['nombre', 'Alfabético']].map(([id, label]) => ({
        label, checked: proyectosOrden === id, action: () => { proyectosOrden = id; redibujar(); },
      })),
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
    : proyectosOrden === 'creacion' ? (b.creado ?? 0) - (a.creado ?? 0) : (b.modificado ?? 0) - (a.modificado ?? 0)));
  requestAnimationFrame(() => {
    filtrarProyectos();
    if (proyectosBuscando) page.querySelector('.proj-search input')?.focus();
  });
  return [
    cabecera,
    h('div', { class: 'cards' }, lista.map((project) =>
      h('button', { class: 'card', 'data-buscar': `${project.nombre} ${project.descripcion ?? ''}`, onclick: () => open(project) },
        h('b', { class: 'card-titulo' }, icon(iconoProyecto(project)), h('span', { class: 'clip', 'data-propio': '' }, project.nombre)),
        h('span', { class: 'card-text', 'data-propio': '' }, project.descripcion),
        h('small', {}, `Actualizado ${timeAgo(project.modificado)}`)))),
    h('p', { class: 'empty proj-sin-resultados', hidden: true }, 'No hay proyectos que coincidan.'),
  ];
}

function projectPage(id) {
  const project = findProject(id);
  if (!project) return [head('Proyecto'), empty('Este proyecto ya no existe.')];
  const chats = data.chats.filter((chat) => chat.proyecto === id);
  const sesiones = (data.codigo?.sesiones ?? []).filter((sesion) => sesion.proyecto === id);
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
              h('span', { class: 'clip', title: file.nombre, 'data-propio': '' }, file.nombre),
              iconButton('cerrar', `Quitar ${file.nombre}`, () => attempt('proyecto:archivos', { id, quitar: file.id })),
            ),
          ),
        ),
    ...(sesiones.length ? [h('h2', {}, 'Sesiones de Code'), h('ul', { class: 'rows' }, sesiones.map((sesion) => h('li', { class: 'row' },
      h('button', { class: 'row-main', onclick: () => window.dispatchEvent(new CustomEvent('code-open', { detail: sesion.id })) }, h('span', { class: 'clip', 'data-propio': '' }, sesion.titulo), h('small', {}, timeAgo(sesion.modificado))))))] : []),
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
              h('button', { class: 'row-main', onclick: () => navigate('chat', chat.id) }, h('span', { class: 'clip', 'data-propio': '' }, chat.titulo), h('small', {}, timeAgo(chat.modificado))),
              button,
            );
          }),
        ),
  ];
}

/* ---------- Comparar modelos ---------- */

const comparacion = { a: null, b: null, resultado: null, cargando: false };

function compararPage() {
  const modelos = data.modelos;
  comparacion.a ??= data.ajustes.modelo;
  comparacion.b ??= modelos.find((m) => m.id !== comparacion.a)?.id ?? data.ajustes.modelo;
  const selA = h('select', { class: 'field' }, ...modelos.map((m) => h('option', { value: m.id, selected: m.id === comparacion.a }, m.nombre)));
  const selB = h('select', { class: 'field' }, ...modelos.map((m) => h('option', { value: m.id, selected: m.id === comparacion.b }, m.nombre)));
  const campo = h('textarea', { class: 'field', rows: 4, placeholder: 'Escribe el pedido que van a responder los dos modelos…', 'aria-label': 'Pedido para comparar' });
  const salida = h('div', { class: 'comparar-resultados' });
  let boton;
  const pintar = () => {
    if (comparacion.cargando) {
      salida.replaceChildren(h('p', { class: 'empty' }, 'Los dos modelos están pensando…'));
      return;
    }
    if (!comparacion.resultado) {
      salida.replaceChildren();
      return;
    }
    const tarjeta = (titulo, respuesta) =>
      h(
        'article',
        { class: 'comparar-tarjeta' },
        h('header', {}, h('b', {}, titulo)),
        h('div', { class: 'comparar-texto' }, respuesta.ok ? renderMarkdown(respuesta.texto) : h('p', { class: 'form-error' }, respuesta.error)),
      );
    salida.replaceChildren(
      tarjeta(comparacion.resultado.aName, comparacion.resultado.a),
      tarjeta(comparacion.resultado.bName, comparacion.resultado.b),
    );
  };
  boton = h('button', {
    class: 'btn-light',
    onclick: async () => {
      const texto = campo.value.trim();
      if (!texto) return toast('Escribe un pedido para comparar.');
      comparacion.a = selA.value;
      comparacion.b = selB.value;
      comparacion.cargando = true;
      comparacion.resultado = null;
      pintar();
      boton.disabled = true;
      const respuesta = await attempt('comparar:enviar', { modeloA: comparacion.a, modeloB: comparacion.b, texto });
      boton.disabled = false;
      comparacion.cargando = false;
      if (respuesta?.faltaClave) openSettings('Para comparar modelos, iniciá sesión con tu suscripción de Claude Code o guardá una clave de la API.');
      else if (respuesta) {
        comparacion.resultado = {
          ...respuesta,
          aName: modelos.find((m) => m.id === comparacion.a)?.nombre ?? comparacion.a,
          bName: modelos.find((m) => m.id === comparacion.b)?.nombre ?? comparacion.b,
        };
      }
      pintar();
    },
  }, 'Comparar');
  pintar();
  return [
    head('Comparar modelos', 'Dos modelos responden en paralelo al mismo pedido, lado a lado.'),
    h(
      'div',
      { class: 'comparar-form' },
      h('div', { class: 'row' }, h('label', {}, h('span', {}, 'Modelo A'), selA), h('label', {}, h('span', {}, 'Modelo B'), selB)),
      h('label', {}, h('span', {}, 'Pedido'), campo),
      h('div', { class: 'comparar-acciones' }, boton),
    ),
    salida,
  ];
}

/* ---------- Dibujo ---------- */

// Las que tienen `traer` se cargan recién al abrirlas.
const PAGES = {
  proyectos: { draw: projectsPage, uses: () => data.proyectos },
  proyecto: { draw: projectPage, uses: (id) => [findProject(id), data.chats.filter(({ proyecto }) => proyecto === id), (data.codigo?.sesiones ?? []).filter(({ proyecto }) => proyecto === id), data.proyectos.length] },
  biblioteca: { draw: libraryPage, uses: () => [data.artefactos, data.archivos, data.chats, data.programadas, data.codigo?.sesiones] },
  explorar: { traer: () => import('./explore.js').then(({ explorePage }) => ({ draw: explorePage, uses: () => tienePerfil() })) },
  perfil: { draw: perfilPage, uses: () => [data.perfil, data.ajustes.nombrePerfil, data.artefactos] },
  plugins: { traer: () => import('./plugins.js').then(({ pluginsPage, usaPlugins }) => ({ draw: pluginsPage, uses: usaPlugins })) },
  programadas: { draw: programadasPage, uses: () => [data.programadas, data.chats.length] },
  duet: { draw: duetPage, uses: () => [data.duet, data.artefactos] },
  comparar: { draw: compararPage, uses: () => null },
};

let drawn = null;

function render() {
  const { mode, view, id } = route();
  if (!enPagina() || !PAGES[view]) {
    drawn = null;
    return;
  }
  if (!PAGES[view].draw) {
    page.replaceChildren();
    page.dataset.lugar = '';
    drawn = null;
    PAGES[view].traer().then((pantalla) => { Object.assign(PAGES[view], pantalla); render(); }).catch((error) => toast(error.message));
    return;
  }
  // Solo se redibuja si cambió algo de lo que muestra, y nunca mientras se escribe.
  const signature = JSON.stringify([mode, view, id, PAGES[view].uses(id)]);
  if (signature === drawn) return;
  const lugar = [mode, view, id].join(' ').trim();
  const changedPage = drawn === null || page.dataset.lugar !== lugar;
  const activo = page.contains(document.activeElement) ? document.activeElement : null;
  if (!changedPage && activo?.matches('textarea')) return;
  const foco = changedPage ? null : activo?.dataset.foco;
  const cursor = foco && activo.matches('input[type=search]') ? activo.selectionStart : null;
  page.dataset.page = view;
  page.dataset.lugar = lugar;
  page.replaceChildren(...PAGES[view].draw(id, changedPage).filter(Boolean));
  drawn = signature;
  if (foco) {
    const mismo = page.querySelector(`[data-foco="${foco}"]`);
    mismo?.focus();
    if (cursor !== null) mismo?.setSelectionRange(cursor, cursor);
  }
  if (!changedPage) return;
  $('#app').scrollTop = 0;
  enFila(page.children, { y: 6, tope: 4 });
  for (const grilla of page.querySelectorAll('.cards, .explore-cards')) enFila(grilla.children);
}

page.addEventListener('redibujar', () => { if (drawn !== null) { drawn = ''; render(); } });
page.addEventListener('focusout', () => setTimeout(render));
onRoute(render);
onData(render);
