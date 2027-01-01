// La pantalla de la primera vez: muestra qué hay de Claude en esta computadora y lo trae.
import { confirmar, festejar } from './movimiento.js';
import { actividad } from './actividad.js';
import { data, refresh, request } from './store.js';
import { resumenImportacion } from './configuracion.js';
import { createDialog, h, icon, showDialog, toast } from './ui.js';

const PRIVACIDAD = 'https://claude.ai/settings/privacy';

// Con lo automático apagado, un export nuevo no entra solo: hay que volver acá.
const entraSolo = () => data.importacionClaude?.exportAutomatico !== false;

// Cada cosa: id, título, qué se encontró y qué decir cuando terminó.
const filasDe = (hay) => [
  hay.cuenta && ['cuenta', 'Tu nombre', h('span', { 'data-propio': '' }, hay.cuenta), () => 'Listo'],
  hay.sesiones > 0 && ['sesiones', 'Sesiones de Claude Code', `Hasta ${hay.sesiones}, con todo su historial`, (r) => `Sesiones importadas: ${r.sesiones}`],
  hay.conectores.length > 0 && ['conectores', 'Conectores', h('span', { 'data-propio': '' }, hay.conectores.join(', ')), (r) => `Conectores importados: ${r.conectores.length}`],
  hay.instrucciones && ['instrucciones', 'Tus instrucciones', 'Las de ~/.claude/CLAUDE.md', () => 'Listo'],
  hay.editores.length > 0 && ['editores', 'Preferencias de tu editor', h('span', {}, h('span', { 'data-propio': '' }, hay.editores.join(', ')), ': ', h('span', {}, 'letra, tema, atajos y conectores')), (r) => `Preferencias importadas: ${r.importadas}.`],
  ['export', 'Chats, proyectos y memoria de tu cuenta', hay.export ? 'Encontré tu export en Descargas' : entraSolo() ? 'Claude los entrega en un archivo que tenés que pedir vos. Cuando lo descargues, Clawst lo importa solo.' : 'Claude los entrega en un archivo que tenés que pedir vos. Descargalo y volvé a abrir esta ventana.',
    (r) => (r ? resumenImportacion(r) || 'Listo' : entraSolo() ? 'Cuando descargues el archivo, se importa solo.' : 'Descargá el archivo y volvé a abrir esta ventana.')],
].filter(Boolean);

export async function abrirBienvenida() {
  const hay = await request('bienvenida:revisar');
  const filas = filasDe(hay).map(([id, titulo, detalle, alTerminar]) => {
    const marca = h('input', { type: 'checkbox', value: id, checked: true });
    const estado = h('span', { class: 'bien-estado' }, marca);
    const texto = h('small', {}, detalle);
    return { id, marca, estado, texto, alTerminar, elemento: h('label', { class: 'bien-fila', 'data-parte': id }, estado, h('span', {}, h('b', {}, titulo), texto)) };
  });
  const pedir = !hay.export && h('button', { class: 'btn-quiet bien-pedir', type: 'button', onclick: () => request('sistema:abrir', { que: 'url', url: PRIVACIDAD }).catch((error) => toast(error.message)) }, 'Pedir el archivo en claude.ai');
  const aviso = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const pregunta = h('p', { class: 'dialog-text', role: 'status' }, '¿Querés traer todo lo que ya tenés de Claude? Queda guardado en esta computadora.');
  // Abierta a mano desde Privacidad no cambia qué se importa solo.
  const primera = Boolean(data.importacionClaude?.bienvenida);
  const terminar = async (omitir) => {
    if (!primera) return true;
    try { await request('bienvenida:terminar', { omitir }); return true; } catch (error) { aviso.textContent = error.message; aviso.hidden = false; return false; }
  };
  const ahoraNo = h('button', { class: 'btn-quiet', type: 'button', onclick: async () => { if (await terminar(filas.map(({ id }) => id))) dialog.close(); } }, 'Ahora no');
  const importar = h('button', { class: 'btn-light', type: 'button', autofocus: true, onclick: async () => {
    importar.disabled = true;
    ahoraNo.hidden = true;
    for (const { marca } of filas) marca.disabled = true;
    pregunta.textContent = 'Importando… Podés cerrar esta ventana: sigue sola.';
    let fallas = 0;
    let falta = false;
    for (const { id, marca, estado, texto, alTerminar } of filas) {
      if (!marca.checked) continue;
      estado.replaceChildren(actividad('trabajar'));
      try {
        const resultado = await request('bienvenida:traer', id);
        const falla = resultado?.errorSesiones ?? resultado?.errorConectores ?? resultado?.errorInstrucciones;
        if (falla) throw new Error(falla);
        texto.textContent = alTerminar(resultado);
        if (id === 'export') { falta = !resultado; if (pedir) pedir.hidden = !falta; }
        estado.replaceChildren(icon(id === 'export' && falta ? 'espera' : 'listo'));
        confirmar(estado.firstElementChild);
      } catch (error) {
        fallas += 1;
        texto.textContent = error.message;
        estado.replaceChildren(icon('cerrar'));
      }
    }
    await terminar(filas.filter(({ marca }) => !marca.checked).map(({ id }) => id));
    await refresh().catch(() => {});
    pregunta.textContent = fallas ? 'Terminó, pero algo no se pudo traer. Podés repetirlo en Configuración → Privacidad.' : falta ? 'Listo. Solo faltan los chats de tu cuenta, que vienen en el archivo de Claude.' : 'Listo, ya está todo lo que elegiste.';
    importar.hidden = true;
    empezar.hidden = false;
    empezar.focus();
    if (!fallas) festejar(dialog.querySelector('.bien-logo'));
  } }, 'Importar todo');
  const empezar = h('button', { class: 'btn-light', type: 'button', hidden: true, onclick: () => dialog.close() }, 'Empezar');
  const rotulo = () => { importar.textContent = filas.every(({ marca }) => marca.checked) ? 'Importar todo' : 'Importar lo elegido'; importar.disabled = !filas.some(({ marca }) => marca.checked); };
  for (const { marca } of filas) marca.addEventListener('change', rotulo);
  const dialog = createDialog(primera ? 'Te damos la bienvenida a Clawst' : 'Traer todo de Claude', [
    h('img', { class: 'bien-logo', src: 'assets/clawst.svg', alt: '' }), pregunta,
    h('div', { class: 'bien-filas' }, filas.map(({ elemento }) => elemento), pedir),
    (hay.conectores.length > 0 || hay.editores.length > 0) && h('p', { class: 'hint' }, 'Un conector se copia con sus claves y ejecuta su programa en tu computadora. Si no conocés alguno, desmarcalo.'),
    aviso,
  ].filter(Boolean), { className: 'bien-dialog', footer: [ahoraNo, importar, empezar] });
  // Un clic afuera no cuenta como respuesta. Si se cierra sin elegir, pregunta la próxima vez.
  dialog.setAttribute('closedby', 'closerequest');
  showDialog(dialog);
}
