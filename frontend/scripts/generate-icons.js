const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// New Palette SVG Logo
const svgLogo = `<svg viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="bgGrad" cx="30%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#7B5CFA"/>
      <stop offset="60%" stop-color="#5A35E0"/>
      <stop offset="100%" stop-color="#111111"/>
    </radialGradient>
    <linearGradient id="brandGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#D7F23C"/>
      <stop offset="50%" stop-color="#2DD4BF"/>
      <stop offset="100%" stop-color="#EFEBFF"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="128" fill="url(#bgGrad)"/>
  <circle cx="256" cy="256" r="180" stroke="url(#brandGrad)" stroke-width="12" fill="none" opacity="0.8"/>
  <circle cx="256" cy="256" r="140" fill="#111111" opacity="0.6"/>
  <!-- Stylized MFD monogram crest -->
  <path d="M170 340 V180 L256 270 L342 180 V340" stroke="url(#brandGrad)" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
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
        // Palette gradient (#7B5CFA to dark #111111 with lime center)
        const factor = Math.min(1, dist / maxR);
        const r = Math.round(123 - factor * (123 - 17));
        const g = Math.round(92 - factor * (92 - 17));
        const b = Math.round(250 - factor * (250 - 17));

        // Center emblem highlight (Lime #D7F23C)
        if (dist < maxR * 0.45 && Math.abs(dx) < maxR * 0.35) {
          rawData[pxOffset] = 215;     // Lime #D7F23C
          rawData[pxOffset + 1] = 242;
          rawData[pxOffset + 2] = 60;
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
