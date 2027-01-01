// Puente entre la interfaz y el proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

// Lo que la interfaz puede pedir (cada pedido está atendido en chats.js o main.js).
const PEDIDOS = [
  'datos:todo', 'datos:buscar', 'datos:reabrir', 'ajustes:cambiar', 'ajustes:clave',
  'suscripcion:estado', 'suscripcion:iniciar-sesion', 'suscripcion:cerrar-sesion',
  'uso:ver', 'uso:actualizar', 'remoto:ver', 'remoto:iniciar', 'remoto:preferencias', 'remoto:detener', 'codigo:responder', 'remoto:confianza',
  'bienvenida:revisar', 'bienvenida:traer', 'bienvenida:terminar', 'claude:automatico',
  'claude:importar', 'claude:importar-local', 'claude:estado-importacion',
  'ventana:acerca',
  'chat:abrir', 'chat:enviar', 'chat:detener', 'chat:cambiar', 'chat:bifurcar', 'chat:valorar', 'conectores:politica', 'chat:eliminar', 'memoria:exportar', 'permiso:responder',
  'proyecto:guardar', 'proyecto:eliminar', 'proyecto:carpeta', 'proyecto:archivos',
  'adjunto:guardar', 'adjunto:descartar', 'adjunto:imagen', 'archivo:elegir',
  'artefacto:vista', 'artefacto:abrir', 'artefacto:cambiar', 'artefacto:datos', 'artefacto:preguntar', 'memoria:generar', 'chats:informe',
  'artefacto:descargar', 'artefacto:pdf', 'artefacto:archivo', 'artefacto:eliminar',
  'conectores:estado', 'conectores:recargar', 'conectores:reiniciar', 'conectores:leer',
  'conectores:guardar', 'conectores:permisos', 'conectores:revocar',
  'codigo:todo', 'codigo:abrir', 'codigo:enviar', 'codigo:detener', 'codigo:eliminar', 'codigo:cambiar', 'codigo:bifurcar',
  'codigo:carpeta', 'codigo:preferencias', 'codigo:archivos', 'codigo:leer', 'codigo:terminal', 'codigo:conexiones', 'codigo:cambios', 'codigo:diff', 'codigo:importar',
  'codigo:importar-sesion',
  'programada:guardar', 'programada:eliminar', 'programada:alternar', 'programada:ejecutar',
  'comparar:enviar', 'duet:activar', 'duet:cambiar', 'duet:tarea', 'duet:quitar', 'duet:apagar', 'duet:recordatorio', 'duet:canal', 'duet:grupo', 'duet:sugerir',
  'ventana:nueva', 'ventana:principal', 'ventana:mover-principal', 'ventana:rapida', 'rapida:cerrar',
  'sistema:info', 'sistema:copiar-id', 'sistema:abrir', 'sistema:limpiar-cache', 'sistema:reiniciar', 'sistema:devtools',
  'sistema:aceleracion', 'sistema:comentario', 'sistema:diagnostico', 'sistema:exportar-datos', 'sistema:dictar', 'sistema:avisar-prueba',
  'actualizar:ver', 'actualizar:buscar', 'actualizar:instalar', 'actualizar:origen',
  'plugins:marketplaces', 'plugins:marketplace', 'plugins:sin-marketplace', 'plugins:crear', 'plugins:elegir', 'plugins:subir',
  'credenciales', 'editor:ver', 'editor:importar', 'voz:escuchar', 'voz:parar', 'skill:grabar', 'skill:escribir', 'skill:guardar',
  'plugins:ver', 'plugins:buscar', 'plugins:cambiar', 'plugins:skill', 'plugins:cuenta', 'plugins:skills', 'plugins:conectores', 'plugins:conectar', 'plugins:cancelar-conectar', 'galeria:abrir', 'galeria:copiar',
  'conectores:conectar', 'conectores:cancelar', 'conectores:desconectar', 'conectores:agregar', 'conectores:quitar', 'conectores:alternar',
  'fondo:ver', 'fondo:agregar', 'fondo:quitar', 'perfil:ver', 'perfil:guardar', 'perfil:foto', 'perfil:exportar', 'codigo:configuracion',
  'codigo:lateral', 'codigo:pr', 'codigo:git', 'codigo:sandbox', 'codigo:comandos', 'codigo:contexto', 'codigo:modelos', 'codigo:modelo', 'codigo:chrome', 'sistema:elegir-carpeta',
];

contextBridge.exposeInMainWorld('rusty', {
  // Abre el menú principal; la promesa se cumple cuando se cierra.
  abrirMenu: (estado) => ipcRenderer.invoke('menu:abrir', estado),
  // Oscurece los botones nativos de la ventana junto con el fondo de un diálogo.
  oscurecerBarra: (oscura) => ipcRenderer.send('barra:oscurecer', oscura),
  // Marco claro de la ventana mientras está activo el modo incógnito.
  incognito: (activo) => ipcRenderer.send('ventana:incognito', Boolean(activo)),
  // Órdenes que llegan desde el menú o desde sus atajos de teclado.
  alOrdenar: (atender) => ipcRenderer.on('orden', (_event, ...orden) => atender(...orden)),

  pedir: async (canal, valor) => {
    if (!PEDIDOS.includes(canal)) throw new Error(`Pedido desconocido: ${canal}`);
    return ipcRenderer.invoke(canal, valor);
  },
  // Cambió algo de lo guardado (también desde otra ventana).
  alCambiar: (atender) => ipcRenderer.on('datos:cambio', () => atender()),
  // Avance de una respuesta: id del chat, posición del mensaje, mensaje y si sigue en curso.
  alAvanzar: (atender) => ipcRenderer.on('chat:avance', (_event, ...avance) => atender(...avance)),
  // Un chat cambió por su cuenta (Claude Duet escribió primero): hay que volver a leerlo.
  alRecargar: (atender) => ipcRenderer.on('chat:recargar', (_event, id) => atender(id)),
  // Permiso para usar una herramienta MCP: { id, chatId, clave, servidor, herramienta, entrada }.
  alPermiso: (atender) => ipcRenderer.on('chat:permiso', (_event, ...permiso) => atender(...permiso)),
  alCerrarPermiso: (atender) => ipcRenderer.on('chat:permiso-cerrar', (_event, id) => atender(id)),
  // Avance de una sesión de código: id, lo que cambió de la sesión y si sigue en curso.
  alAvanceCodigo: (atender) => ipcRenderer.on('codigo:avance', (_event, ...avance) => atender(...avance)),
  // Avance del chat lateral de una sesión: id y { mensajes, enCurso }.
  alAvanceLateral: (atender) => ipcRenderer.on('codigo:lateral', (_event, ...avance) => atender(...avance)),
  // Salida de la terminal del panel: id y { datos, total }, o { fin, codigo } cuando se cerró.
  alAvanceTerminal: (atender) => ipcRenderer.on('codigo:terminal', (_event, ...avance) => atender(...avance)),
  // Claude abre una página en el navegador del panel: id de la sesión y dirección.
  alNavegar: (atender) => ipcRenderer.on('codigo:navegar', (_event, ...pagina) => atender(...pagina)),
  // Cambió el estado de Control remoto (servidores, sesiones activas, registro).
  alAvanceRemoto: (atender) => ipcRenderer.on('remoto:avance', (_event, estado) => atender(estado)),
  // Lo que se oyó mientras hay un permiso en pantalla: { listo }, { decision }, { fin } o { error }.
  alOirVoz: (atender) => ipcRenderer.on('voz:oido', (_event, dato) => atender(dato)),
  // Avance de la grabación de una Skill: { activa, pasos, omitidos, tope }.
  alGrabar: (atender) => ipcRenderer.on('grabar:avance', (_event, estado) => atender(estado)),
  // Terminó una importación automática de datos de Claude (local o export ZIP).
  alImportarClaude: (atender) => ipcRenderer.on('claude:importado', (_event, resultado) => atender(resultado)),
});
