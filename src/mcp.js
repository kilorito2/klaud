// Conectores MCP por stdio: inicia los servidores configurados en datos/mcp.json,
// descubre sus herramientas y las ejecuta en nombre de Claude.
// Habla JSON-RPC 2.0 directamente por la entrada/salida del proceso.
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { SesionOAuth, sinAcceso } = require('./oauth');

const INICIO_TIMEOUT = 90_000;
const LLAMADA_TIMEOUT = 10 * 60_000;
const MAX_STDERR = 2_000;
const MAX_RESULTADO = 200_000;
const VERSION_PROTOCOLO = '2025-06-18';
const IMAGENES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

const abortado = () => {
  const error = new Error('Operación detenida.');
  error.name = 'AbortError';
  return error;
};

// En Windows `npx`, `uvx` y otros comandos son archivos .cmd/.bat que CreateProcess no
// puede ejecutar directamente (spawn falla con ENOENT). Se resuelven en el PATH y, si son
// un script de cmd, se lanzan a través de cmd.exe con los argumentos entrecomillados.
function citarCmd(valor) {
  const texto = String(valor);
  if (texto === '') return '""';
  return /[\s"&|<>^()]/.test(texto) ? `"${texto.replace(/"/g, '\\"')}"` : texto;
}

function resolverComando(command, args) {
  if (process.platform !== 'win32') return { exe: command, args };
  const ext = path.extname(command).toLowerCase();
  const conRuta = /[\\/]/.test(command) || /^[A-Za-z]:/.test(command);
  let resuelto = conRuta && fs.existsSync(command) ? command : null;
  if (!resuelto) {
    const extensiones = (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase());
    const nombres = ext ? [command] : extensiones.map((e) => `${command}${e}`);
    for (const carpeta of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
      for (const nombre of nombres) {
        const candidato = path.join(carpeta, nombre);
        try {
          if (fs.statSync(candidato).isFile()) {
            resuelto = candidato;
            break;
          }
        } catch {
          // No está en esta carpeta del PATH.
        }
      }
      if (resuelto) break;
    }
  }
  if (!resuelto) return { exe: command, args };
  const extension = path.extname(resuelto).toLowerCase();
  if (extension === '.cmd' || extension === '.bat') {
    // Se construye la línea completa y se deja que Node la ejecute con shell (cmd.exe),
    // que es la forma que resuelve bien los .cmd con rutas y argumentos con espacios.
    const linea = `"${resuelto}"${args.length ? ` ${args.map(citarCmd).join(' ')}` : ''}`;
    return { exe: linea, args: [], shell: true };
  }
  return { exe: resuelto, args };
}

class Cliente {
  constructor(nombre, config, version) {
    this.nombre = nombre;
    this.config = config;
    this.version = version;
    this.siguiente = 1;
    this.pendientes = new Map();
    this.stderr = '';
    this.herramientas = [];
    this.escuchas = [];
    this.terminado = false;
    this.onfin = null;

    const env = { ...process.env };
    for (const [clave, valor] of Object.entries(config.env ?? {})) env[clave] = String(valor);
    const lanzamiento = resolverComando(String(config.command), (config.args ?? []).map(String));
    this.proceso = spawn(lanzamiento.exe, lanzamiento.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      env,
      ...(lanzamiento.shell ? { shell: true } : {}),
      ...(typeof config.cwd === 'string' ? { cwd: config.cwd } : {}),
    });
    this.proceso.stderr.on('data', (trozo) => {
      this.stderr = `${this.stderr}${trozo.toString('utf8')}`.slice(-MAX_STDERR);
    });
    let restos = '';
    this.proceso.stdout.on('data', (trozo) => {
      restos += trozo.toString('utf8');
      for (;;) {
        const corte = restos.indexOf('\n');
        if (corte < 0) break;
        const linea = restos.slice(0, corte).trim();
        restos = restos.slice(corte + 1);
        if (linea) this.recibir(linea);
      }
    });
    this.proceso.on('error', (error) => this.terminar(`No se pudo iniciar «${config.command}»: ${error.message}`));
    this.proceso.on('exit', (codigo) => this.terminar(codigo === 0 ? 'El servidor se cerró.' : `El servidor se cerró (código ${codigo}).`));
    this.proceso.stdin.on('error', () => {});
  }

  enviar(objeto) {
    if (this.terminado) throw new Error('El servidor ya se cerró.');
    this.proceso.stdin.write(`${JSON.stringify(objeto)}\n`);
  }

  notificar(method, params) {
    this.enviar({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
  }

  pedir(method, params, { timeout = 60_000, signal } = {}) {
    if (this.terminado) return Promise.reject(new Error('El servidor ya se cerró.'));
    if (signal?.aborted) return Promise.reject(abortado());
    const id = this.siguiente++;
    return new Promise((resolve, reject) => {
      const limpiar = () => {
        clearTimeout(reloj);
        signal?.removeEventListener('abort', tal);
        this.pendientes.delete(id);
      };
      const tal = () => {
        limpiar();
        reject(abortado());
      };
      const reloj = setTimeout(() => {
        limpiar();
        reject(new Error(`El servidor no respondió a ${method} a tiempo.`));
      }, timeout);
      signal?.addEventListener('abort', tal, { once: true });
      this.pendientes.set(id, {
        resolve: (valor) => { limpiar(); resolve(valor); },
        reject: (error) => { limpiar(); reject(error); },
      });
      try {
        this.enviar({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
      } catch (error) {
        limpiar();
        reject(error);
      }
    });
  }

  recibir(linea) {
    let mensaje;
    try {
      mensaje = JSON.parse(linea);
    } catch {
      return; // Algunos servidores escriben avisos sueltos en la salida.
    }
    if (mensaje.id !== undefined && mensaje.id !== null && !mensaje.method) {
      const pendiente = this.pendientes.get(mensaje.id);
      if (!pendiente) return;
      if (mensaje.error) pendiente.reject(new Error(mensaje.error.message ?? 'Error del servidor MCP.'));
      else pendiente.resolve(mensaje.result);
      return;
    }
    if (mensaje.method && mensaje.id !== undefined && mensaje.id !== null) {
      // Solicitudes del servidor hacia el cliente.
      if (mensaje.method === 'ping') {
        this.enviar({ jsonrpc: '2.0', id: mensaje.id, result: {} });
      } else if (mensaje.method === 'roots/list') {
        this.enviar({ jsonrpc: '2.0', id: mensaje.id, result: { roots: [] } });
      } else {
        this.enviar({ jsonrpc: '2.0', id: mensaje.id, error: { code: -32601, message: 'Método no compatible.' } });
      }
      return;
    }
    if (mensaje.method === 'notifications/tools/list_changed') {
      for (const escucha of this.escuchas) escucha();
    }
  }

  async iniciar() {
    const respuesta = await this.pedir(
      'initialize',
      { protocolVersion: VERSION_PROTOCOLO, capabilities: {}, clientInfo: { name: 'rusty', version: this.version } },
      { timeout: INICIO_TIMEOUT },
    );
    this.notificar('notifications/initialized');
    this.capacidades = respuesta?.capabilities ?? {};
    await this.actualizarHerramientas();
  }

  async actualizarHerramientas() {
    if (!this.capacidades?.tools) {
      this.herramientas = [];
      return;
    }
    const herramientas = [];
    let cursor;
    do {
      const pagina = await this.pedir('tools/list', cursor ? { cursor } : {}, { timeout: 30_000 });
      for (const tool of pagina?.tools ?? []) {
        herramientas.push({
          servidor: this.nombre,
          nombre: tool.name,
          descripcion: tool.description ?? '', soloLee: tool.annotations?.readOnlyHint === true,
          esquema: tool.inputSchema ?? { type: 'object', properties: {} },
        });
      }
      cursor = pagina?.nextCursor;
    } while (cursor);
    this.herramientas = herramientas;
  }

  async llamar(herramienta, entrada, signal) {
    const resultado = await this.pedir(
      'tools/call',
      { name: herramienta, arguments: entrada ?? {} },
      { timeout: LLAMADA_TIMEOUT, signal },
    );
    return { contenido: aBloquesApi(resultado?.content ?? [], resultado?.structuredContent), esError: resultado?.isError === true };
  }

  terminar(motivo) {
    if (this.terminado) return;
    this.terminado = true;
    for (const pendiente of this.pendientes.values()) pendiente.reject(new Error(motivo));
    this.pendientes.clear();
    this.onfin?.(this.stderr.trim() ? `${motivo}\n${this.stderr.trim()}` : motivo);
  }

  async cerrar() {
    if (!this.terminado) {
      this.terminado = true;
      for (const pendiente of this.pendientes.values()) pendiente.reject(new Error('El servidor se cerró.'));
      this.pendientes.clear();
    }
    try {
      this.proceso.stdin.end();
    } catch {
      // Ya estaba cerrado.
    }
    if (this.proceso.exitCode === null && !this.proceso.killed) {
      this.proceso.kill();
      await new Promise((resolve) => {
        const reloj = setTimeout(() => {
          try { this.proceso.kill('SIGKILL'); } catch { /* nada */ }
          resolve();
        }, 1500);
        this.proceso.once('exit', () => { clearTimeout(reloj); resolve(); });
      });
    }
  }
}

// Conector MCP remoto por HTTP (Streamable HTTP) o SSE. Usa el cliente oficial del SDK
// de MCP y expone la misma interfaz que el conector stdio.
class ClienteHttp {
  constructor(nombre, config, version) {
    this.nombre = nombre;
    this.config = config;
    this.version = version;
    this.herramientas = [];
    this.escuchas = [];
    this.terminado = false;
    this.onfin = null;
    this.stderr = '';
    this.cliente = null;
    this.transport = null;
    this.sesion = new SesionOAuth(nombre, config.url);
    this.espera = null;
  }

  // Con un encabezado de autorización propio, la sesión no la maneja Clawst.
  get conClavePropia() {
    return Object.keys(this.config.headers ?? {}).some((clave) => clave.toLowerCase() === 'authorization');
  }

  // Con `interactivo`, si el servidor pide iniciar sesión se abre el navegador y se espera la vuelta.
  async iniciar({ interactivo = false } = {}) {
    await this.sesion.cargar();
    if (!interactivo) return this.conectar(this.sesion.iniciada);
    this.sesion.interactiva = true;
    this.espera = await this.sesion.escuchar();
    try {
      try {
        await this.conectar(true);
      } catch (error) {
        if (!sinAcceso(error)) throw error;
        await this.transport.finishAuth(await this.espera.codigo);
        await this.conectar(true);
      }
    } finally {
      this.espera.cerrar();
      this.espera = null;
      this.sesion.interactiva = false;
    }
  }

  async conectar(conSesion) {
    const [{ Client }, { StreamableHTTPClientTransport }, { SSEClientTransport }] = await Promise.all([
      import('@modelcontextprotocol/sdk/client/index.js'),
      import('@modelcontextprotocol/sdk/client/streamableHttp.js'),
      import('@modelcontextprotocol/sdk/client/sse.js'),
    ]);
    const url = new URL(String(this.config.url));
    if (!/^https?:$/i.test(url.protocol)) throw new Error('El conector remoto debe usar http o https.');
    const headers = this.config.headers && typeof this.config.headers === 'object'
      ? Object.fromEntries(Object.entries(this.config.headers).map(([clave, valor]) => [clave, String(valor)]))
      : {};
    const sse = this.config.type === 'sse';
    const opciones = { requestInit: { headers }, ...(conSesion && !this.conClavePropia ? { authProvider: this.sesion } : {}) };
    this.transport = sse ? new SSEClientTransport(url, opciones) : new StreamableHTTPClientTransport(url, opciones);
    const cliente = new Client({ name: 'rusty', version: this.version }, { capabilities: {} });
    await cliente.connect(this.transport);
    this.cliente = cliente;
    cliente.onclose = () => {
      if (this.terminado || this.cliente !== cliente) return;
      this.terminado = true;
      this.onfin?.('La conexión con el conector remoto se cerró.');
    };
    await this.actualizarHerramientas();
  }

  async actualizarHerramientas() {
    if (!this.cliente) return;
    const capacidades = this.cliente.getServerCapabilities?.() ?? {};
    if (!capacidades.tools) {
      this.herramientas = [];
      return;
    }
    const herramientas = [];
    let cursor;
    do {
      const pagina = await this.cliente.listTools(cursor ? { cursor } : undefined, { timeout: 30_000 });
      for (const tool of pagina?.tools ?? []) {
        herramientas.push({
          servidor: this.nombre,
          nombre: tool.name,
          descripcion: tool.description ?? '', soloLee: tool.annotations?.readOnlyHint === true,
          esquema: tool.inputSchema ?? { type: 'object', properties: {} },
        });
      }
      cursor = pagina?.nextCursor;
    } while (cursor);
    this.herramientas = herramientas;
  }

  async llamar(herramienta, entrada, signal) {
    if (!this.cliente) throw new Error('El conector remoto no está conectado.');
    const resultado = await this.cliente.callTool(
      { name: herramienta, arguments: entrada ?? {} },
      undefined,
      { signal },
    );
    return { contenido: aBloquesApi(resultado?.content ?? [], resultado?.structuredContent), esError: resultado?.isError === true };
  }

  async cerrar() {
    this.terminado = true;
    this.espera?.cancelar();
    try { await this.cliente?.close(); } catch { /* ya cerrado */ }
    try { await this.transport?.close(); } catch { /* ya cerrado */ }
    this.cliente = null;
    this.transport = null;
  }
}

// El texto largo se recorta para no reventar el contexto de la API.
function recortar(texto) {
  return texto.length > MAX_RESULTADO ? `${texto.slice(0, MAX_RESULTADO)}\n[Resultado recortado: ${texto.length} caracteres en total]` : texto;
}

// Traduce el resultado MCP a bloques de contenido de la API de Claude.
function aBloquesApi(contenido, estructurado) {
  const bloques = [];
  const texto = (valor) => {
    if (typeof valor === 'string' && valor.trim() !== '') bloques.push({ type: 'text', text: recortar(valor) });
  };
  for (const item of contenido) {
    if (!item || typeof item !== 'object') continue;
    const recurso = item.resource;
    if (item.type === 'text') texto(String(item.text ?? ''));
    else if (item.type === 'image' && IMAGENES.has(item.mimeType)) {
      bloques.push({ type: 'image', source: { type: 'base64', media_type: item.mimeType, data: String(item.data ?? '') } });
    } else if (typeof recurso?.text === 'string') texto(recurso.text);
    else if (item.type === 'resource_link') texto(`[Recurso: ${item.name ?? item.uri ?? 'sin nombre'}] ${item.uri ?? ''}`);
    else texto(`[Contenido no compatible: ${recurso?.uri ?? item.uri ?? item.type}]`);
  }
  if (bloques.length === 0 && estructurado !== undefined) texto(JSON.stringify(estructurado, null, 2));
  return bloques.length > 0 ? bloques : [{ type: 'text', text: '(sin contenido)' }];
}

// Convierte el nombre del servidor y de la herramienta en un nombre válido para la API.
function nombreApi(servidor, herramienta) {
  const limpiar = (texto) => String(texto).replace(/[^A-Za-z0-9_-]/g, '_');
  let nombre = `mcp__${limpiar(servidor)}__${limpiar(herramienta)}`;
  if (nombre.length > 64) {
    const resumen = createHash('md5').update(`${servidor}\u0000${herramienta}`).digest('hex').slice(0, 8);
    nombre = `${nombre.slice(0, 55)}_${resumen}`;
  }
  return nombre;
}

class Conectores {
  constructor({ version = '0.1.0' } = {}) {
    this.version = version;
    this.entradas = new Map(); // nombre → { config, estado, error, cliente }
    this.escuchas = new Set();
  }

  alCambiar(escucha) {
    this.escuchas.add(escucha);
  }

  avisar() {
    for (const escucha of this.escuchas) {
      try { escucha(this.estados()); } catch { /* no interrumpe a los demás */ }
    }
  }

  estados() {
    return [...this.entradas.entries()].map(([nombre, entrada]) => ({
      nombre,
      comando: entrada.config.command,
      argumentos: entrada.config.args ?? [],
      url: entrada.config.url ?? null,
      transporte: entrada.config.url ? (entrada.config.type === 'sse' ? 'sse' : 'http') : 'stdio',
      estado: entrada.estado,
      error: entrada.error,
      conSesion: Boolean(entrada.cliente?.sesion?.iniciada),
      herramientas: entrada.cliente?.herramientas?.map(({ nombre: tool, descripcion, soloLee = false }) => ({ nombre: tool, descripcion, soloLee })) ?? [],
    }));
  }

  // Todas las herramientas disponibles, con el nombre que usará la API.
  herramientas() {
    const lista = [];
    for (const [nombre, entrada] of this.entradas) {
      if (entrada.estado !== 'lista' || !entrada.cliente) continue;
      for (const tool of entrada.cliente.herramientas) {
        lista.push({
          ...tool,
          apiNombre: nombreApi(nombre, tool.nombre),
          clavePermiso: `${nombre}:${tool.nombre}`,
        });
      }
    }
    return lista;
  }

  buscar(apiNombre) {
    return this.herramientas().find((tool) => tool.apiNombre === apiNombre) ?? null;
  }

  // Aplica una configuración (objeto {mcpServers} o Map); solo reinicia lo que cambió.
  async aplicar(config) {
    const mapa = config instanceof Map ? config : new Map(Object.entries(config?.mcpServers ?? {}));
    const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    await Promise.all(
      [...this.entradas.entries()]
        .filter(([nombre, entrada]) => !mapa.has(nombre) || !igual(mapa.get(nombre), entrada.config))
        .map(([nombre]) => this.eliminar(nombre)),
    );
    await Promise.all(
      [...mapa.entries()]
        .filter(([nombre]) => !this.entradas.has(nombre))
        .map(([nombre, servidor]) => this.lanzar(nombre, servidor)),
    );
  }

  async reiniciar(nombre) {
    const entrada = this.entradas.get(nombre);
    if (!entrada) throw new Error(`No existe el conector «${nombre}».`);
    const config = entrada.config;
    await this.eliminar(nombre);
    await this.lanzar(nombre, config);
  }

  // Inicia sesión en un conector remoto con el navegador; termina cuando ya está conectado.
  async iniciarSesion(nombre) {
    const entrada = this.entradas.get(nombre);
    if (!entrada?.config.url) throw new Error('Solo los conectores remotos inician sesión.');
    if (entrada.estado === 'conectando') throw new Error('Ya hay un inicio de sesión abierto en tu navegador.');
    const { config } = entrada;
    await this.eliminar(nombre);
    await this.lanzar(nombre, config, { interactivo: true });
    const actual = this.entradas.get(nombre);
    if (actual?.estado !== 'lista') throw new Error(actual?.error ?? 'No se pudo iniciar sesión en el conector.');
  }

  async fijarCliente(nombre, config, { id, secreto }) {
    const sesion = await new SesionOAuth(nombre, config.mcpServers[nombre].url).cargar();
    await sesion.guardar({ fijo: true, cliente: { client_id: id, ...(secreto && { client_secret: secreto }) } });
  }

  cancelarSesion(nombre) {
    this.entradas.get(nombre)?.cliente?.espera?.cancelar();
  }

  async cerrarSesion(nombre) {
    const entrada = this.entradas.get(nombre);
    if (!entrada?.config.url) return;
    await (await new SesionOAuth(nombre, entrada.config.url).cargar()).olvidar();
    await this.reiniciar(nombre);
  }

  // Conectores que Clawst mantiene conectados con una sesión propia (o que la están esperando).
  conSesion() {
    return [...this.entradas].filter(([, { cliente, estado }]) => cliente?.sesion?.iniciada || ['sesion', 'conectando'].includes(estado)).map(([nombre]) => nombre);
  }

  async cerrar() {
    await Promise.all([...this.entradas.keys()].map((nombre) => this.eliminar(nombre)));
  }

  async eliminar(nombre) {
    const entrada = this.entradas.get(nombre);
    if (!entrada) return;
    // Se quita antes de cerrar para que el aviso de salida no lo marque como error.
    this.entradas.delete(nombre);
    await entrada.cliente?.cerrar().catch(() => {});
    this.avisar();
  }

  async lanzar(nombre, config, { interactivo = false } = {}) {
    const entrada = { config, estado: config.disabled ? 'detenido' : interactivo ? 'conectando' : 'iniciando', error: null, cliente: null };
    this.entradas.set(nombre, entrada);
    this.avisar();
    if (config.disabled) return;

    const actual = () => this.entradas.get(nombre) === entrada;
    const fallar = (mensaje) => {
      if (!actual()) return;
      entrada.estado = 'error';
      entrada.error = mensaje;
      this.avisar();
    };

    let cliente;
    try {
      if (config.command) cliente = new Cliente(nombre, config, this.version);
      else if (config.url) cliente = new ClienteHttp(nombre, config, this.version);
      else throw new Error('El conector no tiene ni comando ni URL.');
    } catch (error) {
      fallar(error.message);
      return;
    }
    entrada.cliente = cliente;
    cliente.onfin = (motivo) => {
      if (actual() && entrada.estado !== 'error') fallar(cliente.stderr || motivo);
    };
    cliente.escuchas.push(async () => {
      try {
        await cliente.actualizarHerramientas();
        if (actual()) this.avisar();
      } catch {
        // Si el servidor se cayó, lo avisa onfin.
      }
    });
    try {
      await cliente.iniciar({ interactivo });
      if (!actual()) {
        await cliente.cerrar().catch(() => {});
        return;
      }
      entrada.estado = 'lista';
      entrada.error = null;
      this.avisar();
    } catch (error) {
      await cliente.cerrar().catch(() => {});
      if (config.url && !cliente.conClavePropia && !cliente.sesion.iniciada && (interactivo || sinAcceso(error))) {
        if (!actual()) return;
        entrada.estado = 'sesion';
        entrada.error = interactivo ? error.message : null;
        this.avisar();
        return;
      }
      fallar(cliente.stderr.trim() ? `${error.message}\n${cliente.stderr.trim()}` : error.message);
    }
  }

  async llamar(servidor, herramienta, entrada, signal) {
    const actual = this.entradas.get(servidor);
    if (actual?.estado !== 'lista' || !actual.cliente) throw new Error(`El conector «${servidor}» no está activo.`);
    return actual.cliente.llamar(herramienta, entrada, signal);
  }
}

module.exports = { Conectores, nombreApi };
