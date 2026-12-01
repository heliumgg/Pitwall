import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { CameraMode, CarPublic, LightState } from "../types.ts";
import type { Track, TvCamera } from "../track/circuit.ts";
import { createCarVisual, type CarVisual } from "./carMesh.ts";
import { PitCrews } from "./pitCrew.ts";
import { buildTrackVisual, type TrackVisual } from "./trackMesh.ts";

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
  label = "CHASE";

  constructor(container: HTMLElement, track: Track) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(48, 1, 0.3, 4000);
    this.scene.background = new THREE.Color(0xc5d0d8);
    this.scene.fog = new THREE.Fog(0xc5d0d8, 240, 1200);

    const sun = new THREE.Vector3(-0.55, 0.62, 0.38).normalize();
    const skyGeo = new THREE.SphereGeometry(1800, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        sunDirection: { value: sun },
        zenithColor: { value: new THREE.Color(0x6d93c4) },
        horizonColor: { value: new THREE.Color(0xe4c7a4) },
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
    const sunLight = new THREE.DirectionalLight(0xfff1dd, 3.4);
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    sunLight.position.set(cx, 0, cz).addScaledVector(sun, 320);
    sunLight.target.position.set(cx, 0, cz);
    sunLight.castShadow = true;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.72;
    sunLight.shadow.camera.left = -span;
    sunLight.shadow.camera.right = span;
    sunLight.shadow.camera.top = span;
    sunLight.shadow.camera.bottom = -span;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 700;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.bias = -0.00025;
    sunLight.shadow.normalBias = 0.04;
    this.scene.add(sunLight, sunLight.target);
    const fill = new THREE.DirectionalLight(0x9eb4d0, 0.35);
    fill.position.set(cx, 40, cz).addScaledVector(sun.clone().multiplyScalar(-1), 80);
    this.scene.add(fill);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.05).texture;
    pmrem.dispose();

    this.trackVisual = buildTrackVisual(track);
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

    this.bindPointer(this.renderer.domElement);
    this.resize(container.clientWidth, container.clientHeight);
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
    this.renderer.setSize(width, height, false);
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
      visual.brake.emissiveIntensity = car.braking ? 2.4 : 0.18;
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
    this.renderer.render(this.scene, this.camera);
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
