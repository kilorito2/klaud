// Conectores y Skills que se usan en los chats. Se eligen acá: cargar todos en cada mensaje gastaría
// más del plan y Claude tendría que adivinar entre cientos de herramientas.
import { ESTADOS_CONECTOR } from './connectors.js';
import { attempt, data, navigate, refresh, request } from './store.js';

const porSuscripcion = () => data.variante !== 'distribuible' && data.suscripcion?.activa && (data.ajustes.modoAcceso ?? 'auto') !== 'api';
const SIN_SUSCRIPCION = 'Hace falta tu suscripción: con clave de API, el chat usa solo los conectores que agregaste en Clawst.';

export const enElChat = (clave, id) => (data.ajustes[clave] ?? []).includes(id);

// Agrega o quita uno. Devuelve si quedó en uso.
export async function elegirParaChat(clave, id) {
  const antes = data.ajustes[clave] ?? [];
  const usa = !antes.includes(id);
  await attempt('ajustes:cambiar', { [clave]: usa ? [...antes, id] : antes.filter((otro) => otro !== id) });
  await refresh();
  return enElChat(clave, id);
}

const pedidos = new Map(); // canal → { lista, error, en, leyendo }
function leer(canal, alLlegar) {
  const actual = pedidos.get(canal) ?? { lista: null, error: null, en: 0, leyendo: false };
  pedidos.set(canal, actual);
  if (!actual.leyendo && Date.now() - actual.en > 30_000) {
    actual.leyendo = true;
    request(canal).then((lista) => Object.assign(actual, { lista, error: null }), (error) => Object.assign(actual, { error: error.message }))
      .then(() => { Object.assign(actual, { en: Date.now(), leyendo: false }); alLlegar(); });
  }
  return actual;
}

// Lo elegido va primero, pero nada salta de lugar mientras se marca.
let alAbrir = null;
const primeros = (lista, clave, id) => {
  alAbrir ??= { chatConectores: new Set(data.ajustes.chatConectores), chatSkills: new Set(data.ajustes.chatSkills) };
  return [...lista].sort((a, b) => Number(alAbrir[clave].has(id(b))) - Number(alAbrir[clave].has(id(a))));
};

const ESTADOS_CUENTA = { 'needs-auth': 'Falta iniciar sesión en claude.ai', failed: 'Error', pending: 'Iniciando…', disabled: 'Desactivado' };

function menuConectores(repintar) {
  const cuenta = porSuscripcion() ? leer('plugins:cuenta', repintar) : null;
  const propios = data.conectores ?? [];
  // Lo elegido que ya no aparece en la cuenta se sigue viendo, para poder quitarlo.
  const perdidos = cuenta?.lista ? (data.ajustes.chatConectores ?? []).filter((id) => !cuenta.lista.some(({ nombre }) => nombre === id)).map((nombre) => ({ nombre, estado: 'failed', herramientas: [] })) : [];
  return [
    { label: 'Conectores', back: true, icon: 'flecha-izq' },
    ...(propios.length ? [{ heading: 'En Clawst' }, ...propios.map(({ nombre, estado, herramientas }) => ({
      label: nombre, propio: true, checked: estado !== 'detenido', mantener: true,
      detail: estado === 'lista' ? `${herramientas.length} herramientas` : ESTADOS_CONECTOR[estado] ?? estado,
      action: async () => { await attempt('conectores:alternar', { nombre, activo: estado === 'detenido' }); await refresh(); },
    }))] : []),
    { heading: 'De tu cuenta de Claude' },
    ...(cuenta === null ? [{ nota: SIN_SUSCRIPCION }] : [
      ...primeros([...(cuenta.lista ?? []), ...perdidos], 'chatConectores', ({ nombre }) => nombre).map(({ nombre, estado, herramientas }) => ({
        label: nombre, propio: true, checked: enElChat('chatConectores', nombre), mantener: true,
        detail: estado === 'connected' ? `${herramientas.length} herramientas` : ESTADOS_CUENTA[estado] ?? estado,
        action: () => elegirParaChat('chatConectores', nombre),
      })),
      ...(cuenta.error ? [{ nota: `No pude leer los conectores de tu cuenta: ${cuenta.error}` }] : cuenta.lista === null ? [{ nota: 'Leyendo los conectores de tu cuenta…' }]
        : cuenta.lista.length + perdidos.length === 0 ? [{ nota: 'Tu cuenta no tiene conectores.' }] : []),
    ]),
    'hr',
    { label: 'Administrar conectores', icon: 'ajustes', action: () => navigate('plugins') },
  ];
}

function menuSkills(repintar) {
  const { lista, error } = leer('plugins:skills', repintar);
  const ordenadas = primeros(lista ?? [], 'chatSkills', ({ id }) => id);
  return [
    { label: 'Skills', back: true, icon: 'flecha-izq' },
    ...(ordenadas.length > 8 ? [{ buscar: 'Buscar una Skill' }] : []),
    ...ordenadas.map(({ id, nombre, origen }) => ({
      label: nombre, propio: true, detail: origen, detallePropio: true, checked: enElChat('chatSkills', id), mantener: true, action: () => elegirParaChat('chatSkills', id),
    })),
    ...(error ? [{ nota: `No pude leer tus Skills: ${error}` }] : lista === null ? [{ nota: 'Leyendo tus Skills…' }] : lista.length === 0 ? [{ nota: 'Todavía no tenés Skills en Claude Code.' }] : []),
    ...(lista?.length ? ['hr', { nota: 'En el chat, una Skill puede leer sus archivos pero no ejecutar programas. Para eso, usala en Code.' }] : []),
  ];
}

// Al escribir «/» en el chat: las Skills que se pueden usar acá. Elegir una la deja en uso.
export const skillsConBarra = {
  id: 'skills-chat',
  leer: async () => (porSuscripcion() ? (await request('plugins:skills')).map(({ id, nombre, descripcion, origen }) => ({ id, nombre: nombre.replace(/\s+/g, '-'), descripcion: descripcion ?? origen ?? '' })) : []),
  alUsar: ({ id }) => { if (!enElChat('chatSkills', id)) elegirParaChat('chatSkills', id); },
  vacio: 'No hay Skills con ese nombre para usar en el chat.', fallo: 'No pude leer tus Skills:',
};

// Las dos entradas del botón + del chat.
export function menusDelChat() {
  alAbrir = null;
  const cuantas = (data.ajustes.chatSkills ?? []).length;
  return [
    { label: 'Conectores', icon: 'plugins', submenu: menuConectores },
    ...(data.variante === 'distribuible' ? [] : [{
      label: 'Skills', icon: 'plantilla', detail: cuantas ? (cuantas === 1 ? '1 en uso' : `${cuantas} en uso`) : null,
      submenu: porSuscripcion() ? menuSkills : [{ label: 'Skills', back: true, icon: 'flecha-izq' }, { nota: 'Hace falta tu suscripción para usar Skills en el chat.' }],
    }]),
  ];
}
