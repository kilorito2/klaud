// Credenciales: lista de los sitios que tienen una guardada. El valor entra una vez y nunca vuelve acá.
import { attempt, data, refresh, request } from './store.js';
import { confirmDialog, createDialog, h, iconButton, showDialog, toast } from './ui.js';

const TIPOS = [['bearer', 'Token o clave de API'], ['encabezado', 'Encabezado propio'], ['clave', 'Usuario y contraseña']];

function editar(una, alGuardar) {
  const aviso = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const campo = (name, label, props = {}) => h('label', { 'data-campo': name }, h('span', {}, label), h('input', { class: 'field', name, autocomplete: 'off', spellcheck: false, ...props }));
  const tipo = h('select', { class: 'field', name: 'tipo', onchange: () => pintar() }, TIPOS.map(([valor, label]) => h('option', { value: valor, selected: valor === (una?.tipo ?? 'bearer') }, label)));
  const encabezado = campo('encabezado', 'Nombre del encabezado', { value: una?.encabezado ?? '', placeholder: 'X-API-Key' });
  const usuario = campo('usuario', 'Usuario', { value: una?.usuario ?? '' });
  const valor = campo('valor', 'Valor', { type: 'password', placeholder: una ? 'Dejalo vacío para no cambiarlo' : '' });
  const pintar = () => { encabezado.hidden = tipo.value !== 'encabezado'; usuario.hidden = tipo.value !== 'clave'; };
  const form = h('form', { class: 'form', onsubmit: async (event) => {
    event.preventDefault();
    try {
      await request('credenciales', { accion: 'guardar', id: una?.id, ...Object.fromEntries(new FormData(form)) });
      dialog.close();
      alGuardar();
    } catch (error) { aviso.textContent = error.message; aviso.hidden = false; }
  } },
    campo('sitio', 'Sitio', { value: una?.origen ?? '', required: true, placeholder: 'https://api.ejemplo.com' }),
    campo('nombre', 'Nombre (opcional)', { value: una?.nombre ?? '' }),
    h('label', {}, h('span', {}, 'Clase'), tipo), encabezado, usuario, valor,
    h('p', { class: 'hint' }, 'Se cifra con tu cuenta de Windows y solo se usa en ese sitio exacto. Claude no la ve.'),
    aviso,
    h('footer', { class: 'dialog-foot' },
      h('button', { class: 'btn-quiet', type: 'button', onclick: () => dialog.close() }, 'Cancelar'),
      h('button', { class: 'btn-light', type: 'submit' }, 'Guardar')));
  const dialog = createDialog(una ? 'Editar credencial' : 'Agregar credencial', form);
  pintar();
  showDialog(dialog);
  form.querySelector('.field').focus();
}

export function abrirCredenciales() {
  const lista = h('ul', { class: 'cred-lista' });
  const pintar = async () => {
    const todas = (await attempt('credenciales')) ?? [];
    lista.replaceChildren(...(todas.length ? todas.map((una) => h('li', {},
      h('div', { class: 'cred-datos' }, h('b', { 'data-propio': '' }, una.nombre), h('small', { 'data-propio': '' }, una.usuario ? `${una.origen} · ${una.usuario}` : una.origen),
        data.ajustes.mcpPermisos[`credencial:${una.id}`] === true && h('small', {}, 'Claude puede leer de este sitio sin preguntar. ', h('button', { class: 'btn-quiet', type: 'button', onclick: async () => { await attempt('conectores:revocar', { clave: `credencial:${una.id}` }); await refresh(); pintar(); } }, 'Volver a preguntar'))),
      h('button', { class: 'btn-quiet', type: 'button', onclick: () => editar(una, pintar) }, 'Editar'),
      iconButton('papelera', `Quitar ${una.nombre}`, async () => {
        if (!(await confirmDialog('Quitar credencial', `Se borra «${una.nombre}» de esta computadora. En el sitio sigue valiendo hasta que la anules ahí.`, 'Quitar'))) return;
        if (await attempt('credenciales', { accion: 'quitar', id: una.id })) { toast('Credencial quitada.'); pintar(); }
      }))) : [h('li', { class: 'cred-vacia' }, 'Todavía no guardaste ninguna.')]));
  };
  const dialog = createDialog('Credenciales', [
    h('p', { class: 'dialog-text' }, 'Claude puede hacer pedidos a estos sitios o iniciar sesión en el navegador de Code. Clawst agrega la credencial cuando lo aprobás, y nunca la manda a otro sitio.'),
    lista,
  ], { className: 'cred-dialog', footer: [h('button', { class: 'btn-light', type: 'button', onclick: () => editar(null, pintar) }, 'Agregar credencial')] });
  pintar();
  showDialog(dialog);
}
