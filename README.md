<div align="center">

<img src="docs/readme/portada.webp" alt="Mini Claude saluda y aparece el nombre Klaud" width="820">

# Klaud

**Tu Claude, a tu manera.**
Una app de escritorio para Windows que se ve como vos quieras.

[**▶ Ver el video completo**](docs/readme/klaud.mp4) · [Instalarla](#instalarla) · [Documentación técnica](docs/TECNICO.md)

</div>

> [!WARNING]
> **Klaud está en una fase temprana.** Puede tener errores y algunas cosas pueden no funcionar bien. Si algo falla, abrí un *issue* y contá qué estabas haciendo.

Lo de siempre ya lo conocés: chats, proyectos, artefactos y Code. Esto es lo nuevo.

## Poné el fondo que quieras

<img src="docs/readme/fondos.webp" alt="La misma conversación con los fondos Mundo de bloques, Aurora, Atardecer, Lluvia, Océano y Noche violeta" width="100%">

Hay ocho fondos listos: cuatro se mueven y cuatro son fijos.

Con el fondo de lluvia, el agua se junta en charcos sobre el cuadro de escribir, y podés moverla con el mouse.

### …o poné el tuyo

<img src="docs/readme/propio.webp" alt="Una foto de montañas, un dibujo de gatitos y un video se sueltan sobre la ventana y pasan a ser el fondo" width="100%">

Una foto de tus vacaciones, un dibujo, un GIF o **un video**: elegís el archivo y listo. Sirven PNG, JPG, WebP, AVIF, GIF, MP4 y WebM. Después ajustás cuánto se oscurece, cuánto se desenfoca y si llena la ventana, entra entero o se repite en mosaico.

## Elegí tu letra

<img src="docs/readme/letras.webp" alt="Una respuesta que cambia de letra: Clásica, Bloques, Libro, Consola, A mano, una de tu PC y una con tu color" width="100%">

Seis estilos listos para usar: Clásica, Bloques, Libro, Consola, A mano y Fácil de leer. ¿Ninguna es la tuya? Usá **cualquier fuente instalada en tu PC** y elegí vos el tamaño, el color, la sombra y los espacios.

## Conocé a mini Claude

<img src="docs/readme/mini.webp" alt="Mini Claude se viste de mago, pirata, rockero, invierno, elegante y cumpleaños, y después cambia de color" width="100%">

Vive arriba del cuadro de escribir, en Code. Tiene **82 cosas para ponerse**, entre sombreros, bufandas, trajes, mascotas y efectos, y 10 conjuntos armados. Mezclalas como quieras, elegí el color de él y el de su ropa, ponele un nombre o dejá que se vista al azar. Si lo tocás, saluda, salta, baila o tira un corazón.

Y cuando la cosa se pone incómoda…

<div align="center">
<img src="docs/readme/arbusto.webp" alt="Mini Claude retrocede despacio hasta desaparecer adentro de un arbusto, asoma los ojos y vuelve a salir" width="560">
</div>

## Y además

- **Tus terminales, en vivo.** Escribís `claude` en cualquier terminal y la sesión se abre sola en Klaud.
- **Velocímetro de tokens.** Muestra cuántos tokens por segundo está escribiendo Claude.
- **Filtros de sesiones.** Encontrá las activas, las que trabajan o las que te esperan.
- **Liviana.** Lo que se mueve se pausa cuando usás otra ventana.

## Instalarla

Necesitás Windows, [Node.js 24](https://nodejs.org) o más nuevo, y Claude Code con tu sesión iniciada. También sirve una clave de la API.

```powershell
npm install
npm start
```

Para tenerla como una aplicación más, armá el instalador. Queda en `dist/personal`, con el nombre `Instalar Klaud.exe`:

```powershell
npm run instalador
```

<img src="docs/readme/instalador.png" alt="La ventana del instalador: mini Claude vestido de mago sobre el fondo Mundo de bloques, con opciones para elegir su ropa, su color y el fondo de pantalla" width="720">

Ahí mismo vestís a mini Claude y elegís el fondo, y Klaud se abre con lo que elegiste. El instalador no está firmado, así que Windows puede mostrar un aviso antes de abrirlo.

---

<div align="center">
<sub>Klaud es un proyecto independiente. No es un producto de Anthropic ni está afiliado a la empresa.<br>Claude es una marca de Anthropic.</sub>
</div>
