// Draws a handwriting-like stroke as a transparent PNG data URL, for demo signatures in the seed.
const zlib = require('zlib');

function png(width, height, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function signature(seed = 1) {
  const w = 360, h = 120, buf = Buffer.alloc(w * h * 4);
  const dot = (x, y) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const px = Math.round(x + dx), py = Math.round(y + dy);
      if (px < 0 || py < 0 || px >= w || py >= h) continue;
      const i = (py * w + px) * 4; buf[i] = 15; buf[i + 1] = 23; buf[i + 2] = 42; buf[i + 3] = 255;
    }
  };
  for (let t = 0; t <= 1; t += 0.0004) {
    const x = 30 + t * 290;
    const y = 62 + Math.sin(t * (14 + seed) + seed) * 22 * (1 - t * 0.5) + Math.sin(t * 41 + seed * 2) * 7;
    dot(x, y);
  }
  for (let t = 0; t <= 1; t += 0.002) dot(60 + t * 230, 96 + Math.sin(t * 3) * 3);
  return 'data:image/png;base64,' + png(w, h, buf).toString('base64');
}

module.exports = { signature };
