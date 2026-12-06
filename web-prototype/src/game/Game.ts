import RAPIER from "@dimforge/rapier3d-compat";
import { getSeries } from "./config/series.ts";
import { WorldView, type RaceFx } from "./render/worldView.ts";
import { RaceSession } from "./sim/race.ts";
import { buildCircuit, type Track } from "./track/circuit.ts";
import { isGraphicsQuality, type GraphicsQuality } from "./render/quality.ts";
import type { CameraMode, StartOptions } from "./types.ts";
import { PitwallUI } from "./ui/pitwall.ts";

const STEP = 1 / 60;

export class Game {
  private readonly ui: PitwallUI;
  private track: Track | null = null;
  private session: RaceSession | null = null;
  private view: WorldView | null = null;
  private speed = 1;
  private paused = false;
  private camera: CameraMode = "chase";
  private acc = 0;
  private resultsShown = false;
  private audio: AudioContext | null = null;
  private lastLit = 0;
  private lightsOutHeard = false;
  private running = false;
  private crashPending = false;
  private pitDemo = false;
  private pitPauseAt = -1;
  private shot: "track" | "car" | "pit" | null = null;
  private shotHeld = false;
  private forceRain = false;
  private incidentLatched = false;
  private pitAuto = false;
  private pitUserOverride = false;
  private cameraBeforePit: CameraMode = "chase";

  constructor(root: HTMLElement) {
    this.ui = new PitwallUI(root, {
      onStart: (options) => this.start(options),
      onSpeed: (multiplier) => {
        this.speed = multiplier;
        this.paused = false;
      },
      onTogglePause: () => {
        this.paused = !this.paused;
      },
      onCamera: (mode) => {
        this.camera = mode;
        this.view?.setMode(mode);
        this.pitUserOverride = true;
        if (mode !== "pit-box") this.pitAuto = false;
      },
      onFocus: (id) => {
        this.ui.focusId = id;
      },
      onBox: (id, compound) => this.session?.armPit(id, compound),
      onStack: (id) => this.session?.armStack(id),
      onRepairWing: (id) => this.session?.repairFrontWing(id),
      onForceCrash: () => this.forceCrash(),
      onMenu: () => this.backToMenu(),
    });
    window.addEventListener("keydown", (event) => this.onKey(event));
    const stage = this.ui.stage;
    const observer = new ResizeObserver(() => {
      this.view?.resize(stage.clientWidth, stage.clientHeight);
    });
    observer.observe(stage);
  }

  async boot(): Promise<void> {
    let track: Track;
    try {
      track = buildCircuit();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Circuit failed to generate";
      this.ui.fail(message);
      return;
    }
    this.track = track;
    this.ui.setTrack(track, false);
    await RAPIER.init();
    this.ui.setTrack(track, true);
    const params = new URLSearchParams(location.search);
    if (params.get("autostart") === "1") {
      const laps = Number(params.get("laps") ?? "6");
      const speed = Number(params.get("speed") ?? "1");
      if (speed === 1 || speed === 2 || speed === 4) this.speed = speed;
      this.crashPending = params.get("crash") === "1";
      this.pitDemo = params.get("pitdemo") === "1";
      const pauseAt = Number(params.get("pitpause"));
      this.pitPauseAt = Number.isFinite(pauseAt) && params.has("pitpause") ? pauseAt : -1;
      const team = params.get("team") ?? "vale";
      const gfx = params.get("gfx");
      if (isGraphicsQuality(gfx)) this.ui.graphics = gfx;
      const shot = params.get("shot");
      if (shot === "track" || shot === "car" || shot === "pit") this.shot = shot;
      if (shot === "pit") this.pitDemo = true;
      this.forceRain = params.get("rain") === "1";
      this.start({
        seriesId: "open-wheel",
        teamId: team,
        laps: Number.isFinite(laps) ? laps : 6,
        compounds: ["soft", "medium"],
        quality: this.ui.graphics,
      });
    }
  }

  private start(options: StartOptions): void {
    if (!this.track) return;
    const series = getSeries(options.seriesId);
    if (!series.available) return;
    if (!series.raceLengths.includes(options.laps)) options = { ...options, laps: series.defaultLaps };
    this.session?.dispose();
    this.session = new RaceSession(this.track, options);
    if (this.forceRain) this.session.debugSoak();
    this.resultsShown = false;
    this.paused = false;
    this.acc = 0;
    this.lastLit = 0;
    this.lightsOutHeard = false;
    this.ensureAudio();
    const quality: GraphicsQuality = options.quality ?? this.ui.graphics;
    if (!this.view) {
      try {
        this.view = new WorldView(this.ui.stage, this.track, quality);
      } catch (error) {
        console.error(error);
        this.ui.stage.textContent = "This browser couldn't start the 3D view.";
        return;
      }
    } else {
      this.view.setQuality(quality);
    }
    this.shotHeld = false;
    this.view.mountCars(this.session.cars, this.session.cls.rideHeight);
    this.view.setMode(this.camera);
    this.pitAuto = false;
    this.pitUserOverride = false;
    if (this.shot === "track") {
      this.camera = "tv-hairpin";
      this.view.setMode("tv-hairpin");
    } else if (this.shot === "car") {
      this.camera = "chase";
      this.view.setMode("chase");
      this.view.frameClose();
    }
    if (this.pitDemo) {
      const id = this.session.playerIds[0] ?? 0;
      this.session.debugOpenPit(id, "medium", { commit: true });
      this.ui.focusId = id;
      this.cameraBeforePit = this.camera;
      this.camera = "pit-box";
      this.view.setMode("pit-box");
      this.pitAuto = true;
    }
    this.view.resize(this.ui.stage.clientWidth, this.ui.stage.clientHeight);
    this.ui.beginRace(this.session);
    if (!this.running) {
      this.running = true;
      this.loop(performance.now());
    }
  }

  private backToMenu(): void {
    this.session?.dispose();
    this.session = null;
    this.paused = false;
    this.ui.showMenu();
    if (this.track) this.ui.setTrack(this.track, true);
  }

  private loop(now: number): void {
    let last = now;
    const frame = (time: number) => {
      const realDt = Math.min(0.25, (time - last) / 1000);
      last = time;
      const session = this.session;
      if (session && session.phase !== "complete" && !this.paused) {
        this.acc += realDt * this.speed;
        let steps = 0;
        // Physics is cheap next to the renderer. A slow frame still has to
        // deliver the selected sim speed, or 4× quietly becomes a crawl.
        const cap = 120;
        while (this.acc >= STEP && steps < cap) {
          session.step(STEP);
          this.acc -= STEP;
          steps += 1;
        }
        if (steps === cap) this.acc = 0;
      }
      if (session && this.view) {
        const fx: RaceFx = {
          sparks: session.sparks,
          debris: session.debrisView,
          sc: session.sc,
          incident: session.incident,
          pitCam: session.pitCam,
        };
        this.followPitBox(session);
        if (session.incident && !this.incidentLatched && this.camera !== "pit-box") {
          this.incidentLatched = true;
          this.camera = "incident";
          this.view.setMode("incident");
        }
        if (!session.incident) this.incidentLatched = false;
        this.view.setWeather(session.rain, session.wetness, session.lineDry);
        this.view.render(session.cars, session.lights, this.ui.focusId, realDt, fx);
        if (this.pitPauseAt >= 0 && !this.paused) {
          const watched = session.cars.find((car) => car.player && car.phase === "pit-stop" && car.pitLive);
          if (watched && watched.pitLive && watched.pitLive.elapsed >= this.pitPauseAt) this.paused = true;
        }
        if (!this.shotHeld && this.shot === "track" && session.phase === "green" && session.raceTime > 5) {
          this.paused = true;
          this.shotHeld = true;
        }
        if (!this.shotHeld && this.shot === "car" && session.phase === "green" && session.cars.some((car) => car.speedKph > 110)) {
          this.paused = true;
          this.shotHeld = true;
        }
        if (this.crashPending && session.phase === "green" && session.raceTime > 6) {
          const candidate = session.cars.find((car) => car.player && car.speedKph > 100);
          if (candidate) {
            this.crashPending = false;
            session.debugForceCrash(candidate.id);
            this.camera = "incident";
            this.view.setMode("incident");
          }
        }
        this.ui.update(session, this.speed, this.paused);
        this.ui.setCameraLabel(this.view.label, this.camera);
        this.cueLights(session);
        if (session.phase === "complete" && session.result && !this.resultsShown) {
          this.resultsShown = true;
          this.paused = true;
          this.ui.showResults(session.result);
        }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private cueLights(session: RaceSession): void {
    if (!this.audio) return;
    if (session.phase === "prestart" && session.lights.lit > this.lastLit) {
      this.blip(520 + session.lights.lit * 30);
    }
    this.lastLit = session.lights.lit;
    if (session.lights.out && !this.lightsOutHeard) {
      this.lightsOutHeard = true;
      this.blip(880);
    }
  }

  private ensureAudio(): void {
    if (this.audio) return;
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    this.audio = new Ctx();
    void this.audio.resume();
  }

  private blip(freq: number): void {
    if (!this.audio) return;
    const t = this.audio.currentTime;
    const osc = this.audio.createOscillator();
    const gain = this.audio.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.035, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(gain).connect(this.audio.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  private followPitBox(session: RaceSession): void {
    const own = session.cars.find((car) => car.player && car.id === this.ui.focusId && (car.phase === "pit-stop" || (car.phase === "pit-exit" && this.pitAuto)))
      ?? session.cars.find((car) => car.player && (car.phase === "pit-stop" || (car.phase === "pit-exit" && this.pitAuto)));
    if (own && !this.pitUserOverride && this.camera !== "pit-box") {
      this.cameraBeforePit = this.camera;
      this.camera = "pit-box";
      this.view?.setMode("pit-box");
      this.pitAuto = true;
    } else if (!own && this.pitAuto && this.camera === "pit-box") {
      this.camera = this.cameraBeforePit;
      this.view?.setMode(this.camera);
      this.pitAuto = false;
      this.pitUserOverride = false;
    }
  }

  private forceCrash(): void {
    const id = this.ui.focusId >= 0 ? this.ui.focusId : this.session?.playerIds[0];
    this.session?.debugForceCrash(id);
    this.camera = "incident";
    this.view?.setMode("incident");
  }

  private onKey(event: KeyboardEvent): void {
    if (!this.session || this.session.phase === "complete") return;
    if (event.key === " " || event.key === "p") {
      event.preventDefault();
      this.paused = !this.paused;
    } else if (event.key === "1") {
      this.speed = 1;
      this.paused = false;
    } else if (event.key === "2") {
      this.speed = 2;
      this.paused = false;
    } else if (event.key === "4") {
      this.speed = 4;
      this.paused = false;
    }
    else if (event.key === "c" || event.key === "C") {
      const order: CameraMode[] = ["chase", "tv-start", "tv-hairpin", "tv-sweeper", "overhead", "incident", "pit-box", "auto"];
      const next = order[(order.indexOf(this.camera) + 1) % order.length] ?? "chase";
      this.camera = next;
      this.view?.setMode(next);
      this.pitUserOverride = true;
      if (next !== "pit-box") this.pitAuto = false;
    } else if (event.key === "f" || event.key === "F") {
      this.forceCrash();
    } else if (event.key === "s" || event.key === "m" || event.key === "h" || event.key === "i" || event.key === "w") {
      const compound = event.key === "s" ? "soft" : event.key === "m" ? "medium" : event.key === "h" ? "hard" : event.key === "i" ? "intermediate" : event.key === "w" ? "wet" : null;
      const id = this.ui.focusId;
      const car = this.session.cars[id];
      if (car?.player && compound) this.session.armPit(id, compound);
    }
  }
}
