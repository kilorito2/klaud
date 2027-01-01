# Clawst — clon local de Claude Desktop (Electron)

Aplicación de escritorio independiente para **Windows** que replica la experiencia de cliente de Claude Desktop usando la **suscripción de Claude** (plan Pro/Max, mediante la sesión de Claude Code y el SDK oficial de Claude Agent) o, alternativamente, una **clave de la API** de Anthropic. Nació como un clon parcial (chat, proyectos, artefactos, adjuntos) y quedó completada con:

- **Acceso por suscripción o por API:** el chat, los títulos automáticos, Claude Duet y las tareas programadas funcionan con tu suscripción de Claude sin clave de API; la clave sigue disponible como alternativa.
- **Tus terminales, en vivo:** escribís `claude` en cualquier terminal y la sesión se abre sola en Clawst. Se sigue en tiempo real y se maneja desde ahí (mensajes, Detener y permisos), en esa misma terminal. También puede dejar un servidor `claude remote-control` en segundo plano para usarlo desde claude.ai/code o la app móvil.
- **Uso del plan:** límites de 5 horas y semanales de la suscripción, consultados en el momento (los mismos de `/usage`), con porcentaje usado, reinicio y hora de la última actualización.
- **Configuración y apariencia fieles a Claude Desktop:** ventana de dos paneles (navegación lateral + sección) con las 12 secciones oficiales, buscador, y el popover de Uso anclado al pie del modo Código.
- **Conectores MCP locales** (stdio) con descubrimiento de herramientas, permisos por herramienta y editor de configuración.
- **Modo Código real** usando Claude Code CLI (streaming NDJSON, sesiones reanudables, carpetas de trabajo, archivos, terminal, cambios de Git, navegador integrado e importación de sesiones).
- **Tareas programadas** locales, **Claude Duet** (versión local), **artefactos con versiones**, **ventana rápida** con atajo global, **bandeja**, **tema claro/oscuro/sistema** y **menú completo funcional**.
- **Acerca de Claude:** el menú Ayuda → Acerca de Claude abre una ventana nativa propia de 306×421 px (título «Acerca de Claude», solo cerrar) con icono, «Claude», la versión real (0.1.0), nota de copia local, botón «Buscar actualizaciones…» que informa que no hay actualizador automático, y enlaces «Ayuda de Claude» / «Obtener soporte».

> La app oficial inspeccionada (Claude Desktop 20.10192.1) es mucho más grande e incluye servicios en la nube (cuenta claude.ai, Cowork con VM, sesiones en la nube, actualizador, extensiones, etc.) que no se pueden reproducir con una clave de API local. Ver [REA-EVIDENCIA.md](REA-EVIDENCIA.md) para la evidencia, la comparación y los límites exactos.

> **Estado de la auditoría (cierre, 12 rondas):** matriz final de paridad, límites de nube y pendientes locales en [AUDITORIA-CLAUDE.md](AUDITORIA-CLAUDE.md) §17. Última verificación: e2e **26/26 pasos, 14 peticiones falsas, 0 errores de consola**; ESM 17 módulos y CJS 42 archivos sin fallos.

![Inicio en modo Chat](docs/capturas/01-chat-inicio.png)

## Requisitos

- **Node.js 24+** y las dependencias instaladas (`npm install`: Electron 45, `@anthropic-ai/claude-agent-sdk` 0.3.358, `@anthropic-ai/sdk`, `marked`, `dompurify`).
- **Suscripción de Claude (Pro o Max) + Claude Code CLI** instalada e iniciada sesión: es la vía principal. Se comprueba con `claude auth status` (debe decir `loggedIn: true`, `authMethod: "claude.ai"` y el plan). Se busca en `%USERPROFILE%\.local\bin\claude.exe` y, si no, en el `PATH`. Si no hay sesión: `claude auth login` en una terminal o el botón *Iniciar sesión en Claude Code* en Configuración → Cuenta.
- **Clave de la API de Anthropic (opcional)**: alternativa si preferís facturación por API o no tenés suscripción (`platform.claude.com`). Se guarda cifrada con `safeStorage` (cuenta de Windows) y nunca llega al renderer.
- **Git** opcional, solo para el panel *Cambios* del modo Código.

## Arranque

```powershell
npm install
npm start
```

`npm start` usa `scripts/iniciar.mjs`, que:
- elimina `ELECTRON_RUN_AS_NODE` (el entorno del agente lo trae en `1` y hace que Electron arranque como Node);
- prefiere una copia del mismo runtime en `%LOCALAPPDATA%\rusty-runtime\electron` si existe (en algunos entornos lanzar `electron.exe` desde dentro del workspace falla al instante). Se puede forzar otra con la variable `RUSTY_ELECTRON_EXE`.

## Instalador y actualizaciones

```powershell
npm run instalador                                             # edición personal → dist/personal
npm run instalador -- --version=0.2.0 --origen=D:\Clawst       # con versión y lugar donde vas a publicar
npm run instalador -- distribuible --origen=https://ejemplo.com/rusty
```

- Deja `rusty-Setup-<versión>.exe` y `actualizacion.json`. Para publicar una versión, copiá los dos al **origen** (una carpeta o una dirección `https`). Las copias instaladas lo revisan cada seis horas, comprueban la huella SHA-512 y avisan; nunca instalan sin que lo pidas. El origen también se elige en Configuración → Aplicación de escritorio.
- Se instala solo para tu usuario, sin permisos de administrador. Al desinstalar **no** borra tus chats.
- **No está firmado**: Windows puede mostrar «Windows protegió su PC». Para sacarlo hace falta un certificado de firma de código, que es pago.
- **Ejecutar al inicio**: la edición personal instalada lo activa la primera vez que se abre (queda en la bandeja y detecta `claude` en cualquier terminal). Se apaga en Configuración → Aplicación de escritorio. Con `npm start` no toca el arranque de Windows, salvo que lo actives.

**La primera vez** que se abre sin datos propios pregunta si traer lo que haya de Claude: nombre, sesiones de Claude Code, conectores, instrucciones, preferencias del editor y el export de claude.ai. No importa nada hasta que se responde. Después se abre desde Configuración → Privacidad.

**Dos ediciones.** La *personal* usa tu Claude Code. La *distribuible* es para dar a otras personas: usa solo una clave de la API, tiene su propio nombre, ícono y colores, guarda sus datos aparte (`%APPDATA%\Clawst API`) y no incluye la cuenta de claude.ai, el uso del plan ni Control remoto. Es así porque Anthropic no permite ofrecer el inicio de sesión de Claude.ai dentro de productos de terceros. Se prueba en desarrollo con `$env:RUSTY_VARIANTE='distribuible'; npm start`.

## Acceso: suscripción (recomendado) o clave de API

Por defecto `modoAcceso` es **Automático**: si tu sesión de Claude Code está activa, Clawst usa la **suscripción de Claude**; si no, usa la clave de API si existe. En **Configuración → Cuenta** podés:

- Ver el estado real: plan (p. ej. **PRO**), correo, vencimiento de la sesión y si Claude Code está instalado.
- Elegir *Automático (suscripción primero)*, *Solo suscripción de Claude* o *Solo clave de la API*.
- *Comprobar de nuevo* (vuelve a ejecutar `claude auth status`) e *Iniciar sesión en Claude Code* (abre una terminal con `claude auth login`).

**Cómo funciona la suscripción:** Clawst usa el paquete oficial **`@anthropic-ai/claude-agent-sdk` 0.3.358** con tu **Claude Code CLI 2.1.358** ya autenticado. No lee cookies de claude.ai, no usa endpoints privados de la app oficial y no inyecta tu token OAuth a mano: el SDK/CLI maneja el OAuth de tu suscripción. Antes de cada consulta se quitan del entorno `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` y variables de proveedores alternativos para que el uso se descuente de la suscripción y no de una clave de API. El SDK se ejecuta con `settingSources: []` y un directorio de trabajo vacío (`datos/chat-sandbox`) para el chat, sin cargar `CLAUDE.md`, hooks ni plugins de tus proyectos. También usa `strictMcpConfig`: sin eso, Claude Code suma al chat los conectores de tu cuenta de claude.ai con todas sus herramientas (medido: ~1,23 millones de tokens en un mensaje, por encima del máximo de 1 millón), y el chat fallaba según cuáles alcanzaran a conectarse. En el chat solo están los conectores configurados en Clawst.

**Qué cubre la suscripción en el chat:**

- Búsqueda web y lectura de páginas integradas de Claude Code (`WebSearch`, `WebFetch`), según los interruptores de Plugins.
- **Artefactos** mediante un servidor MCP en proceso (`rusty_app` → `crear_artefacto` y `editar_artefacto`), con la misma tarjeta, panel aislado y biblioteca que en modo API.
- *Ejecutar código* mediante un **intérprete de JavaScript aislado** (`ejecutar_codigo`: sin archivos, red, procesos ni `eval`, timeout de 5 s, para cálculos y análisis de datos). No es el sandbox de código de Anthropic; ese se usa con clave de API.
- **Conectores MCP** de `mcp.json`: el SDK los inicia por stdio y cada herramienta pasa por el mismo diálogo de permisos (*una vez / siempre / denegar*).
- **Adjuntos** de texto, imagen y PDF enviados al modelo como bloques multimodales del SDK; los archivos e instrucciones del proyecto y el historial previo se incluyen como contexto.
- **Títulos automáticos**, **Claude Duet**, **Comparar modelos** y **tareas programadas** por la misma suscripción.

El **modo Código** ya usaba Claude Code CLI con la misma sesión de tu suscripción; cuando está activa, el pie de cada respuesta muestra «Incluido en tu suscripción» en lugar del costo estimado en USD que informa la CLI.

**Límites de esta vía:** no replica el inicio de sesión del navegador dentro de la app oficial de Claude Desktop, ni sincronización con claude.ai, proyectos en la nube, Skills/Memory del servidor, Cowork ni tareas programadas en la nube. La sesión de suscripción es la de Claude Code: si tu plan/organización la restringe, la app muestra el error correspondiente. Los conectores MCP se inician por cada turno del chat (más lento si hay servidores pesados). Si preferís el sandbox de código de Anthropic, las herramientas de servidor y el comportamiento idéntico al modo API original, usá *Solo clave de la API*.

## Pruebas

```powershell
npm run unidad                    # uso, Control remoto y terminal; tarda segundos
npm run e2e -- .e2e-run-nueva     # la carpeta no debe existir
$env:E2E_CAPTURAS='1'; npm run e2e -- .e2e-run-capturas
npm run e2e:opciones -- .e2e-run-opciones   # E2E_PARTE=chat|code|sesiones|conectores|idioma|marca corre una sola parte
npm run e2e:suscripcion -- .e2e-suscripcion-nueva   # PRUEBA REAL con tu suscripción (consume cuota mínima e internet)
```

`scripts/unidad.test.mjs` prueba sin abrir la app los límites del plan (unidades, vencimientos, consultas fallidas), los argumentos de Control remoto, la confianza heredada de carpetas, el cierre de servidores y la escritura en una consola real ya abierta. También worktrees y pull requests sobre repositorios temporales con una `gh` falsa (`scripts/fake-gh.mjs`), los sitios permitidos, la detección de la extensión de Chrome y el tapado de las capturas. La parte `sesiones` de `e2e:opciones` recorre permisos, worktree, pull request, chat lateral, navegador, vista dividida y uso de la computadora en la app; no mueve el mouse.

`scripts/e2e.mjs` lanza la app real en Electron con una carpeta de datos temporal, una **API falsa** (SSE con tool_use de artefactos y MCP, respuestas de título y de Duet), un **servidor MCP falso** (`scripts/fake-mcp.mjs`) y una **CLI falsa de Claude Code** (`scripts/fake-claude-cli.mjs`, que también imita `claude remote-control`, responde `auth status` con una cuenta de prueba y emite un aviso `rate_limit_event`). No usa la red ni los datos del usuario (la comprobación de suscripción también usa la CLI falsa). Recorre:

1. Carga inicial del chat.
2. Validación y guardado de la clave (`/v1/models`).
3. Chat con streaming y título automático.
4. Artefacto: panel que se abre solo, edición de Claude, versiones, cambio a mano, restaurar, aviso de error, datos guardados y consulta a Claude con permiso.
5. Conector MCP: carga, herramientas, diálogo de permiso («Permitir siempre»), llamada, permiso recordado y página de Plugins (buscador, pestañas Todo/Conectores/Skills, filtro de conectores).
6. Tareas programadas: alta, ejecución inmediata, chat nuevo, respuesta y reprogramación.
7. Claude Duet: presentación, tarea, recordatorio que llega solo, pausa y borrado. Comparar modelos: dos en paralelo.
8. Modo Código: streaming, herramienta, resultado, costo y persistencia.
9. Panel de Código: Archivos + visor, Terminal, Cambios de Git y Navegador.
10. Error controlado de la CLI y nueva sesión.
11. Importación de sesiones de Claude Code desde `~/.claude/projects`, con mensajes, razonamiento, herramientas y resultados.
12. Terminales en vivo (apertura sola, seguimiento, permisos, menú abierto, borrador sin enviar y cierre) y Control remoto: rechazo en carpeta no confiada, servidor con enlace y sesión activa, reconexión (fallida y correcta) y detención sin sesiones fantasma. La CLI falsa rechaza las mismas combinaciones de argumentos que la real.
13. Uso del plan: popover y panel, actualización a pedido, consulta fallida, límite alcanzado y ventana vencida sin porcentaje.
14. Ventana rápida: apertura, envío y apertura del chat en la ventana principal.
15. **Ventana Acerca de:** ventana nativa «Acerca de Claude» de 306×421 px, versión 0.1.0, textos, captura, estado «Buscando la última versión…» y luego el aviso honesto de que no hay actualizador automático, sin errores en su renderer y cierre por IPC.
16. **Menú del perfil y proyectos:** menú de 272 px, fondo `#303030`, correo de la cuenta, los ocho accesos con icono, atajo `Ctrl+,`, hover `#4f4f4f`, submenú Ayuda con «Volver», diálogo de comentarios y guardado local, confirmación de «Cerrar sesión» (se cancela), perfil destacado al abrir; Dispositivos visible en Claude y anillo oculto en Claude; barra de Claude sin Programadas y con acciones + / plantilla; diálogo **Nuevo proyecto** de 520 px con Nombre, «¿En qué quieres trabajar?», Contexto y creación real; y **Editar proyecto** con el mismo modal precargado (se cambia el nombre, se conservan las instrucciones).
17. Apps y extensiones: **«Obtén apps y extensiones»** del menú del perfil abre los accesos a Duet, Comparar modelos, Control remoto, Chrome, app móvil y ventana rápida.
18. Configuración: doce secciones, buscador, apariencia (tema, ancho, zoom, movimiento, avisos), tema claro/oscuro, atajo inválido (error + reversión) y voz.
19. **Tu biblioteca:** pestañas de Claude (Recientes, Artefactos, Chats, Programadas) y de Code (Recientes, Artefactos, Code, Programadas), agrupado por día, filtros, cuadrícula y lista, `Ctrl+F`, «Crea algo nuevo» y precarga del pedido de Documentos.
20. **Explorar:** carrusel con flechas, los diez ejemplos abren sin errores y «Crear tu propia copia» deja un artefacto en un chat nuevo. **Plugins:** instalar, desactivar, buscar en el catálogo y verlo por páginas, con la CLI falsa.
21. **Importar datos de Claude:** migración local (conector de Claude Desktop, instrucciones de `CLAUDE.md`, sesiones de Code) e importación del export oficial ZIP (proyecto, conversación con adjunto extraído, pensamiento, herramienta y resultado), con reimportación idempotente.
22. **Export oficial con manifiesto:** manifiesto en Descargas (siete archivos por descargar), ZIP por categoría de conversaciones, proyectos, memoria, diseño, nube y artefactos; importación en lote con recuentos, proyectos «Memoria de Claude», «Claude Code en la nube», «Artefactos publicados de Claude» y proyecto/chat de diseño, documentos, mensajes de nube, archivado de los ZIP crudos y reimportación sin duplicados.
23. **Buscador global:** diálogo con las seis pestañas oficiales, estado vacío con «Recientes» (chats y sesiones de código) y «Acciones → Nueva sesión», pie de atajos, filtrado por pestaña (Programadas conserva la tarea, Artefactos la descarta), pestaña Code con sesión, ←→ cambian de pestaña con el campo vacío y la acción abre la portada de Code.
24. Reabrir chat cerrado.
25. Modo incógnito: pantalla oficial (título, encabezado, pie, sin barra lateral ni artefactos, tema oscuro forzado), conversación que no se guarda y salida desde el título.
26. Sin errores de consola en la ventana principal.

Última ejecución: **26/26 pasos, 14 peticiones a la API falsa, 0 errores de consola**.

`scripts/e2e-suscripcion.mjs` es la prueba real de suscripción: lanza Clawst con `modoAcceso: "suscripcion"` y sin clave de API, comprueba `datos.suscripcion` (plan/correo), envía un chat corto por la interfaz, pide un artefacto HTML a la herramienta MCP en proceso y verifica el título automático. No usa dobles ni claves de API. Última ejecución real: **plan pro, `claude-sonnet-5-6`, chat OK en 5,8 s, artefacto «Prueba real» (html) OK, título automático OK**.

Además se verificó en vivo, con tu cuenta y la CLI real: una sesión importada de Claude Code (21 mensajes, 131 herramientas con su resultado), un servidor `claude remote-control` iniciado desde el panel (conectado y detenido), la importación desde la interfaz de una sesión remota activa y el inicio de conectores MCP con `npx` en Windows (`@modelcontextprotocol/server-everything`: 16 herramientas y llamada correcta).

**Verificación del 31/12/2026 con la CLI y la cuenta reales:** con un `claude` común en una terminal, la sesión se abrió sola en Clawst en ~2 s; un mensaje enviado desde Clawst se respondió en esa terminal; se dio un permiso desde Clawst y el archivo se creó; *Detener* frenó la respuesta en 0,6 s; con el menú `/model` abierto Clawst no escribió. Servidor conectado en 2 s y terminado al cerrar. Límites del plan consultados en ~2 s. No se probó mandar un mensaje desde el celular.

La sonda real de esta ronda (con tu suscripción, sin clave de API) verificó el popover y el panel de Uso con datos reales: **plan Pro, límite de 5 horas 8 % (se restablece a las 3:40 a.m.) y semanal 5 % (se restablece el 6 ene, 5:00 p.m.)**, sin errores de consola; capturas en `docs/capturas/17-uso-popover-real.png` y `18-configuracion-uso-real.png`.

## Funciones

### Chat
- Respuestas en streaming, razonamiento plegable, citas, tablas, código con botón de copiar, Markdown sanitizado.
- Herramientas: con clave de API, las de servidor de Anthropic (búsqueda web, lectura de páginas, ejecución de código y **artefactos**); con suscripción, búsqueda web/lectura de Claude Code, artefactos por MCP en proceso y un intérprete JS aislado para cálculos. Los artefactos se muestran en un panel lateral `artefacto://` aislado con CSP, sin red, con pestañas Vista/Código, copiar y descargar.
- Adjuntos: imágenes (se achican si son muy grandes), PDF y texto/código; pegar, arrastrar o *Abrir archivo…*.
- Proyectos con instrucciones y archivos; **diálogo «Nuevo proyecto» como el oficial** (Nombre con icono, «¿En qué quieres trabajar? (opcional)», Contexto con archivos elegidos) desde el botón **+** de Proyectos, *Nuevo proyecto…* o la plantilla; chats temporales; fijar, renombrar, mover, eliminar y **reabrir el último cerrado** (`Ctrl+Shift+T`).
- **Nuevo desde una plantilla:** botón de cuadrado con + junto a Tu biblioteca; abre el menú oficial (Documentos, Diapositivas, Diseño, Hoja de cálculo, Datos, Pizarra, 3D Builds Beta, Webflow Home · Webflow, WeWeb · Tarea programada, Agregar plugins interactivos, Fijar en la barra lateral). Las de contenido precargan un pedido en el compositor; Tarea programada y Plugins abren sus páginas. Iconos monocromos y «Fijar en la barra lateral» aún no disponible.
- **Tu biblioteca:** se abre dentro del modo en que estés. En Claude: Recientes, Artefactos, Chats y Programadas; en Code: Recientes, Artefactos, Code y Programadas. Recientes agrupa por día (Hoy, Ayer…). Filtros por persona, activos o archivados, tipo y orden; cuadrícula o lista; buscador con `Ctrl+F`; y «Crea algo nuevo» en Artefactos. «Cualquier persona» separa lo tuyo de lo que hizo Claude solo: no hay biblioteca compartida con otras cuentas.
- **Proyectos (página con estructura oficial):** título serif; lupa que abre un buscador en vivo por nombre y descripción; menú de orden (Más recientes / Nombre A–Z); menú «…» con «Desde una carpeta…»; botón blanco **Nuevo proyecto**; estado vacío centrado «¿Quieres comenzar un proyecto?» con texto adaptado a proyectos locales; tarjetas con nombre, descripción y fecha.
- **Explorar:** carrusel y secciones con diez ejemplos que funcionan de verdad (Órbitas, Caja de ritmos, Gastos del mes, Viborita, Memoria, Mis hábitos, Concentración, Calculadora de ganancias, paletas y pizarra), en español e inglés. **Abrir** los usa al lado; **Crear tu propia copia** los pone en un chat para cambiarlos con Claude. Vienen con Clawst: la galería pública de la oficial depende de su nube.
- **Plugins:** «Tus plugins» junta los conectores de Clawst, los plugins y Skills de Claude Code y los conectores de tu cuenta. «Plugins populares» es el catálogo real de Claude Code, con sus instalaciones, y se instala, activa, desactiva o desinstala desde ahí con confirmación. También conectores populares, pestañas Todo / Conectores / Skills y herramientas integradas. Todo eso se usa en Code; en el chat, lo que elijas.
- **Skills y conectores en el chat:** en el botón `+` elegís qué conectores de tu cuenta y qué Skills (tuyas o de tus plugins) puede usar Claude. Nada viene elegido, porque cada uno gasta parte de tu plan en cada mensaje. Hace falta la suscripción. Cada herramienta de un conector pide permiso, y una Skill puede leer solo sus propios archivos y no ejecuta programas: para eso, usala en Code.
- **Memoria de Claude en el chat:** después de importar el export oficial, Claude usa tus recuerdos en los chats de Clawst. El resumen, tu perfil, tus preferencias y lo reciente van siempre; del resto recibe un índice y abre solo lo que viene al caso (`leer_memoria`). No se usa en incógnito y se apaga en Configuración → Tu Claude. Es una copia: claude.ai no la comparte en vivo, así que para traer lo nuevo hay que exportar otra vez.
- **Un conector de Clawst también sirve en Code**, con el mismo pedido de permiso. Si Claude Code ya lo tiene (mismo nombre o misma dirección), se usa el de Claude Code. No llega a las sesiones que corren en una terminal.
- **Menú `/` en Code:** al escribir `/` aparecen tus Skills y los comandos de Claude Code para esa carpeta. Se filtra al escribir y se elige con las flechas y Enter o Tab. Lo que trae una carpeta que no es de confianza no se lee.
- **Imágenes y archivos en Code:** se pegan con `Ctrl+V`, se sueltan en la ventana o se eligen con `+`, y se ven antes de enviar. Si la sesión corre en una terminal, Clawst guarda el archivo y escribe ahí su ruta para que Claude Code lo lea.
- **Búsqueda global (diálogo con estructura oficial):** `Ctrl+K` o Buscar abre un diálogo centrado de 676 px con campo «Buscar», X, pestañas Todo / Artefactos / Sesiones / Code / Proyectos / Programadas, «Recientes» con chats y sesiones de código mezclados, «Acciones → Nueva sesión» (abre la portada de Code) y pie de atajos (Esc, ← →, ↵). Busca en títulos y contenido de chats, proyectos, artefactos, sesiones de código y tareas. Sin «Requieren atención» (Clawst no persiste no-leídos) ni filtros avanzados.
- Buscar dentro de la conversación (`Ctrl+F`, `F3`, `Shift+F3`).
- Voz: lectura de respuestas con las voces de Windows (`leerRespuestas` en Configuración); el dictado muestra el atajo de Windows (`Win+H`).

### Modo incógnito
- Se activa con el **botón fantasma** de la barra superior del chat (esquina superior derecha). La pantalla reproduce la de Claude Desktop: marco claro `#efefef` de 50 px, panel oscuro `#191919` con esquinas redondeadas y margen de 8 px, barra superior con el menú a la izquierda y **fantasma + «Incógnito»** centrados, sin barra lateral, sin selector de modo y sin artefactos.
- Portada: encabezado **«Estás en modo incógnito»** con el sol naranja en la tipografía serif de la app (37 px), compositor con borde **discontinuo** (`#656565`) sobre panel `#303030` y, debajo, la nota «Las sesiones de incógnito no aparecen en tu historial, memoria ni búsqueda, y no se usan para entrenar a Claude.» con el enlace azul **Más información** (artículo oficial de chats incógnito en support.claude.com). Medidas tomadas de la captura oficial de 1365×767.
- **Siempre oscuro:** aunque el tema elegido sea claro, el incógnito fuerza el panel oscuro; al salir vuelve el tema configurado. Los botones nativos de la ventana se pintan claros con símbolos oscuros para integrarse con el marco.
- **Privacidad local:** la conversación incógnita vive solo en memoria (`temporal: true`), no aparece en Recientes/Fijados, no entra en la búsqueda global, no pide título automático ni se escribe en `datos/chats`; al cerrar la conversación o la app se descarta (los adjuntos huérfanos se limpian al arrancar).
- **Salir:** clic en el título centrado «Incógnito» o menú ☰ → **Archivo → Salir del modo incógnito** (la entrada solo aparece en incógnito). En modo Código el incógnito no existe y se desactiva al cambiar de modo.
- La nota reproduce el texto de la app oficial; la no persistencia **local** la garantiza Clawst, mientras que la retención o el uso para entrenamiento del lado de Anthropic dependen del acceso (API o suscripción) y no cambian con Clawst.

### Conectores MCP
- Archivo `datos/mcp.json` con el formato de `claude_desktop_config.json`:
  ```json
  { "mcpServers": {
      "mi-servidor": { "command": "node", "args": ["servidor.js"], "env": {}, "cwd": "C:\\ruta" },
      "remoto": { "url": "https://ejemplo/mcp", "type": "http", "headers": { "Authorization": "Bearer …" } }
  } }
  ```
- En el primer arranque, si `datos/mcp.json` no existe y sí hay `%APPDATA%\Claude\claude_desktop_config.json`, se importan sus servidores locales.
- Cliente JSON-RPC propio para **stdio** (sin dependencias): `initialize`, `tools/list` paginado, `tools/call`, notificaciones `list_changed`, `ping`, `roots/list`, cierre ordenado, stderr en los errores, timeouts.
- **Conectores remotos** (`url` + `type: "http"` o `"sse"`): se usa el cliente oficial del SDK de MCP (`@modelcontextprotocol/sdk/client`, `StreamableHTTPClientTransport` o `SSEClientTransport`) con la misma interfaz que los stdio; `headers` opcional (por ejemplo un token Bearer). Probado contra un servidor local: descubrió `eco` y la llamada devolvió `ECO-hola-http`. Los conectores remotos también se pasan al SDK en el modo suscripción.
- En Windows los comandos que son scripts de `cmd` (`npx`, `uvx`, etc.) se resuelven en el `PATH` y se lanzan a través de `cmd.exe` con los argumentos entrecomillados; antes fallaban con `spawn npx ENOENT`.
- Herramientas expuestas a la API como `mcp__<servidor>__<herramienta>` (saneadas a 64 caracteres).
- Permisos por herramienta: **Permitir una vez / Permitir siempre / Denegar**; los permisos se guardan en `ajustes.mcpPermisos`. Cada conector tiene su ficha en Plugins, con la política por herramienta (*Requiere aprobación*, *Permitir siempre*, *Bloquear*). Vale para el chat; en Code manda el modo de la sesión.
- **Agregar ▾:** plugin del catálogo, conector, servidor local, otra cuenta, **subir un plugin** (ZIP o carpeta), crear uno vacío o con Claude, y agregar un marketplace.
- Plugins → *Conectores MCP*: estado (Conectado/Iniciando/Error/Desactivado), herramientas, error, reiniciar, recargar, abrir `mcp.json` y editor JSON integrado con validación.
- Limitación: no hay flujo OAuth interactivo (si el servidor lo exige, se puede poner un token en `headers`), ni resources/prompts/sampling; se listan solo herramientas.

### Modo Código (Claude Code CLI)
- **Portada como la oficial:** título «Nueva sesión» en la barra; compositor con la carpeta como **«Empezar desde cero»** (se elige del menú de carpetas recientes), selector **«Local»** (solo ejecución en este equipo; la Nube avisa que no está disponible), modelo/esfuerzo a la derecha con sus chevrones, y el **personaje pixelado naranja** sobre el compositor. **El modelo y el esfuerzo se heredan de Claude Code** (`~/.claude/settings.json`): p. ej. `model: "opus"` + `modelSettings["claude-opus-5-6"].effortLevel: "xhigh"` se muestra como **«Opus 5.6 Extra»** y se pasa a la CLI `--model opus --effort xhigh`; lo que elijas en Clawst prevalece. Los permisos de Claude Code ya no se muestran en la portada: se ajustan en Configuración → Code. La barra lateral muestra Crear, Buscar, Proyectos Beta, Tu biblioteca, Plugins, Más y Recientes; Control remoto, Nueva sesión y Carpetas siguen accesibles desde el menú, el compositor y Configuración.
- **Cuadro de una sesión, como el oficial:** una línea que crece con el texto y, abajo, dónde corre la sesión, el modelo y la pastilla de contexto.
- **Contexto:** la pastilla azul marca cuánto contexto lleva la sesión. Al tocarla se abre el desglose que da Claude Code (mensajes, herramientas, Skills, MCP, espacio libre), con el tamaño para compactar y **Compactar sesión**. Leerlo no gasta cuota: se abre una copia de la sesión sin mandarle nada. Claude Code no informa el límite de una terminal; Clawst usa el que hayas fijado o lo deduce del tamaño con el que compactó sola, y si no hay datos muestra los tokens sin porcentaje.
- **Filtro de sesiones:** en Code, el botón junto a «Recientes» filtra por estado (activas, trabajando, cerradas…), carpeta, actividad o nombre, y agrupa y ordena la lista.
- **Fondo y letra a gusto:** en Configuración → Apariencia, fondos quietos o con movimiento, imágenes y videos propios, y estilos de letra como «Bloques».
- **Velocímetro:** al lado del modelo, a cuántos tokens por segundo escribe Claude. Con «~» es un estimado del momento; sin él, el promedio real de la última respuesta.
- **Estado de las sesiones:** punto gris que parpadea, trabajando; monitor, abierta en una terminal; triángulo, abierta pero sin conexión con la nube; monitor tachado, ya no está activa.
- **Respuestas de las terminales mientras se escriben:** se activa en Configuración → Code. Agrega un aviso a la configuración de Claude Code; al apagarlo, lo saca.
- **Modelo y esfuerzo:** el menú tiene los modelos principales (con los números 1 a 4), **Esfuerzo** con **Ultracode**, y **Más modelos** con la lista real de tu Claude Code. En una sesión de Clawst vale desde el próximo mensaje; el modelo, el esfuerzo y el tamaño para compactar son los mismos para todas las sesiones de Clawst, y Ultracode es de cada una. En una terminal, Clawst le escribe `/model`, `/effort` o `/autocompact`, y Claude Code deja lo elegido también para las sesiones nuevas (salvo Ultracode).
- Usa tu Claude Code a través del SDK oficial (`src/motor.js`), en la carpeta elegida, y retoma la misma sesión en los turnos siguientes. Así Claude puede **preguntar**: el pedido aparece sobre el compositor con *Rechazar*, *Permitir en esta sesión* y *Permitir*, y también avisa si no estás mirando.
- Modos de permiso, generales o de una sola sesión: **Automático**, **Aceptar ediciones**, **Solo planificar**, **Preguntar**, **No preguntar**, **Sin permisos** (hay que habilitarlo en Configuración → Code).
- Streaming de texto, razonamiento, herramientas (`Read`, `Edit`, `Write`, `Bash`, agentes, etc.) con entrada JSON y resultado plegables, turnos, errores y costo estimado (o «Incluido en tu suscripción» si usás la suscripción).
- Sesiones persistentes en `datos/codigo/*.json`; lista lateral con fijar, renombrar, eliminar y abrir en ventana nueva; carpetas recientes.
- Barra lateral derecha de Código (`Ctrl+.` o botón): inicio con las cuatro acciones centradas, botón **+** con su menú flotante y atajos visibles. Abre **Cambios** (Git status + diff --stat), **Navegador**, **Archivos** (árbol con visor) o **Terminal** (una consola completa en la carpeta) sin perder ninguna vista. El **Chat lateral** sigue disponible con `Ctrl+;` o `/btw`.
- **Worktrees** (menú *Local*): la sesión trabaja en una copia aparte del repositorio, con su rama `claude/…` (prefijo, ubicación y rama de partida configurables). `.worktreeinclude` lista archivos ignorados que hay que copiar, como `.env`. Al archivar o eliminar la sesión la copia se quita, salvo que tenga cambios sin confirmar; una rama con commits nunca se borra.
- **Archivos modificados**: al terminar cada respuesta se listan los archivos que cambió Claude, con las líneas agregadas y quitadas; un clic muestra qué cambió. Lo que edita con comandos solo se ve si la carpeta es un repositorio de Git.
- **Pull requests** (panel *Cambios*, con la CLI `gh`): muestra qué se va a publicar y lo publica cuando confirmás. En Configuración → Code se puede automatizar, solo para sesiones con worktree: crearlo al terminar, corregir las comprobaciones que fallen (hasta tres veces), unirlo cuando esté listo y archivar la sesión. Todo empieza apagado.
- **Chat lateral** (`Ctrl+;`, que en teclados en español es la tecla `ñ`, o `/btw pregunta`): Claude contesta conociendo la conversación, pero nada se suma a ella ni cambia archivos.
- **Vista dividida** (`Alt+clic` en la lista o el menú de una sesión o chat): dos conversaciones a la vez, cada una con su panel. `Ctrl+Alt+W` la cierra.
- **Claude usa el navegador del panel:** abre, lee, hace clic, escribe y mira la consola. Pide permiso por sitio (localhost no hace falta) y no escribe contraseñas ni datos de pago.
- **Claude en Chrome:** conecta la extensión oficial con las sesiones de Código (Dispositivos, o Configuración → Code) y con los chats (Configuración → Capacidades, con la suscripción). El navegador tiene que estar abierto.
- **Uso de la computadora** (Windows, apagado de inicio): Claude ve la pantalla y maneja las aplicaciones que apruebes en esa sesión. Lo que no aprobaste sale tapado en sus capturas; los navegadores solo los mira; en terminales y editores no escribe; los gestores de contraseñas están bloqueados. `Esc` lo detiene.
- **Aislamiento:** limitar los archivos a la carpeta de trabajo, y el sandbox de comandos de Claude Code donde esté disponible. En Windows Claude Code todavía no lo ofrece: Clawst lo dice y no deja prenderlo.
- Importación de sesiones existentes desde `%USERPROFILE%\.claude\projects\**\*.jsonl`: lee `cwd`, `sessionId` y **todo el historial** (mensajes del usuario, texto, razonamiento, herramientas y resultados) y quedan reanudables con `--resume`. Los archivos enormes se leen hasta 16 MB desde el final; se conservan hasta 160 mensajes. Al abrir una sesión importada se refresca si Claude Code la cambió por fuera. Las importadas con versiones anteriores se completan al arrancar.
- Si la CLI no está instalada o falla, se muestra un error en la conversación (verificado en la prueba con una CLI falsa).

#### Terminal y sesiones por SSH

- **Terminal:** es una consola real (`node-pty` y `xterm`). Dibuja programas de pantalla completa como vim, con colores, cambio de tamaño, `Ctrl+C`, copiar y pegar.
- **SSH:** en **Local → Agregar conexión SSH** se guarda una máquina con Linux o macOS. Claude Code corre allá, con su propia sesión iniciada; archivos, cambios y terminal también son de allá. Clawst usa el `ssh` de Windows y tus claves: no guarda contraseñas ni acepta solo una identidad desconocida.
- Por SSH no hay worktrees ni control de la computadora.

### Credenciales, voz, Skills grabadas y otros editores

- **Credenciales** (Configuración → Capacidades): un token, un encabezado o un usuario y contraseña por sitio exacto, cifrado con la cuenta de Windows. Claude pide el uso, vos lo aprobás y Clawst lo agrega. No se lleva a otro sitio en una redirección, y lo que el sitio devuelva se tapa antes de llegar a Claude. «Permitir siempre» vale solo para leer. En el navegador de Code también sirve para iniciar sesión. No entra en la exportación de datos. El tapado busca el valor y sus formas comunes: un sitio malicioso podría devolverlo transformado, así que aprobá solo sitios de confianza.
- **Aprobar por voz** (apagado de inicio): mientras hay un permiso en pantalla, reconoce «sí» o «no» con Windows, en esta computadora, hasta 60 segundos. Vale una vez. No sirve para credenciales, la computadora ni el navegador.
- **Grabar una Skill** (menú `+` del chat, Windows): anota ventanas y clics con una captura, hasta 40 pasos, solo en la pantalla principal para las capturas. No graba teclas ni sonido, y saltea gestores de contraseñas, campos de contraseña y las ventanas privadas que reconoce por su título. Elegís qué se manda a Claude y revisás el resultado antes de guardarlo en `~/.claude/skills`.
- **Importar desde otro editor** (Configuración → Code): letra, tamaño, tema, atajos equivalentes y servidores MCP de VS Code, Insiders, Cursor, Windsurf y VSCodium. Del editor solo lee, y los conectores van sin marcar.

### Control remoto de Claude Code
- **Al escribir `claude` en cualquier terminal**, Clawst lo detecta en 1–2 s, abre la sesión en el modo Código (sin quitarle el foco a la terminal) y la marca en vivo. Clawst tiene que estar abierto o en la bandeja. Si hay algo a medio escribir en Clawst, avisa en vez de cambiar de pantalla. Las terminales que ya estaban abiertas al iniciar Clawst solo se listan. Se apaga con la casilla *Abrir en Clawst cada sesión que inicie en una terminal*.
- **Es la misma sesión, no una copia:** lo que se envía desde Clawst se teclea en esa consola (`WriteConsoleInputW`), *Detener* manda Esc y los permisos se contestan con *Permitir* o *Rechazar*, mostrando completo lo que se aprueba. Las preguntas con varias opciones, los planes y los permisos de subagentes se contestan en la terminal. Con un diálogo o un menú abierto, Clawst no escribe, para no elegir una opción por error.
- **Límites:** solo Windows; no puede escribir en una terminal abierta como administrador si Clawst no lo está. Si en la terminal hay algo a medio escribir, se aparta con Ctrl+S antes de enviar y Claude Code lo restaura después.
- **Celular y claude.ai/code:** funciona si la sesión tiene Control remoto (`/remote-control`, o `remoteControlAtStartup: true` en `~/.claude/settings.json`). En ese caso la tira ofrece *Ver en claude.ai*.
- **Panel Control remoto** (barra lateral del modo Código o *Ver → Control remoto de Claude Code…*): sesiones activas y, en *Avanzado*, el servidor `claude remote-control` sin ventana. Atiende pedidos desde afuera y se detiene, con todo su árbol de procesos, al cerrar Clawst.
- **Suspensión:** si la computadora se suspende, el control remoto se corta. Una casilla (apagada de inicio) lo evita mientras haya una sesión remota y Clawst esté abierto.
- Opciones del servidor: nombre, permisos, modo (`same-dir`, `worktree` o `session`), capacidad (1–32) y «Reconectar a la última sesión» (`--continue`, que la CLI no acepta junto con modo ni capacidad y que recuerda unas 4 horas).
- **Confianza del directorio:** Claude Code exige que la carpeta, o una que la contenga, haya sido aceptada en su diálogo de confianza. Para el servidor, Clawst comprueba `~/.claude.json`; si falta, pide escribir `claude` en una terminal dentro de esa carpeta y aceptar el diálogo. No se toca la configuración de Claude Code.
- **Sesiones activas del equipo:** lee `~/.claude/sessions/<pid>.json` (solo procesos vivos con `bridgeSessionId`) y también las sesiones de los servidores que lanzó Clawst. Muestra nombre, carpeta, estado, *Abrir en claude.ai/code* (navegador del sistema), copiar enlace y *Abrir en Clawst*: importa la sesión local con su historial y la abre en modo Código.
- **Registro del servidor** plegable con la salida real de la CLI (se limpian colores y se convierten los enlaces OSC 8 en URLs visibles). El parser acepta tanto el formato con marcas de tiempo como el de la interfaz de terminal (`·✔︎· Connected · <nombre>`).
- En la lista de sesiones de Código, las que están en vivo en una terminal o en un servidor muestran un icono; el botón lateral muestra un punto verde si hay alguna sesión remota activa.
- Una sesión iniciada en Clawst no se vuelve remota dentro de Clawst.
- **Carpetas:** en Configuración → Code → Remote Control se arma una lista de carpetas, cada una con su worktree, su máximo de sesiones y su botón para conectarla.

### Importar datos de Claude
- **Migración local automática** (al arrancar, en segundo plano): importa **todas** las sesiones de Claude Code que falten desde `~/.claude/projects/**/*.jsonl` (historial completo, en tandas para no congelar la interfaz, con el límite de 16 MB desde el final por archivo que ya usa el importador de sesiones), les aplica los **títulos de Claude Desktop** cuando existen, fusiona los conectores MCP de `claude_desktop_config.json` y de `~/.claude.json` (globales y por proyecto), e importa `~/.claude/CLAUDE.md` como instrucciones personales si todavía no hay unas. Lo ya importado o borrado no vuelve a aparecer (`datos/claude-import.json` guarda los ids vistos).
- **Export oficial de Claude, formato actual con manifiesto:** Anthropic entrega un archivo `manifest-<sesión>-….json` (`total_files`, `data_files[]` con `category`, `filename` y `export_url`) y **un ZIP por categoría**: `conversations-000.zip`, `projects-000.zip`, `memories-000.zip`, `feedback-000.zip`, `reflections-000.zip`, `design_chats-000.zip`, `frames-000.zip`, `claude_code_cloud-000.zip` y `light_metadata-000.zip`. Los enlaces vencen a las 24 h y están protegidos por Cloudflare: **Clawst no los descarga solo**; hay que abrirlos en el navegador donde tengas sesión en claude.ai (la página *Exportar datos* o el enlace del correo) y dejar los ZIP en Descargas. También se acepta el export antiguo en un único ZIP con `conversations.json`/`projects.json` (JSON o JSONL).
- **El vigilador de Descargas** revisa cada 15 s: registra los `manifest-*.json`, y cuando aparecen los ZIP con nombre de categoría (o `claude`/`anthropic`/`export`) los importa solo y avisa. La importación es **idempotente**: registro por archivo (ruta+tamaño+fecha) e ids deterministas por uuid; reimportar no duplica.
- **Qué se importa de cada categoría:**
  - `conversations` → chats de Clawst con mensajes, razonamiento, texto, herramientas y resultados; los adjuntos extraídos se añaden como texto.
  - `projects` → proyectos con sus documentos (en este export es un JSON por proyecto, `projects/<uuid>.json`).
  - `memories` → proyecto **«Memoria de Claude»** con `memoria-conversaciones.md` y un documento por cada archivo de memoria (`areas__…md`, `people__…md`).
  - `design_chats` → chats con sus proyectos (proyectos **«…»** de Claude Design) y mensajes.
  - `claude_code_cloud` → proyecto **«Claude Code en la nube»** con un chat por sesión (transcripciones) y el documento `claude-code-nube.md` con rutinas, agentes y ejecuciones. Las rutinas **no se activan** en Clawst; quedan como referencia.
  - `frames` → proyecto **«Artefactos publicados de Claude»** con `artefactos-publicados.md` (títulos, tipos, enlaces y visitas; solo metadatos).
  - `feedback`, `reflections`, `light_metadata` → no se muestran; se **archivan** los ZIP crudos.
- **Archivo crudo:** todos los ZIP y manifiestos se copian sin tocar a `datos/claude-export/<sesión>/`. Desde *Configuración → Privacidad → Exportaciones crudas de Claude → Abrir export archivado* se abre esa carpeta (necesaria para las categorías no mostradas: metadatos de cuenta, facturación, historial de inicios de sesión, reflexiones y feedback).
- **Dónde se ve:** *Configuración → Privacidad → «Datos de Claude»* muestra el manifiesto detectado (archivos y faltantes por descargar), el último export importado y permite *Elegir ZIP o manifiesto…*, *Buscar en Descargas* e *Importar ahora* los datos locales; *Archivo → Importar datos de Claude…* abre el mismo selector.
- **Resultado real de este equipo (31/12/2026):** 9 ZIP + 2 manifiestos detectados e importados: **251 conversaciones (2.167 mensajes), 1 proyecto («How to use Claude»), 8 chats de diseño (4 proyectos), 11 sesiones de Claude Code en la nube, 53 archivos de memoria (52 + memoria de conversaciones) y 31 artefactos publicados**; 11 archivos crudos (6,75 MB) en `datos/claude-export/1d6aadfe-…`. El historial quedó con 271 chats (270 del export + 1 local previo) y 8 proyectos.

### Uso del plan y Apps y extensiones
- **Uso del plan en modo Código:** el botón circular del pie (con un anillo que refleja el porcentaje del límite de 5 horas) abre un **popover anclado** igual al de Claude Desktop: «Límites de uso del plan · Pro», «Ver todo →», «Límite de 5 horas» con «Se restablece a las 3:40 a.m.» y su porcentaje, «Semanal · todos los modelos» con «Se restablece el 6 ene, 5:00 p.m.» y su porcentaje, cada uno con su barra. Se cierra con Escape, clic afuera o el mismo botón. «Ver todo →» abre Configuración en la sección Uso.
- **Panel Uso en Configuración:** reproduce el diseño oficial («Límites de uso del plan Pro», «Sesión actual», «Límites semanales», «Todos los modelos», «Más información sobre los límites de uso», «Uso que cubrimos por ti» y el acceso a claude.ai). Los límites se consultan a Claude Code al iniciar, al abrir el panel y con *Actualizar* (como `/usage`: no envía mensajes ni gasta cuota) y además llegan con cada respuesta (`rate_limit_event`). Se muestra la hora del dato; si un límite ya se restableció, no se muestra su porcentaje viejo, y si la consulta falla se avisa. El método del SDK está marcado como experimental: una versión futura podría cambiarlo. Los créditos promocionales, el crédito de Claude Duet, los restablecimientos y los multiplicadores «2x» pertenecen a la cuenta de claude.ai y no llegan por Claude Code: la sección lo explica y enlaza a claude.ai en lugar de inventar cifras.
- **Apps y extensiones** (menú del perfil → *Obtén apps y extensiones*): tarjetas con accesos reales a Claude Duet, Control remoto, la extensión oficial de Chrome, la app móvil y la ventana rápida.

### Configuración (copia de Claude Desktop)
- **Ventana de dos paneles** de ~1024×686 px con los colores medidos de la app oficial: cabecera «Configuración» con cerrar, lateral de 218 px con buscador y navegación, y panel derecho con scroll propio. Las secciones y el orden son los de Claude Desktop: **Cuenta, Facturación, Uso** · **Apariencia, Tu Claude, Capacidades, Notificaciones, Privacidad, Bienestar** · **Plugins, Code** · **Aplicación de escritorio**, con sus separadores e iconos.
- **Buscador de configuración** (lateral): filtra las secciones por título y palabras clave (por ejemplo «tema», «atajo», «mcp», «límites»); Enter abre la primera coincidencia.
- **Cuenta:** nombre completo local y saludo por nombre; estado real de la suscripción de Claude Code (plan, correo, vencimiento), método de acceso, comprobar/iniciar sesión, clave de API alternativa cifrada, ID de instalación con copiar y acceso a la cuenta de Anthropic en claude.ai.
- **Facturación:** plan detectado, vencimiento de la sesión y enlaces a la facturación de claude.ai y a la consola de Anthropic; Clawst no guarda datos de pago.
- **Uso:** popover y panel descritos arriba.
- **Apariencia:** tema (control segmentado con iconos Sistema/Claro/Oscuro), ancho de la conversación (Estrecho/Estándar/Ancho), Zoom (90/100/110/125 %, persistente para todas las ventanas), movimiento reducido y mensajes emergentes (automáticos o hasta hacer clic). Todo aplicado en vivo.
- **Tu Claude:** instrucciones personales para todos los chats búsqueda de Claude en los chats guardados y memoria de claude.ai (la que trae el export oficial). También recuerdos agregados a mano o pegados de otro asistente.
- **Apariencia del código:** temas claro y oscuro con vista previa, y cualquier fuente instalada.
- **Recuerdos, sistemas de diseño e informe:** Claude puede proponer recuerdos a partir de tus chats (los guardás vos), seguir un sistema de diseño tuyo al crear artefactos y mostrar un informe local de 30 días. **Modo de transmisión** tapa correo, ID y nombre.
- **Exportar datos** (Privacidad): un ZIP con chats, proyectos, artefactos, adjuntos, tareas y sesiones de Code; sin claves, sesiones de conectores ni `mcp.json`.
- **Capacidades:** interruptores reales de Artefactos/gráficos, Búsqueda web, Leer páginas, Ejecutar código (texto según el método de acceso), leer respuestas en voz alta, dictado con `Win+H` y acceso a Conectores.
- **Notificaciones:** avisos de Windows por permisos, preguntas, tareas completadas y programadas (desactivado, solo insignia o banner), sonido, parpadeo y horas de silencio. Los correos y avisos al teléfono dependen de claude.ai.
- **Privacidad:** explicación de los datos locales, grupo **Datos de Claude** (manifiesto/export, última importación, elección de ZIP o manifiesto, buscar en Descargas, importar datos locales), acceso a la carpeta de datos y al **export crudo archivado**, registros, informe de diagnóstico y enlaces a las políticas de Anthropic.
- **Bienestar:** recordatorio de descanso real (Ninguno / 30 / 60 / 90 minutos) que muestra un aviso mientras Clawst está abierto; nota sobre lo que no existe localmente.
- **Plugins:** lista compacta de conectores MCP con filtro, estado, comando, herramientas y botón para reiniciar, además de «Editar configuración» (editor JSON) y «Abrir mcp.json».
- **Code:** instrucciones personales, modelo, esfuerzo, permisos, estilo de salida, memoria, sugerencias, resumen, flujos, vista de la transcripción, archivado, navegador del panel, `settings.json` y Control remoto.
- **Aplicación de escritorio:** versión y actualizaciones, ejecutar al inicio, bandeja, mantener activa la computadora, atajos de Entrada Rápida y de dictado, descargas, aceleración de hardware, datos, diagnóstico y reinicio.

### Menú del perfil (copia del menú oficial)
- Al pulsar el perfil del pie de la barra lateral (avatar, nombre y plan) se abre un menú de **272 px** con fondo `#303030`, borde `#383838`, radio 14 px e ítems de 29 px; el ítem bajo el puntero usa `#4f4f4f` y el botón del perfil queda destacado en `#303030` mientras el menú está abierto. La cabecera muestra el **correo de la cuenta de Claude Code** (o «Iniciá sesión en Claude Code» si no hay sesión).
- **Accesos y acciones reales** (con iconos como en la captura oficial):
  - **Configuración** (`Ctrl+,`) → abre la ventana de Configuración.
  - **Crear perfil de Claude** → abre Configuración → Cuenta y explica que Clawst usa un solo perfil (el de la sesión de Claude Code); no crea perfiles múltiples.
  - **Idioma** → informa que Clawst está en español por ahora.
  - **Ayuda ›** → submenú dentro del mismo menú: Centro de ayuda de Claude, Documentación de Claude Code, Atajos de teclado, Ver registro de cambios y **Volver**.
  - **Enviar comentarios** → diálogo local; el texto se guarda en `datos/comentarios.md` y se avisa que no se envía a ningún servidor.
  - **Ver todos los planes** → abre `claude.ai/upgrade` en el navegador.
  - **Obtén apps y extensiones** → abre el panel de *Apps y extensiones* (Duet, Control remoto, Chrome, app móvil, ventana rápida). Sustituye al antiguo botón de Dispositivos del pie.
  - **Cerrar sesión** → pide confirmación; con suscripción activa ejecuta `claude auth logout` (cierra la sesión de Claude Code de este equipo, compartida con las terminales) y, si no hay suscripción pero sí clave de API, borra la clave guardada. Después refresca el estado.
- **Pie (según el modo, como en la app oficial):** en Claude/Chat se muestra el botón **Dispositivos**; en Código se muestra el **anillo de uso** con su popover de límites de 5 h/semanal. *Obtén apps y extensiones* sigue disponible en el menú del perfil.

### Tareas programadas
- **Acceso:** como en la app oficial, la página **Programadas** no está en la barra de Claude; se abre desde **modo Código → Más → Programadas** (o desde la búsqueda global). En Code es uno de los ítems que la oficial también guarda en «Más».
- Página *Programadas*: crear, editar, pausar/activar, ejecutar ahora y eliminar.
- **Crear ▾:** *Crear con Claude* (pregunta lo que falta y la crea cuando confirmás), *Configurar manualmente* o *Empezar con una plantilla* (cuatro, editables antes de crear). Cada tarea elige si avisa al terminar; si falla, avisa siempre.
- **Activador:** hasta diez horarios por tarea: una vez, cada hora, diaria, de lunes a viernes, semanal o mensual.
- **Modo de permiso, modelo y conectores** propios de cada tarea.
- Al vencer, crea un chat nuevo titulado `⏰ <nombre>` en el proyecto elegido y envía el pedido; registra última ejecución, chat y error (p. ej. falta de clave) y reintenta a los 5 minutos si falla.
- Se ejecutan **solo mientras la app está abierta** (las vencidas se ejecutan una vez al abrir). No es el programador en la nube de Claude.

### Claude Duet
Versión local del [Claude Duet de Anthropic](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet). No comparte datos con el oficial, que vive en la cuenta, trabaja en la nube y no tiene aplicación para Windows.
- **Un solo hilo** que no se termina, fuera de la lista de chats. Claude ve los últimos 40 mensajes; lo que tiene que durar va en tareas, notas y reglas, que recibe siempre.
- **Tareas:** las que esperan a la persona, activas, guardadas e historial. Solo la persona las da por hechas.
- **Escribe primero:** resumen de la mañana, revisiones cada 2, 4, 6 o 12 horas, recordatorios y rutinas. Una revisión sin novedades no deja rastro, y no se hace si no hay conectores ni tareas abiertas. Las horas de silencio frenan todo menos los recordatorios.
- **Trabajando solo** usa únicamente herramientas de conectores que se declaran de solo lectura y que ya estaban en «Permitir siempre». Lo demás queda como tarea en espera.
- **Creado:** los artefactos de ese hilo. **Ajustes:** pausar todo, horarios, reglas, notas y borrar todo.
- **Límites:** funciona con Clawst abierto o en la bandeja, y lo que hace solo cuenta para el uso del plan. Arranca apagado.
- Código en `src/duet.js`; datos en `duet.json` y en un chat con la marca `duet`.

### Comparar modelos
Dos modelos responden en paralelo al mismo pedido, lado a lado. Es una función propia de Clawst (antes se llamaba, por error, Claude Duet) y se abre desde *Apps y extensiones*.

### Artefactos
- **Tipos:** página HTML, componente React (con Tailwind, Recharts, íconos de Lucide, lodash, d3, Three.js, PapaParse, mathjs y Chart.js), SVG, diagrama Mermaid, Markdown y código.
- **Panel:** se abre solo cuando Claude termina uno; vista y código, copiar, descargar, PDF, recargar, ampliar, ir al chat y editar el código a mano.
- **Versiones:** cada cambio guarda una (hasta 30). Se puede ver y restaurar cualquiera. Claude edita por partes con `editar_artefacto`, sobre lo último, incluidos los cambios hechos a mano.
- **Errores:** si el artefacto falla se muestra el motivo, con «Intentar corregir con Claude».
- **Datos propios:** `localStorage` y `window.storage` se guardan por artefacto (hasta 5 MB). `window.claude.complete` le pregunta a Claude, con permiso la primera vez de cada sesión. Abrir enlaces y descargar archivos también se confirma.
- **Recuperación:** los artefactos y documentos creados en claude.ai se rearman a partir de las conversaciones del export oficial, con sus versiones. Se agregan a la biblioteca una sola vez: los que se eliminan no vuelven. Los componentes que dependen de otros archivos se guardan como código.
- **No está:** publicar o compartir con un enlace, y las conexiones de un artefacto con los conectores.

### Ventana, bandeja y escritorio
- **Ventana rápida** (`rapida.html`): flotante, sin marco, se oculta al perder foco; `Enter` envía, `Esc` cierra; si falta la clave ofrece *Abrir Clawst*. Se abre con el atajo global (por defecto `Control+Alt+T`, configurable en Configuración) o desde la bandeja.
- **Bandeja**: Abrir Clawst, Pregunta rápida, Salir. Cierre a bandeja configurable (`cerrarABandeja`, por defecto activado).
- **Tema**: oscuro (por defecto), claro y según el sistema, con paleta nativa de la barra de título.
- Ventanas múltiples (`Ctrl+Alt+Shift+N`, *Abrir en una ventana nueva* con `#chat=`/`#codigo=` en el hash), instancia única que enfoca la ventana principal al reabrir.
- Zoom (`Ctrl+0`, `Ctrl+=`, `Ctrl+-`, teclado numérico), `F11`, `F5`, `Ctrl+Shift+I`/DevTools.
- Ayuda: atajos de teclado, registro de cambios, informe de diagnóstico en `Descargas\rusty-diagnostico.txt`, copiar ID de instalación, abrir carpetas de registros/datos/`mcp.json`, importar sesiones de Claude Code, reiniciar, borrar caché y reiniciar, aceleración de hardware (persistente, reinicia), restablecer posición de la ventana, enlaces de ayuda/legales, Acerca de.
- Si el atajo global está ocupado por otra app, el arranque no falla: se avisa en Configuración y la ventana rápida sigue accesible desde la bandeja. Al cambiarlo manualmente sí se valida y revierte con error.

### Menús y atajos según el manual oficial

- **Menú de una sesión de Code** (título o fila): Abrir en › (ventana, copiar comando de terminal, vista dividida), Fijar, Marcar como no leído, Cambiar nombre, Copiar ID, Bifurcar, Modo de permisos ›, Vista de la transcripción ›, Archivar y Eliminar. Con el menú abierto alcanza la letra que muestra cada renglón.
- **Menú de un chat:** lo mismo que tiene sentido ahí, con *Mover ›* a un proyecto. *Bifurcar* crea otro chat (o sesión) con la conversación hasta ese punto; en Code la copia la hace el SDK de Claude Code. Una sesión con worktree no se bifurca.
- **No leído** se guarda con el chat o la sesión. El punto del botón Código se prende solo si hay algo sin leer o esperando.
- **En espera** en la portada de Code y **Requieren atención** en la búsqueda llevan a lo que pide permiso o está sin leer.
- **Entorno** en el panel lateral dice si esa sesión está conectada a Remote Control.
- **Configuración → Aplicación de escritorio → Atajos de teclado:** buscar, ver los cambiados, cambiar, quitar o restablecer cada uno. Avisa si choca con otro. *Enter inserta una nueva línea* pasa el envío a `Ctrl+Enter`. `Esc` detiene la respuesta.
- **Exportar memoria** (Tu Claude) guarda los recuerdos en un archivo Markdown.

### Atajos principales

| Atajo | Acción |
| --- | --- |
| `Ctrl+N` | Nueva sesión de chat |
| `Ctrl+,` | Configuración |
| `Ctrl+K` / `Ctrl+Shift+K` | Buscador global |
| `Ctrl+B` | Barra lateral |
| `Ctrl+.` | Panel lateral (artefacto o panel de Código) |
| `Ctrl+Shift+F` / `D` / `B` | Archivos / Cambios / Navegador (modo Código) |
| `Ctrl+\` | Terminal (modo Código) |
| `Ctrl+F`, `F3`, `Shift+F3` | Buscar en la conversación |
| `Ctrl+;` (`Ctrl+ñ`) o `/btw` | Chat lateral (modo Código) |
| `Alt+clic` en la lista / `Ctrl+Alt+W` | Abrir en vista dividida / cerrarla |
| `Ctrl+W` | Cerrar el panel o la sesión de código abierta |
| `Ctrl+Shift+T` | Reabrir el último chat cerrado |
| `Ctrl+Alt+T` | Ventana rápida (configurable) |
| `Ctrl+Alt+Shift+O` / `Ctrl+Shift+O` | Abrir archivo / carpeta |
| `Ctrl+Shift+N` / `Alt+Shift+O` | Nueva sesión con la misma configuración / mover a una ventana nueva |
| `Ctrl+Tab` / `F6` | Cambiar entre recientes / pasar el foco de un área a otra |
| `Ctrl+U` / `Esc` | Subir archivos / detener la respuesta |
| `F11` / `F5` / `Ctrl+Shift+I` | Pantalla completa / recargar / herramientas de desarrollo |

## Datos y privacidad

Todo queda en `%APPDATA%\rusty\datos` (o `RUSTY_DATA_DIR` en desarrollo/pruebas):

- `ajustes.json` — ajustes, clave cifrada, ID de instalación, permisos MCP.
- `chats/<id>.json`, `adjuntos/`, `proyectos.json`, `artefactos.json`, `artefactos-datos/`, `artefactos-recuperados.json`, `duet.json`.
- `mcp.json` — conectores locales (`command`, `args`, `env`, `cwd`, `disabled`) y remotos (`url`, `type`, `headers`).
- `programadas.json`, `codigo.json`, `codigo/<id>.json` — tareas y sesiones de código (las importadas guardan `archivoCli` y `cliMtime` para refrescarse).
- `uso.json` — últimos límites del plan; `remoto.json` — preferencias de Control remoto.
- `claude-import.json` — registro de la importación de Claude: sesiones de Code ya vistas, archivos de export procesados y último resultado local/export.
- `comentarios.md` — comentarios escritos desde el menú del perfil; se guardan solo en este equipo (no se envían).
- `claude-export/<sesión>/` — ZIP y manifiestos crudos del export oficial de Claude, tal como se descargaron (incluidas las categorías que Clawst no muestra).

La importación **solo lee** datos de Claude en este equipo (`~/.claude`, `~/.claude.json`, `claude_desktop_config.json` y los ZIP de export en Descargas) y los copia a la carpeta de datos de Clawst; no envía nada a ningún servidor ni accede al correo. El ZIP del export oficial puede contener datos personales sensibles: se guarda en tu carpeta de datos y los chats/adjuntos importados quedan ahí.

El renderer corre con `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false` y sin acceso a Node; solo usa los canales enumerados en `src/preload.js`. Los artefactos se sirven en su propio esquema `artefacto://` con una CSP que solo deja cargar librerías, estilos y fuentes de `cdnjs.cloudflare.com`: no pueden hacer pedidos a ningún sitio. Los enlaces externos se abren en el navegador del sistema.

## Arquitectura (pensada para portar el núcleo a Rust)

```
src/
  main.js          proceso principal: ventanas, bandeja, atajos, tema, IPC de sistema
  preload.js       contrato expuesto a la interfaz (whitelist de canales)
  chats.js         IPC de chats/proyectos/artefactos + orquestación de conectores, código y tareas
  datos.js         persistencia JSON atómica y ajustes
  claude.js        API de Anthropic: streaming, historial, herramientas, artefactos
  mcp.js           conectores MCP: cliente stdio JSON-RPC propio + remotos HTTP/SSE con el SDK oficial (Conectores)
  codigo.js        modo Código: sesiones, permisos, archivos, terminal, Git, importación
  motor.js         ejecuta Claude Code con el SDK oficial
  arboles.js       worktrees de Git
  pr.js            pull requests con la CLI de GitHub
  entregas.js      seguimiento y automatización de pull requests
  navegador.js     herramientas para que Claude use el navegador del panel
  computadora.js   uso de la computadora en Windows
  chrome.js        detección de la extensión Claude en Chrome
  programadas.js   planificador local
  plugins.js       plugins, Skills y conectores de la cuenta, por Claude Code
  memoria.js       memoria traída de claude.ai: lo principal, índice y lectura
  galeria.js       ejemplos de Explorar (galeria/*.html)
  suscripcion.js   acceso por suscripción: SDK oficial de Claude Agent, estado/login, chat, artefactos MCP en proceso
  remoto.js        Control remoto: sesiones registradas, servidor, confianza del directorio, enlaces y registro
  vivas.js         terminales en vivo: detección, seguimiento, envío, Detener y permisos
  terminal.js      consolas de Windows: abre la de inicio de sesión y escribe en una ya abierta
  uso.js           límites del plan: consulta en vivo y eventos rate_limit_event
  claude-import.js importación de datos de Claude: migración local, export oficial ZIP y vigilancia de Descargas
  artefactos.js    esquema artefacto://, vistas aisladas, React y Mermaid, PDF
  artefactos-chat.js  versiones de cada artefacto a partir de los mensajes (Clawst y claude.ai)
  duet.js          Claude Duet: tareas, notas, recordatorios y cuándo escribe primero
  menu.js          menú nativo completo
  renderer/        interfaz vanilla ESM (sin framework): store, ui, conversation, composer,
                   artifacts, pages, code, remote, usage, devices, settings, search, sidebar, chat-list, rapida
scripts/           iniciar.mjs, electron-ruta.mjs, unidad.test.mjs, e2e.mjs (API falsa), e2e-suscripcion.mjs (prueba real) y dobles de prueba (API/MCP/CLI)
```

Para el futuro port a Rust, todo el estado y la lógica privilegiada viven en los módulos del proceso principal detrás de los canales IPC de `preload.js`; el renderer no necesita cambios si se conserva ese contrato. Ver también `C:\Users\usuario\Proyectos\claude` (Tertulia), el prototipo anterior en TypeScript que separa `AppCore` del envoltorio Electron.

## Capturas

| | |
| --- | --- |
| ![Chat](docs/capturas/02-chat-conversacion.png) | ![Artefacto](docs/capturas/03-artefacto.png) |
| ![Plugins](docs/capturas/04-conectores.png) | ![Programadas](docs/capturas/05-programadas.png) |
| ![Claude Duet](docs/capturas/06-duet.png) | ![Modo Código](docs/capturas/08-code-sesion.png) |
| ![Panel de archivos](docs/capturas/09-code-panel-archivos.png) | ![Tema claro](docs/capturas/12-chat-claro.png) |
| ![Uso en modo Código (popover)](docs/capturas/14-uso-popover.png) | ![Configuración → Uso](docs/capturas/14-uso-del-plan.png) |
| ![Configuración → Apariencia](docs/capturas/20-configuracion-apariencia.png) | ![Configuración → Cuenta (real)](docs/capturas/19-configuracion-cuenta-real.png) |
| ![Terminal en vivo, con un permiso pendiente](docs/capturas/13-terminal-en-vivo.png) | ![Explorar](docs/capturas/27-explorar.png) |
| ![Tu biblioteca en Claude](docs/capturas/26-biblioteca.png) | ![Tu biblioteca en Code](docs/capturas/28-biblioteca-code.png) |
| ![Control remoto](docs/capturas/13-control-remoto.png) | ![Configuración → Aplicación de escritorio](docs/capturas/15-configuracion-escritorio.png) |
| ![Uso real (popover)](docs/capturas/17-uso-popover-real.png) | ![Uso real (Configuración)](docs/capturas/18-configuracion-uso-real.png) |
| ![Modo incógnito](docs/capturas/21-incognito.png) | ![Conversación incógnita](docs/capturas/22-incognito-chat.png) |
| ![Menú del perfil (cerca)](docs/capturas/23-perfil-menu-cerca.png) | ![Menú del perfil (ventana)](docs/capturas/23-perfil-menu.png) |

## Límites conocidos frente a Claude Desktop oficial

- **Cuenta y nube**: el acceso por suscripción usa Claude Code (SDK oficial) y no el inicio de sesión web de Claude Desktop; no hay sincronización automática con claude.ai, Skills/Memory del servidor ni facturación/gestiones del plan. Los chats y proyectos de la nube se copian **a pedido** desde el export oficial de Claude (ZIP), que Anthropic envía por correo tras verificar la identidad. Es un cliente independiente que consume tu suscripción vía Claude Code o una clave de API.
- **Configuración y Uso:** la ventana copia la estructura y el aspecto de Claude Desktop, pero las secciones que dependen de la cuenta web (Cuenta/seguridad/dispositivos, Facturación y medios de pago, créditos promocionales, crédito de Claude Duet, restablecimientos y multiplicadores «2x», notificaciones push/correo, memoria de claude.ai) no tienen datos accesibles desde Claude Code: Clawst muestra lo que sí conoce (plan, sesión, límites de 5 h y semanal reales) y enlaza a claude.ai para el resto. No se inventan cifras ni se simulan toggles de cuenta.
- **Cowork**: no se replica la VM (`smol-bin.x64.vhdx`, `cowork-svc.exe`), ni sus sesiones, permisos, limpieza de disco o ejecución en segundo plano.
- **Tareas programadas**: locales y solo con la app abierta; sin ejecución en la nube. Avisan con una notificación de Windows si terminan o fallan.
- **Control remoto**: depende de que la computadora esté encendida y con internet; el servidor, además, de que Clawst esté abierto. Escribir en una terminal desde Clawst solo funciona en Windows. No lista las sesiones «Nube» de la app oficial.
- **MCP**: stdio y remotos HTTP/SSE, solo herramientas, con inicio de sesión OAuth en el navegador; sin recursos/prompts/sampling.
- **Incógnito**: replica la pantalla y el comportamiento local de la app oficial (marco claro, panel oscuro, sin historial ni búsqueda). La nota es la del original; Clawst garantiza que la sesión no se guarde en este equipo, pero no puede cambiar las políticas de retención/entrenamiento del lado de Anthropic.
- **Menú del perfil**: reproduce el menú oficial; «Crear perfil de Claude» crea un perfil local que se puede exportar como página (el público vive en claude.ai); «Idioma» ofrece español e inglés; «Enviar comentarios» guarda el texto en `datos/comentarios.md` en lugar de enviarlo; «Cerrar sesión» cierra la sesión de Claude Code compartida con las terminales del equipo (siempre pide confirmación).
- **Importación de Claude**: lo local (sesiones de Claude Code, instrucciones, conectores) se migra automáticamente; lo que vive en claude.ai (chats, proyectos, memoria, diseño, Claude Code en la nube, artefactos) solo llega con el export oficial. En el formato actual el export es un manifiesto con enlaces a ZIP por categoría: los enlaces están protegidos por Cloudflare y vencen en 24 h, así que hay que descargarlos desde un navegador con sesión en claude.ai (Clawst detecta e importa los archivos después). Las rutinas de Claude Code en la nube se guardan como documento de referencia y **no se activan**; de los artefactos publicados solo hay metadatos y enlaces; `feedback`, `reflections` y `light_metadata` (cuenta, facturación, historiales) solo se archivan. La «memoria» de Claude se importa como proyecto con documentos, no como memoria viva de Clawst; no se importan conectores gestionados en la nube ni Skills/Memory del servidor porque no están en el equipo ni en el export.
- **Navegador integrado**: aislado de Clawst y con cookies configurables; sin pestañas, descargas ni extensiones. No comparte tus sesiones iniciadas: para eso está Claude en Chrome.
- **Uso de la computadora**: solo Windows y la pantalla principal; no maneja aplicaciones abiertas como administrador. La aprobación vale mientras Clawst esté abierto.
- **Pull requests automáticos**: corrigen comprobaciones que fallan, no comentarios de revisión.
- **Voz**: TTS del sistema; dictado mediante `Win+H` (no hay reconocimiento de voz nativo en Electron).
- **Telemetría/registro de red**: no incluidos. El instalador no está firmado.
- **Menú**: se omitieron las entradas exclusivas de nube/Cowork (secciones, sesiones en espera, registro de red, restablecer datos de la app, etc.) en lugar de dejarlas como opciones muertas.
- **Fidelidad visual**: el chat y el modo Código mantienen el lenguaje del clon inspirado en la app oficial; la ventana de Configuración y el popover de Uso se reconstruyeron con la estructura, tipografía, tamaños y colores medidos de Claude Desktop 20.10192.1 (capturas y UIA), con los controles conectados a funciones reales.

## Auditoría de paridad con la app oficial

La comparación opción por opción está en la sección 18 de [AUDITORIA-CLAUDE.md](AUDITORIA-CLAUDE.md). Resumen: inventario del ASAR oficial (2.266 archivos; 2.601 textos en `es-ES`), observación en vivo con UIA de los modos Claude y Code (capturas en `docs/auditoria/`) y backlog priorizado. **Primera tanda aplicada:** pie Dispositivos en Claude / anillo en Code; barra lateral por modo como la oficial (Programadas solo en Code → Más; Claude Duet solo en Claude); botones «Crear proyecto» (+) y «Nuevo desde una plantilla» junto a Proyectos y Tu biblioteca; leyenda de título y fecha en las tarjetas de artefactos. **Pendiente en próximas rondas:** portada y opciones del compositor de Code («Empezar desde cero», «Local», modelo), título «Nueva sesión» en Code, diálogo «Nuevo proyecto» oficial y recorrido del resto de pantallas (Biblioteca, Proyectos, Explorar, Plugins, búsqueda, ventanas auxiliares).
