// Regenerate the printable QR assets from the public check-in address.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { QRCodeSVG } = require("qrcode.react");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "src/lib/parent-check-in-link.ts"), "utf8");
const url = source.match(/parentCheckInUrl = "([^"]+)"/)?.[1];
if (!url) throw new Error("Missing public check-in URL");
const svg = renderToStaticMarkup(React.createElement(QRCodeSVG, {
  value: url, size: 1312, level: "M", marginSize: 4, bgColor: "#ffffff", fgColor: "#000000"
}));
const size = Number(svg.match(/viewBox="0 0 (\d+) /)?.[1]);
const foreground = svg.match(/<path fill="#000000" d="([^"]+)"/)?.[1];
if (!size || !foreground) throw new Error("Unexpected QR SVG format");
const cells = Array.from({ length: size }, () => Array(size).fill(255));
const runs = [...foreground.matchAll(/M(\d+)[ ,](\d+)\s*h(\d+)v1H\d+z/g)];
if (!runs.length || runs.length !== (foreground.match(/M/g) || []).length) throw new Error("No QR modules found");
// Each path segment is a horizontal run of black modules.
for (const [, x, y, width] of runs) for (let i = 0; i < Number(width); i++) cells[Number(y)][Number(x) + i] = 0;
const scale = 32, width = size * scale;
const raw = Buffer.alloc((width + 1) * width);
for (let y = 0; y < width; y++) {
  const offset = y * (width + 1);
  for (let x = 0; x < width; x++) raw[offset + 1 + x] = cells[Math.floor(y / scale)][Math.floor(x / scale)];
}
const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type, data) {
  const name = Buffer.from(type), bytes = Buffer.concat([name, data]);
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0); bytes.copy(out, 4); out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, out.length - 4);
  return out;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0); header.writeUInt32BE(width, 4); header[8] = 8;
const png = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", header),
  chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
const folder = path.join(root, "public/brand");
fs.writeFileSync(path.join(folder, "TribePetra_Kids_CheckIn_QR.svg"), svg);
fs.writeFileSync(path.join(folder, "TribePetra_Kids_CheckIn_QR.png"), png);
console.log(`Generated ${width}px QR for ${url}`);
