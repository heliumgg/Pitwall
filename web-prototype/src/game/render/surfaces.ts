import * as THREE from "three";

/** Canvas maps drawn at startup. No downloaded textures. */

export function asphaltMaps(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const albedo = document.createElement("canvas");
  const rough = document.createElement("canvas");
  albedo.width = rough.width = size;
  albedo.height = rough.height = size;
  const ag = albedo.getContext("2d");
  const rg = rough.getContext("2d");
  if (!ag || !rg) {
    const empty = new THREE.CanvasTexture(albedo);
    return { map: empty, roughnessMap: empty };
  }
  const a = ag.createImageData(size, size);
  const r = rg.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rubber = Math.exp(-((v - 0.5) * (v - 0.5)) / 0.018);
    for (let x = 0; x < size; x++) {
      const n = hash(x, y);
      const grain = (n - 0.5) * 28;
      const patch = hash(x >> 3, y >> 3) * 10;
      const stone = 48 + grain + patch;
      const laid = 22 + grain * 0.35;
      const tone = stone * (1 - rubber * 0.72) + laid * rubber * 0.72;
      const i = (y * size + x) * 4;
      a.data[i] = tone + 2;
      a.data[i + 1] = tone + 1;
      a.data[i + 2] = tone;
      a.data[i + 3] = 255;
      const roughTone = 210 * (1 - rubber) + 120 * rubber + (n - 0.5) * 20;
      r.data[i] = r.data[i + 1] = r.data[i + 2] = roughTone;
      r.data[i + 3] = 255;
    }
  }
  ag.putImageData(a, 0, 0);
  rg.putImageData(r, 0, 0);
  return { map: repeat(albedo, true), roughnessMap: repeat(rough, false) };
}

export function gravelTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return repeat(c, true);
  g.fillStyle = "#b7a07a";
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 420; i++) {
    const x = Math.floor(hash(i, 3) * size);
    const y = Math.floor(hash(i, 9) * size);
    const rad = 1 + Math.floor(hash(i, 5) * 3);
    const shade = 90 + Math.floor(hash(i, 1) * 110);
    g.fillStyle = `rgb(${shade + 30}, ${shade}, ${shade - 25})`;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  }
  return repeat(c, true);
}

export function grassTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return repeat(c, true);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = hash(x, y);
      const mow = hash(x >> 2, y) * 18;
      const i = (y * size + x) * 4;
      img.data[i] = 46 + n * 20;
      img.data[i + 1] = 92 + n * 36 + mow;
      img.data[i + 2] = 42 + n * 12;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = repeat(c, true);
  tex.repeat.set(18, 18);
  return tex;
}

/** Spectator cards. One plane reads as a stand full of people. */
export function crowdTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  g.fillStyle = "#6a3038";
  g.fillRect(0, 0, 256, 64);
  const inks = ["#f4f1ea", "#1d2430", "#d0121a", "#2f6fed", "#f0a202", "#e8eef6", "#7a3cff"];
  for (let i = 0; i < 70; i++) {
    const x = (i * 37) % 250;
    const y = 8 + ((i * 13) % 40);
    g.fillStyle = inks[i % inks.length];
    g.fillRect(x, y, 6, 8);
    g.fillStyle = "#e6c2a2";
    g.fillRect(x + 1, y - 4, 4, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

/** Alpha-tested mesh so the catch fence stays one draw call. */
export function fenceTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d");
  if (!g) return new THREE.CanvasTexture(c);
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = "rgba(226, 230, 236, 0.95)";
  g.lineWidth = 2;
  g.beginPath();
  for (let x = 0; x <= 64; x += 8) {
    g.moveTo(x, 0);
    g.lineTo(x, 64);
  }
  for (let y = 0; y <= 64; y += 8) {
    g.moveTo(0, y);
    g.lineTo(64, y);
  }
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

function repeat(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}
