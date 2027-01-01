// Todos los atajos de Clawst en un solo lugar: el menú los registra y Configuración los muestra y edita.
// `ajustes.atajos` guarda solo lo que la persona cambió: { id: 'Ctrl+Alt+P' } o { id: '' } para quitarlo.
const GRUPOS = { general: 'General', buscar: 'Búsqueda', ventanas: 'Ventanas', panel: 'Panel de Code' };

// [id, grupo, nombre, teclas, orden para la interfaz, recomendado]. Sin orden, la acción la pone menu.js.
const ACCIONES = [
  ['nueva-sesion', 'general', 'Nueva sesión', ['Ctrl+N'], ['crear']],
  ['nueva-igual', 'general', 'Nueva sesión con la configuración actual', ['Ctrl+Shift+N'], ['crear-igual']],
  ['subir', 'general', 'Subir archivos o fotos', ['Ctrl+U'], ['subir']],
  ['abrir-archivo', 'general', 'Abrir archivo', ['Ctrl+Alt+Shift+O'], ['abrir-archivo']],
  ['abrir-carpeta', 'general', 'Abrir carpeta', ['Ctrl+Shift+O'], ['abrir-carpeta']],
  ['reabrir', 'general', 'Reabrir sesión cerrada', ['Ctrl+Shift+T'], ['reabrir-cerrado']],
  ['recientes', 'general', 'Cambiar entre elementos recientes', ['Ctrl+Tab', 'Ctrl+Q'], ['reciente', 1]],
  ['recientes-atras', 'general', 'Cambiar entre elementos recientes, al revés', ['Ctrl+Shift+Tab'], ['reciente', -1]],
  ['fijados', 'general', 'Alternar entre elementos fijados', [], ['fijado']],
  ['sesion-anterior', 'general', 'Sesión anterior', ['Ctrl+Shift+;'], ['sesion-anterior']],
  ['sesion-siguiente', 'general', 'Sesión siguiente', ['Ctrl+Shift+='], ['sesion-siguiente']],
  ['cerrar', 'general', 'Cerrar pestaña, panel o sesión', ['Ctrl+W'], ['cerrar-code'], true],
  ['atras', 'general', 'Atrás', ['Alt+Left'], ['ir', -1]],
  ['adelante', 'general', 'Avanzar', ['Alt+Right'], ['ir', 1]],
  ['lateral', 'general', 'Mostrar u ocultar la barra lateral', ['Ctrl+B'], ['lateral']],
  ['lateral-siguiente', 'general', 'Pestaña siguiente de la barra lateral', ['Ctrl+Alt+Right'], ['otro-modo']],
  ['lateral-anterior', 'general', 'Pestaña anterior de la barra lateral', ['Ctrl+Alt+Left'], ['otro-modo']],
  ['area-siguiente', 'general', 'Enfocar siguiente área de la página', ['F6', 'Ctrl+F6'], ['area', 1]],
  ['area-anterior', 'general', 'Enfocar área anterior de la página', ['Shift+F6', 'Ctrl+Shift+F6'], ['area', -1]],
  ['configuracion', 'general', 'Configuración', ['Ctrl+,'], ['configuracion']],
  ['atajos', 'general', 'Abrir atajos de teclado', [], ['atajos']],
  ['paleta', 'buscar', 'Buscar o iniciar una sesión', ['Ctrl+K'], ['buscar']],
  ['buscar', 'buscar', 'Buscar', ['Ctrl+Shift+K'], ['buscar']],
  ['buscar-chat', 'buscar', 'Buscar en la conversación', ['Ctrl+F'], ['buscar-chat']],
  ['buscar-siguiente', 'buscar', 'Buscar siguiente', ['F3', 'Ctrl+G'], ['buscar-siguiente']],
  ['buscar-anterior', 'buscar', 'Buscar anterior', ['Shift+F3', 'Ctrl+Shift+G'], ['buscar-anterior']],
  ['ventana-nueva', 'ventanas', 'Nueva ventana', ['Ctrl+Alt+Shift+N']],
  ['mover-nueva', 'ventanas', 'Mover a una ventana nueva', ['Alt+Shift+O'], ['ventana-nueva']],
  ['mover-principal', 'ventanas', 'Mover a la ventana principal', ['Alt+Shift+I'], ['mover-principal']],
  ['ventana-ultima', 'ventanas', 'Cambiar a la última ventana usada', ['Alt+Shift+L']],
  ['ventana-siguiente', 'ventanas', 'Cambiar a la siguiente ventana', ['Alt+Shift+N']],
  ['ventana-principal', 'ventanas', 'Mostrar ventana principal', []],
  ['al-frente', 'ventanas', 'Mantener ventana al frente', ['Alt+Shift+T']],
  ['cerrar-ventana', 'ventanas', 'Cerrar ventana', ['Ctrl+Shift+W']],
  ['cerrar-division', 'ventanas', 'Cerrar vista dividida', ['Ctrl+Alt+W'], ['cerrar-division']],
  ['panel', 'panel', 'Mostrar u ocultar panel lateral', ['Ctrl+.'], ['panel']],
  ['cerrar-panel', 'panel', 'Cerrar panel', ['Ctrl+]'], ['cerrar-panel']],
  ['cambios', 'panel', 'Mostrar u ocultar cambios', ['Ctrl+Shift+D'], ['panel-cambios']],
  ['archivos', 'panel', 'Mostrar u ocultar archivos', ['Ctrl+Shift+F'], ['panel-archivos'], true],
  ['navegador', 'panel', 'Alternar navegador', ['Ctrl+Shift+B', 'Ctrl+Shift+P'], ['panel-navegador'], true],
  // El signo nombra la tecla física: en un teclado latinoamericano es la barra invertida.
  ['terminal', 'panel', 'Alternar terminal', ['Ctrl+\\', 'Ctrl+`'], ['panel-terminal'], true],
  ['chat-lateral', 'panel', 'Chat lateral', ['Ctrl+;'], ['chat-lateral']],
].map(([id, grupo, nombre, teclas, orden = null, recomendado = false]) => ({ id, grupo, nombre, teclas, orden, recomendado }));

// Los usan Windows, los cuadros de texto o el menú con un significado fijo.
const RESERVADOS = ['Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+A', 'Ctrl+0', 'Ctrl+=', 'Ctrl+-', 'Ctrl+Shift+I', 'F1', 'F5', 'F11', 'Alt+F4', 'Ctrl+Enter', 'Ctrl+Shift+Z', 'Ctrl+Shift+V'];
const ORDEN_MOD = ['Ctrl', 'Alt', 'Shift'];
const TECLA = /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Left|Right|Up|Down|Tab|Home|End|PageUp|PageDown|Insert|Space|[.,;=\-\\`'/[\]])$/;

// Devuelve el atajo escrito siempre igual, o null si no sirve.
function normalizar(valor) {
  const partes = String(valor ?? '').split('+').map((parte) => parte.trim());
  const tecla = partes.pop()?.replace(/^[a-z]$/, (letra) => letra.toUpperCase()) ?? '';
  const mods = partes.map((mod) => (/^control$/i.test(mod) ? 'Ctrl' : `${mod.charAt(0).toUpperCase()}${mod.slice(1).toLowerCase()}`));
  if (!TECLA.test(tecla) || mods.some((mod) => !ORDEN_MOD.includes(mod)) || new Set(mods).size !== mods.length) return null;
  // Sin Ctrl ni Alt, solo una tecla de función: las demás se usan para escribir.
  if (!mods.includes('Ctrl') && !mods.includes('Alt') && !/^F\d/.test(tecla)) return null;
  return [...ORDEN_MOD.filter((mod) => mods.includes(mod)), tecla].join('+');
}

const teclasDe = (accion, propios = {}) => (Object.hasOwn(propios, accion.id) ? [propios[accion.id]].filter(Boolean) : accion.teclas);

const ver = (propios = {}) => ACCIONES.map(({ orden, teclas, ...accion }) => ({
  ...accion, grupo: GRUPOS[accion.grupo], teclas: teclasDe({ ...accion, teclas }, propios), originales: teclas, cambiado: Object.hasOwn(propios, accion.id),
}));

// Aplica { id: atajo | '' | null } sobre lo guardado. null vuelve al original.
function combinar(propios, cambios) {
  const nuevos = { ...propios };
  for (const [id, valor] of Object.entries(cambios ?? {})) {
    const accion = ACCIONES.find((otra) => otra.id === id);
    if (!accion) continue;
    if (valor === null) delete nuevos[id];
    else if (valor === '') nuevos[id] = '';
    else {
      const atajo = normalizar(valor);
      if (!atajo) throw new Error('Ese atajo no sirve: usá Ctrl o Alt con otra tecla, o una tecla de función.');
      if (RESERVADOS.includes(atajo)) throw new Error(`${atajo} ya lo usa Clawst para otra cosa y no se puede cambiar.`);
      nuevos[id] = atajo;
    }
    const mias = teclasDe(accion, nuevos);
    const otra = ACCIONES.find((posible) => posible.id !== id && teclasDe(posible, nuevos).some((tecla) => mias.includes(tecla)));
    if (otra) throw new Error(`${teclasDe(otra, nuevos).find((tecla) => mias.includes(tecla))} ya se usa en «${otra.nombre}».`);
  }
  return nuevos;
}

// Lo guardado puede venir de un archivo editado a mano: lo que no sirve se ignora.
function limpiar(propios) {
  let limpios = {};
  for (const [id, valor] of Object.entries(propios && typeof propios === 'object' ? propios : {})) {
    if (typeof valor !== 'string') continue;
    try { limpios = combinar(limpios, { [id]: valor }); } catch { /* se queda con el original */ }
  }
  return limpios;
}

module.exports = { ACCIONES, combinar, limpiar, normalizar, teclasDe, ver };
