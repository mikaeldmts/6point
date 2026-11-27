// Gera os arquivos-fonte que o @capacitor/assets usa para criar ícone e splash
// do Android a partir da marca vetorial já existente em public/icon.svg.
import sharp from "sharp";
import { mkdir, readFile } from "node:fs/promises";

await mkdir("assets", { recursive: true });

const svg = await readFile("public/icon.svg");

// Ícone 1024x1024, renderizado do SVG (fica nítido em qualquer densidade).
await sharp(svg, { density: 288 })
  .resize(1024, 1024, { fit: "cover" })
  .png()
  .toFile("assets/icon.png");

// Marca isolada para a splash, sem o fundo do ícone.
const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="36 36 440 440">
  <g stroke="#8b5cf6" stroke-opacity="0.55" stroke-width="4">
    <line x1="256" y1="143" x2="159" y2="240"/>
    <line x1="256" y1="143" x2="358" y2="230"/>
    <line x1="159" y1="240" x2="215" y2="358"/>
    <line x1="358" y1="230" x2="368" y2="368"/>
    <line x1="215" y1="358" x2="256" y2="266"/>
    <line x1="368" y1="368" x2="256" y2="266"/>
  </g>
  <g fill="#eef2ff">
    <circle cx="256" cy="143" r="18"/>
    <circle cx="159" cy="240" r="15"/>
    <circle cx="358" cy="230" r="15"/>
    <circle cx="215" cy="358" r="15"/>
    <circle cx="368" cy="368" r="15"/>
    <circle cx="256" cy="266" r="24"/>
  </g>
</svg>`;

const splashSide = 2732;
const splashMark = Math.round(splashSide * 0.28);
const mark = await sharp(Buffer.from(markSvg), { density: 384 })
  .resize(splashMark, splashMark, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();

for (const file of ["assets/splash.png", "assets/splash-dark.png"]) {
  await sharp({
    create: {
      width: splashSide,
      height: splashSide,
      channels: 4,
      background: "#07070b",
    },
  })
    .composite([{ input: mark, gravity: "center" }])
    .png()
    .toFile(file);
}

console.log("assets/icon.png, assets/splash.png e assets/splash-dark.png gerados");
