// Qué archivos cambió Claude en cada respuesta de Code. Sale de lo que Claude Code anota con cada
// edición (también las que hace con comandos), sumado desde tu mensaje hasta que termina.
const fs = require('node:fs');

const TROZO = 4 * 1024 * 1024;
const MAX_ARCHIVOS = 500;
const MAX_DIFF = 60_000; // por archivo
const MAX_GUARDADO = 400_000; // por respuesta

// «C:/a» y «C:\a» son el mismo archivo.
const normal = (ruta) => (/^[A-Za-z]:[\\/]/.test(ruta) ? ruta.replaceAll('/', '\\') : ruta);
const clave = (ruta) => (/^[A-Za-z]:/.test(ruta) ? ruta.toLowerCase() : ruta);

// Resultado de una herramienta → [{ ruta, trozos, nuevo }]. Sin `trozos`, se sabe que cambió pero no qué.
function ediciones(resultado) {
  if (!resultado || typeof resultado !== 'object') return [];
  const { bashEditDiff: comando, filePath, structuredPatch, content, type, notebook_path: cuaderno } = resultado;
  if (comando && typeof comando === 'object') {
    const con = (comando.files ?? []).filter((archivo) => typeof archivo?.filePath === 'string' && Array.isArray(archivo.hunks));
    const nuevos = new Set(comando.createdFiles ?? []);
    const vistos = new Set(con.map((archivo) => archivo.filePath));
    return [
      ...con.map((archivo) => ({ ruta: archivo.filePath, trozos: archivo.hunks, nuevo: archivo.created === true })),
      ...(comando.changedFiles ?? []).filter((ruta) => typeof ruta === 'string' && !vistos.has(ruta)).map((ruta) => ({ ruta, trozos: null, nuevo: nuevos.has(ruta) })),
    ];
  }
  if (typeof filePath === 'string' && Array.isArray(structuredPatch)) {
    if (structuredPatch.length) return [{ ruta: filePath, trozos: structuredPatch, nuevo: false }];
    if (type !== 'create' || typeof content !== 'string') return [];
    const lines = content === '' ? [] : content.replace(/\r?\n$/, '').split(/\r?\n/).map((linea) => `+${linea}`);
    return [{ ruta: filePath, trozos: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length, lines }], nuevo: true }];
  }
  return typeof cuaderno === 'string' && !resultado.error ? [{ ruta: cuaderno, trozos: null, nuevo: false }] : [];
}

const enTexto = (trozos) => trozos.map((t) => `@@ -${t.oldStart},${t.oldLines} +${t.newStart},${t.newLines} @@\n${(t.lines ?? []).join('\n')}\n`).join('');

// Suma una herramienta a los cambios de la respuesta. `diff(archivo, texto)` recibe cada diff, si hace falta.
function sumar(cambios, idHerramienta, resultado, diff = null) {
  for (const { ruta: original, trozos, nuevo } of ediciones(resultado)) {
    cambios ??= { id: idHerramienta, total: 0, mas: 0, menos: 0, archivos: [] };
    const ruta = normal(original);
    let archivo = cambios.archivos.find((otro) => clave(otro.ruta) === clave(ruta));
    if (!archivo) {
      cambios.total += 1;
      archivo = { ruta, ...(nuevo && { nuevo: true }) };
      if (cambios.archivos.length < MAX_ARCHIVOS) cambios.archivos.push(archivo);
    }
    if (!trozos) continue;
    let mas = 0;
    let menos = 0;
    for (const { lines } of trozos) for (const linea of lines ?? []) { if (linea[0] === '+') mas += 1; else if (linea[0] === '-') menos += 1; }
    archivo.mas = (archivo.mas ?? 0) + mas;
    archivo.menos = (archivo.menos ?? 0) + menos;
    cambios.mas += mas;
    cambios.menos += menos;
    diff?.(archivo, enTexto(trozos));
  }
  return cambios;
}

// En las sesiones de Clawst el diff se guarda con la respuesta, con tope.
function sumarGuardando(cambios, idHerramienta, resultado) {
  return sumar(cambios, idHerramienta, resultado, (archivo, texto) => {
    const usado = (cambios?.archivos ?? []).reduce((suma, { diff }) => suma + (diff?.length ?? 0), 0);
    const lugar = Math.min(MAX_DIFF - (archivo.diff?.length ?? 0), MAX_GUARDADO - usado);
    if (texto.length > lugar) archivo.cortado = true;
    if (lugar > 0) archivo.diff = (archivo.diff ?? '') + texto.slice(0, lugar);
  });
}

// Lo que editó una sola herramienta, para el renglón de ese paso. Como en la app oficial, lo que un
// comando crea de cero cuenta como comando: aparece en la lista del final.
function deUnPaso(resultado) {
  const hechas = ediciones(resultado).filter(({ trozos, nuevo }) => trozos && !(nuevo && resultado.bashEditDiff));
  const suma = hechas.length && sumar(null, '', { bashEditDiff: { files: hechas.map(({ ruta, trozos }) => ({ filePath: ruta, hunks: trozos })) } });
  return suma ? { archivos: suma.archivos.slice(0, 50).map(({ ruta }) => ruta), mas: suma.mas, menos: suma.menos } : undefined;
}

// Lo que ve la ventana: sin los diffs, que se piden al abrir cada archivo.
const visibles = (cambios) => (cambios ? { ...cambios, archivos: cambios.archivos.map(({ diff, cortado, ...archivo }) => archivo) } : undefined);

/* ---------- Transcripciones de Claude Code ---------- */

const MARCAS = ['"type":"user"', '"type": "user"'].map((marca) => Buffer.from(marca));

// Recorre las líneas completas de un archivo desde `desde` y devuelve hasta dónde llegó.
function recorrer(archivo, desde, alLeer) {
  const fd = fs.openSync(archivo, 'r');
  try {
    let pos = desde;
    let resto = Buffer.alloc(0);
    for (;;) {
      const trozo = Buffer.allocUnsafe(TROZO);
      const leidos = fs.readSync(fd, trozo, 0, TROZO, pos + resto.length);
      if (leidos === 0) return pos;
      const datos = resto.length ? Buffer.concat([resto, trozo.subarray(0, leidos)]) : trozo.subarray(0, leidos);
      let inicio = 0;
      for (let fin = datos.indexOf(10); fin >= 0; fin = datos.indexOf(10, inicio)) {
        const linea = datos.subarray(inicio, fin);
        inicio = fin + 1;
        if (!MARCAS.some((marca) => linea.includes(marca))) continue;
        try { alLeer(JSON.parse(linea.toString('utf8'))); } catch { /* línea dañada */ }
      }
      pos += inicio;
      resto = datos.subarray(inicio);
    }
  } finally {
    fs.closeSync(fd);
  }
}

// Con cada línea de usuario: un mensaje de la persona empieza otra respuesta; un resultado se suma a la actual.
function clasificar(objeto, { empieza, resultado }) {
  if (objeto?.type !== 'user' || objeto.isMeta || objeto.isCompactSummary) return;
  const contenido = objeto.message?.content;
  const id = Array.isArray(contenido) ? contenido.find((bloque) => bloque?.type === 'tool_result')?.tool_use_id : null;
  if (id) { resultado(id, objeto.toolUseResult); return; }
  if (objeto.isSidechain) return;
  const texto = (typeof contenido === 'string' ? contenido : (contenido ?? []).map((bloque) => bloque?.text ?? '').join('')).trim();
  const archivos = Array.isArray(contenido) && contenido.some((bloque) => ['image', 'document'].includes(bloque?.type));
  if ((texto || archivos) && !/^<local-command-std(?:out|err)>/.test(texto)) empieza();
}

const lectores = new Map(); // archivo → { pos, actual, porHerramienta }

function leer(archivo) {
  let lector = lectores.get(archivo);
  if (!lector || fs.statSync(archivo).size < lector.pos) lector = { pos: 0, actual: {}, porHerramienta: new Map() };
  lectores.delete(archivo);
  lectores.set(archivo, lector);
  if (lectores.size > 20) lectores.delete(lectores.keys().next().value);
  lector.pos = recorrer(archivo, lector.pos, (objeto) => clasificar(objeto, {
    empieza: () => { lector.actual = {}; },
    resultado: (id, resultado) => {
      if (lector.porHerramienta.has(id)) return;
      lector.porHerramienta.set(id, { respuesta: lector.actual, hecho: deUnPaso(resultado) });
      lector.actual.cambios = sumar(lector.actual.cambios, id, resultado);
    },
  }));
  return lector.porHerramienta;
}

// Pone los cambios de cada respuesta en su último mensaje (una compactación la parte en varios).
function anotar(mensajes, archivo) {
  let porHerramienta;
  try { porHerramienta = leer(archivo); } catch { return mensajes; }
  let respuesta = null;
  let ultimo = null;
  const cerrar = () => { if (ultimo && respuesta?.cambios) ultimo.cambios = structuredClone(respuesta.cambios); respuesta = null; ultimo = null; };
  for (const mensaje of mensajes) {
    if (mensaje.rol === 'user' && !mensaje.enMedio) cerrar(); // lo que se manda a mitad del trabajo no corta la respuesta
    if (mensaje.rol !== 'assistant') continue;
    ultimo = mensaje;
    for (const bloque of mensaje.bloques) {
      const paso = bloque.t === 'herramienta' && porHerramienta.get(bloque.id);
      if (!paso) continue;
      respuesta = paso.respuesta;
      if (paso.hecho) bloque.hecho = paso.hecho;
    }
  }
  cerrar();
  return mensajes;
}

// El diff de un archivo en una respuesta, leído otra vez de la transcripción.
function diffDe(archivo, turno, ruta) {
  let dentro = false;
  let salida = '';
  const vistos = new Set();
  recorrer(archivo, 0, (objeto) => clasificar(objeto, {
    empieza: () => { dentro = false; },
    resultado: (id, resultado) => {
      if (vistos.has(id)) return;
      vistos.add(id);
      dentro ||= id === turno;
      if (!dentro || salida.length > MAX_DIFF) return;
      for (const edicion of ediciones(resultado)) if (edicion.trozos && clave(normal(edicion.ruta)) === clave(ruta)) salida += enTexto(edicion.trozos);
    },
  }));
  return salida ? { diff: salida.slice(0, MAX_DIFF), cortado: salida.length > MAX_DIFF } : null;
}

module.exports = { deUnPaso, sumarGuardando, visibles, anotar, diffDe };
