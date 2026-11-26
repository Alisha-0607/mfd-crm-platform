const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Editorial Warmth Poppy SVG Logo with cream mark
const svgLogo = `<svg viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect width="512" height="512" rx="128" fill="#D7261E"/>
  <circle cx="256" cy="256" r="180" stroke="#FFF8E8" stroke-width="12" fill="none" opacity="0.3"/>
  <circle cx="256" cy="256" r="140" fill="#FFF8E8" opacity="0.1"/>
  <!-- Stylized MFD monogram crest in cream mark -->
  <path d="M170 340 V180 L256 270 L342 180 V340" stroke="#FFF8E8" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/>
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
        // Poppy background (#D7261E) with subtle gradient
        const factor = Math.min(1, dist / maxR);
        const r = Math.round(215 - factor * 25);
        const g = Math.round(38 - factor * 10);
        const b = Math.round(30 - factor * 10);

        // Center emblem mark: cream (#FFF8E8)
        if (dist < maxR * 0.45 && Math.abs(dx) < maxR * 0.35) {
          rawData[pxOffset] = 255;     // Cream mark
          rawData[pxOffset + 1] = 248;
          rawData[pxOffset + 2] = 232;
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

// 1. Save violet SVG with white mark
fs.writeFileSync(path.join(iconsDir, 'logo.svg'), svgLogo);

// 2. Generate 192x192 & 512x512 PNGs (standard & maskable)
fs.writeFileSync(path.join(iconsDir, 'icon-192.png'), generatePngBuffer(192, false));
fs.writeFileSync(path.join(iconsDir, 'icon-192-maskable.png'), generatePngBuffer(192, true));
fs.writeFileSync(path.join(iconsDir, 'icon-512.png'), generatePngBuffer(512, false));
fs.writeFileSync(path.join(iconsDir, 'icon-512-maskable.png'), generatePngBuffer(512, true));

console.log('Successfully generated PWA icons with poppy background and cream mark.');
