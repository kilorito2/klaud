# Klaud: technical docs

Klaud is an Electron desktop client for Windows. It works with a **Claude subscription** through your signed-in Claude Code and the official Claude Agent SDK, or with an **Anthropic API key**.

This is the working reference for Klaud.

## Requirements

- **Node.js 24 or newer**, then `npm install`.
- **Claude Code**, installed and signed in with a Pro or Max plan. This is the main way in. Check it with `claude auth status`. Klaud looks in `%USERPROFILE%\.local\bin\claude.exe`, then in `PATH`.
- **An Anthropic API key** (optional) as an alternative. It is encrypted with your Windows account and never reaches the interface.
- **Git** (optional) for changes and worktrees, and the **GitHub CLI** (`gh`) for pull requests.

## Running it

```powershell
npm install
npm start
```

`npm start` runs `scripts/iniciar.mjs`. It clears `ELECTRON_RUN_AS_NODE` and uses the copy of Electron in `%LOCALAPPDATA%\rusty-runtime\electron` if there is one. Set `RUSTY_ELECTRON_EXE` to force another.

The app was called Rusty at first, so many internal names still say `rusty`. They stay that way to keep existing data working.

## Installer and updates

```powershell
npm run instalador                                          # personal edition, in dist/personal
npm run instalador -- --version=0.2.0 --origen=D:\Klaud     # with a version and the place you will publish to
npm run instalador -- personal --publica                     # the one on the Releases page
npm run instalador -- distribuible --origen=https://example.com/klaud
```

| File | What it is for |
| --- | --- |
| `Instalar Klaud.exe` | The one people open: a window where you dress up mini Claude and pick a wallpaper |
| `rusty-Setup-<version>.exe` | The silent installer inside it, also used for updates |
| `actualizacion.json` | Announces the version to installed copies |

- To publish a version, copy the last two to the **origin**, a folder or an `https` address. Installed copies check it every six hours, verify the SHA-512 hash and tell you. They never install anything unless you ask.
- It installs for your user only, without administrator rights. Uninstalling does **not** delete your chats.
- It is **not signed**, so Windows may show "Windows protected your PC".
- The window is a small WPF program (`scripts/instalador/ventana/`), compiled with the .NET Framework compiler that comes with Windows. Its choices go to `eleccion-instalador.json`; Klaud validates them, applies them once and deletes the file.
- The installed personal edition starts with Windows unless you turn that off, either in the installer or in Settings → Desktop app.

**Two editions.** *Personal* uses your Claude Code. The download on GitHub is *personal* built with `--publica`, which leaves out the claude.ai pages (Explore and Duet) that ask you to sign in inside the app. *Distribuible* only works with an API key, has its own name, icon and data folder (`%APPDATA%\Klaud API`), and leaves out the claude.ai account, plan usage and Remote Control. Anthropic does not allow third-party products to offer Claude.ai sign-in, or to route requests through their users' plans, without its approval: *distribuible* is the edition that follows that rule. To try it in development: `$env:RUSTY_VARIANTE='distribuible'; npm start`.

## Access: subscription or API key

The default is **Automatic**: the subscription if Claude Code is signed in, otherwise the API key. Change it in Settings → Account.

With the subscription, Klaud runs your own Claude Code through `@anthropic-ai/claude-agent-sdk`. It does not read claude.ai cookies, use private endpoints or handle your OAuth token. API key variables are removed from the environment first, so usage counts against your plan. Chats run in an empty folder, without loading your projects' `CLAUDE.md`, hooks or plugins.

| | Subscription | API key |
| --- | --- | --- |
| Web search and page reading | Claude Code's tools | Anthropic's server tools |
| Running code | Isolated JavaScript interpreter, no files or network | Anthropic's code sandbox |
| Artifacts, MCP connectors, attachments | Yes | Yes |
| Account connectors and Skills in chats | Yes | No |
| Code mode | Yes | In the *distribuible* edition; the personal one always uses Claude Code's own sign-in |

## Features

### Look and feel

Everything is in **Settings → Appearance**: theme, text width, zoom, wallpapers, fonts, code themes and mini Claude.

- **Wallpapers:** eight included, or your own PNG, JPG, WebP, AVIF, GIF, MP4 or WebM. Klaud keeps its own copy of the file.
- **Saving power:** animations pause while another window is in front, and with reduced motion turned on.

### Chat

- Streaming replies, collapsible thinking, citations, tables and sanitized Markdown.
- Images, PDFs and text files: paste them, drop them or pick them.
- Projects, temporary and incognito chats, global search (`Ctrl+K`) and search inside a conversation (`Ctrl+F`).
- **Artifacts:** HTML, React, SVG, Mermaid, Markdown and code, with up to 30 versions each, manual editing and PDF export. They run isolated and cannot make network requests.
- **Memory:** brought in from the official claude.ai export. It is a copy, not a live link.

### Code

- Sessions run on your Claude Code through the official SDK, in the folder you choose, with the same permission modes.
- Side panel with Git changes, files, a browser and a real terminal (`node-pty` and `xterm`).
- **Worktrees:** a session can work on its own copy of the repository. A branch with new commits is never deleted.
- **Pull requests:** Klaud shows what will be published and waits for your confirmation. The automations all start turned off.
- **SSH:** run sessions on a Linux or macOS machine. Klaud uses Windows' `ssh` and your keys, and stores no passwords.
- **Computer use** (Windows, off by default): Claude only controls apps you approve in that session. Press `Esc` to stop it.
- **Context and speed:** how full the context is, and how many tokens per second Claude writes. A `~` means it is an estimate.

### Live terminals and Remote Control

- Type `claude` in any terminal and Klaud opens the session in a second or two, as long as it is open or in the tray.
- It is the **same session**, not a copy. What you send from Klaud is typed into that terminal, and you can stop it or answer permissions from either side.
- If a menu is open in the terminal, Klaud does not type, so it never picks an option by mistake.
- This works on Windows only. Klaud cannot type into a terminal opened as administrator unless Klaud is too.
- Klaud can also run `claude remote-control` servers, so you can reach your folders from claude.ai/code or your phone.

### Connectors and plugins

- **MCP connectors:** local (stdio) and remote (HTTP or SSE, with OAuth sign-in in the browser). Only tools are supported, not resources, prompts or sampling.
- They live in `mcp.json`, in the same format as `claude_desktop_config.json`:

  ```json
  { "mcpServers": {
      "my-server": { "command": "node", "args": ["server.js"] },
      "remote": { "type": "http", "url": "https://example.com/mcp" }
  } }
  ```

- Each tool can require approval, always be allowed or be blocked.
- Plugins and Skills come from the real Claude Code catalog.

### Scheduled tasks and Claude Duet

- Scheduled tasks run only while Klaud is open or in the tray. Overdue ones run once when it opens.
- Claude Duet here is a **local version**. It shares nothing with Anthropic's Duet, and it starts turned off.

### Plan usage

The 5-hour and weekly limits come from Claude Code, the same ones as `/usage`. Checking them uses no quota. If a check fails, Klaud says so instead of showing an old number.

### Bringing your data

The first time it opens, Klaud asks whether to import your Claude Code sessions, connectors, instructions and the official claude.ai export. Nothing is imported until you answer, and importing again does not create duplicates.

## Shortcuts

Change any of them in Settings → Desktop app → Keyboard shortcuts.

| Shortcut | Action |
| --- | --- |
| `Ctrl+N` | New chat |
| `Ctrl+K` | Global search |
| `Ctrl+,` | Settings |
| `Ctrl+B` / `Ctrl+.` | Sidebar / side panel |
| `Ctrl+F` | Search in the conversation |
| `Ctrl+;` or `/btw` | Side chat (Code) |
| `Alt+click` / `Ctrl+Alt+W` | Open in split view / close it |
| `Ctrl+Shift+T` | Reopen the last closed chat |
| `Ctrl+Alt+T` | Quick window, from anywhere |
| `Esc` | Stop the reply |

## Data and privacy

Everything is stored in `%APPDATA%\rusty\datos`: settings, chats, attachments, projects, artifacts, tasks and Code sessions. In development, `RUSTY_DATA_DIR` points to another folder.

- Klaud has no telemetry. What you send goes to Claude, and to the connectors and sites you use.
- The interface runs with `contextIsolation`, `sandbox` and no access to Node. It can only use the channels listed in `src/preload.js`.
- Artifacts are served from their own `artefacto://` scheme. They can load libraries, styles and fonts from `cdnjs.cloudflare.com` and nothing else.
- The raw claude.ai export is kept in your data folder and may contain sensitive personal data.

## Tests

```powershell
npm run unidad                                      # fast checks, without opening the app
npm run e2e -- .e2e-run-new                         # the whole app; the folder must not exist
npm run e2e:opciones -- .e2e-run-options            # settings and options
npm run e2e:suscripcion -- .e2e-subscription        # real test: uses a little of your plan
```

Except for the last one, they use a temporary data folder and fake versions of the API, Claude Code, MCP servers, `gh` and `ssh`. `E2E_PARTE` runs a single part of `e2e:opciones`.

## Architecture

```
src/
  main.js          main process: windows, tray, shortcuts, theme
  preload.js       the channels the interface can use
  datos.js         JSON storage and settings
  chats.js         chats, projects and artifacts
  claude.js        Anthropic API
  suscripcion.js   subscription access through the Claude Agent SDK
  codigo.js        Code mode; motor.js runs Claude Code
  vivas.js         live terminals; remoto.js, Remote Control
  mcp.js           MCP connectors; plugins.js, plugins and Skills
  arboles.js       worktrees; pr.js and entregas.js, pull requests
  navegador.js     the panel's browser; computadora.js, computer use
  duet.js          Claude Duet; programadas.js, scheduled tasks
  uso.js           plan limits
  renderer/        the interface: plain ES modules, no framework
scripts/           start, installer and tests
```

## Known limits

- No live sync with claude.ai: cloud chats, projects and memory arrive only through the official export.
- No Cowork, cloud sessions or cloud scheduled tasks.
- Publishing or sharing artifacts with a link is not available.
- Account-only figures, such as promotional credits, are not available. Klaud links to claude.ai instead of making them up.
- Claude Code does not offer its command sandbox on Windows yet, so Klaud does not let you turn it on.
- Computer use works only on the main screen.
