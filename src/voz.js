// Aprobar por voz: escucha unas pocas palabras con el reconocimiento de Windows, en esta computadora,
// mientras hay un permiso en pantalla. No guarda ni manda audio.
const { app } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const LIMITE = 60; // segundos escuchando por pedido
const PALABRAS = {
  es: { si: ['sí', 'permitir', 'permitilo', 'aprobar'], no: ['no', 'rechazar', 'denegar', 'cancelar'] },
  en: { si: ['yes', 'allow', 'allow it', 'approve'], no: ['no', 'reject', 'deny', 'cancel'] },
};

const GUION = String.raw`$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
function Decir($d) { [Console]::Out.WriteLine((ConvertTo-Json -Compress $d)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.SpeechRecognition.SpeechRecognizer, Windows.Media.SpeechRecognition, ContentType = WindowsRuntime]
  $null = [Windows.Media.SpeechRecognition.SpeechRecognitionListConstraint, Windows.Media.SpeechRecognition, ContentType = WindowsRuntime]
  $null = [Windows.Media.SpeechRecognition.ISpeechRecognitionConstraint, Windows.Media.SpeechRecognition, ContentType = WindowsRuntime]
  $tarea = ([WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1' })[0]
  function Esperar($operacion, $tipo) { $t = $tarea.MakeGenericMethod($tipo).Invoke($null, @($operacion)); $t.Wait(); $t.Result }
  $p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:RUSTY_PALABRAS)) | ConvertFrom-Json
  $idioma = [Windows.Media.SpeechRecognition.SpeechRecognizer]::SupportedGrammarLanguages | Where-Object { $_.LanguageTag -like ($p.idioma + '*') } | Select-Object -First 1
  if ($null -eq $idioma) { Decir @{ error = 'idioma' }; exit 2 }
  $r = [Windows.Media.SpeechRecognition.SpeechRecognizer]::new($idioma)
  # La lista es un objeto de Windows: PowerShell no le ve los métodos, así que se llama por su interfaz.
  $agregar = [Collections.Generic.ICollection[Windows.Media.SpeechRecognition.ISpeechRecognitionConstraint]].GetMethod('Add')
  foreach ($marca in 'si', 'no') { $null = $agregar.Invoke($r.Constraints, @([Windows.Media.SpeechRecognition.SpeechRecognitionListConstraint]::new([string[]]$p.$marca, $marca))) }
  $c = Esperar ($r.CompileConstraintsAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionCompilationResult])
  if ($c.Status -ne 0) { Decir @{ error = "compilar: $($c.Status)" }; exit 3 }
  Decir @{ listo = $true }
  $fin = (Get-Date).AddSeconds($p.limite)
  while ((Get-Date) -lt $fin) {
    $x = Esperar ($r.RecognizeAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionResult])
    if ($x.Status -eq 0 -and $null -ne $x.Constraint) { Decir @{ texto = $x.Text; marca = $x.Constraint.Tag; confianza = [int]$x.Confidence } }
    elseif ("$($x.Status)" -in 'AudioQualityFailure', 'Unknown', 'TimeoutExceeded', 'PauseLimitExceeded') { Start-Sleep -Milliseconds 300 } # silencio o ruido: se sigue escuchando
    elseif ($x.Status -ne 0) { Decir @{ error = "$($x.Status)" }; exit 4 }
  }
  Decir @{ fin = $true }
} catch { Decir @{ error = $_.Exception.GetBaseException().Message }; exit 1 }`;

let actual = null; // { id, alOir, parar }

// Un «sí» corto se confunde más fácil: tiene que oírse con claridad. Para rechazar alcanza con menos.
function decidir({ texto, marca, confianza }) {
  if (marca === 'no') return confianza <= 2 ? 'no' : null;
  if (marca !== 'si') return null;
  return confianza === 0 || (confianza === 1 && String(texto).length > 4) ? 'si' : null;
}

function explicar(error) {
  if (/idioma/.test(error)) return 'Windows no tiene el reconocimiento de voz de este idioma. Se agrega en Configuración → Hora e idioma → Voz.';
  if (/denied|0x80070005|MicrophoneUnavailable|denegado/i.test(error)) return 'Windows no deja usar el micrófono. Revisalo en Configuración → Privacidad → Micrófono.';
  return 'No se pudo escuchar. Respondé con los botones.';
}

// Con `id`, solo si es esa la escucha que sigue.
function parar(id) {
  const previo = actual;
  if (id !== undefined && previo?.id !== id) return;
  actual = null;
  previo?.parar();
}

// `alOir` recibe { listo }, { decision: 'si' | 'no', texto }, { fin } o { error }.
function escuchar({ id, idioma = 'es', alOir }) {
  const previa = actual;
  parar();
  previa?.alOir({ fin: true });
  const palabras = PALABRAS[idioma] ?? PALABRAS.es;
  const este = { id, alOir, parar: () => {} };
  actual = este;
  const recibir = (dato) => {
    if (actual !== este) return;
    if (dato.error) { parar(); alOir({ error: explicar(dato.error) }); return; }
    if (dato.fin) { parar(); alOir({ fin: true }); return; }
    if (dato.listo) { alOir({ listo: true }); return; }
    const decision = decidir(dato);
    if (decision) { parar(); alOir({ decision, texto: dato.texto }); }
  };
  // Las pruebas escriben en un archivo lo que «se oyó».
  if (!app.isPackaged && process.env.RUSTY_VOZ_ARCHIVO) {
    fs.rmSync(process.env.RUSTY_VOZ_ARCHIVO, { force: true });
    const reloj = setInterval(() => { try { for (const linea of fs.readFileSync(process.env.RUSTY_VOZ_ARCHIVO, 'utf8').trim().split('\n')) recibir(JSON.parse(linea)); fs.rmSync(process.env.RUSTY_VOZ_ARCHIVO, { force: true }); } catch { /* nada todavía */ } }, 50);
    este.parar = () => clearInterval(reloj);
    setTimeout(() => recibir({ listo: true }), 20);
    return true;
  }
  if (process.platform !== 'win32') throw new Error('Aprobar por voz usa el reconocimiento de voz de Windows.');
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const proceso = spawn(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(GUION, 'utf16le').toString('base64')], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, RUSTY_PALABRAS: Buffer.from(JSON.stringify({ idioma: PALABRAS[idioma] ? idioma : 'es', limite: LIMITE, ...palabras })).toString('base64') },
  });
  este.parar = () => proceso.kill();
  let resto = '';
  proceso.stdout.setEncoding('utf8');
  proceso.stdout.on('data', (trozo) => {
    const lineas = (resto + trozo).split('\n');
    resto = lineas.pop();
    for (const linea of lineas) { try { recibir(JSON.parse(linea)); } catch { /* otra salida */ } }
  });
  proceso.on('error', (error) => recibir({ error: error.message }));
  proceso.on('exit', () => recibir({ fin: true }));
  return true;
}

module.exports = { escuchar, parar, decidir, PALABRAS };
