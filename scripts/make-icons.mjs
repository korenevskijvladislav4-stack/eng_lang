// Generates the PWA / home-screen icons (owl on a violet→coral gradient) as PNG with no dependencies.
import fs from "node:fs";
import zlib from "node:zlib";

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x / size, y / size);
      raw.set([r, g, b, a], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const inEllipse = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

function owl(x, y, rounded) {
  // rounded-square mask (maskable icons are full-bleed)
  if (rounded) {
    const r = 0.22, dx = Math.max(r - x, 0, x - (1 - r)), dy = Math.max(r - y, 0, y - (1 - r));
    if (dx * dx + dy * dy > r * r) return [0, 0, 0, 0];
  }
  let c = mix([124, 108, 255], [255, 122, 89], Math.min(1, (x + y) / 1.6));
  // body
  if (inEllipse(x, y, 0.5, 0.6, 0.27, 0.28)) c = [74, 52, 40];
  if (inEllipse(x, y, 0.5, 0.7, 0.16, 0.17)) c = [214, 176, 132];
  // ear tufts
  const tuft = (tx) => y > 0.2 && y < 0.38 && Math.abs(x - tx) < (y - 0.2) * 0.55;
  if (tuft(0.31) || tuft(0.69)) c = [74, 52, 40];
  // eyes
  for (const ex of [0.4, 0.6]) {
    if (inCircle(x, y, ex, 0.47, 0.095)) c = [255, 255, 255];
    if (inCircle(x, y, ex, 0.475, 0.045)) c = [29, 20, 70];
    if (inCircle(x, y, ex + 0.015, 0.46, 0.014)) c = [255, 255, 255];
  }
  // beak
  if (y > 0.535 && y < 0.62 && Math.abs(x - 0.5) < (0.62 - y) * 0.45) c = [255, 179, 71];
  return [...c, 255];
}

fs.mkdirSync("public", { recursive: true });
fs.writeFileSync("public/icon-192.png", png(192, (x, y) => owl(x, y, true)));
fs.writeFileSync("public/icon-512.png", png(512, (x, y) => owl(x, y, true)));
fs.writeFileSync("public/icon-maskable-512.png", png(512, (x, y) => owl(0.5 + (x - 0.5) * 1.25, 0.5 + (y - 0.5) * 1.25, false)));
fs.writeFileSync("public/apple-touch-icon.png", png(180, (x, y) => owl(x, y, false)));
console.log("icons written");
