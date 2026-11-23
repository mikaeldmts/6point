import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

function crc32(buffer) {
  let c = ~0;
  for (const byte of buffer) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const smooth = (edge0, edge1, x) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

function render(size) {
  const scale = 2;
  const s = size * scale;
  const px = Buffer.alloc(size * size * 4);
  const nodes = [
    [0.5, 0.28],
    [0.31, 0.47],
    [0.7, 0.45],
    [0.42, 0.7],
    [0.72, 0.72],
    [0.5, 0.52],
  ].map(([x, y]) => [(x * s), (y * s)]);
  const links = [
    [0, 5],
    [1, 5],
    [2, 5],
    [3, 5],
    [4, 5],
    [1, 3],
    [2, 4],
    [0, 2],
  ];

  const distToSegment = (px_, py_, [x1, y1], [x2, y2]) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSq = dx * dx + dy * dy || 1;
    let t = ((px_ - x1) * dx + (py_ - y1) * dy) / lengthSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px_ - (x1 + t * dx), py_ - (y1 + t * dy));
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < scale; sy += 1) {
        for (let sx = 0; sx < scale; sx += 1) {
          const cx = x * scale + sx + 0.5;
          const cy = y * scale + sy + 0.5;
          const nx = cx / s;
          const ny = cy / s;
          const radial = Math.hypot(nx - 0.5, ny - 0.44);

          let cr = 7;
          let cg = 7;
          let cb = 12;
          const glow = Math.max(0, 1 - radial / 0.72);
          cr += 58 * glow * glow;
          cg += 30 * glow * glow;
          cb += 96 * glow * glow;

          for (const [a1, b1] of links) {
            const d = distToSegment(cx, cy, nodes[a1], nodes[b1]);
            const line = smooth(0.016 * s, 0.003 * s, d) * 0.55;
            cr += 120 * line;
            cg += 100 * line;
            cb += 190 * line;
          }

          for (const [nx2, ny2] of nodes) {
            const d = Math.hypot(cx - nx2, cy - ny2);
            const core = smooth(0.032 * s, 0.018 * s, d);
            const halo = smooth(0.075 * s, 0.02 * s, d) * 0.35;
            cr = cr * (1 - core) + 240 * core + 139 * halo;
            cg = cg * (1 - core) + 243 * core + 92 * halo;
            cb = cb * (1 - core) + 255 * core + 246 * halo;
          }

          r += cr;
          g += cg;
          b += cb;
          a += 255;
        }
      }

      const samples = scale * scale;
      const offset = (y * size + x) * 4;
      px[offset] = Math.min(255, Math.round(r / samples));
      px[offset + 1] = Math.min(255, Math.round(g / samples));
      px[offset + 2] = Math.min(255, Math.round(b / samples));
      px[offset + 3] = Math.round(a / samples);
    }
  }

  return encodePng(size, size, px);
}

mkdirSync("public/icons", { recursive: true });
for (const size of [180, 192, 512]) {
  writeFileSync(`public/icons/icon-${size}.png`, render(size));
}
writeFileSync("public/icon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="g" cx="50%" cy="44%" r="60%">
      <stop offset="0%" stop-color="#2a1a4d"/>
      <stop offset="100%" stop-color="#07070b"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" fill="url(#g)"/>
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
</svg>
`);

console.log("ícones gerados em public/icons");
