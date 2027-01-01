// La señal que queda a la vista mientras se graba una Skill.
import { fijarIdioma, t } from './idioma.js';

const estado = document.querySelector('#estado');
const pintar = ({ pasos, tope }) => { estado.textContent = t(`Grabando · ${pasos} de ${tope} pasos`); };
const { ajustes } = (await window.rusty.pedir('datos:todo')).resultado;
await fijarIdioma(ajustes.idioma);
document.querySelector('#terminar').textContent = t('Terminar');
window.rusty.alGrabar(pintar);
pintar((await window.rusty.pedir('skill:grabar', { accion: 'ver' })).resultado);
document.querySelector('#terminar').addEventListener('click', () => window.rusty.pedir('skill:grabar', { accion: 'terminar' }));
