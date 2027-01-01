// Perfil local: usuario, presentación, foto y artefactos elegidos. Se guarda en esta computadora y se
// puede exportar como una página suelta. El perfil público de claude.ai es otra cosa: vive en la
// cuenta de Anthropic y solo se crea allá.
const { app, dialog } = require('electron');
const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { armarPagina } = require('./artefactos');
const datos = require('./datos');
const idioma = require('./idioma');

const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function ver() {
  const perfil = datos.verPerfil();
  return { ...perfil, artefactos: perfil.artefactos.filter((id) => datos.artefactos.has(id)) };
}

// El nombre de la cuenta de Claude, que Claude Code ya guarda en esta computadora. Se copia una sola
// vez y solo donde no hay nada: lo que la persona escriba o borre después, queda.
function nombresDeCuenta() {
  let cuenta;
  try { cuenta = JSON.parse(readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).oauthAccount; } catch { /* sin Claude Code */ }
  return [cuenta?.fullName, cuenta?.displayName].map((valor) => (typeof valor === 'string' ? valor.trim() : ''));
}

function copiarDeCuenta() {
  if (datos.verPerfil().deCuenta) return;
  const [nombre, apodo] = nombresDeCuenta();
  if (!nombre && !apodo) return;
  const ajustes = datos.verAjustes();
  datos.cambiarAjustes({ ...(!ajustes.nombrePerfil && { nombrePerfil: nombre || apodo }), ...(!ajustes.apodo && { apodo: apodo || nombre }) });
  datos.guardarPerfil({ deCuenta: true });
}

async function elegirFoto(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: idioma.t('Elegir una foto'), properties: ['openFile'], filters: [{ name: idioma.t('Imágenes'), extensions: ['png', 'jpg', 'jpeg'] }],
  });
  if (canceled) return ver();
  return datos.guardarPerfil({ foto: await fs.readFile(filePaths[0]) });
}

// Página autónoma: cada artefacto va dentro de un marco aislado, sin acceso a la página.
function pagina(perfil, nombre) {
  const piezas = perfil.artefactos.map((id) => datos.artefactos.get(id)).map(({ titulo, tipo, contenido }) => {
    const cuerpo = ['html', 'svg', 'react', 'mermaid'].includes(tipo)
      ? `<iframe sandbox="allow-scripts" loading="lazy" title="${escapar(titulo)}" srcdoc="${escapar(armarPagina({ tipo, contenido }))}"></iframe>`
      : `<pre>${escapar(contenido)}</pre>`;
    return `<section><h2>${escapar(titulo)}</h2>${cuerpo}</section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapar(nombre)}</title>
<style>
:root{color-scheme:light dark}body{max-width:960px;margin:0 auto;padding:48px 20px;font:16px/1.55 system-ui,sans-serif}
header{display:flex;gap:20px;align-items:center;margin-bottom:40px}header img{width:88px;height:88px;border-radius:50%}
h1{margin:0;font-size:28px}header p{margin:4px 0 0}h2{font-size:18px}section{margin:0 0 36px}
iframe{width:100%;height:480px;border:1px solid #8885;border-radius:12px;background:#fff}
pre{max-height:480px;overflow:auto;padding:16px;border:1px solid #8885;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere}
</style></head><body>
<header>${perfil.foto ? `<img src="${perfil.foto}" alt="">` : ''}<div><h1>${escapar(nombre)}</h1><p>@${escapar(perfil.usuario)}</p><p>${escapar(perfil.presentacion)}</p></div></header>
<main>${piezas}</main>
</body></html>
`;
}

async function exportar(win) {
  const perfil = ver();
  if (!perfil.usuario) throw new Error('Primero creá tu perfil.');
  const nombre = datos.verAjustes().nombrePerfil || perfil.usuario;
  let destino = !app.isPackaged && process.env.RUSTY_GUARDAR_EN ? path.join(process.env.RUSTY_GUARDAR_EN, `${perfil.usuario}.html`) : null;
  if (!destino) {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('downloads'), `${perfil.usuario}.html`), filters: [{ name: 'Página web', extensions: ['html'] }],
    });
    if (canceled) return null;
    destino = filePath;
  }
  await fs.writeFile(destino, pagina(perfil, nombre), 'utf8');
  return destino;
}

module.exports = { nombresDeCuenta, copiarDeCuenta, ver, elegirFoto, exportar, guardar: (cambios) => datos.guardarPerfil({ ...cambios, foto: cambios?.foto === null ? null : undefined }), pagina };
