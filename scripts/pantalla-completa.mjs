// Programa de pantalla completa para las pruebas de la terminal, a la manera de vim.
const pintar = (tecla = '') => process.stdout.write(`\x1b[2J\x1b[H\x1b[7m EDITOR DE PRUEBA \x1b[0m\r\n\x1b[38;2;217;119;87mcolumnas: ${process.stdout.columns}\x1b[0m\r\ntecla: ${tecla}\x1b[${process.stdout.rows};1H-- q para salir --`);
process.stdout.write('\x1b[?1049h');
process.stdin.setRawMode(true);
process.stdin.on('data', (datos) => {
  const tecla = datos.toString();
  if (tecla === 'q') { process.stdout.write('\x1b[?1049l'); process.exit(0); }
  pintar(tecla.endsWith('B') ? 'abajo' : tecla);
});
process.stdout.on('resize', () => pintar());
pintar();
