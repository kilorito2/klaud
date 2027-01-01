// Qué artefactos hay en una conversación y cómo fue cambiando cada uno. Entiende las herramientas
// de Clawst y las de claude.ai, que vienen en los chats importados del export oficial.
const TIPOS = ['html', 'react', 'svg', 'mermaid', 'markdown', 'codigo'];
const OFICIALES = {
  'text/html': 'html', 'application/vnd.ant.react': 'react', 'image/svg+xml': 'svg',
  'application/vnd.ant.mermaid': 'mermaid', 'text/markdown': 'markdown', 'application/vnd.ant.code': 'codigo',
};
// Archivos que claude.ai muestra como artefactos. El resto son pasos intermedios de su trabajo.
const EXTENSIONES = { html: 'html', htm: 'html', svg: 'svg', md: 'markdown', jsx: 'react', tsx: 'react', mermaid: 'mermaid', mmd: 'mermaid' };
const HERRAMIENTAS = new Set(['crear_artefacto', 'editar_artefacto', 'artifacts', 'create_file', 'str_replace']);

// Un .jsx suelto puede ser una pieza de un proyecto: si depende de otros archivos o recibe datos de
// quien lo usa, no funciona solo y se muestra como código.
function esPieza(codigo) {
  if (/(?:from|import)\s*['"]\.{1,2}\//.test(codigo)) return true;
  const nombre = /export\s+default\s+(?!function\b)(\w+)/.exec(codigo)?.[1];
  const recibe = nombre ? `(?:function\\s+${nombre}|\\b${nombre}\\s*=)` : 'export\\s+default\\s+(?:function\\s*\\w*)?';
  return new RegExp(`${recibe}\\s*\\(\\s*\\{`).test(codigo);
}

const texto = (valor) => typeof valor === 'string' && valor !== '';

// Cambia partes de un texto. Cada parte tiene que aparecer una sola vez: si no, no se sabe cuál es.
function reemplazar(contenido, cambios) {
  if (!Array.isArray(cambios) || cambios.length === 0) throw new Error('Falta qué cambiar.');
  let salida = contenido;
  for (const { buscar, reemplazo } of cambios) {
    if (!texto(buscar) || typeof reemplazo !== 'string') throw new Error('Cada cambio lleva «buscar» y «reemplazo».');
    const veces = salida.split(buscar).length - 1;
    if (veces !== 1) throw new Error(veces === 0 ? `No encontré este texto en el artefacto: ${buscar.slice(0, 120)}` : `Ese texto aparece ${veces} veces: agregá más contexto para que sea único: ${buscar.slice(0, 120)}`);
    salida = salida.replace(buscar, () => reemplazo);
  }
  return salida;
}

// Aplica una llamada sobre los artefactos conocidos. Devuelve cómo quedó el artefacto, o null.
function aplicar(actuales, nombre, entrada = {}) {
  const e = entrada ?? {};
  let pieza = null;
  if (nombre === 'crear_artefacto') {
    if (![e.identificador, e.titulo, e.contenido].every(texto) || !TIPOS.includes(e.tipo)) return null;
    pieza = { identificador: e.identificador, titulo: e.titulo, tipo: e.tipo, lenguaje: e.lenguaje, contenido: e.contenido };
  } else if (nombre === 'editar_artefacto') {
    const previo = actuales.get(e.identificador);
    if (!previo) return null;
    pieza = { ...previo, titulo: texto(e.titulo) ? e.titulo : previo.titulo, contenido: reemplazar(previo.contenido, e.cambios) };
  } else if (nombre === 'artifacts') {
    const previo = actuales.get(e.id);
    if (e.command === 'create' || e.command === 'rewrite') {
      if (!texto(e.id) || !texto(e.content)) return null;
      pieza = {
        identificador: e.id, titulo: e.title || previo?.titulo || e.id, tipo: OFICIALES[e.type] ?? previo?.tipo ?? 'codigo',
        lenguaje: e.language ?? previo?.lenguaje, contenido: e.content,
      };
    } else if (e.command === 'update' && previo && texto(e.old_str)) {
      pieza = { ...previo, contenido: reemplazar(previo.contenido, [{ buscar: e.old_str, reemplazo: String(e.new_str ?? '') }]) };
    }
  } else if (nombre === 'create_file' || nombre === 'str_replace') {
    const tipo = EXTENSIONES[/\.(\w+)$/.exec(e.path ?? '')?.[1]?.toLowerCase()];
    if (!tipo) return null;
    const previo = actuales.get(e.path);
    if (nombre === 'create_file' && texto(e.file_text)) {
      pieza = { identificador: e.path, titulo: e.path.split(/[\\/]/).at(-1), contenido: e.file_text, ...(tipo === 'react' && esPieza(e.file_text) ? { tipo: 'codigo', lenguaje: 'jsx' } : { tipo }) };
    } else if (previo && texto(e.old_str)) {
      pieza = { ...previo, contenido: reemplazar(previo.contenido, [{ buscar: e.old_str, reemplazo: String(e.new_str ?? '') }]) };
    }
  }
  if (pieza) actuales.set(pieza.identificador, pieza);
  return pieza;
}

const nuevo = () => ({ actuales: new Map(), porUso: new Map(), versiones: new Map() });
const copiar = (r) => ({
  actuales: new Map(r.actuales), porUso: new Map(r.porUso), versiones: new Map([...r.versiones].map(([k, v]) => [k, [...v]])),
});

// Recorre mensajes en orden y anota cómo quedó cada artefacto en cada llamada que salió bien.
function recorrer(mensajes, desde) {
  const r = desde ? copiar(desde) : nuevo();
  for (const mensaje of mensajes) {
    if (mensaje.rol !== 'assistant') continue;
    const estado = new Map();
    let edicion = 0;
    for (const { content } of mensaje.api ?? []) {
      for (const b of Array.isArray(content) ? content : []) if (b.type === 'tool_result') estado.set(b.tool_use_id, !b.is_error);
    }
    for (const { role, content } of mensaje.api ?? []) {
      if (role !== 'assistant' || !Array.isArray(content)) continue;
      for (const b of content) {
        if (b.type !== 'tool_use' || !HERRAMIENTAS.has(b.name)) continue;
        const propia = b.name.endsWith('_artefacto');
        if (propia ? !estado.get(b.id) : estado.get(b.id) === false) continue;
        let pieza = null;
        // Si la persona había cambiado el artefacto a mano, la edición quedó guardada ya resuelta.
        const resuelta = b.name === 'editar_artefacto' ? mensaje.ediciones?.[edicion++] : null;
        if (resuelta) {
          pieza = resuelta;
          r.actuales.set(pieza.identificador, pieza);
        } else {
          try { pieza = aplicar(r.actuales, b.name, b.input); } catch { /* el export trae ediciones que no coinciden */ }
        }
        if (!pieza) continue;
        r.porUso.set(b.id, pieza);
        r.versiones.set(pieza.identificador, [...(r.versiones.get(pieza.identificador) ?? []), pieza]);
      }
    }
  }
  return r;
}

module.exports = { TIPOS, HERRAMIENTAS, aplicar, recorrer, reemplazar };
