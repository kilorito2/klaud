// Menú que aparece al escribir «/» en Code: las Skills y los comandos que Claude Code tiene en esa carpeta.
import { t } from './idioma.js';
import { request } from './store.js';
import { h } from './ui.js';

// Los de Claude Code vienen en inglés; los de plugins y Skills se muestran como los escribió su autor.
const DE_CLAUDE = {
  compact: 'Resume la conversación para liberar contexto', goal: 'Sigue trabajando hasta que se cumpla una condición',
  usage: 'Muestra el costo de la sesión y el uso de tu plan', 'code-review': 'Revisa los cambios y busca errores',
  context: 'Muestra en qué se va el contexto', verify: 'Comprueba en la app que un cambio funcione', debug: 'Ayuda a encontrar problemas de la sesión',
  simplify: 'Limpia y simplifica el código que cambió', batch: 'Reparte un cambio grande entre varios agentes, cada uno con su pull request',
  doctor: 'Revisa cómo está configurado Claude Code', schedule: 'Crea y administra tareas programadas en la nube', run: 'Abre la app del proyecto para ver un cambio funcionando',
  init: 'Crea un CLAUDE.md que explica el proyecto', mcp: 'Muestra los conectores de Claude Code', ultrareview: 'Revisión a fondo en la nube. Se cobra aparte: entre 5 y 25 dólares',
  'security-review': 'Revisa la seguridad de los cambios de la rama', insights: 'Arma un informe sobre tus sesiones', recap: 'Resume la sesión en una línea',
  'skill-doctor': 'Muestra qué Skills ocupan contexto sin usarse', 'list-agents': 'Muestra los agentes y las sesiones abiertas', 'team-onboarding': 'Arma una guía para que tu equipo empiece con Claude Code',
  'update-config': 'Cambia la configuración de Claude Code', 'fewer-permission-prompts': 'Propone permisos para que pregunte menos', 'claude-api': 'Consulta la referencia de la API de Claude',
};
const VISIBLES = 60;

// Primero los que empiezan con lo escrito, después los que lo tienen en alguna parte del nombre y al final los que lo mencionan.
export function filtrarComandos(lista, escrito) {
  const pedido = escrito.toLowerCase();
  if (!pedido) return lista;
  const puntaje = ({ nombre, descripcion }) => {
    const n = nombre.toLowerCase();
    if (n.startsWith(pedido)) return 3;
    if (n.split(/[:\-_]/).some((parte) => parte.startsWith(pedido))) return 2;
    if (n.includes(pedido)) return 1;
    return pedido.length > 2 && descripcion.toLowerCase().includes(pedido) ? 0 : -1;
  };
  return lista.map((comando) => ({ comando, puntos: puntaje(comando) })).filter(({ puntos }) => puntos >= 0).sort((a, b) => b.puntos - a.puntos).map(({ comando }) => comando);
}

// `carpeta()`: dónde va a trabajar la sesión. `propios()`: comandos que resuelve Clawst.
// `leer(carpeta)` y `alUsar(comando)` cambian de dónde salen y qué pasa al elegir uno.
export function conectarComandos(campo, { carpeta = () => '', propios = () => [], id = 'comandos', leer = (cual) => request('codigo:comandos', { carpeta: cual }), alUsar, vacio = 'No hay ningún comando con ese nombre.', fallo = 'No pude leer los comandos de Claude Code:' }) {
  const panel = h('div', { class: 'comandos', id, role: 'listbox', 'aria-label': 'Skills y comandos', hidden: true });
  campo.parentElement.append(panel);
  campo.setAttribute('aria-controls', id);
  let lista = null;
  let deCarpeta = null;
  let error = null;
  let vistos = [];
  let elegido = 0;
  let cerradoCon = null;

  const escrito = () => /^\/(\S*)$/.exec(campo.value)?.[1] ?? null;
  const cerrar = () => { panel.hidden = true; campo.removeAttribute('aria-activedescendant'); };

  async function cargar() {
    const cual = carpeta();
    if (deCarpeta === cual && !error) return;
    deCarpeta = cual;
    lista = null;
    error = null;
    try {
      const nuevos = await leer(cual);
      if (deCarpeta === cual) lista = nuevos;
    } catch (problema) {
      if (deCarpeta === cual) error = problema.message;
    }
    pintar();
  }

  function marcar(indice) {
    elegido = (indice + vistos.length) % vistos.length;
    [...panel.querySelectorAll('[role=option]')].forEach((fila, i) => fila.setAttribute('aria-selected', String(i === elegido)));
    const fila = panel.querySelector('[aria-selected=true]');
    fila?.scrollIntoView({ block: 'nearest' });
    if (fila) campo.setAttribute('aria-activedescendant', fila.id);
  }

  function usar(comando) {
    campo.value = `/${comando.nombre} `;
    cerrar();
    alUsar?.(comando);
    campo.focus();
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function pintar() {
    const pedido = escrito();
    if (pedido === null || campo.value === cerradoCon || document.activeElement !== campo) return cerrar();
    cerradoCon = null;
    vistos = filtrarComandos([...propios(), ...(lista ?? [])], pedido).slice(0, VISIBLES);
    panel.hidden = false;
    panel.replaceChildren(...vistos.map((comando, i) => h('button', {
      class: 'comando', type: 'button', role: 'option', id: `${id}-${i}`, tabindex: -1,
      onmousedown: (event) => event.preventDefault(), onclick: () => usar(comando),
    },
    h('span', { class: 'comando-nombre', 'data-propio': '' }, `/${comando.nombre}`, comando.argumentos && h('i', {}, ` ${comando.argumentos}`)),
    comando.deRusty || (comando.deClaude && DE_CLAUDE[comando.nombre]) ? h('small', {}, comando.deRusty ? comando.descripcion : DE_CLAUDE[comando.nombre]) : h('small', { 'data-propio': '' }, comando.descripcion))),
    ...(error ? [h('p', { class: 'form-error' }, `${t(fallo)} ${error}`)]
      : lista === null ? [h('p', { class: 'hint' }, 'Leyendo tus Skills y comandos…')]
        : vistos.length === 0 ? [h('p', { class: 'hint' }, vacio)] : []));
    if (vistos.length) marcar(0);
    return cargar();
  }

  campo.addEventListener('input', pintar);
  campo.addEventListener('blur', cerrar);
  // Antes que el Enter que envía el mensaje.
  campo.addEventListener('keydown', (event) => {
    if (panel.hidden || event.isComposing) return;
    const paso = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (paso && vistos.length) marcar(elegido + paso);
    else if (event.key === 'Escape') { cerradoCon = campo.value; cerrar(); }
    else if ((event.key === 'Enter' && !event.shiftKey) || (event.key === 'Tab' && !event.shiftKey)) {
      // Escrito entero: Enter lo envía, como siempre.
      if (!vistos.length || (event.key === 'Enter' && vistos[elegido].nombre === escrito())) { cerrar(); return; }
      usar(vistos[elegido]);
    } else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
}
