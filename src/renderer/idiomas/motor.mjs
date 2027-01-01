// Traducción de los textos de Clawst. La interfaz está escrita en español y `en.json` tiene, para
// cada texto, su versión en inglés. `{0}` es un hueco que se copia tal cual; `{0*}`, uno que además
// se traduce; `{0|uno|varios}`, una cantidad con su palabra. Lo usan la interfaz (idioma.js) y el proceso principal (src/idioma.js).

const escapar = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// En la edición para distribuir, las piezas de producto llevan nombre propio.
const MARCA = [
  [/Claude Duet/g, 'Clawst Duo'],
  [/^(Acerca de|About|Reiniciar|Restart) Claude$/, '$1 Clawst'],
  [/^Ayuda de Claude$/, 'Ayuda'], [/^Claude Help$/, 'Help'],
  [/^Tu Claude$/, 'Personalización'], [/^Your Claude$/, 'Personalization'],
  [/^Claude$/, 'Chat'],
];

export function crearTraductor(diccionario, { marcaPropia = false } = {}) {
  const exactos = new Map();
  const patrones = [];
  for (const [original, traducido] of Object.entries(diccionario ?? {})) {
    if (!/\{\d+\}/.test(original)) { exactos.set(original, traducido); continue; }
    const huecos = [];
    const regla = original.split(/(\{\d+\})/).map((parte) => {
      const numero = /^\{(\d+)\}$/.exec(parte)?.[1];
      if (numero === undefined) return escapar(parte);
      huecos.push(numero);
      return '([\\s\\S]*?)';
    }).join('');
    patrones.push({ regla: new RegExp(`^${regla}$`), huecos, traducido, peso: original.replace(/\{\d+\}/g, '').length });
  }
  patrones.sort((a, b) => b.peso - a.peso); // Primero el más específico.

  function buscar(texto, conPatrones) {
    const exacto = exactos.get(texto);
    if (exacto !== undefined) return exacto;
    if (!conPatrones || texto.length > 900) return texto;
    for (const { regla, huecos, traducido } of patrones) {
      const hallado = regla.exec(texto);
      if (!hallado) continue;
      return traducido.replace(/\{(\d+)(\*?)(?:\|([^|}]*)\|([^}]*))?\}/g, (_todo, numero, traducir, uno, varios) => {
        const valor = hallado[huecos.indexOf(numero) + 1] ?? '';
        if (uno !== undefined) return `${valor} ${valor === '1' ? uno : varios}`;
        return traducir ? traductor(valor) : valor;
      });
    }
    return texto;
  }

  // Conserva los espacios de los bordes: muchos textos son un pedazo de una oración.
  function traductor(texto, { patrones: conPatrones = true } = {}) {
    const centro = texto.trim();
    if (!centro) return texto;
    const inicio = texto.indexOf(centro);
    let salida = buscar(centro.replace(/\s+/g, ' '), conPatrones);
    if (salida === centro.replace(/\s+/g, ' ')) salida = centro;
    if (marcaPropia) for (const [regla, nuevo] of MARCA) salida = salida.replace(regla, nuevo);
    return texto.slice(0, inicio) + salida + texto.slice(inicio + centro.length);
  }
  return traductor;
}
