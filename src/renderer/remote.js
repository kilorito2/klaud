// Control remoto de Claude Code: sesiones activas, servidor y confianza de carpeta.
import { t } from './idioma.js';
import { attempt, data, openMode, refresh, request } from './store.js';
import { copyText, createDialog, h, icon, iconButton, showDialog, toast } from './ui.js';

const MODOS = [
  ['same-dir', 'Varias sesiones en la misma carpeta', 'Cada pedido desde otro dispositivo trabaja directamente en esta carpeta.'],
  ['worktree', 'Sesiones aisladas en worktrees de Git', 'Cada sesión nueva usa su propio worktree (requiere un repositorio Git).'],
  ['session', 'Una sola sesión', 'Atiende un único pedido y se cierra cuando esa sesión termina.'],
];
const PERMISOS = [
  ['auto', 'Automático', 'Claude hace lo que considera seguro y revisa lo delicado antes de ejecutarlo.'],
  ['acceptEdits', 'Aceptar ediciones', 'Aplica cambios de archivos sin preguntar; el resto te lo consulta en el dispositivo remoto.'],
  ['plan', 'Solo planificar', 'No modifica archivos: propone un plan.'],
  ['manual', 'Preguntar', 'Te pide permiso en el dispositivo remoto para lo que no esté ya permitido.'],
  ['dontAsk', 'No preguntar', 'Deniega sin consultar lo que necesite permiso.'],
  ['bypassPermissions', 'Sin permisos', 'Cuidado: quien maneje la sesión puede ejecutar cualquier comando en esta computadora sin confirmación.'],
];
const ESTADOS = {
  iniciando: 'Iniciando…', conectado: 'Conectado', detenido: 'Detenido', deteniendo: 'Deteniendo…', reconectando: 'Reconectando…', error: 'Error',
  idle: 'Conectado', connected: 'Conectado', busy: 'Trabajando', starting: 'Iniciando', offline: 'Sin conexión',
};

const base = (ruta) => String(ruta ?? '').split(/[\\/]/).filter(Boolean).at(-1) || ruta || '';
const etiqueta = (estado) => ESTADOS[estado] ?? estado ?? 'Conectado';
const abrirUrl = (url) => request('sistema:abrir', { que: 'url', url }).catch((error) => toast(error.message));

let suscrito = false;
let activo = null; // diálogo abierto que recibe avances

function suscribir() {
  if (suscrito) return;
  suscrito = true;
  window.rusty.alAvanceRemoto((estado) => {
    if (activo?.dialog.open) activo.pintar(estado);
  });
}

export async function openRemote({ carpeta = '' } = {}) {
  suscribir();
  let estado = await request('remoto:ver').catch((error) => { toast(error.message); return null; });
  estado ??= { prefs: {}, servidores: [], sesiones: [] };
  const prefs = estado.prefs ?? {};
  const valor = {
    carpeta: carpeta || data.codigo?.carpetas?.[0] || '',
    nombre: prefs.nombre ?? '',
    modo: prefs.modo ?? 'same-dir',
    capacidad: prefs.capacidad ?? 32,
    permiso: prefs.permiso ?? 'auto',
  };
  let confiada = false;
  let comprobando = false;
  let tarea = false;
  let sondeo = null;

  const carpetaInput = h('input', {
    class: 'field', type: 'text', value: valor.carpeta, spellcheck: false, placeholder: 'C:\\ruta\\a\\tu\\proyecto',
    ariaLabel: 'Carpeta de trabajo',
    onchange: (event) => { valor.carpeta = event.target.value.trim(); comprobarConfianza(); },
  });
  const nombreInput = h('input', {
    class: 'field', type: 'text', value: valor.nombre, placeholder: 'Opcional: se genera solo', maxLength: 60, spellcheck: false,
  });
  const modoSelect = h('select', { class: 'field', onchange: () => actualizarCamposModo() },
    ...MODOS.map(([id, titulo, detalle]) => h('option', { value: id, selected: id === valor.modo, title: detalle }, titulo)));
  const capacidadInput = h('input', { class: 'field', type: 'number', min: 1, max: 32, value: String(valor.capacidad) });
  const permisoSelect = h('select', { class: 'field', onchange: () => actualizarCamposModo() },
    ...PERMISOS.map(([id, titulo]) => h('option', { value: id, selected: id === valor.permiso }, titulo)));
  const abrirCheck = h('input', {
    type: 'checkbox', checked: prefs.abrirTerminales !== false,
    onchange: () => attempt('remoto:preferencias', { abrirTerminales: abrirCheck.checked }),
  });
  const despiertaCheck = h('input', {
    type: 'checkbox', checked: Boolean(prefs.despierta),
    onchange: () => attempt('remoto:preferencias', { despierta: despiertaCheck.checked }),
  });
  const continuarCheck = h('input', { type: 'checkbox', onchange: () => actualizarCamposModo() });
  const botonIniciar = h('button', { class: 'btn-light', type: 'submit' }, 'Activar control remoto');
  const ayudaModo = h('small', { class: 'hint' });
  const ayudaPermiso = h('small', { class: 'hint' });
  const avisoConfianza = h('div', { class: 'remote-trust' });
  const listaSesiones = h('div', { class: 'remote-list' });
  const listaTerminales = h('div', { class: 'remote-list' });
  const listaServidores = h('div', { class: 'remote-list' });
  const camposModo = h('div', { class: 'row remote-row' });

  function actualizarCamposModo() {
    // Al reconectar, Claude Code retoma la sesión con el modo que ya tenía.
    const continuar = continuarCheck.checked;
    modoSelect.disabled = continuar;
    capacidadInput.disabled = continuar || modoSelect.value === 'session';
    ayudaModo.textContent = continuar
      ? 'Retoma la última sesión remota de esta carpeta, con el modo que tenía. Claude Code la recuerda durante unas 4 horas.'
      : MODOS.find(([id]) => id === modoSelect.value)?.[2] ?? '';
    ayudaPermiso.textContent = PERMISOS.find(([id]) => id === permisoSelect.value)?.[2] ?? '';
  }

  function actualizarBoton() {
    botonIniciar.disabled = !valor.carpeta || !confiada || tarea;
    botonIniciar.title = !valor.carpeta
      ? 'Elegí una carpeta primero'
      : !confiada ? 'Primero confiá la carpeta en Claude Code' : '';
  }

  function pintarConfianza() {
    if (!valor.carpeta) {
      avisoConfianza.replaceChildren(h('p', { class: 'hint' }, 'Elegí la carpeta donde va a trabajar Claude.'));
    } else if (confiada) {
      avisoConfianza.className = 'remote-trust confiada';
      avisoConfianza.replaceChildren(h('span', {}, 'Carpeta confiada por Claude Code.'), h('small', {}, valor.carpeta));
    } else {
      avisoConfianza.className = 'remote-trust';
      avisoConfianza.replaceChildren(
        h('b', {}, 'Claude Code todavía no confía en esta carpeta'),
        h('span', {}, 'Por seguridad, la primera vez Claude Code pide confirmar la carpeta en su propia terminal. ' +
          'Escribí claude en una terminal dentro de la carpeta y aceptá el diálogo; Clawst lo detecta solo.'),
        h('div', { class: 'remote-actions' },
          h('button', { class: 'btn-quiet', onclick: () => comprobarConfianza(true) }, 'Comprobar de nuevo'),
        ),
      );
    }
  }

  async function comprobarConfianza(avisar = false) {
    if (!valor.carpeta) {
      confiada = false;
      pintarConfianza();
      actualizarBoton();
      return;
    }
    if (comprobando) return;
    comprobando = true;
    try {
      const respuesta = await request('remoto:confianza', valor.carpeta);
      const antes = confiada;
      confiada = Boolean(respuesta?.confiada);
      if (confiada && !antes && avisar) toast('Carpeta confiada. Ya podés activar Control remoto.');
    } catch {
      confiada = false;
    } finally {
      comprobando = false;
    }
    pintarConfianza();
    actualizarBoton();
    if (confiada) detenerSondeo();
  }

  function detenerSondeo() {
    if (!sondeo) return;
    clearInterval(sondeo);
    sondeo = null;
  }

  function iniciarSondeo() {
    if (sondeo) return;
    sondeo = setInterval(async () => {
      if (!dialog.open) {
        detenerSondeo();
        return;
      }
      if (!confiada) await comprobarConfianza(true);
    }, 1500);
  }

  function pintarSesiones() {
    const sesiones = estado.sesiones ?? [];
    if (sesiones.length === 0) {
      listaSesiones.replaceChildren(h('p', { class: 'hint' }, 'No hay sesiones remotas activas en este equipo. Escribí claude en cualquier terminal y aparece acá sola.'));
      return;
    }
    listaSesiones.replaceChildren(...sesiones.map((s) => {
      const acciones = [
        s.url && h('button', { class: 'btn-light', onclick: () => abrirUrl(s.url) }, icon('web'), h('span', {}, 'Abrir en claude.ai/code')),
        s.url && iconButton('copiar', 'Copiar enlace', (event) => copyText(s.url, event.currentTarget)),
        s.sessionId && h('button', { class: 'btn-quiet', onclick: () => abrirEnRusty(s) }, 'Abrir en Clawst'),
      ];
      return h(
        'article',
        { class: 'remote-session' },
        h('div', { class: 'remote-server-head' },
          h('b', { class: 'clip', 'data-propio': '' }, s.nombre || t('Sesión de Claude Code')),
          h('span', { class: `estado-chip ${s.estado ?? 'connected'}` }, etiqueta(s.estado)),
        ),
        s.carpeta && h('small', { class: 'clip', title: s.carpeta, 'data-propio': '' }, s.carpeta),
        acciones.filter(Boolean).length > 0 && h('div', { class: 'remote-actions' }, ...acciones.filter(Boolean)),
      );
    }));
  }

  function pintarTerminales() {
    const { terminales = [] } = estado;
    listaTerminales.replaceChildren(...[
      ...terminales.map((t) => h('p', { class: 'hint' },
        `«${t.nombre}» está abierta en ${t.carpeta} y se maneja desde Clawst. Para seguirla también desde el celular, escribí /remote-control en esa terminal.`)),
    ].filter(Boolean));
  }

  function pintarServidores() {
    const servidores = estado.servidores ?? [];
    if (servidores.length === 0) {
      listaServidores.replaceChildren();
      return;
    }
    listaServidores.replaceChildren(...servidores.map((s) => h(
      'article',
      { class: 'remote-server' },
      h('div', { class: 'remote-server-head' },
        h('b', { class: 'clip', title: s.carpeta, 'data-propio': '' }, s.nombre || base(s.carpeta)),
        h('span', { class: `estado-chip ${s.estado}` }, etiqueta(s.estado)),
      ),
      h('small', { class: 'clip', title: s.carpeta, 'data-propio': '' }, s.carpeta),
      s.error && h('p', { class: 'form-error', role: 'alert' }, s.error),
      (s.enlaceSesion || s.enlaceAmbiente) && h('div', { class: 'remote-actions' },
        h('button', {
          class: 'btn-light',
          onclick: () => abrirUrl(s.enlaceSesion || s.enlaceAmbiente),
        }, icon('web'), h('span', {}, s.enlaceSesion ? 'Abrir en claude.ai/code' : 'Abrir claude.ai/code')),
        iconButton('copiar', 'Copiar enlace', (event) => copyText(s.enlaceSesion || s.enlaceAmbiente, event.currentTarget)),
      ),
      h('details', { class: 'remote-log' },
        h('summary', {}, 'Registro del servidor'),
        h('pre', {}, s.log?.length ? s.log.join('\n') : '(sin salida todavía)'),
      ),
      s.activo && h('div', { class: 'remote-actions' },
        h('button', { class: 'btn-quiet', onclick: () => attempt('remoto:detener', s.pid).then(() => recargar()) }, 'Detener'),
      ),
    )));
  }

  function pintar(nuevo) {
    if (!nuevo) return;
    estado = nuevo;
    data.remoto = nuevo;
    pintarSesiones();
    pintarTerminales();
    pintarServidores();
  }

  async function recargar() {
    const nuevo = await request('remoto:ver').catch(() => null);
    if (nuevo) pintar(nuevo);
  }

  async function abrirEnRusty(sesionRemota) {
    const id = await attempt('codigo:importar-sesion', {
      sessionId: sesionRemota.sessionId,
      carpeta: sesionRemota.carpeta,
      nombre: sesionRemota.nombre,
    });
    if (!id) {
      toast('Todavía no encontré el archivo local de esa sesión. Probá de nuevo en unos segundos.');
      return;
    }
    await refresh();
    dialog.close();
    openMode('code');
    window.dispatchEvent(new CustomEvent('code-open', { detail: id }));
  }

  async function intentar(payload) {
    if (tarea) return;
    tarea = true;
    actualizarBoton();
    try {
      await request('remoto:iniciar', payload);
      toast('Servidor de Control remoto iniciado. Se va a conectar en unos segundos.');
      await recargar();
    } catch (error) {
      toast(error.message);
    } finally {
      tarea = false;
      actualizarBoton();
    }
  }

  const soloServidor = [
    h('label', {}, h('span', {}, 'Modo del servidor'), modoSelect),
    ayudaModo,
    camposModo,
    h('label', { class: 'remote-check' }, continuarCheck, h('span', {}, 'Reconectar a la última sesión de esta carpeta')),
  ];

  const formulario = h(
    'form',
    {
      class: 'form remote-form',
      onsubmit: (event) => {
        event.preventDefault();
        valor.carpeta = carpetaInput.value.trim();
        valor.nombre = nombreInput.value.trim();
        valor.modo = modoSelect.value;
        valor.capacidad = Math.max(1, Math.min(32, Number(capacidadInput.value) || 32));
        valor.permiso = permisoSelect.value;
        intentar({
          carpeta: valor.carpeta, nombre: valor.nombre, modo: valor.modo,
          capacidad: valor.capacidad, permiso: valor.permiso, continuar: continuarCheck.checked,
        });
      },
    },
    h('label', {}, h('span', {}, 'Carpeta de trabajo'),
      h('div', { class: 'remote-folder' }, carpetaInput,
        h('button', {
          class: 'btn-quiet', type: 'button',
          onclick: async () => {
            const elegida = await attempt('codigo:carpeta');
            if (!elegida) return;
            valor.carpeta = elegida;
            carpetaInput.value = elegida;
            await comprobarConfianza();
          },
        }, 'Elegir…'),
      ),
    ),
    avisoConfianza,
    h('div', { class: 'remote-row' },
      h('label', {}, h('span', {}, 'Nombre de la sesión remota'), nombreInput),
      h('label', {}, h('span', {}, 'Permisos para pedidos remotos'), permisoSelect),
    ),
    ayudaPermiso,
    ...soloServidor,
    h('div', { class: 'remote-actions' }, botonIniciar),
  );
  camposModo.append(
    h('label', {}, h('span', {}, 'Sesiones simultáneas (máximo)'), capacidadInput),
  );

  const cuerpo = [
    h('p', { class: 'dialog-text' }, 'Claude trabaja en esta computadora; claude.ai/code y la app móvil solo muestran y manejan la sesión. La computadora tiene que quedar encendida y sin suspender.'),
    h('h3', {}, 'Sesiones activas en este equipo'),
    listaSesiones,
    listaTerminales,
    h('label', { class: 'remote-check' }, abrirCheck, h('span', {}, 'Abrir en Clawst cada sesión que inicie en una terminal')),
    h('label', { class: 'remote-check' }, despiertaCheck, h('span', {}, 'No dejar que la computadora se suspenda mientras haya una sesión remota (y Clawst esté abierto)')),
    h('details', { class: 'remote-servidor', open: (estado.servidores ?? []).length > 0 },
      h('summary', {}, 'Avanzado: servidor en segundo plano'),
      h('p', { class: 'hint' }, 'Sin terminal: espera pedidos desde claude.ai/code o el celular. Se detiene al cerrar Clawst.'),
      formulario,
      listaServidores),
  ];
  const dialog = createDialog('Control remoto', cuerpo, { className: 'remote-dialog' });
  activo = { dialog, pintar };

  actualizarCamposModo();
  pintar(estado);
  pintarConfianza();
  actualizarBoton();
  dialog.addEventListener('close', () => {
    detenerSondeo();
    if (activo?.dialog === dialog) activo = null;
  });
  showDialog(dialog);
  comprobarConfianza();
  iniciarSondeo();
}
