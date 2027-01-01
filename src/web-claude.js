// Las páginas de claude.ai que se ven dentro de Clawst: Explorar y el Claude Duet de la cuenta. Es la
// página de verdad en una vista aislada, con sus propias cookies: Clawst no lee ni guarda esa sesión.
const { app, shell } = require('electron');

const PARTICION = 'claude-web';
const BASE = (!app.isPackaged && process.env.RUSTY_CLAUDE_WEB) || 'https://claude.ai';
const PERMISOS = new Set(['clipboard-sanitized-write', 'fullscreen']);

const esDeClaude = (url) => {
  try {
    const { protocol, hostname, origin } = new URL(url);
    return origin === new URL(BASE).origin || (protocol === 'https:' && (hostname === 'claude.ai' || hostname.endsWith('.claude.ai')));
  } catch { return false; }
};
// Google y Apple no aceptan iniciar sesión dentro de otra aplicación.
const esIngresoAjeno = (url) => { try { return ['accounts.google.com', 'appleid.apple.com'].includes(new URL(url).hostname); } catch { return false; } };

// Lo que no es de claude.ai se abre en el navegador de la persona.
function derivar(url, avisar) {
  if (esIngresoAjeno(url)) avisar('ingreso-ajeno');
  else if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
}

function preparar(contenido, avisar) {
  contenido.session.setPermissionRequestHandler((_contenido, permiso, responder) => responder(PERMISOS.has(permiso)));
  contenido.setWindowOpenHandler(({ url }) => {
    if (esDeClaude(url)) contenido.loadURL(url).catch(() => {});
    else derivar(url, avisar);
    return { action: 'deny' };
  });
  const cuidar = (event) => {
    if (!event.isMainFrame) { if (!/^(https?|about|blob|data):/i.test(event.url)) event.preventDefault(); return; }
    if (esDeClaude(event.url)) return;
    event.preventDefault();
    derivar(event.url, avisar);
  };
  contenido.on('will-frame-navigate', cuidar);
  contenido.on('will-redirect', cuidar);
}

module.exports = { PARTICION, BASE, esDeClaude, preparar };
