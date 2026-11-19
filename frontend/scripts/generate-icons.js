const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Original SVG Logo
const svgLogo = `<svg viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="bgGrad" cx="30%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#522B5B"/>
      <stop offset="60%" stop-color="#2B124C"/>
      <stop offset="100%" stop-color="#190019"/>
    </radialGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FCEDE4"/>
      <stop offset="50%" stop-color="#DFB6B2"/>
      <stop offset="100%" stop-color="#854F6C"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="128" fill="url(#bgGrad)"/>
  <circle cx="256" cy="256" r="180" stroke="url(#goldGrad)" stroke-width="12" fill="none" opacity="0.8"/>
  <circle cx="256" cy="256" r="140" fill="#2B124C" opacity="0.6"/>
  <!-- Stylized MFD monogram crest -->
  <path d="M170 340 V180 L256 270 L342 180 V340" stroke="url(#goldGrad)" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

// Pure Node.js PNG builder (no native canvas needed)
function createCRC32Table() {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c;
  }
  return table;
}

const crcTable = createCRC32Table();

function crc32(buf) {
  let crc = -1;
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

function makeChunk(type, data) {
  const len = data.length;
  const buf = Buffer.alloc(4 + 4 + len + 4);
  buf.writeUInt32BE(len, 0);
  buf.write(type, 4, 4, 'ascii');
  data.copy(buf, 8);
  const crc = crc32(buf.subarray(4, 8 + len));
  buf.writeUInt32BE(crc, 8 + len);
  return buf;
}

function generatePngBuffer(size, isMaskable = false) {
  const width = size;
  const height = size;
  const rowSize = 1 + width * 4; // 1 filter byte + RGBA
  const rawData = Buffer.alloc(rowSize * height);

  const cx = width / 2;
  const cy = height / 2;
  const maxR = width / 2;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowSize;
    rawData[rowOffset] = 0; // Filter None

    for (let x = 0; x < width; x++) {
      const pxOffset = rowOffset + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (!isMaskable && dist > maxR - 2) {
        // Transparent outside circular boundary for standard icons
        rawData[pxOffset] = 0;
        rawData[pxOffset + 1] = 0;
        rawData[pxOffset + 2] = 0;
        rawData[pxOffset + 3] = 0;
      } else {
        // Palette gradient (indigo #2B124C to plum #522B5B with cream center)
        const factor = Math.min(1, dist / maxR);
        const r = Math.round(25 + factor * (82 - 25));
        const g = Math.round(0 + factor * (43 - 0));
        const b = Math.round(25 + factor * (91 - 25));

        // Center emblem highlight
        if (dist < maxR * 0.45 && Math.abs(dx) < maxR * 0.35) {
          rawData[pxOffset] = 251;     // Cream
          rawData[pxOffset + 1] = 228;
          rawData[pxOffset + 2] = 216;
          rawData[pxOffset + 3] = 255;
        } else {
          rawData[pxOffset] = r;
          rawData[pxOffset + 1] = g;
          rawData[pxOffset + 2] = b;
          rawData[pxOffset + 3] = 255;
        }
      }
    }
  }

  const deflated = zlib.deflateSync(rawData);

  // IHDR chunk
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8 bits per channel
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // Deflate
  ihdr[11] = 0; // Filter adaptive
  ihdr[12] = 0; // No interlace

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', deflated);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const iconsDir = path.join(__dirname, '..', 'public', 'icons');
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

// 1. Save original SVG
fs.writeFileSync(path.join(iconsDir, 'logo.svg'), svgLogo);

// 2. Generate 192x192 & 512x512 PNGs (standard & maskable)
fs.writeFileSync(path.join(iconsDir, 'icon-192.png'), generatePngBuffer(192, false));
fs.writeFileSync(path.join(iconsDir, 'icon-192-maskable.png'), generatePngBuffer(192, true));
fs.writeFileSync(path.join(iconsDir, 'icon-512.png'), generatePngBuffer(512, false));
fs.writeFileSync(path.join(iconsDir, 'icon-512-maskable.png'), generatePngBuffer(512, true));

console.log('Successfully generated PWA icons and SVG logo.');
