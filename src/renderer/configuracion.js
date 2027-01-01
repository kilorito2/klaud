// Lo que otras pantallas necesitan de Configuración sin cargarla: es la más grande y se trae recién al abrirla.
import { attempt } from './store.js';
import { toast } from './ui.js';

export async function openSettings(motivo, seccion) {
  try { (await import('./settings.js')).openSettings(motivo, seccion); } catch (error) { toast(error.message); }
}

export const IDIOMAS = [['es', 'Español'], ['en', 'English']];

export async function cambiarIdioma(idioma) {
  // Se recarga para volver a dibujar todo en el idioma nuevo.
  if ((await attempt('ajustes:cambiar', { idioma })) !== undefined) location.reload();
}

// Texto corto para avisar el resultado de una importación de Claude.
export function resumenImportacion(resultado) {
  if (!resultado) return '';
  const partesDeExport = (r) => {
    const partes = [];
    if (r.conversacionesNuevas > 0) partes.push(`${r.conversacionesNuevas} conversaciones`);
    else if (r.conversacionesActualizadas > 0) partes.push(`${r.conversacionesActualizadas} conversaciones actualizadas`);
    if (r.proyectosNuevos > 0) partes.push(`${r.proyectosNuevos} proyecto${r.proyectosNuevos === 1 ? '' : 's'}`);
    if (r.diseno?.chatsNuevos > 0) partes.push(`${r.diseno.chatsNuevos} chats de diseño`);
    if (r.nube?.sesionesNuevas > 0) partes.push(`${r.nube.sesionesNuevas} sesiones de Claude Code en la nube`);
    if (r.memorias?.documentos > 0) partes.push(`${r.memorias.documentos} archivos de memoria`);
    if (r.artefactos?.artefactos > 0) partes.push(`${r.artefactos.artefactos} artefactos publicados`);
    return partes;
  };
  if (resultado.tipo === 'export') {
    if (resultado.yaImportado) return `El export «${resultado.archivo}» ya se había importado.`;
    const partes = partesDeExport(resultado);
    if (partes.length === 0) {
      if (resultado.conversacionesExistentes > 0) return `El export «${resultado.archivo}» ya estaba importado.`;
      return (resultado.categorias?.length ?? 0) > 0
        ? `El archivo «${resultado.archivo}» se archivó en Clawst (${resultado.categorias.join(', ')}).`
        : `El export «${resultado.archivo}» no tenía conversaciones nuevas.`;
    }
    return `Importé ${partes.join(', ')} de Claude${resultado.conversaciones > 0 ? ` (${resultado.mensajes} mensajes)` : ''}.`;
  }
  if (resultado.tipo === 'export-lote') {
    const partes = [];
    if (resultado.conversacionesNuevas > 0) partes.push(`${resultado.conversacionesNuevas} conversaciones`);
    else if (resultado.conversacionesActualizadas > 0) partes.push(`${resultado.conversacionesActualizadas} conversaciones actualizadas`);
    if (resultado.proyectosNuevos > 0) partes.push(`${resultado.proyectosNuevos} proyecto${resultado.proyectosNuevos === 1 ? '' : 's'}`);
    if (resultado.disenoChats > 0) partes.push(`${resultado.disenoChats} chats de diseño`);
    if (resultado.nubeSesiones > 0) partes.push(`${resultado.nubeSesiones} sesiones de Claude Code en la nube`);
    if (resultado.memoriasDocumentos > 0) partes.push(`${resultado.memoriasDocumentos} archivos de memoria`);
    if (resultado.artefactos > 0) partes.push(`${resultado.artefactos} artefactos publicados`);
    return `Importé el export de Claude (${resultado.archivos} archivos)${partes.length ? `: ${partes.join(', ')}` : ''}.`;
  }
  if (resultado.tipo === 'manifiesto') {
    const faltan = resultado.faltantes?.length ?? 0;
    if (resultado.yaRegistrado) return '';
    return faltan > 0
      ? `Claude exportó un manifiesto con ${resultado.total} archivos. Faltan descargar ${faltan}: abrí los enlaces del export en tu navegador y dejalos en Descargas; Clawst los importa solos.`
      : `El manifiesto de export de Claude ya tiene sus ${resultado.total} archivos en Descargas; Clawst los está importando.`;
  }
  if (resultado.tipo === 'local') {
    const partes = [];
    if (resultado.sesiones > 0) partes.push(`${resultado.sesiones} sesiones de Claude Code`);
    if (resultado.conectores?.length > 0) partes.push(`${resultado.conectores.length} conector${resultado.conectores.length === 1 ? '' : 'es'}`);
    if (resultado.instrucciones) partes.push('tus instrucciones');
    return partes.length > 0 ? `Importé ${partes.join(', ')} de Claude.` : '';
  }
  return '';
}
