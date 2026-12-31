// Puente entre la interfaz y el proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

// Lo que la interfaz puede pedir (cada pedido está atendido en chats.js o main.js).
const PEDIDOS = [
  'datos:todo', 'datos:buscar', 'datos:reabrir', 'ajustes:cambiar', 'ajustes:clave',
  'suscripcion:estado', 'suscripcion:iniciar-sesion', 'suscripcion:cerrar-sesion',
  'uso:ver', 'uso:actualizar', 'remoto:ver', 'remoto:iniciar', 'remoto:preferencias', 'remoto:detener', 'codigo:responder', 'remoto:confianza',
  'claude:importar', 'claude:importar-local', 'claude:estado-importacion',
  'ventana:acerca',
  'chat:abrir', 'chat:enviar', 'chat:detener', 'chat:cambiar', 'chat:eliminar', 'permiso:responder',
  'proyecto:guardar', 'proyecto:eliminar', 'proyecto:carpeta', 'proyecto:archivos',
  'adjunto:guardar', 'adjunto:descartar', 'adjunto:imagen', 'archivo:elegir',
  'artefacto:vista', 'artefacto:descargar', 'artefacto:eliminar',
  'conectores:estado', 'conectores:recargar', 'conectores:reiniciar', 'conectores:leer',
  'conectores:guardar', 'conectores:permisos', 'conectores:revocar',
  'codigo:todo', 'codigo:abrir', 'codigo:enviar', 'codigo:detener', 'codigo:eliminar', 'codigo:cambiar',
  'codigo:carpeta', 'codigo:preferencias', 'codigo:archivos', 'codigo:leer', 'codigo:terminal', 'codigo:cambios', 'codigo:importar',
  'codigo:importar-sesion',
  'programada:guardar', 'programada:eliminar', 'programada:alternar', 'programada:ejecutar',
  'dueto:enviar',
  'ventana:nueva', 'ventana:principal', 'ventana:rapida', 'rapida:cerrar',
  'sistema:info', 'sistema:copiar-id', 'sistema:abrir', 'sistema:limpiar-cache', 'sistema:reiniciar', 'sistema:devtools',
  'sistema:aceleracion', 'sistema:comentario', 'sistema:diagnostico', 'sistema:dictar', 'sistema:avisar-prueba',
  'actualizar:ver', 'actualizar:buscar', 'actualizar:instalar', 'actualizar:origen',
  'conectores:conectar', 'conectores:cancelar', 'conectores:desconectar', 'conectores:agregar', 'conectores:quitar',
  'perfil:ver', 'perfil:guardar', 'perfil:foto', 'perfil:exportar', 'codigo:configuracion',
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
  // Permiso para usar una herramienta MCP: { id, chatId, clave, servidor, herramienta, entrada }.
  alPermiso: (atender) => ipcRenderer.on('chat:permiso', (_event, ...permiso) => atender(...permiso)),
  alCerrarPermiso: (atender) => ipcRenderer.on('chat:permiso-cerrar', (_event, id) => atender(id)),
  // Avance de una sesión de código: id, sesión completa y si sigue en curso.
  alAvanceCodigo: (atender) => ipcRenderer.on('codigo:avance', (_event, ...avance) => atender(...avance)),
  // Cambió el estado de Control remoto (servidores, sesiones activas, registro).
  alAvanceRemoto: (atender) => ipcRenderer.on('remoto:avance', (_event, estado) => atender(estado)),
  // Terminó una importación automática de datos de Claude (local o export ZIP).
  alImportarClaude: (atender) => ipcRenderer.on('claude:importado', (_event, resultado) => atender(resultado)),
});
