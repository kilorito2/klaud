// Inicio de sesión de los conectores remotos (OAuth 2.1, como pide la especificación MCP). El
// protocolo lo hace el SDK oficial de MCP; acá está lo propio de una app de escritorio: abrir el
// navegador, recibir la vuelta en esta computadora y guardar la sesión cifrada.
const { app, shell } = require('electron');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const datos = require('./datos');

const ESPERA = 5 * 60_000;

// Señala que hace falta que la persona inicie sesión; no es una falla del conector.
class NecesitaSesion extends Error {
  constructor() { super('Este conector pide iniciar sesión.'); this.name = 'NecesitaSesion'; }
}

const sinAcceso = (error) => error instanceof NecesitaSesion || error?.name === 'UnauthorizedError'
  || Number(error?.code) === 401 || /\b401\b|unauthorized/i.test(String(error?.message));

async function abrirNavegador(direccion) {
  const url = new URL(direccion);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('El conector pidió abrir una dirección que no es segura.');
  if (!app.isPackaged && process.env.RUSTY_NAVEGADOR_ARCHIVO) fs.writeFileSync(process.env.RUSTY_NAVEGADOR_ARCHIVO, url.href);
  else await shell.openExternal(url.href);
}

const pagina = (titulo, texto) => `<!doctype html><html lang="es"><meta charset="utf-8"><title>Clawst</title>
<body style="font:16px system-ui;display:grid;place-content:center;min-height:90vh;text-align:center"><h1 style="font-size:22px">${titulo}</h1><p>${texto}</p></body></html>`;

// Sesión de un conector: implementa OAuthClientProvider del SDK de MCP.
class SesionOAuth {
  constructor(nombre, url) {
    this.clave = `oauth:${nombre}:${url}`;
    this.guardado = {};
    this.interactiva = false;
    this.verificador = null;
  }

  async cargar() {
    this.guardado = (await datos.leerSecreto(this.clave)) ?? {};
    return this;
  }

  async guardar(cambios) {
    this.guardado = { ...this.guardado, ...cambios };
    await datos.guardarSecreto(this.clave, this.guardado);
  }

  // Olvida la sesión. Las credenciales de cliente que cargó la persona se conservan.
  async olvidar() {
    const { cliente, fijo } = this.guardado;
    this.guardado = fijo ? { cliente, fijo } : {};
    await datos.guardarSecreto(this.clave, fijo ? this.guardado : null);
  }

  get iniciada() { return Boolean(this.guardado.tokens); }

  /* ---------- Lo que usa el SDK ---------- */
  get redirectUrl() { return `http://localhost:${this.guardado.puerto ?? 0}/callback`; }

  get clientMetadata() {
    return {
      client_name: 'Clawst', redirect_uris: [this.redirectUrl], response_types: ['code'],
      grant_types: ['authorization_code', 'refresh_token'],
      token_endpoint_auth_method: this.guardado.cliente?.client_secret ? 'client_secret_post' : 'none',
    };
  }

  state() { return (this.estado = randomBytes(24).toString('base64url')); }
  clientInformation() { return this.guardado.cliente; }
  saveClientInformation(cliente) { return this.guardar({ cliente }); }
  tokens() { return this.guardado.tokens; }
  saveTokens(tokens) { return this.guardar({ tokens }); }
  saveCodeVerifier(verificador) { this.verificador = verificador; }
  codeVerifier() { return this.verificador; }

  async redirectToAuthorization(url) {
    if (!this.interactiva) {
      await this.guardar({ tokens: undefined }); // Lo guardado ya no sirve.
      throw new NecesitaSesion();
    }
    await abrirNavegador(url);
  }

  async invalidateCredentials(que) {
    if (que === 'verifier') { this.verificador = null; return; }
    const cambios = { tokens: undefined };
    if (['all', 'client'].includes(que) && !this.guardado.fijo) cambios.cliente = undefined;
    await this.guardar(cambios);
  }

  /* ---------- Vuelta del navegador ---------- */

  // Escucha en esta computadora. `codigo` se cumple cuando el navegador vuelve con el permiso.
  async escuchar() {
    let cumplir;
    let fallar;
    const codigo = new Promise((resolve, reject) => { cumplir = resolve; fallar = reject; });
    codigo.catch(() => {});
    const servidor = http.createServer((pedido, respuesta) => {
      const url = new URL(pedido.url, 'http://localhost');
      const responder = (estado, titulo, texto) => {
        respuesta.writeHead(estado, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
        respuesta.end(pagina(titulo, texto));
      };
      if (pedido.method !== 'GET' || url.pathname !== '/callback') return responder(404, 'No encontrado', '');
      // El `state` prueba que la vuelta corresponde a este inicio de sesión y no a otro.
      if (!this.estado || url.searchParams.get('state') !== this.estado) return responder(400, 'Enlace no válido', 'Volvé a Clawst y probá de nuevo.');
      if (url.searchParams.get('code')) {
        responder(200, 'Listo', 'Ya podés cerrar esta pestaña y volver a Clawst.');
        return cumplir(url.searchParams.get('code'));
      }
      responder(200, 'No se inició sesión', 'Podés cerrar esta pestaña y volver a Clawst.');
      return fallar(new Error('El conector no dio permiso: se canceló el inicio de sesión.'));
    });
    const probar = (puerto) => new Promise((resolve, reject) => {
      servidor.once('error', reject);
      servidor.listen(puerto, '127.0.0.1', () => { servidor.off('error', reject); resolve(servidor.address().port); });
    });
    const previo = this.guardado.puerto;
    const puerto = await probar(previo ?? 0).catch(() => probar(0));
    // El registro del cliente incluye el puerto: si cambió, hay que registrarse otra vez.
    if (puerto !== previo) await this.guardar({ puerto, ...(this.guardado.fijo ? {} : { cliente: undefined }) });
    const reloj = setTimeout(() => fallar(new Error('Se terminó el tiempo para iniciar sesión. Probá de nuevo.')), ESPERA);
    return {
      codigo,
      cancelar: () => fallar(new Error('Cancelaste el inicio de sesión.')),
      cerrar: () => { clearTimeout(reloj); servidor.close(); servidor.closeAllConnections?.(); },
    };
  }
}

module.exports = { SesionOAuth, sinAcceso, abrirNavegador };
