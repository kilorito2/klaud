// Lo que se puede crear desde «Crear» y desde Tu biblioteca: cada plantilla escribe el pedido en un chat nuevo.
import { navigate } from './store.js';
import { $ } from './ui.js';

export const PLANTILLAS = [
  { id: 'documentos', label: 'Documentos', icon: 'archivo', color: 'azul', prompt: 'Crea un documento en un artefacto, con título, secciones y una buena jerarquía visual. Preguntame el tema y el tono antes de empezar.' },
  { id: 'diapositivas', label: 'Diapositivas', icon: 'diapositivas', color: 'naranja', prompt: 'Crea una presentación de diapositivas en un artefacto HTML, con portada, secciones y diapositivas navegables. Preguntame el tema y la audiencia.' },
  { id: 'hoja', label: 'Hoja de cálculo', icon: 'hoja', color: 'verde', prompt: 'Crea una hoja de cálculo en un artefacto HTML con columnas, filas, totales y fórmulas útiles. Preguntame qué datos quiero organizar.' },
  { id: 'diseno', label: 'Diseño', icon: 'paleta', color: 'violeta', prompt: 'Crea una propuesta de diseño visual en un artefacto HTML: una pantalla completa, moderna y responsive. Preguntame qué producto o marca es.' },
  { id: 'datos', label: 'Datos', icon: 'barras', color: 'rojo', prompt: 'Analiza datos y crea un panel visual en un artefacto HTML con gráficos y conclusiones. Preguntame qué datos voy a usar.' },
  { id: 'pizarra', label: 'Pizarra', icon: 'formas', color: 'rosa', prompt: 'Crea una pizarra interactiva en un artefacto HTML para organizar ideas con notas y conexiones. Preguntame sobre qué tema quiero trabajar.' },
  { id: '3d', label: '3D Builds Beta', icon: 'cubo', prompt: 'Crea una escena 3D interactiva en un artefacto HTML con Three.js. Preguntame qué objeto o escena quiero construir.' },
  { id: 'webflow', label: 'Webflow Home · Webflow', icon: 'web', prompt: 'Ayudame a diseñar la página de inicio de un sitio para Webflow: estructura, secciones, textos y estilo. Preguntame de qué negocio se trata.' },
  { id: 'weweb', label: 'WeWeb', icon: 'web', prompt: 'Ayudame a crear una página en WeWeb: estructura, componentes, textos y estilo. Preguntame de qué aplicación se trata.' },
];

export const PROPIA = { id: 'propia', label: 'Crea el tuyo', icon: 'codigo', color: 'gris', prompt: 'Quiero crear un artefacto propio. Preguntame qué página, herramienta o visualización necesito.' };

export function usarPlantilla({ prompt }) {
  navigate('home');
  const campo = $('#prompt-chat');
  campo.value = prompt;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  campo.focus();
}
