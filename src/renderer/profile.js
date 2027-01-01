// Perfil local: crear, ver, elegir artefactos y exportarlo como página.
import { createThumbnail } from './artifacts.js';
import { attempt, data, navigate, refresh, request } from './store.js';
import { $, createDialog, h, showDialog, toast } from './ui.js';

const perfil = () => data.perfil ?? { usuario: '', presentacion: '', foto: null, artefactos: [] };
export const tienePerfil = () => Boolean(perfil().usuario);
const nombreVisible = () => (data.ajustes.nombrePerfil || '').trim() || perfil().usuario;

export function avatar(clase = 'perfil-foto') {
  const { foto } = perfil();
  return foto
    ? h('img', { class: clase, src: foto, alt: '' })
    : h('span', { class: `${clase} vacia`, 'aria-hidden': 'true' }, (nombreVisible() || '?').slice(0, 1).toUpperCase());
}

// Un usuario a partir del nombre, para no empezar de cero.
const sugerido = () => nombreVisible().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '').replace(/^[._-]+/, '').slice(0, 30);

export function abrirPerfil() {
  if (tienePerfil()) navigate('perfil');
  else editarPerfil();
}

export function editarPerfil() {
  const nuevo = !tienePerfil();
  const actual = perfil();
  const nombre = h('input', { class: 'field', name: 'nombre', value: data.ajustes.nombrePerfil ?? '', maxLength: 60, required: true, placeholder: 'Tu nombre' });
  const usuario = h('input', { class: 'field', name: 'usuario', value: actual.usuario || sugerido(), maxLength: 30, required: true, spellcheck: false, placeholder: 'p. ej. ana.lopez' });
  const presentacion = h('textarea', { class: 'field', name: 'presentacion', rows: 3, value: actual.presentacion, maxLength: 300, placeholder: 'Contá en una o dos frases qué hacés.' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const foto = h('div', { class: 'perfil-foto-campo' });
  const pintarFoto = () => foto.replaceChildren(
    avatar(),
    h('button', { class: 'btn-quiet', onclick: async () => { if (await attempt('perfil:foto')) { await refresh(); pintarFoto(); } } }, perfil().foto ? 'Cambiar foto' : 'Elegir foto'),
    perfil().foto ? h('button', { class: 'btn-quiet', onclick: async () => { await attempt('perfil:guardar', { foto: null }); await refresh(); pintarFoto(); } }, 'Quitar') : '',
  );
  pintarFoto();
  const casillas = data.artefactos.map(({ id, titulo }) => h(
    'label', { class: 'perfil-artefacto' },
    h('input', { type: 'checkbox', class: 'check', value: id, checked: actual.artefactos.includes(id) }), h('span', { class: 'clip' }, titulo),
  ));
  const form = h(
    'form',
    {
      class: 'form perfil-form',
      onsubmit: async (event) => {
        event.preventDefault();
        error.textContent = '';
        try {
          await request('perfil:guardar', {
            usuario: usuario.value, presentacion: presentacion.value,
            artefactos: casillas.map((fila) => fila.querySelector('input')).filter(({ checked }) => checked).map(({ value }) => value),
          });
          await request('ajustes:cambiar', { nombrePerfil: nombre.value });
          await refresh();
          dialog.close();
          navigate('perfil');
          toast(nuevo ? 'Perfil creado.' : 'Perfil actualizado.');
        } catch (fallo) {
          error.textContent = fallo.message;
        }
      },
    },
    h('p', { class: 'hint' }, 'Este perfil se guarda en esta computadora. Podés exportarlo como página para compartirlo donde quieras.'),
    foto,
    h('label', {}, h('span', {}, 'Nombre'), nombre),
    h('label', {}, h('span', {}, 'Usuario'), usuario),
    h('label', {}, h('span', {}, 'Presentación'), presentacion),
    h('fieldset', { class: 'perfil-artefactos' }, h('legend', {}, 'Artefactos para mostrar'),
      casillas.length ? casillas : h('p', { class: 'hint' }, 'Cuando crees artefactos vas a poder elegir cuáles mostrar.')),
    error,
    h('footer', { class: 'dialog-foot' },
      h('button', { class: 'btn-quiet', onclick: () => dialog.close() }, 'Cancelar'),
      h('button', { class: 'btn-light', type: 'submit' }, nuevo ? 'Crear perfil' : 'Guardar')),
  );
  const dialog = createDialog(nuevo ? 'Crear perfil' : 'Editar perfil', form, { className: 'perfil-dialog' });
  showDialog(dialog);
  (nombre.value ? usuario : nombre).focus();
}

export function perfilPage() {
  const { usuario, presentacion, artefactos } = perfil();
  const elegidos = artefactos.map((id) => data.artefactos.find((artefacto) => artefacto.id === id)).filter(Boolean);
  const nube = data.variante !== 'distribuible';
  return [
    h('header', { class: 'perfil-cabecera' },
      avatar('perfil-foto grande'),
      h('div', {},
        h('h1', {}, nombreVisible()), h('p', { class: 'hint' }, `@${usuario}`), presentacion && h('p', { class: 'perfil-presentacion' }, presentacion)),
      h('div', { class: 'page-actions' },
        h('button', { class: 'btn-quiet', onclick: editarPerfil }, 'Editar perfil'),
        h('button', { class: 'btn-light', onclick: async () => { const ruta = await attempt('perfil:exportar'); if (ruta) toast(`Perfil guardado en ${ruta}`); } }, 'Exportar página'))),
    elegidos.length
      ? h('div', { class: 'perfil-galeria' }, elegidos.map((artefacto) => createThumbnail(artefacto, true, true)))
      : h('p', { class: 'empty' }, 'Todavía no elegiste artefactos para mostrar.'),
    nube && h('p', { class: 'hint' }, 'El perfil público de Claude, con enlace propio, vive en tu cuenta de claude.ai y solo se crea allá. ',
      h('button', { class: 'btn-link', onclick: () => attempt('sistema:abrir', { que: 'url', url: 'https://claude.ai' }) }, 'Abrir claude.ai')),
  ].filter(Boolean);
}

// Foto del perfil en el pie de la barra lateral.
export function pintarFotoLateral() {
  const imagen = $('#btn-profile img');
  if (perfil().foto) imagen.src = perfil().foto;
  else if (data.variante !== 'distribuible') imagen.src = 'assets/avatar.png';
  imagen.hidden = !perfil().foto && data.variante === 'distribuible';
}

