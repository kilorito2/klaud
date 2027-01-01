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

Hay ocho fondos listos: cuatro se mueven y cuatro son fijos. También podés usar **tu propia imagen, un GIF o un video**, y elegir cuánto se oscurece y cuánto se desenfoca para leer cómodo.

Con el fondo de lluvia, el agua se junta en charcos sobre el cuadro de escribir, y podés moverla con el mouse.

## Elegí tu letra

<img src="docs/readme/letras.webp" alt="Una respuesta que cambia entre las letras Clásica, Bloques, Libro, Consola y A mano" width="100%">

Seis estilos listos para usar: Clásica, Bloques, Libro, Consola, A mano y Fácil de leer. También podés usar cualquier fuente instalada en tu PC, y cambiar el tamaño, el color, la sombra y los espacios.

## Conocé a mini Claude

<img src="docs/readme/mini.webp" alt="Mini Claude se viste de mago, pirata, rockero, invierno, elegante y cumpleaños" width="100%">

Vive arriba del cuadro de escribir, en Code. Tiene **82 cosas para ponerse**, entre sombreros, bufandas, trajes, mascotas y efectos, y 10 conjuntos armados. También se puede vestir al azar. Si lo tocás, saluda, salta, baila o tira un corazón.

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

Para tenerla como una aplicación más, armá el instalador. Queda en `dist/personal`:

```powershell
npm run instalador
```

El instalador no está firmado, así que Windows puede mostrar un aviso antes de abrirlo.

---

<div align="center">
<sub>Klaud es un proyecto independiente. No es un producto de Anthropic ni está afiliado a la empresa.<br>Claude es una marca de Anthropic.</sub>
</div>
