<div align="center">

<img src="docs/readme/cover.webp" alt="Mini Claude waves and the name Klaud appears" width="820">

# Klaud

**Your Claude, your way.**
A desktop app for Windows that looks the way you want.

[**▶ Watch the full video**](docs/readme/klaud.mp4) · [**Download the alpha**](https://github.com/kilorito2/klaud/releases/tag/v0.1.0-alpha.3) · [Technical docs](docs/TECHNICAL.md)

</div>

> [!WARNING]
> **Klaud is at an early stage.** It may have bugs, and some things may not work well. If something breaks, open an issue and tell us what you were doing.

You already know the basics: chats, projects, artifacts and Code. This is what's new.

## Pick any wallpaper

<img src="docs/readme/wallpapers.webp" alt="The same conversation with the Block world, Aurora, Sunset, Rain, Ocean and Violet night wallpapers" width="100%">

Eight wallpapers are included: four move and four stand still.

With the Rain wallpaper, water gathers in puddles on top of the message box, and you can splash it with your mouse.

### …or use your own

<img src="docs/readme/your-own.webp" alt="A mountain photo, a kitten drawing and a video are dropped on the window and become the wallpaper" width="100%">

A vacation photo, a drawing, a GIF or **a video**: choose the file and you're done. PNG, JPG, WebP, AVIF, GIF, MP4 and WebM all work. Then set how dark and how blurry it gets, and whether it fills the window, fits inside it or repeats as tiles.

## Choose your font

<img src="docs/readme/fonts.webp" alt="A reply changes font: Classic, Blocks, Book, Console, By hand, one from your PC and one in your color" width="100%">

Six styles are ready to use: Classic, Blocks, Book, Console, By hand and Easy to read. None of them feels like you? Use **any font installed on your PC**, and set the size, color, shadow and spacing yourself.

## Meet mini Claude

<img src="docs/readme/mini.webp" alt="Mini Claude dresses up as a wizard, pirate, rocker, for winter, fancy and for a birthday, then changes color" width="100%">

Mini Claude lives above the message box, in Code. There are **82 things to wear**, including hats, scarves, outfits, pets and effects, plus 10 ready-made outfits. Mix them as you like, pick colors for the body and the clothes, choose a name, or let chance decide. Tap it and it waves, jumps, dances or throws you a heart.

And when things get awkward…

<div align="center">
<img src="docs/readme/bush.webp" alt="Mini Claude slowly backs into a bush until it disappears, peeks out and comes back" width="560">
</div>

## Also new

- **Your terminals, live.** Type `claude` in any terminal and the session opens in Klaud by itself.
- **Token speedometer.** See how many tokens per second Claude is writing.
- **Session filters.** Find the sessions that are active, working or waiting for you.
- **Light.** Moving things pause while you use another window.

## Download

**[Get v0.1.0-alpha.3 for Windows](https://github.com/kilorito2/klaud/releases/tag/v0.1.0-alpha.3)**

It works with your **Claude subscription** (Pro or Max), through [Claude Code](https://claude.com/claude-code) installed and signed in on your PC. An **Anthropic API key** works too, billed separately.

> [!NOTE]
> Anthropic has not approved this way of using a subscription, and its [terms](https://code.claude.com/docs/en/legal-and-compliance) restrict it in third-party apps. Use it with your plan at your own risk, or use an API key.

The installer isn't signed, so Windows may show a warning before opening it.

<img src="docs/readme/installer.png" alt="The installer window: mini Claude dressed as a wizard over the Block world wallpaper, with options for its outfit, its color and the wallpaper" width="720">

Dress up mini Claude and pick a wallpaper right there, and Klaud opens with your choices.

## Build it yourself

You need Windows and [Node.js 24](https://nodejs.org) or newer.

```powershell
npm install
npm start
```

To have it as a regular app, build the installer. It ends up in `dist/personal` as `Instalar Klaud.exe`:

```powershell
npm run instalador
```

If nothing happens when you open it, copy it to your Downloads folder and open it from there.

**Language:** Klaud starts in Spanish and is also available in English. To switch, click your profile at the bottom left, then **Idioma → English**.

---

<div align="center">
<sub>Klaud is an independent project. It is not an Anthropic product and is not affiliated with Anthropic.<br>Claude is a trademark of Anthropic.</sub>
</div>
