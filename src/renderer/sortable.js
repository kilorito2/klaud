// Lista que se reordena arrastrando sus filas (o con las flechas, desde .grip).
// Los elementos sin data-id, como el separador, no se arrastran pero sí se cruzan.

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function slideFrom(element, offset) {
  if (!offset || reducedMotion.matches) return;
  element.animate([{ transform: `translateY(${offset}px)` }, { transform: 'none' }], {
    duration: 200,
    easing: EASE_OUT,
  });
}

// Pasa al vecino del otro lado de la fila. Se mueve el vecino, y no la fila, para
// que ella no pierda ni el puntero ni el foco.
function swap(row, neighbor, direction) {
  const before = neighbor.getBoundingClientRect().top;
  for (const animation of neighbor.getAnimations()) animation.cancel();
  if (direction < 0) row.after(neighbor);
  else row.before(neighbor);
  slideFrom(neighbor, before - neighbor.getBoundingClientRect().top);
}

export function makeSortable(list, onChange) {
  let drag = null;

  list.addEventListener('pointerdown', (event) => {
    const row = event.target.closest('[data-id]');
    if (!row || event.button !== 0 || drag) return;
    drag = { row, grab: event.clientY - row.getBoundingClientRect().top, offset: 0 };
    row.setPointerCapture(event.pointerId);
    row.classList.add('dragging');
  });

  list.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const { row, grab } = drag;
    const height = row.offsetHeight;
    const pointer = event.clientY - list.getBoundingClientRect().top - grab;
    const top = Math.max(0, Math.min(list.offsetHeight - height, pointer));
    const middle = (element) => element.offsetTop + element.offsetHeight / 2;

    let neighbor;
    while ((neighbor = row.previousElementSibling) && top < middle(neighbor)) swap(row, neighbor, -1);
    while ((neighbor = row.nextElementSibling) && top + height > middle(neighbor)) swap(row, neighbor, 1);

    drag.offset = top - row.offsetTop;
    row.style.transform = `translateY(${drag.offset}px)`;
  });

  // Llega tanto al soltar como si el sistema interrumpe el arrastre.
  list.addEventListener('lostpointercapture', () => {
    if (!drag) return;
    const { row, offset } = drag;
    drag = null;
    row.classList.remove('dragging');
    row.style.transform = '';
    slideFrom(row, offset);
    onChange();
  });

  list.addEventListener('keydown', (event) => {
    const direction = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    const row = event.target.closest('[data-id]');
    if (!direction || !row || drag) return;
    event.preventDefault();
    const neighbor = direction < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (!neighbor) return;
    swap(row, neighbor, direction);
    row.scrollIntoView({ block: 'nearest' });
    onChange();
  });
}
