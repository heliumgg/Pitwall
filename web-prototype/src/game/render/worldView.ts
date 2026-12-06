import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { CameraMode, CarPublic, CompoundId, LightState } from "../types.ts";
import type { Track, TvCamera } from "../track/circuit.ts";
import { createCarVisual, type CarVisual } from "./carMesh.ts";
import { PitCrews } from "./pitCrew.ts";
import { QUALITY, type GraphicsQuality } from "./quality.ts";
import { proceduralEnvironment } from "./skyEnv.ts";
import { buildTrackVisual, type TrackVisual } from "./trackMesh.ts";

const COMPOUND_COLOR: Record<CompoundId, string> = {
  soft: "#ff3b30",
  medium: "#ffd23a",
  hard: "#f3f4f6",
  intermediate: "#3dbe5a",
  wet: "#3aa0ff",
};

const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      col = pow(max(col, 0.0), vec3(0.96));
      col = mix(col, col * vec3(1.04, 1.0, 0.94), 0.28);
      float vig = smoothstep(0.45, 1.05, length(vUv - 0.5));
      col = mix(col, col * 0.62, vig * 0.42);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

const SKY_VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const SKY_FRAG = /* glsl */ `
  varying vec3 vWorld;
  uniform vec3 sunDirection;
  uniform vec3 zenithColor;
  uniform vec3 horizonColor;
  void main() {
    vec3 dir = normalize(vWorld);
    float h = smoothstep(-0.05, 0.55, dir.y);
    vec3 col = mix(horizonColor, zenithColor, h);
    col = mix(vec3(0.33, 0.36, 0.32), col, smoothstep(-0.12, 0.08, dir.y));
    float sun = pow(max(dot(dir, normalize(sunDirection)), 0.0), 1400.0);
    float glow = pow(max(dot(dir, normalize(sunDirection)), 0.0), 6.0);
    col += vec3(1.0, 0.93, 0.82) * sun * 1.6;
    col += vec3(1.0, 0.72, 0.42) * glow * 0.28;
    float cloud = sin(dir.x * 5.5 + dir.z * 3.2) * sin(dir.z * 4.4 - dir.x * 1.7);
    cloud = smoothstep(0.25, 0.75, cloud) * smoothstep(0.12, 0.4, dir.y);
    col = mix(col, vec3(0.96, 0.94, 0.9), cloud * 0.4);
    gl_FragColor = vec4(col, 1.0);
  }
`;

export interface RaceFx {
  sparks: { x: number; y: number; z: number; life: number }[];
  debris: { id: number; x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number; color: string }[];
  sc: { x: number; y: number; z: number; yaw: number; visible: boolean };
  incident: { x: number; y: number; z: number } | null;
  pitCam: { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number } | null;
}

export class WorldView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly cars = new Map<number, CarVisual>();
  private readonly trackVisual: TrackVisual;
  private readonly desired = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly lookSmoothed = new THREE.Vector3();
  private mode: CameraMode = "chase";
  private autoIndex = 0;
  private autoTime = 0;
  private orbitYaw = 0;
  private orbitPitch = 0.18;
  private distance = 16;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private snap = true;
  private disposed = false;
  private readonly tv: TvCamera[];
  private readonly sparkMeshes: THREE.Mesh[] = [];
  private readonly debrisMeshes = new Map<number, THREE.Mesh>();
  private readonly debrisGroup = new THREE.Group();
  private readonly scMesh: THREE.Group;
  private readonly crews: PitCrews;
  private readonly sun = new THREE.Vector3(-0.55, 0.62, 0.38).normalize();
  private readonly sunLight: THREE.DirectionalLight;
  private composer: EffectComposer | null = null;
  private quality: GraphicsQuality;
  private pixelCap = 1.25;
  private readonly skyZenith = new THREE.Color(0x6d93c4);
  private readonly skyHorizon = new THREE.Color(0xe4c7a4);
  private readonly clearZenith = new THREE.Color(0x6d93c4);
  private readonly clearHorizon = new THREE.Color(0xe4c7a4);
  private readonly rainZenith = new THREE.Color(0x46515e);
  private readonly rainHorizon = new THREE.Color(0x8b9098);
  private rainAmount = 0;
  private wetAmount = 0;
  private readonly rainPoints: THREE.Points;
  private readonly rainPos: Float32Array;
  private readonly sprayPoints: THREE.Points;
  private readonly sprayPos: Float32Array;
  label = "CHASE";

  constructor(container: HTMLElement, track: Track, quality: GraphicsQuality = "medium") {
    this.quality = quality;
    const settings = QUALITY[quality];
    this.pixelCap = settings.pixelRatio;
    this.renderer = new THREE.WebGLRenderer({ antialias: settings.aa === "none", powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.pixelCap));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.3, 4000);
    this.scene.background = new THREE.Color(0xc5d0d8);
    this.scene.fog = new THREE.Fog(0xc5d0d8, 240, 1200);

    const skyGeo = new THREE.SphereGeometry(1800, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        sunDirection: { value: this.sun },
        zenithColor: { value: this.skyZenith },
        horizonColor: { value: this.skyHorizon },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
    });
    const sky = new THREE.Mesh(skyGeo, skyMat);
    const b = track.bounds;
    sky.position.set((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
    this.scene.add(sky);

    const hemi = new THREE.HemisphereLight(0xc5d7ee, 0x3d4636, 0.55);
    this.scene.add(hemi);
    this.sunLight = new THREE.DirectionalLight(0xfff1dd, 3.1);
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    this.sunLight.position.set(cx, 0, cz).addScaledVector(this.sun, 80);
    this.sunLight.target.position.set(cx, 0, cz);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(settings.shadowMap, settings.shadowMap);
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.035;
    this.applyShadowExtent(settings.shadowExtent);
    this.scene.add(this.sunLight, this.sunLight.target);
    const fill = new THREE.DirectionalLight(0x9eb4d0, 0.35);
    fill.position.set(cx, 40, cz).addScaledVector(this.sun.clone().multiplyScalar(-1), 80);
    this.scene.add(fill);

    this.scene.environment = proceduralEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.9;

    this.trackVisual = buildTrackVisual(track, quality);
    this.tv = track.cameras;
    this.scene.add(this.trackVisual.group, this.debrisGroup);
    this.scMesh = safetyCarMesh();
    this.scMesh.visible = false;
    this.crews = new PitCrews(track);
    this.scene.add(this.scMesh, this.crews.group);
    const sparkGeo = new THREE.SphereGeometry(0.28, 8, 6);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffc46b });
    for (let i = 0; i < 24; i++) {
      const spark = new THREE.Mesh(sparkGeo, sparkMat);
      spark.visible = false;
      this.sparkMeshes.push(spark);
      this.scene.add(spark);
    }

    this.rainPos = new Float32Array(400 * 3);
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(this.rainPos, 3));
    this.rainPoints = new THREE.Points(
      rainGeo,
      new THREE.PointsMaterial({
        color: 0xe7f1fb,
        size: 0.55,
        map: rainStreak(),
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    );
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.sprayPos = new Float32Array(120 * 3);
    const sprayGeo = new THREE.BufferGeometry();
    sprayGeo.setAttribute("position", new THREE.BufferAttribute(this.sprayPos, 3));
    this.sprayPoints = new THREE.Points(
      sprayGeo,
      new THREE.PointsMaterial({ color: 0xf2f6fb, size: 0.16, transparent: true, opacity: 0.4, depthWrite: false }),
    );
    this.sprayPoints.frustumCulled = false;
    this.sprayPoints.visible = false;
    this.scene.add(this.rainPoints, this.sprayPoints);
    this.buildComposer();
    this.bindPointer(this.renderer.domElement);
    this.resize(container.clientWidth, container.clientHeight);
  }

  setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    const settings = QUALITY[quality];
    this.pixelCap = settings.pixelRatio;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.pixelCap));
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.sunLight.shadow.mapSize.set(settings.shadowMap, settings.shadowMap);
    this.sunLight.shadow.map?.dispose();
    this.sunLight.shadow.map = null;
    this.applyShadowExtent(settings.shadowExtent);
    this.trackVisual.setDetail(quality);
    this.buildComposer();
    const canvas = this.renderer.domElement;
    this.resize(canvas.clientWidth, canvas.clientHeight);
  }

  setWeather(rain: number, wetness: number, lineDry: number): void {
    this.rainAmount = rain;
    this.wetAmount = wetness;
    this.skyZenith.copy(this.clearZenith).lerp(this.rainZenith, rain);
    this.skyHorizon.copy(this.clearHorizon).lerp(this.rainHorizon, rain);
    this.sunLight.intensity = 3.1 * (1 - rain * 0.62);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.set(0xc5d0d8).lerp(new THREE.Color(0x6e7680), rain);
      this.scene.fog.near = 240 - rain * 80;
    }
    this.scene.background = this.skyHorizon;
    this.scene.environmentIntensity = 0.85 + wetness * 0.4;
    this.trackVisual.setWet(wetness, lineDry);
  }

  /** Tighter chase framing for a car close-up. */
  frameClose(): void {
    this.distance = 8;
    this.orbitPitch = 0.06;
    this.snap = true;
  }

  mountCars(cars: CarPublic[], rideHeight: number): void {
    for (const visual of this.cars.values()) this.scene.remove(visual.group);
    this.cars.clear();
    for (const car of cars) {
      const visual = createCarVisual(
        { color: car.color, accent: car.accent, number: car.number, archetype: "open-wheel" },
        rideHeight,
      );
      this.cars.set(car.id, visual);
      this.scene.add(visual.group);
    }
  }

  setMode(mode: CameraMode): void {
    if (mode !== this.mode) this.snap = true;
    this.mode = mode;
    this.autoTime = 0;
  }

  resize(width: number, height: number): void {
    if (width < 2 || height < 2) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    const ratio = Math.min(window.devicePixelRatio || 1, this.pixelCap);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.composer?.setPixelRatio(ratio);
    this.composer?.setSize(width, height);
  }

  render(cars: CarPublic[], lights: LightState, focusId: number, realDt: number, fx?: RaceFx): void {
    if (this.disposed) return;
    for (const car of cars) {
      const visual = this.cars.get(car.id);
      if (!visual) continue;
      const p = car.pose;
      const live = car.phase === "pit-stop" ? car.pitLive : null;
      const jacked = Boolean(live && live.elapsed >= live.jacksUp && live.elapsed < live.jacksDown);
      visual.group.position.set(p.x, p.y + (jacked ? 0.1 : 0), p.z);
      visual.group.quaternion.set(p.qx, p.qy, p.qz, p.qw);
      const steerAngle = car.steer * 0.38;
      for (const wheel of visual.wheels) {
        if (wheel.pivot.userData.steer) wheel.pivot.rotation.y = live ? 0 : steerAngle;
        wheel.spin.rotation.x = car.wheelSpin;
        const baseX = wheel.pivot.userData.baseX as number;
        const baseY = wheel.pivot.userData.baseY as number;
        let x = baseX;
        let y = baseY - (car.punctures[wheel.corner] ? 0.07 : 0);
        if (live) {
          const corner = live.wheels[wheel.corner];
          if (corner && live.elapsed >= corner.off && live.elapsed < corner.on) {
            x = baseX + Math.sign(baseX || 1) * 0.32;
            y = baseY + 0.22;
          }
        }
        wheel.pivot.position.x = x;
        wheel.pivot.position.y = y;
      }
      visual.brake.emissiveIntensity = car.braking ? 3.2 : 0.08;
      visual.rain.emissiveIntensity = car.braking ? 3.4 : 1.5;
      visual.sidewall.color.set(COMPOUND_COLOR[car.compound]);
      const wing = car.damage.frontWing;
      visual.frontWing.visible = wing >= 0.18 && !car.retired;
      visual.frontWing.rotation.x = (1 - wing) * 0.55;
      const plateL = visual.frontWing.getObjectByName("endplate-l");
      const plateR = visual.frontWing.getObjectByName("endplate-r");
      if (plateL) plateL.visible = wing > 0.62;
      if (plateR) plateR.visible = wing > 0.5;
      visual.rearWing.visible = car.damage.rearWing >= 0.18;
      visual.rearWing.rotation.x = (1 - car.damage.rearWing) * -0.4;
      if (live?.wing && live.elapsed > live.jacksUp + 0.25 && live.elapsed < live.wingDone - 0.35) {
        visual.frontWing.visible = false;
      }
      const mine = car.player;
      const focused = car.id === focusId;
      const mat = visual.ring.material as THREE.MeshBasicMaterial;
      visual.ring.visible = mine || focused;
      mat.opacity = focused ? 0.95 : mine ? 0.35 : 0;
      mat.color.set(focused ? car.accent : car.color);
    }
    this.updateLights(lights);
    if (fx) this.syncFx(fx);
    this.crews.update(cars);
    this.updateCamera(cars, focusId, realDt, fx ?? null);
    this.updateRain(cars);
    this.followShadow();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private syncFx(fx: RaceFx): void {
    this.sparkMeshes.forEach((mesh, index) => {
      const spark = fx.sparks[index];
      mesh.visible = Boolean(spark);
      if (spark) mesh.position.set(spark.x, spark.y, spark.z);
    });
    const seen = new Set<number>();
    for (const piece of fx.debris) {
      seen.add(piece.id);
      let mesh = this.debrisMeshes.get(piece.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 0.08, 0.45),
          new THREE.MeshStandardMaterial({ color: piece.color, roughness: 0.45, metalness: 0.3 }),
        );
        mesh.castShadow = true;
        this.debrisMeshes.set(piece.id, mesh);
        this.debrisGroup.add(mesh);
      }
      mesh.position.set(piece.x, piece.y, piece.z);
      mesh.quaternion.set(piece.qx, piece.qy, piece.qz, piece.qw);
    }
    for (const [id, mesh] of this.debrisMeshes) {
      if (!seen.has(id)) {
        this.debrisGroup.remove(mesh);
        this.debrisMeshes.delete(id);
      }
    }
    this.scMesh.visible = fx.sc.visible;
    this.scMesh.position.set(fx.sc.x, fx.sc.y, fx.sc.z);
    this.scMesh.rotation.y = fx.sc.yaw;
  }

  private updateLights(lights: LightState): void {
    this.trackVisual.startLights.forEach((lamp, i) => {
      const mat = lamp.material as THREE.MeshStandardMaterial;
      const on = !lights.out && i < lights.lit;
      mat.emissiveIntensity = on ? 3.2 : 0;
      mat.color.set(on ? 0xff3a2a : 0x2a0c0c);
    });
  }

  private updateCamera(cars: CarPublic[], focusId: number, realDt: number, fx: RaceFx | null): void {
    const focus = cars.find((c) => c.id === focusId) ?? cars[0];
    const incident = fx?.incident ?? null;
    if (!focus && !incident) return;
    let mode = this.mode;
    if (incident && (mode === "auto" || mode === "incident")) mode = "incident";
    else if (mode === "auto") {
      this.autoTime += realDt;
      if (this.autoTime > 7) {
        this.autoTime = 0;
        this.autoIndex = (this.autoIndex + 1) % 4;
        this.snap = true;
      }
      mode = (["chase", "tv-start", "tv-hairpin", "overhead"] as CameraMode[])[this.autoIndex] ?? "chase";
    }
    const labels: Record<string, string> = {
      chase: "CHASE",
      "tv-start": "T-CAM START",
      "tv-hairpin": "T-CAM HAIRPIN",
      "tv-sweeper": "T-CAM SWEEP",
      overhead: "OVERHEAD",
      incident: "T-CAM INCIDENT",
      "pit-box": "PIT BOX",
      auto: "AUTO",
    };
    this.label = this.mode === "auto" ? `AUTO · ${labels[mode]}` : labels[mode] ?? "CHASE";

    if (mode === "incident" && fx?.sc.visible) {
      const yaw = fx.sc.yaw;
      this.desired.set(fx.sc.x + Math.cos(yaw) * 14, fx.sc.y + 5, fx.sc.z - Math.sin(yaw) * 14);
      this.look.set(fx.sc.x, fx.sc.y + 1, fx.sc.z);
      this.snap = true;
      this.glide(realDt);
      return;
    }
    if (mode === "incident" && incident) {
      this.desired.set(incident.x + 11, incident.y + 6, incident.z + 8);
      this.look.set(incident.x, incident.y + 0.6, incident.z);
      this.snap = true;
      this.glide(realDt);
      return;
    }
    if (mode === "pit-box" && fx?.pitCam) {
      const cam = fx.pitCam;
      this.desired.set(cam.x, cam.y, cam.z);
      this.look.set(cam.lookX, cam.lookY, cam.lookZ);
      this.glide(realDt);
      return;
    }
    if (mode === "tv-start" || mode === "tv-hairpin" || mode === "tv-sweeper") {
      const index = mode === "tv-start" ? 0 : mode === "tv-hairpin" ? 1 : 2;
      const cam = this.tv[index];
      if (cam) {
        this.desired.set(cam.x, cam.y, cam.z);
        this.look.set(cam.lookX, cam.lookY, cam.lookZ);
      } else {
        this.desired.set(focus.pose.x, focus.pose.y + 24, focus.pose.z + 16);
        this.look.set(focus.pose.x, 0.6, focus.pose.z);
      }
      this.glide(realDt);
      return;
    }

    const yaw = Math.atan2(
      2 * (focus.pose.qx * focus.pose.qz + focus.pose.qw * focus.pose.qy),
      1 - 2 * (focus.pose.qx * focus.pose.qx + focus.pose.qy * focus.pose.qy),
    );
    const orbit = yaw + this.orbitYaw;
    const dist = mode === "overhead" ? Math.max(this.distance, 42) : this.distance;
    const height = mode === "overhead" ? dist * 0.92 : 2.4 + dist * 0.12 + this.orbitPitch * 6;
    const back = mode === "overhead" ? dist * 0.28 : dist;
    this.desired.set(
      focus.pose.x - Math.sin(orbit) * back,
      focus.pose.y + height,
      focus.pose.z - Math.cos(orbit) * back,
    );
    this.look.set(
      focus.pose.x + Math.sin(yaw) * 6,
      focus.pose.y + 0.7,
      focus.pose.z + Math.cos(yaw) * 6,
    );
    this.glide(realDt);
  }

  private glide(realDt: number): void {
    const k = this.snap ? 1 : 1 - Math.exp(-4.5 * Math.max(0.016, realDt));
    this.camera.position.lerp(this.desired, k);
    this.lookSmoothed.lerp(this.look, k);
    this.camera.lookAt(this.lookSmoothed);
    this.snap = false;
  }

  private updateRain(cars: CarPublic[]): void {
    const drops = this.quality === "low" ? 80 : this.quality === "high" ? 380 : 240;
    const falling = this.rainAmount > 0.08;
    this.rainPoints.visible = falling;
    if (falling) {
      const origin = this.camera.position;
      for (let i = 0; i < drops; i++) {
        const base = i * 3;
        const y = this.rainPos[base + 1];
        this.rainPos[base] = origin.x + (rainHash(i) - 0.5) * 40;
        this.rainPos[base + 1] = y === 0 || y < origin.y - 4 ? origin.y + rainHash(i + 1) * 16 : y - 1.7;
        this.rainPos[base + 2] = origin.z + (rainHash(i + 2) - 0.5) * 40;
      }
      const attr = this.rainPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      attr.needsUpdate = true;
      this.rainPoints.geometry.setDrawRange(0, drops);
    }
    const perCar = this.quality === "low" ? 0 : this.quality === "high" ? 8 : 4;
    let count = 0;
    if (perCar > 0 && this.wetAmount > 0.18) {
      for (const car of cars) {
        if (car.speedKph < 80 || car.phase === "pit-stop" || car.phase === "grid") continue;
        const q = car.pose;
        const yaw = Math.atan2(2 * (q.qx * q.qz + q.qw * q.qy), 1 - 2 * (q.qx * q.qx + q.qy * q.qy));
        for (let k = 0; k < perCar && count < 100; k++) {
          const back = 2.4 + k * 0.4;
          this.sprayPos[count * 3] = q.x - Math.sin(yaw) * back + (k - 2) * 0.18;
          this.sprayPos[count * 3 + 1] = q.y + 0.35 + (k % 3) * 0.12;
          this.sprayPos[count * 3 + 2] = q.z - Math.cos(yaw) * back;
          count += 1;
        }
      }
    }
    this.sprayPoints.visible = count > 0;
    if (count > 0) {
      const attr = this.sprayPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      attr.needsUpdate = true;
      this.sprayPoints.geometry.setDrawRange(0, count);
    }
  }

  private applyShadowExtent(extent: number): void {
    const cam = this.sunLight.shadow.camera;
    cam.left = -extent;
    cam.right = extent;
    cam.top = extent;
    cam.bottom = -extent;
    cam.near = 8;
    cam.far = extent * 3.2;
    cam.updateProjectionMatrix();
  }

  private followShadow(): void {
    const target = this.lookSmoothed;
    this.sunLight.target.position.set(target.x, 0, target.z);
    this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(this.sun, 70);
    this.sunLight.target.updateMatrixWorld();
  }

  private buildComposer(): void {
    const settings = QUALITY[this.quality];
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (settings.bloom) {
      const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.55, 1.85);
      composer.addPass(bloom);
    }
    if (settings.aa === "smaa") composer.addPass(new SMAAPass());
    composer.addPass(new OutputPass());
    composer.addPass(new ShaderPass(GRADE_SHADER));
    if (settings.aa === "fxaa") composer.addPass(new FXAAPass());
    this.composer = composer;
  }

  private bindPointer(canvas: HTMLCanvasElement): void {
    canvas.addEventListener("pointerdown", (event) => {
      this.dragging = true;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointerup", () => {
      this.dragging = false;
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.lastX;
      const dy = event.clientY - this.lastY;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.orbitYaw -= dx * 0.005;
      this.orbitPitch = Math.max(-0.2, Math.min(0.8, this.orbitPitch + dy * 0.003));
    });
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        this.distance = Math.max(8, Math.min(70, this.distance + event.deltaY * 0.02));
      },
      { passive: false },
    );
  }
}

function rainStreak(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 32;
  const g = c.getContext("2d");
  if (g) {
    const fade = g.createLinearGradient(0, 0, 0, 32);
    fade.addColorStop(0, "rgba(255,255,255,0)");
    fade.addColorStop(0.35, "rgba(255,255,255,0.9)");
    fade.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = fade;
    g.fillRect(3, 0, 2, 32);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function rainHash(n: number): number {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function safetyCarMesh(): THREE.Group {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xffd000, roughness: 0.4, metalness: 0.1 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.1, 4.8), paint);
  body.position.y = 0.9;
  body.castShadow = true;
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.7, 1.6),
    new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.3, metalness: 0.4 }),
  );
  cabin.position.set(0, 1.7, -0.2);
  const lamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.22, 0.35),
    new THREE.MeshBasicMaterial({ color: 0xfff200 }),
  );
  lamp.position.set(0, 2.15, -0.2);
  const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 12);
  const rubber = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });
  for (const [x, z] of [[-1.05, 1.5], [1.05, 1.5], [-1.05, -1.5], [1.05, -1.5]] as const) {
    const wheel = new THREE.Mesh(wheelGeo, rubber);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, 0.38, z);
    group.add(wheel);
  }
  group.add(body, cabin, lamp);
  return group;
}
