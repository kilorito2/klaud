// Ventana rápida: escribe una pregunta, se crea un chat nuevo y se abre en la ventana principal.
import { fijarIdioma } from './idioma.js';

const campo = document.querySelector('#quick-text');
const estado = document.querySelector('#quick-status');
const enviar = document.querySelector('#quick-send');
const abrir = document.querySelector('#quick-open');

const mostrarEstado = (texto, tipo = '') => {
  estado.textContent = texto;
  estado.dataset.kind = tipo;
};

async function enviarPregunta() {
  const texto = campo.value.trim();
  if (!texto || enviar.disabled) return;
  if (!window.rusty) {
    mostrarEstado('Clawst todavía se está iniciando…', 'error');
    return;
  }
  enviar.disabled = true;
  mostrarEstado('Enviando…');
  try {
    const { resultado, error } = await window.rusty.pedir('chat:enviar', { texto });
    if (error) {
      mostrarEstado(error, 'error');
      return;
    }
    if (resultado?.faltaClave) {
      mostrarEstado('Falta acceso: inicia sesión en Claude Code o guarda una clave de la API.', 'error');
      abrir.hidden = false;
      return;
    }
    const id = resultado?.chat?.id;
    campo.value = '';
    mostrarEstado('');
    await window.rusty.pedir('rapida:cerrar');
    if (id) await window.rusty.pedir('ventana:principal', { chatId: id });
  } catch (fallo) {
    mostrarEstado(fallo?.message ?? 'No se pudo enviar.', 'error');
  } finally {
    enviar.disabled = false;
  }
}

enviar.addEventListener('click', enviarPregunta);
campo.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    enviarPregunta();
  }
  if (event.key === 'Escape') window.rusty?.pedir('rapida:cerrar');
});
abrir.addEventListener('click', () => window.rusty?.pedir('ventana:principal', { configuracion: true }));
window.addEventListener('focus', () => campo.focus());
campo.focus();

// Al final: los botones ya responden mientras se carga el idioma.
const opciones = new URLSearchParams(location.search);
fijarIdioma(opciones.get('idioma') ?? 'es', { marcaPropia: opciones.get('marca') === 'propia' });
