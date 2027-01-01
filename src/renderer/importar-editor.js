// Importar desde otro editor: muestra lo que encontró y trae solo lo elegido.
import { attempt, refresh, request } from './store.js';
import { createDialog, h, showDialog, toast } from './ui.js';

const TITULOS = { fuente: 'Letra del código', tamano: 'Tamaño de la letra del código', tema: 'Tema' };
const TEMAS = { light: 'Claro', dark: 'Oscuro', system: 'Sistema' };

export async function abrirImportarEditor(alTerminar) {
  const editores = await attempt('editor:ver');
  if (!editores) return;
  if (!editores.length) { toast('No encontré VS Code, Cursor, Windsurf ni VSCodium en esta computadora.'); return; }
  const cuerpo = h('div', { class: 'imp-opciones' });
  const aviso = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const elegir = h('select', { class: 'field', 'aria-label': 'Editor', onchange: () => pintar() }, editores.map(({ id, nombre }) => h('option', { value: id }, nombre)));
  const opcion = ({ id, nombre, detalle, secretos }) => {
    const mcp = id.startsWith('mcp:');
    const titulo = TITULOS[id] ?? (mcp ? `Conector ${nombre}` : 'Atajo: ');
    return h('label', {}, h('input', { type: 'checkbox', value: id, checked: !mcp }),
      h('span', {}, h('b', {}, titulo, !TITULOS[id] && !mcp && h('span', {}, nombre)), h('small', id === 'tema' ? {} : { 'data-propio': '' }, id === 'tema' ? TEMAS[detalle] : detalle),
        secretos?.length > 0 && h('small', {}, `Copia también los valores de ${secretos.join(', ')}.`)));
  };
  const pintar = () => {
    const { opciones, fuera } = editores.find(({ id }) => id === elegir.value);
    cuerpo.replaceChildren(...[
      ...opciones.map(opcion),
      !opciones.length && h('p', { class: 'hint' }, 'No hay nada nuevo para traer de este editor.'),
      opciones.some(({ id }) => id.startsWith('mcp:')) && h('p', { class: 'hint' }, 'Un conector ejecuta su programa en tu computadora apenas se agrega: marcá solo los que conozcas.'),
      fuera.length > 0 && h('p', { class: 'hint' }, `No se puede traer: ${fuera.join(', ')}.`),
    ].filter(Boolean));
    traer.disabled = !opciones.length;
  };
  const traer = h('button', { class: 'btn-light', type: 'button', onclick: async () => {
    const opciones = [...cuerpo.querySelectorAll('input:checked')].map(({ value }) => value);
    try {
      const { importadas } = await request('editor:importar', { editor: elegir.value, opciones });
      dialog.close();
      await refresh();
      toast(`Preferencias importadas: ${importadas}.`);
      alTerminar?.();
    } catch (error) { aviso.textContent = error.message; aviso.hidden = false; }
  } }, 'Importar');
  const dialog = createDialog('Importar desde otro editor', [elegir, cuerpo, aviso], { className: 'imp-dialog', footer: [h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'), traer] });
  pintar();
  showDialog(dialog);
}
