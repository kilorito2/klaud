// Archivos de un mensaje: se leen al pegarlos, soltarlos o elegirlos, y se muestran igual en el chat y en Code.
import { t } from './idioma.js';
import { attempt, request } from './store.js';
import { createDialog, h, icon, iconButton, showDialog } from './ui.js';

// Ya leídas: la conversación se vuelve a dibujar con cada avance y la imagen no tiene que parpadear.
const vistas = new Map();
const VISTAS = 150;

function imagen(file, clase) {
  const img = h('img', { class: clase, alt: file.nombre, title: file.nombre, 'data-propio': '' });
  const lista = vistas.get(file.id);
  if (lista) img.src = lista;
  else request('adjunto:imagen', file).then((url) => {
    if (vistas.size >= VISTAS) vistas.delete(vistas.keys().next().value);
    vistas.set(file.id, url);
    img.src = url;
  }, () => img.replaceWith(ficha(file)));
  return img;
}

const ficha = (file, ...resto) => h('span', { class: 'chip' }, icon('archivo'), h('span', { class: 'clip', title: file.nombre, 'data-propio': '' }, file.nombre), ...resto);

// Cada pantalla dice qué imágenes tiene la conversación abierta, en orden, para recorrerlas en grande.
const galerias = [];
export const darGaleria = (listar) => galerias.push(listar);
const soloImagenes = (files) => (files ?? []).filter(({ clase }) => clase === 'imagen');

function abrirImagen(file) {
  const todas = galerias.map((listar) => soloImagenes(listar())).find((lista) => lista.some(({ id }) => id === file.id)) ?? [file];
  let actual = todas.findIndex(({ id }) => id === file.id);
  const puestas = new Map(); // posición → su marco: solo la que se ve y sus vecinas
  const tira = h('div', { class: 'visor-tira' });
  const nombre = h('span', { class: 'visor-nombre clip', 'data-propio': '' });
  const cuenta = h('span', { class: 'visor-cuenta', role: 'status', 'data-propio': '' });
  const atras = iconButton('abajo', 'Imagen anterior', () => ir(actual - 1), 'icon-btn visor-atras');
  const adelante = iconButton('abajo', 'Imagen siguiente', () => ir(actual + 1), 'icon-btn visor-adelante');
  function ir(cual, { enSeco = false } = {}) {
    if (!todas[cual]) return;
    actual = cual;
    tira.classList.toggle('en-seco', enSeco);
    for (const [i, marco] of puestas) if (Math.abs(i - actual) > 2) { marco.remove(); puestas.delete(i); }
    for (let i = actual - 2; i <= actual + 2; i += 1) {
      if (!todas[i]) continue;
      if (!puestas.has(i)) {
        const marco = h('div', { class: 'visor-marco', onclick: (event) => { if (i !== actual && event.target !== marco) { event.stopPropagation(); ir(i); } } }, imagen(todas[i], ''));
        puestas.set(i, marco);
        tira.append(marco);
      }
      puestas.get(i).dataset.lugar = i - actual;
    }
    nombre.textContent = todas[actual].nombre;
    cuenta.textContent = `${actual + 1} ${t('de')} ${todas.length}`;
    atras.disabled = actual === 0;
    adelante.disabled = actual === todas.length - 1;
  }
  const dialogo = createDialog('Imagen', [tira, h('footer', { class: 'visor-pie' }, nombre, todas.length > 1 && h('div', { class: 'visor-pasar' }, atras, cuenta, adelante))], { className: 'visor-imagen' });
  // Un clic en lo oscuro cierra; con el teclado se pasa sin animación.
  dialogo.addEventListener('click', ({ target }) => { if (!target.closest('img, button, .visor-pie')) dialogo.close(); });
  dialogo.addEventListener('keydown', (event) => {
    const paso = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (paso) { event.preventDefault(); ir(actual + paso, { enSeco: true }); }
  });
  ir(actual);
  showDialog(dialogo);
}
// Está dentro del renglón que abre los pasos: el clic es solo para la imagen.
const ampliable = (file, clase) => h('button', { type: 'button', class: `ampliable ${clase}`, ariaLabel: 'Ver la imagen en grande', onclick: (event) => { event.preventDefault(); event.stopPropagation(); abrirImagen(file); } }, imagen(file, clase));

// En un mensaje ya enviado.
export const verAdjunto = (file) => (file.clase === 'imagen' ? ampliable(file, 'attached-image') : ficha(file));

// Las últimas imágenes de un grupo de pasos, en miniatura al lado del renglón.
export const miniaturas = (files) => files.length > 0 && h('span', { class: 'paso-fotos' }, files.length > 3 && h('span', { 'data-propio': '' }, `+${files.length - 3}`), files.slice(-3).map((file) => (file.clase === 'imagen' ? ampliable(file, 'paso-foto') : null)));

// En el cuadro de texto, antes de enviar.
export function verPendientes(files, subiendo, quitar) {
  return [
    ...files.map((file) => {
      const boton = iconButton('cerrar', `Quitar ${file.nombre}`, () => { attempt('adjunto:descartar', file); quitar(file); }, 'chip-remove');
      return file.clase === 'imagen' ? h('span', { class: 'chip chip-imagen' }, imagen(file, ''), boton) : ficha(file, boton);
    }),
    ...(subiendo ? [h('span', { class: 'chip' }, 'Agregando…')] : []),
  ];
}

export async function readFiles(files) {
  const saved = [];
  for (const file of files) {
    const contenido = new Uint8Array(await file.arrayBuffer().catch(() => new ArrayBuffer(0)));
    const result = await attempt('adjunto:guardar', { nombre: file.name || 'imagen.png', contenido });
    if (result) saved.push(result);
  }
  return saved;
}

// El cuadro de escribir se enciende mientras hay un archivo encima de la ventana.
const marcarArrastre = (si) => document.body.classList.toggle('arrastrando-archivo', si);
window.addEventListener('dragleave', (event) => { if (!event.relatedTarget) marcarArrastre(false); });
window.addEventListener('drop', () => marcarArrastre(false), true);

// Pegar y soltar archivos. `aqui()` dice si esta pantalla los recibe.
export function recibirArchivos(campo, aqui, agregar) {
  campo.addEventListener('paste', (event) => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return;
    event.preventDefault();
    agregar(files);
  });
  window.addEventListener('dragover', (event) => {
    if (!aqui()) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    if (event.dataTransfer.types.includes('Files')) marcarArrastre(true);
  });
  window.addEventListener('drop', (event) => {
    if (!aqui()) return;
    event.preventDefault();
    agregar([...event.dataTransfer.files]);
  });
}

// Fuera de esas pantallas no se acepta nada: la ventana abriría el archivo.
window.addEventListener('dragover', (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'none'; }, true);
window.addEventListener('drop', (event) => event.preventDefault(), true);

// Lo que se soltó, entrando en las carpetas. Se saltean las que no tienen nada para leer.
const SALTEAR = new Set(['node_modules', '.git', 'dist', 'build', '__pycache__']);
const MAX_SOLTADOS = 100;
export async function archivosSoltados(transferencia) {
  const entradas = [...transferencia.items].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!entradas.some(({ isDirectory }) => isDirectory)) return [...transferencia.files];
  const archivos = [];
  const recorrer = async (entrada) => {
    if (archivos.length >= MAX_SOLTADOS || SALTEAR.has(entrada.name)) return;
    if (entrada.isFile) { archivos.push(await new Promise((listo, fallo) => entrada.file(listo, fallo))); return; }
    const lector = entrada.createReader();
    for (;;) {
      // Entrega de a tandas: se pide hasta que no queda ninguna.
      const tanda = await new Promise((listo, fallo) => lector.readEntries(listo, fallo));
      if (!tanda.length) return;
      for (const hija of tanda) await recorrer(hija);
    }
  };
  for (const entrada of entradas) await recorrer(entrada);
  return archivos;
}
