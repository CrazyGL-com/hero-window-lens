<sub>*Hero made by [@ybouane](https://x.com/ybouane).*</sub>
<p align="center">
  <img src="https://crazygl.com/heroes/hero-window-lens/banner-full.png" alt="Window Lens" width="640">
</p>

# @crazygl/hero-window-lens

A draggable OS-style window is a sharp 'lens' over an image or video: crisp inside the window, processed outside — pixelate, blur, black-&-white dither, ASCII, or none. Use a separate custom image for the processed outside region, and pick any of four chrome styles (classic Mac, modern Mac, Windows XP, Windows 95).

## Demo
[Window Lens](https://crazygl.com/hero/window-lens)

## Install

```bash
npm install @crazygl/hero-window-lens
```

## Usage

```tsx
import WindowLens from '@crazygl/hero-window-lens';

export default function Hero() {
  return (
    <WindowLens
      image="https://crazygl.com/samples/hands.avif"
      effect="pixelate"
      windowType="mac-old"
      windowTitle="my window"
    />
  );
}
```

## Customise

- **Source** — `image` (image or MP4/WebM video; sharp inside, processed outside), `useOuterImage` / `outerImage` for a separate processed-region image.
- **Outside effect** — `effect` (pixelate / blur / dither / ascii / none) plus `cellSize`, `blurAmount`, `ditherFg` / `ditherBg`, `asciiChars` / `asciiFg` / `asciiBg`.
- **Window** — `windowType` (Classic Mac, Modern Mac, Windows XP, Windows 95), `windowTitle`, `windowWidth`, `windowAspect`, `draggable`.

## Best for

- Developer-tool, design-tool, and creative-software landing pages.
- Retro / nostalgia-themed brands and portfolio sites.
- Interactive "before/after" or reveal moments where dragging is the point.



This hero is part of [CrazyGL](https://crazygl.com), a collection of production-ready WebGL, canvas, 3D, and typography effects. Every CrazyGL hero ships with an agent-ready `SKILL.md` file that helps developers and coding agents adapt the effect into custom landing pages and interactive experiences.
