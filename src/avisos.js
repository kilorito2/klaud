// Notificaciones de Windows: banner, insignia en la barra de tareas y parpadeo del icono.
// Solo aparecen cuando no estás mirando Clawst; al tocarlas se abre lo que avisan.
const { app, Notification, nativeImage } = require('electron');
const fs = require('node:fs');
const datos = require('./datos');
const idioma = require('./idioma');

// Cada clase de aviso y el ajuste que la gobierna (Configuración → Notificaciones).
const AJUSTE = { permiso: 'avisoPermiso', pregunta: 'avisoPregunta', completada: 'avisoCompletada', code: 'avisoCode', programada: 'avisoProgramada' };
const vivos = new Set(); // Sin una referencia, el recolector puede llevarse el aviso antes del clic.
let ventana = () => null;
let abrir = () => {};
let insignia = null;

function iniciar(opciones) {
  ventana = opciones.ventana;
  abrir = opciones.abrir;
}

// Círculo naranja de 16×16 para el icono de la barra de tareas.
function imagenInsignia() {
  if (insignia) return insignia;
  const lado = 16;
  const pixeles = Buffer.alloc(lado * lado * 4);
  for (let y = 0; y < lado; y += 1) {
    for (let x = 0; x < lado; x += 1) {
      const alfa = Math.max(0, Math.min(1, 6.5 - Math.hypot(x - 7.5, y - 7.5)));
      // BGRA con alfa premultiplicado.
      pixeles.set([0x57, 0x77, 0xd9].map((c) => Math.round(c * alfa)).concat(Math.round(255 * alfa)), (y * lado + x) * 4);
    }
  }
  insignia = nativeImage.createFromBitmap(pixeles, { width: lado, height: lado });
  return insignia;
}

function limpiar(win) {
  if (!win || win.isDestroyed()) return;
  win.setOverlayIcon(null, '');
  win.flashFrame(false);
}

const minutos = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));

// ¿Estamos en horas de silencio? Una franja que cruza la medianoche pertenece al día en que empezó.
function enSilencio(ajustes, ahora = new Date()) {
  if (!ajustes.silencioActivo) return false;
  const [desde, hasta, actual] = [minutos(ajustes.silencioDesde), minutos(ajustes.silencioHasta), ahora.getHours() * 60 + ahora.getMinutes()];
  const dia = ahora.getDay();
  if (desde === hasta) return ajustes.silencioDias.includes(dia);
  if (desde < hasta) return actual >= desde && actual < hasta && ajustes.silencioDias.includes(dia);
  if (actual >= desde) return ajustes.silencioDias.includes(dia);
  return actual < hasta && ajustes.silencioDias.includes((dia + 6) % 7);
}

// `destino`: { chatId } o { sesionId }. Devuelve cómo se avisó (o null si no hacía falta).
function notificar({ clase, titulo, cuerpo, destino = {}, siempre = false }) {
  titulo = idioma.t(titulo);
  // Lo que dijo Claude no se toca; los avisos de Clawst sí se traducen.
  cuerpo = clase === 'completada' ? idioma.exacto(cuerpo) : idioma.t(cuerpo);
  const ajustes = datos.verAjustes();
  const nivel = ajustes[AJUSTE[clase]] ?? 'banner';
  const win = ventana();
  const anotar = !app.isPackaged && process.env.RUSTY_AVISOS_ARCHIVO;
  const mirando = !anotar && Boolean(win && !win.isDestroyed() && win.isVisible() && win.isFocused());
  if (nivel === 'no' || (mirando && !siempre)) return null;
  const callado = enSilencio(ajustes);
  const banner = nivel === 'banner' && !callado;
  // Las pruebas anotan el aviso en vez de mostrarlo en el escritorio de quien las corre.
  if (anotar) {
    fs.appendFileSync(anotar, `${JSON.stringify({ clase, titulo, cuerpo, destino, banner, callado })}\n`);
    return banner ? 'banner' : 'insignia';
  }
  if (win && !win.isDestroyed() && !mirando) {
    win.setOverlayIcon(imagenInsignia(), titulo);
    if (ajustes.llamarAtencion && !callado) win.flashFrame(true);
  }
  if (!banner || !Notification.isSupported()) return 'insignia';
  const aviso = new Notification({ title: titulo, body: String(cuerpo ?? '').slice(0, 240), silent: ajustes.sonidoAviso === 'ninguno' });
  vivos.add(aviso);
  const soltar = () => vivos.delete(aviso);
  aviso.on('click', () => { soltar(); abrir(destino); });
  aviso.on('close', soltar);
  aviso.on('failed', (_evento, error) => { soltar(); console.error('[Avisos]', error); });
  aviso.show();
  return 'banner';
}

module.exports = { iniciar, notificar, limpiar, enSilencio };
