import * as THREE from "three";

/**
 * Equirectangular sky in HDR range, used only as the reflection environment.
 * The visible sky is still the shader dome. Nothing here is a downloaded image.
 */
export function proceduralEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const w = 128;
  const h = 64;
  const data = new Float32Array(w * h * 4);
  const sun = new THREE.Vector3(-0.55, 0.62, 0.38).normalize();
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const phi = v * Math.PI;
    const sy = Math.cos(phi);
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const theta = u * Math.PI * 2;
      const dir = new THREE.Vector3(Math.sin(phi) * Math.sin(theta), sy, Math.sin(phi) * Math.cos(theta)).normalize();
      const hgt = Math.max(0, dir.y);
      const zenith = new THREE.Color(0x6d93c4);
      const horizon = new THREE.Color(0xf0d2ae);
      const ground = new THREE.Color(0x3c4638);
      const sky = horizon.clone().lerp(zenith, Math.pow(hgt, 0.65));
      const col = dir.y > 0 ? sky : ground;
      const sunDot = Math.max(0, dir.dot(sun));
      const disc = Math.pow(sunDot, 900) * 6;
      const glow = Math.pow(sunDot, 8) * 0.8;
      const i = (y * w + x) * 4;
      data[i] = col.r + disc + glow;
      data[i + 1] = col.g + disc * 0.92 + glow * 0.7;
      data[i + 2] = col.b + disc * 0.75 + glow * 0.4;
      data[i + 3] = 1;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  pmrem.dispose();
  return env;
}
