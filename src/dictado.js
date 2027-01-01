// Dictado: abre el de Windows (el de Windows + H), que escribe donde está el cursor. Electron no
// trae reconocimiento de voz propio.
const { app } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const GUION = `
Add-Type -Namespace Clawst -Name Teclado -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte tecla, byte codigo, uint accion, UIntPtr extra);'
foreach ($paso in @(@(0x5B,0),@(0x48,0),@(0x48,2),@(0x5B,2))) { [Clawst.Teclado]::keybd_event($paso[0], 0, $paso[1], [UIntPtr]::Zero) }
`;

function iniciar() {
  // Las pruebas lo anotan: apretar Windows + H de verdad afectaría a quien usa la computadora.
  if (!app.isPackaged && process.env.RUSTY_DICTADO_ARCHIVO) {
    fs.appendFileSync(process.env.RUSTY_DICTADO_ARCHIVO, 'dictado\n');
    return Promise.resolve(true);
  }
  if (process.platform !== 'win32') return Promise.reject(new Error('El dictado usa el reconocimiento de voz de Windows.'));
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve, reject) => {
    execFile(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(GUION, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 10_000 },
      (error) => (error ? reject(new Error('No se pudo abrir el dictado. Presioná Windows + H en el cuadro de texto.')) : resolve(true)));
  });
}

module.exports = { iniciar };
