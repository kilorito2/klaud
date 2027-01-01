// Consolas de Windows: abrir una y escribir en otra que ya está abierta.
// Abre una consola visible de Windows con un comando interactivo. Con `detached` y
// `stdio: 'ignore'` PowerShell recibe NUL como entrada y se cierra al instante sin mostrar
// nada; `start` crea una consola nueva con entrada y salida propias.
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');

const comillas = (texto) => `'${String(texto).replace(/'/g, "''")}'`;

// Guion de PowerShell para ejecutar `exe` con `args` en `carpeta`.
function guion({ exe, args = [], carpeta }) {
  const orden = `& ${[exe, ...args].map(comillas).join(' ')}`;
  return carpeta ? `Set-Location -LiteralPath ${comillas(carpeta)}; ${orden}` : orden;
}

// `mantener` deja la consola abierta al terminar, para poder leer el resultado.
// En `env`, una clave con valor undefined se quita del entorno heredado.
function abrirTerminal({ exe, args = [], carpeta = null, env = {}, mantener = true }) {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('Abrir una terminal desde Clawst solo está disponible en Windows.'));
  }
  // El guion viaja codificado: ni las rutas ni los argumentos pasan por las comillas de cmd.
  const codificado = Buffer.from(guion({ exe, args, carpeta }), 'utf16le').toString('base64');
  const linea = `start "Claude Code" powershell.exe -NoLogo ${mantener ? '-NoExit ' : ''}-ExecutionPolicy Bypass -EncodedCommand ${codificado}`;
  return new Promise((resolve, reject) => {
    const cmd = process.env.ComSpec || path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    const hijo = spawn(cmd, ['/d', '/s', '/c', `"${linea}"`], {
      env: { ...process.env, ...env }, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true,
    });
    hijo.once('error', (error) => reject(new Error(`No se pudo abrir la terminal: ${error.message}`)));
    hijo.once('exit', (codigo) => (codigo === 0 ? resolve(true) : reject(new Error(`No se pudo abrir la terminal (código ${codigo}).`))));
  });
}

// Teclea en una consola ya abierta, como si se escribiera ahí. El texto va en tramos cortos de
// «pegado entre corchetes»: así los saltos de línea no envían el mensaje a medias ni se abren
// menús de autocompletado, y Claude Code lo recibe como texto escrito y no como un pegado largo.
const GUION_TECLAS = String.raw`$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Collections.Generic;
public static class Consola {
  [StructLayout(LayoutKind.Explicit, CharSet=CharSet.Unicode)] struct Registro {
    [FieldOffset(0)] public ushort Tipo; [FieldOffset(4)] public int Abajo; [FieldOffset(8)] public ushort Veces;
    [FieldOffset(10)] public ushort Virtual; [FieldOffset(12)] public ushort Escaneo; [FieldOffset(14)] public char Letra; [FieldOffset(16)] public uint Control; }
  [DllImport("kernel32", SetLastError=true)] static extern bool FreeConsole();
  [DllImport("kernel32", SetLastError=true)] static extern bool AttachConsole(uint pid);
  [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr CreateFileW(string n, uint a, uint s, IntPtr p, uint d, uint f, IntPtr t);
  [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool WriteConsoleInputW(IntPtr h, Registro[] r, uint n, out uint e);
  static IntPtr h;
  static void Mandar(string s, ushort vk, uint control = 0) { var l = new List<Registro>(); foreach (char c in s) foreach (int a in new[]{1,0}) l.Add(new Registro{Tipo=1,Abajo=a,Veces=1,Virtual=vk,Letra=c,Control=control});
    uint e; if (!WriteConsoleInputW(h, l.ToArray(), (uint)l.Count, out e) || e != l.Count) throw new Exception("escritura " + Marshal.GetLastWin32Error()); }
  public static void Escribir(uint pid, string texto, string tecla, bool apartar) { FreeConsole(); if (!AttachConsole(pid)) throw new Exception("consola " + Marshal.GetLastWin32Error());
    h = CreateFileW("CONIN$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero); if (h == new IntPtr(-1)) throw new Exception("entrada " + Marshal.GetLastWin32Error());
    if (apartar) { Mandar("\x13", 0x53, 8); System.Threading.Thread.Sleep(200); }
    if (texto != "") { for (int i = 0; i < texto.Length; ) { int n = Math.Min(200, texto.Length - i); int salto = texto.IndexOf('\n', i, n); if (salto >= 0) n = salto - i + 1; if (i + n < texto.Length && char.IsHighSurrogate(texto[i + n - 1])) n++;
      Mandar("\x1b[200~" + texto.Substring(i, n) + "\x1b[201~", 0); System.Threading.Thread.Sleep(40); i += n; } System.Threading.Thread.Sleep(250); }
    if (tecla == "enter") Mandar("\r", 13); if (tecla == "esc") Mandar("\x1b", 27); } }
'@
try { [Consola]::Escribir([uint32]$env:RUSTY_PID, [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("$env:RUSTY_TEXTO")), $env:RUSTY_TECLA, $env:RUSTY_APARTAR -eq '1'); exit 0 }
catch { [Console]::Error.WriteLine($_.Exception.GetBaseException().Message); exit 1 }`;

// `tecla`: 'enter' o 'esc', después del texto (si hay). `apartar` guarda antes (Ctrl+S) lo que
// haya a medio escribir en Claude Code, para no mezclarlo; él mismo lo restaura tras el envío.
function escribirEnConsola(pid, { texto = '', tecla = '', apartar = false }) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Escribir en una terminal abierta solo está disponible en Windows.'));
  const codificado = Buffer.from(GUION_TECLAS, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', codificado], {
      windowsHide: true, timeout: 30_000,
      env: { ...process.env, RUSTY_PID: String(pid), RUSTY_TEXTO: Buffer.from(texto, 'utf8').toString('base64'), RUSTY_TECLA: tecla, RUSTY_APARTAR: apartar ? '1' : '' },
    }, (error, _stdout, stderr) => {
      if (error) reject(new Error(`No se pudo escribir en la terminal: ${/^\w+ \d+$/m.exec(stderr)?.[0] ?? error.message.split('\n')[0].slice(0, 80)}`));
      else resolve(true);
    });
  });
}

module.exports = { abrirTerminal, escribirEnConsola, guion };
