import { compoundById, getSeries, SERIES, type SeriesConfig, type TeamConfig } from "../config/series.ts";
import { formatClock, formatGap, formatLap } from "../math.ts";
import type { RaceSession } from "../sim/race.ts";
import type { Track } from "../track/circuit.ts";
import type { GraphicsQuality } from "../render/quality.ts";
import type { CameraMode, CarPublic, CompoundId, RaceResult, StartOptions, WheelFault } from "../types.ts";

export interface PitwallHandlers {
  onStart: (options: StartOptions) => void;
  onSpeed: (multiplier: number) => void;
  onTogglePause: () => void;
  onCamera: (mode: CameraMode) => void;
  onFocus: (id: number) => void;
  onBox: (id: number, compound: CompoundId) => void;
  onStack: (id: number) => void;
  onRepairWing: (id: number) => void;
  onForceCrash: () => void;
  onMenu: () => void;
}

const CAMERAS: { id: CameraMode; label: string }[] = [
  { id: "chase", label: "Chase" },
  { id: "tv-start", label: "Start" },
  { id: "tv-hairpin", label: "Hairpin" },
  { id: "tv-sweeper", label: "Sweep" },
  { id: "overhead", label: "Overhead" },
  { id: "incident", label: "Incident" },
  { id: "pit-box", label: "Pit" },
  { id: "auto", label: "Auto" },
];

export class PitwallUI {
  readonly stage: HTMLElement;
  private readonly root: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly results: HTMLElement;
  private readonly feedLabel: HTMLElement;
  private readonly lapReadout: HTMLElement;
  private readonly clockReadout: HTMLElement;
  private readonly flagReadout: HTMLElement;
  private readonly lightRow: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly pitGraphic: HTMLElement;
  private readonly radar: HTMLElement;
  private readonly towerBody: HTMLElement;
  private readonly carStack: HTMLElement;
  private readonly startButton: HTMLButtonElement;
  private seriesNote: HTMLElement = document.createElement("p");
  private readonly driverA: HTMLElement;
  private readonly driverB: HTMLElement;
  private readonly rows = new Map<number, HTMLTableRowElement>();
  private readonly speedButtons: HTMLButtonElement[] = [];
  private teamId = "vale";
  private seriesId: SeriesConfig["id"] = "open-wheel";
  private laps = 10;
  graphics: GraphicsQuality = "medium";
  private compounds: [CompoundId, CompoundId] = ["soft", "medium"];
  private strategyId = -1;
  focusId = -1;
  private built = false;
  private track: Track | null = null;
  private readonly handlers: PitwallHandlers;

  constructor(root: HTMLElement, handlers: PitwallHandlers) {
    this.root = root;
    this.handlers = handlers;
    root.innerHTML = "";
    const app = el("div", "app");
    const top = el("header", "topbar");
    top.append(
      block("div", "brand", [
        el("span", "brand-mark", "Pitwall"),
        el("span", "brand-sub", "Open Wheel"),
      ]),
    );
    const readouts = el("div", "readouts");
    this.lapReadout = el("span", undefined, "LAP —");
    this.clockReadout = el("span", undefined, "0:00.0");
    this.flagReadout = el("span", "flag", "GRID");
    readouts.append(this.lapReadout, this.clockReadout, this.flagReadout);
    const speeds = el("div", "speeds");
    for (const mult of [1, 2, 4]) {
      const button = el("button", "speed", `${mult}×`) as HTMLButtonElement;
      button.type = "button";
      button.addEventListener("click", () => this.handlers.onSpeed(mult));
      speeds.appendChild(button);
      this.speedButtons.push(button);
    }
    const pause = el("button", "speed pause", "Pause") as HTMLButtonElement;
    pause.type = "button";
    pause.addEventListener("click", () => this.handlers.onTogglePause());
    speeds.appendChild(pause);
    this.speedButtons.push(pause);
    const crash = el("button", "speed crash", "Force crash") as HTMLButtonElement;
    crash.type = "button";
    crash.title = "Debug: steer a car into the wall";
    crash.addEventListener("click", () => this.handlers.onForceCrash());
    speeds.appendChild(crash);
    top.append(readouts, speeds);

    const feed = el("section", "monitor feed");
    const head = el("div", "bezel");
    head.append(el("span", undefined, "World feed"), (this.feedLabel = el("span", undefined, "Chase")));
    this.stage = el("div", "stage");
    this.lightRow = el("div", "light-row");
    for (let i = 0; i < 5; i++) this.lightRow.appendChild(el("i", "lamp"));
    this.banner = el("div", "banner");
    this.pitGraphic = el("div", "pit-graphic");
    const camBar = el("div", "bezel foot");
    for (const cam of CAMERAS) {
      const button = el("button", "cam", cam.label) as HTMLButtonElement;
      button.type = "button";
      button.dataset.cam = cam.id;
      button.addEventListener("click", () => this.handlers.onCamera(cam.id));
      camBar.appendChild(button);
    }
    feed.append(head, this.stage, this.lightRow, this.banner, this.pitGraphic, camBar);

    const tower = el("section", "monitor tower");
    const towerHead = el("div", "bezel");
    this.radar = el("div", "radar");
    towerHead.append(el("span", undefined, "Timing"), this.radar);
    const scroll = el("div", "tower-scroll");
    const table = document.createElement("table");
    table.innerHTML = `<thead><tr><th>P</th><th>#</th><th>Driver</th><th>Gap</th><th>Int</th><th>Last</th><th>Tyre</th></tr></thead>`;
    this.towerBody = document.createElement("tbody");
    table.appendChild(this.towerBody);
    scroll.appendChild(table);
    tower.append(towerHead, scroll);

    this.carStack = el("div", "car-stack");
    const stack = el("aside", "stack");
    stack.append(tower, this.carStack);
    const workspace = el("div", "workspace");
    workspace.append(feed, stack);
    app.append(top, workspace);

    this.menu = el("div", "menu");
    this.results = el("div", "results hidden");
    root.append(app, this.menu, this.results);

    this.startButton = el("button", "start", "Preparing the wall…") as HTMLButtonElement;
    this.startButton.type = "button";
    this.startButton.disabled = true;
    this.driverA = el("div", "compound-row");
    this.driverB = el("div", "compound-row");
    this.renderMenu();
    this.startButton.addEventListener("click", () => {
      this.handlers.onStart({
        seriesId: this.seriesId,
        teamId: this.teamId,
        laps: this.laps,
        compounds: [this.compounds[0], this.compounds[1]],
        quality: this.graphics,
      });
    });
  }

  setTrack(track: Track, ready: boolean): void {
    this.track = track;
    this.paintMap();
    this.startButton.disabled = !ready;
    this.startButton.textContent = ready ? "Lights out" : "Preparing the wall…";
  }

  fail(message: string): void {
    this.track = null;
    const meta = this.menu.querySelector("#circuit-meta");
    if (meta) meta.textContent = message;
    this.startButton.disabled = true;
    this.startButton.textContent = "Circuit failed";
  }

  showMenu(): void {
    this.menu.classList.remove("hidden");
    this.results.classList.add("hidden");
    this.built = false;
    this.rows.clear();
    this.towerBody.replaceChildren();
    this.carStack.replaceChildren();
  }

  beginRace(session: RaceSession): void {
    this.menu.classList.add("hidden");
    this.results.classList.add("hidden");
    this.built = true;
    this.towerBody.replaceChildren();
    this.rows.clear();
    for (const car of session.cars) {
      const row = document.createElement("tr");
      for (let i = 0; i < 7; i++) row.appendChild(document.createElement("td"));
      row.addEventListener("click", () => {
        this.focusId = car.id;
        if (car.player) this.strategyId = car.id;
        this.handlers.onFocus(car.id);
      });
      this.rows.set(car.id, row);
      this.towerBody.appendChild(row);
    }
    this.carStack.replaceChildren();
    for (const id of session.playerIds) {
      this.carStack.appendChild(this.carCard(session, id));
    }
    this.strategyId = session.playerIds[0] ?? 0;
    this.focusId = this.strategyId;
    const tag = this.menu.parentElement?.querySelector(".brand-sub");
    if (tag) tag.textContent = session.series.name;
  }

  update(session: RaceSession, speed: number, paused: boolean): void {
    if (!this.built) return;
    const leader = session.cars[session.order[0]];
    this.lapReadout.textContent = leader ? `LAP ${String(leader.lap).padStart(2, "0")} / ${session.laps}` : "LAP —";
    this.clockReadout.textContent = formatClock(session.raceTime);
    const liveFlag = session.flag === "sc" ? "SC" : session.flag === "yellow" ? "YELLOW" : session.phase === "prestart" ? "GRID" : session.phase === "green" ? "GREEN" : session.phase === "chequered" ? "CHEQUERED" : "FINISH";
    const flag = paused ? "HOLD" : liveFlag;
    this.flagReadout.textContent = flag;
    this.flagReadout.dataset.flag = paused ? "hold" : session.flag !== "green" ? session.flag : session.phase;
    const towerLive = this.root.querySelector(".tower .bezel span:last-child");
    if (towerLive) towerLive.textContent = session.flag === "sc" ? "SAFETY CAR" : session.flag === "yellow" ? "YELLOW" : "LIVE";
    this.speedButtons.forEach((button, index) => {
      const mult = [1, 2, 4][index];
      if (mult) button.classList.toggle("on", !paused && speed === mult);
      else {
        button.classList.toggle("on", paused);
        button.textContent = paused ? "Resume" : "Pause";
      }
    });

    const showLights = session.phase === "prestart";
    this.lightRow.classList.toggle("live", showLights);
    this.lightRow.querySelectorAll(".lamp").forEach((lamp, i) => {
      lamp.classList.toggle("on", showLights && i < session.lights.lit);
    });
    this.banner.textContent = session.phase === "prestart"
      ? "Standing start"
      : session.phase === "chequered"
        ? "Chequered flag"
        : "";
    this.banner.classList.toggle("show", this.banner.textContent.length > 0);

    for (const id of session.order) {
      const car = session.cars[id];
      const row = this.rows.get(id);
      if (!row) continue;
      this.towerBody.appendChild(row);
      const cells = row.children;
      cells[0].textContent = String(car.position);
      cells[1].textContent = car.number;
      cells[2].textContent = car.driver;
      cells[3].textContent = car.position === 1 ? "LEADER" : formatGap(car.gap, car.lapsDown);
      const pitting = car.phase === "pit-lane" || car.phase === "pit-stop" || car.phase === "pit-exit";
      const liveClock = car.phase === "pit-stop" && car.pitLive ? car.pitLive.elapsed.toFixed(2) : "";
      const tower = liveClock || car.towerStatus;
      cells[4].textContent = car.retired
        ? "DNF"
        : tower
          ? tower
          : pitting
            ? "PIT"
            : session.flag === "sc" && car.position === 1
              ? "SC"
              : car.position === 1
                ? "—"
                : formatGap(car.interval, car.intervalLapsDown);
      cells[4].className = car.retired ? "dnf" : car.pitStack ? "stack" : car.towerStatus === "DT" || car.towerStatus.startsWith("+") ? "penalty" : pitting || liveClock ? "pit" : "";
      cells[5].textContent = formatLap(car.lastLap);
      const compound = compoundById(session.series, car.compound);
      cells[6].textContent = `${compound.letter} ${car.tyreAge.toFixed(1)}`;
      (cells[6] as HTMLElement).style.color = compound.color;
      row.classList.toggle("player", car.player);
      row.classList.toggle("focus", car.id === this.focusId);
      row.style.setProperty("--team", car.color);
    }
    this.paintCars(session);
    this.paintPitGraphic(session);
    this.paintRadar(session);
  }

  setCameraLabel(label: string, mode: CameraMode): void {
    this.feedLabel.textContent = label;
    this.stage.parentElement?.querySelectorAll<HTMLButtonElement>(".cam").forEach((button) => {
      button.classList.toggle("on", button.dataset.cam === mode);
    });
  }

  showResults(result: RaceResult): void {
    this.results.classList.remove("hidden");
    const fastest = result.fastestLap === null ? "—" : formatLap(result.fastestLap);
    const card = el("div", "results-card");
    card.append(
      el("p", "eyebrow", `${result.seriesName} · ${result.laps} laps`),
      el("h2", undefined, "Classification"),
      el("p", "meta", `${result.teamName} · fastest lap ${fastest} · ${result.fastestDriver}`),
    );
    const table = document.createElement("table");
    table.className = "results-table";
    table.innerHTML = `<thead><tr><th>P</th><th>Driver</th><th>Team</th><th>Time</th><th>Best</th><th>Stops</th></tr></thead>`;
    const body = document.createElement("tbody");
    for (const row of result.rows) {
      const tr = document.createElement("tr");
      if (row.player) tr.className = "player";
      const gap = row.position === 1 ? formatClock(row.totalTime ?? result.raceTime) : row.gapLabel;
      tr.innerHTML = `<td>${row.position}</td><td><i style="background:${row.color}"></i>${row.number} ${row.driver}</td><td>${row.teamName}</td><td>${gap}</td><td>${formatLap(row.bestLap)}</td><td>${row.pits}<small>${row.pitSummary}</small></td>`;
      body.appendChild(tr);
    }
    table.appendChild(body);
    const again = el("button", "start", "Back to the wall") as HTMLButtonElement;
    again.type = "button";
    again.addEventListener("click", () => this.handlers.onMenu());
    card.append(table, again);
    this.results.replaceChildren(card);
  }

  private renderMenu(): void {
    this.menu.replaceChildren();
    const map = el("div", "menu-map");
    map.id = "circuit-map";
    const card = el("div", "menu-card");
    card.append(
      el("p", "eyebrow", "Team principal"),
      el("h1", undefined, "Pitwall"),
      el("p", "lede", "You don't drive. You watch the monitors, call the stop, and live with the gap it costs."),
      el("h2", undefined, "Series"),
    );
    const seriesRow = el("div", "series-row");
    for (const series of SERIES) {
      const button = el("button", `series${series.available ? "" : " locked"}`) as HTMLButtonElement;
      button.type = "button";
      button.disabled = !series.available;
      button.append(el("strong", undefined, series.name), el("small", undefined, series.available ? "Sprint" : "Later"));
      if (series.id === this.seriesId) button.classList.add("selected");
      button.addEventListener("click", () => {
        if (!series.available) return;
        this.seriesId = series.id;
        this.renderMenu();
      });
      seriesRow.appendChild(button);
    }
    this.seriesNote = el("p", "series-note", getSeries(this.seriesId).blurb);
    card.append(seriesRow, this.seriesNote, el("h2", undefined, "Your garage"));
    const teamRow = el("div", "team-row");
    for (const team of getSeries(this.seriesId).teams) {
      const button = el("button", "team") as HTMLButtonElement;
      button.type = "button";
      button.style.setProperty("--team", team.color);
      button.style.setProperty("--accent", team.accent);
      const copy = el("span");
      copy.append(
        el("strong", undefined, team.name),
        el("small", undefined, `${team.drivers[0].name} · ${team.drivers[1].name}`),
      );
      button.append(el("i"), copy, el("em", undefined, team.code));
      if (team.id === this.teamId) button.classList.add("selected");
      button.addEventListener("click", () => {
        this.teamId = team.id;
        this.renderMenu();
      });
      teamRow.appendChild(button);
    }
    card.append(teamRow, el("h2", undefined, "Distance"));
    const laps = el("div", "segment");
    const series = getSeries(this.seriesId);
    if (!series.raceLengths.includes(this.laps)) this.laps = series.defaultLaps;
    for (const count of series.raceLengths) {
      const button = el("button", count === this.laps ? "selected" : "", `${count} laps`) as HTMLButtonElement;
      button.type = "button";
      button.addEventListener("click", () => {
        this.laps = count;
        this.renderMenu();
      });
      laps.appendChild(button);
    }
    card.append(laps, el("h2", undefined, "Graphics"));
    const graphics = el("div", "segment");
    for (const level of ["low", "medium", "high"] as const) {
      const button = el("button", level === this.graphics ? "selected" : "", level) as HTMLButtonElement;
      button.type = "button";
      button.addEventListener("click", () => {
        this.graphics = level;
        this.renderMenu();
      });
      graphics.appendChild(button);
    }
    card.append(graphics, el("h2", undefined, "Starting compound"));
    const team = series.teams.find((entry) => entry.id === this.teamId) ?? series.teams[0];
    this.fillCompounds(this.driverA, team, 0);
    this.fillCompounds(this.driverB, team, 1);
    const meta = el("p", "meta");
    meta.id = "circuit-meta";
    card.append(this.driverA, this.driverB, meta, this.startButton);
    this.menu.append(map, card);
    this.paintMap();
  }

  private paintMap(error?: string): void {
    const map = this.menu.querySelector("#circuit-map");
    const meta = this.menu.querySelector("#circuit-meta");
    const track = this.track;
    if (map) map.innerHTML = !track || error ? "" : circuitSvg(track);
    if (meta && track && !error) {
      const pit = Math.round(track.pit.exitS - track.pit.entryS);
      meta.textContent = `${track.name} · ${(track.length / 1000).toFixed(2)} km · 3 sectors · pit lane ${pit} m`;
    } else if (meta && error) meta.textContent = error;
  }

  private fillCompounds(row: HTMLElement, team: TeamConfig, index: 0 | 1): void {
    row.replaceChildren(el("span", "driver-name", team.drivers[index].name));
    const slicks = getSeries(this.seriesId).compounds.filter((compound) => compound.id === "soft" || compound.id === "medium" || compound.id === "hard");
    for (const compound of slicks) {
      const button = el("button", "compound", compound.letter) as HTMLButtonElement;
      button.type = "button";
      button.style.background = compound.color;
      button.style.color = compound.ink;
      if (this.compounds[index] === compound.id) button.classList.add("selected");
      button.addEventListener("click", () => {
        this.compounds[index] = compound.id;
        this.renderMenu();
      });
      row.appendChild(button);
    }
  }

  private carCard(session: RaceSession, id: number): HTMLElement {
    const card = el("section", "monitor car-card");
    card.dataset.id = String(id);
    const head = el("div", "bezel");
    head.append(el("span", "car-driver"), el("span", "car-speed"));
    const body = el("div", "car-body");
    const tyreHead = el("div", "tyre-head");
    tyreHead.append(el("b", "compound-pill"), el("span", "tyre-age"));
    const wear = el("div", "wear-grid");
    for (const label of ["FL", "FR", "RL", "RR"]) {
      const item = el("label", undefined, `${label} `);
      item.appendChild(el("i"));
      wear.appendChild(item);
    }
    const fuel = el("div", "fuel-line");
    fuel.append(el("span", "fuel-read"), el("i", "fuel-bar"));
    const damage = el("div", "damage");
    for (const label of ["Front wing", "Rear wing", "Floor", "Suspension"]) {
      const row = el("div");
      row.append(el("span", undefined, label), el("i"));
      damage.appendChild(row);
    }
    const strategy = el("div", "strategy");
    const compounds = el("div", "compounds");
    for (const compound of session.series.compounds) {
      const button = el("button", "box", compound.letter) as HTMLButtonElement;
      button.type = "button";
      button.dataset.compound = compound.id;
      button.title = `Box ${compound.label}`;
      button.style.borderColor = compound.color;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        this.strategyId = id;
        this.focusId = id;
        this.handlers.onBox(id, compound.id);
      });
      compounds.appendChild(button);
    }
    const toggles = el("div", "toggles");
    const wing = el("button", "box wing", "Wing") as HTMLButtonElement;
    wing.type = "button";
    wing.addEventListener("click", (event) => {
      event.stopPropagation();
      this.handlers.onRepairWing(id);
    });
    const stack = el("button", "box stack", "Stack") as HTMLButtonElement;
    stack.type = "button";
    stack.addEventListener("click", (event) => {
      event.stopPropagation();
      this.strategyId = id;
      this.focusId = id;
      this.handlers.onStack(id);
    });
    toggles.append(wing, stack);
    strategy.append(compounds, toggles, el("p", "radio"));
    body.append(strategy, tyreHead, wear, fuel, el("p", "pit-hint"), el("div", "pit-readout"), damage, el("p", "damage-note"));
    card.append(head, body);
    card.addEventListener("click", () => {
      this.strategyId = id;
      this.focusId = id;
      this.handlers.onFocus(id);
    });
    return card;
  }

  private paintCars(session: RaceSession): void {
    for (const card of this.carStack.querySelectorAll<HTMLElement>(".car-card")) {
      const id = Number(card.dataset.id);
      const car = session.cars[id];
      if (!car) continue;
      card.classList.toggle("selected", id === this.focusId && car.player);
      const compound = compoundById(session.series, car.compound);
      const driver = card.querySelector(".car-driver");
      const speed = card.querySelector(".car-speed");
      if (driver) driver.textContent = `${car.number}  ${car.driver}`;
      if (speed) speed.textContent = `${Math.round(car.speedKph)} km/h`;
      const pill = card.querySelector(".compound-pill") as HTMLElement;
      pill.textContent = compound.label;
      pill.style.background = compound.color;
      pill.style.color = compound.ink;
      const age = card.querySelector(".tyre-age");
      if (age) age.textContent = `${car.tyreAge.toFixed(1)} laps on set`;
      const bars = card.querySelectorAll(".wear-grid i");
      car.tyreWear.forEach((wear, index) => {
        const bar = bars[index] as HTMLElement | undefined;
        if (!bar) return;
        const pct = Math.min(100, wear * 100);
        bar.style.background = `linear-gradient(90deg, ${compound.color} ${pct}%, #2c3340 ${pct}%)`;
      });
      const fuelLaps = car.fuelKg / Math.max(0.1, car.fuelPerLap);
      const fuel = card.querySelector(".fuel-read");
      if (fuel) fuel.textContent = `Fuel ${car.fuelKg.toFixed(1)} kg · ${fuelLaps.toFixed(1)} laps`;
      const fuelBar = card.querySelector(".fuel-bar") as HTMLElement;
      const full = Math.max(1, session.laps * car.fuelPerLap * 1.16);
      fuelBar.style.setProperty("--level", String(Math.max(0.04, Math.min(1, car.fuelKg / full))));
      const parts = [car.damage.frontWing, car.damage.rearWing, car.damage.floor, car.damage.suspension];
      card.querySelectorAll(".damage i").forEach((node, index) => {
        const level = parts[index] ?? 1;
        const bar = node as HTMLElement;
        bar.style.setProperty("--level", String(level));
        bar.style.setProperty("--ink", level > 0.66 ? "var(--good)" : level > 0.35 ? "#f0c14a" : "var(--hot)");
      });
      const holes = car.punctures.filter(Boolean).length;
      const note = card.querySelector(".damage-note");
      if (note) {
        note.textContent = car.retired
          ? "Retired"
          : holes
            ? `${holes} puncture${holes === 1 ? "" : "s"} · wing repair adds 5.2s`
            : car.damage.frontWing < 0.95
              ? "Aero damage · new front wing is 5.2s"
              : "All bodywork intact";
      }
      const locked = car.phase === "pit-stop" || car.phase === "finished" || car.phase === "pit-lane" || car.phase === "pit-exit";
      card.querySelectorAll<HTMLButtonElement>(".box[data-compound]").forEach((button) => {
        const compoundId = button.dataset.compound as CompoundId;
        const def = session.series.compounds.find((item) => item.id === compoundId);
        const armed = car.pitArmed && car.pitCompound === compoundId;
        button.classList.toggle("armed", armed);
        button.disabled = locked && !armed;
        button.textContent = armed ? pitStatus(car) : `Box ${def?.label ?? ""}`;
        if (locked) button.disabled = true;
      });
      const wing = card.querySelector<HTMLButtonElement>(".wing");
      if (wing) {
        wing.classList.toggle("armed", car.repairWing);
        wing.textContent = car.repairWing ? "Wing on" : "Wing";
        wing.disabled = car.retired || car.phase === "pit-stop" || car.phase === "finished";
      }
      const stack = card.querySelector<HTMLButtonElement>(".stack");
      if (stack) {
        const busy = car.phase === "pit-stop" || car.phase === "pit-lane" || car.phase === "pit-exit" || car.retired;
        stack.disabled = busy;
        stack.classList.toggle("armed", car.pitStack || (car.pitArmed && session.cars.some((other) => other.player && other.id !== car.id && other.pitArmed)));
        stack.textContent = stack.classList.contains("armed") ? "Stacked" : "Stack";
      }
      const radio = card.querySelector(".radio");
      if (radio) radio.textContent = car.radio;
      const hint = card.querySelector(".pit-hint");
      if (hint) hint.textContent = car.pitHint;
      const readout = card.querySelector(".pit-readout");
      if (readout) readout.innerHTML = stopReadout(car);
    }
  }

  private paintRadar(session: RaceSession): void {
    const cells = session.forecast.map((chance, index) => {
      const lap = index + 1;
      const leader = session.cars[session.order[0]];
      const now = leader ? leader.lap === lap : index === 0;
      const height = Math.max(3, Math.round(chance * 22));
      return `<i class="${now ? "now" : ""}" style="height:${height}px" title="L${lap} ${Math.round(chance * 100)}%"></i>`;
    });
    this.radar.innerHTML = `<span>Radar</span>${cells.join("")}`;
    this.radar.classList.toggle("wet", session.rain > 0.2);
  }

  private paintPitGraphic(session: RaceSession): void {
    const focus = session.cars[this.focusId];
    const car = focus?.player && (focus.phase === "pit-stop" || focus.phase === "pit-exit")
      ? focus
      : session.cars.find((candidate) => candidate.player && candidate.phase === "pit-stop")
        ?? session.cars.find((candidate) => candidate.phase === "pit-stop");
    if (!car || (!car.pitLive && !car.lastPit)) {
      this.pitGraphic.classList.remove("show");
      this.pitGraphic.innerHTML = "";
      return;
    }
    const live = car.pitLive;
    const report = car.lastPit;
    const clock = live ? live.elapsed.toFixed(2) : (report?.stationary.toFixed(2) ?? "");
    const label = live?.label ?? (car.phase === "pit-exit" ? "RELEASED" : "STOP");
    const wheels = live ? live.wheels.map((wheel, index) => wheelLine(index, Math.max(0, Math.min(live.elapsed, wheel.done) - wheel.gunOn), wheel.fault, live.elapsed >= wheel.done)) : report ? report.wheels.map((time, index) => wheelLine(index, time, report.faults[index], true)) : [];
    const tags = [
      live?.underSc || report?.underSc ? "SC" : "",
      live?.wing || report?.wing ? "WING" : "",
      live?.penaltyNote || report?.penaltyNote || "",
    ].filter(Boolean);
    this.pitGraphic.classList.add("show");
    this.pitGraphic.innerHTML = `<div class="pit-clock"><b>${clock}</b><span>STATIONARY</span></div><div class="pit-meta"><strong>${car.number} ${car.driver}</strong><em>${label}</em>${tags.map((tag) => `<i>${tag}</i>`).join("")}</div><ol>${wheels.join("")}</ol>`;
  }
}

const CORNERS = ["FL", "FR", "RL", "RR"];

function wheelLine(index: number, seconds: number, fault: WheelFault, done: boolean): string {
  const name = CORNERS[index] ?? "W";
  const tag = fault === "slow-gun" ? " SLOW" : fault === "cross-thread" ? " X-THREAD" : "";
  return `<li class="${done ? "done" : ""}"><span>${name}</span><b>${seconds.toFixed(2)}</b><small>${tag}</small></li>`;
}

function stopReadout(car: CarPublic): string {
  const live = car.pitLive;
  const report = car.lastPit;
  if (!live && !report) return "";
  const wheels = live
    ? live.wheels.map((wheel, index) => {
        const shown = Math.max(0, Math.min(live.elapsed, wheel.done) - wheel.gunOn);
        const tag = wheel.fault === "none" ? "" : wheel.fault === "slow-gun" ? " slow" : " x-thread";
        return `${CORNERS[index]} ${shown.toFixed(2)}${tag}`;
      })
    : report!.wheels.map((time, index) => {
        const fault = report!.faults[index];
        const tag = fault === "slow-gun" ? " slow" : fault === "cross-thread" ? " x-thread" : "";
        return `${CORNERS[index]} ${time.toFixed(2)}${tag}`;
      });
  const clock = live ? `Stationary ${live.elapsed.toFixed(2)} / ${live.stationary.toFixed(2)}` : `Last stop ${report!.stationary.toFixed(2)}s`;
  const extra = live?.penaltyNote || report?.penaltyNote || "";
  const sc = (live?.underSc || report?.underSc) ? " · under SC" : "";
  return `${clock}${sc}${extra ? ` · ${extra}` : ""}<br>${wheels.join("  ")}`;
}

function pitStatus(car: CarPublic): string {
  if (car.phase === "pit-stop") return `Stop ${car.pitCountdown.toFixed(1)}s`;
  if (car.phase === "pit-lane" || car.phase === "pit-exit") return "In the pit lane";
  return car.pitThisLap ? "Cancel · this lap" : "Cancel · next lap";
}

function circuitSvg(track: Track): string {
  const b = track.bounds;
  const pad = 48;
  const w = b.maxX - b.minX + pad * 2;
  const h = b.maxZ - b.minZ + pad * 2;
  const mapPoint = (x: number, z: number) => `${(x - b.minX + pad).toFixed(1)},${(b.maxZ - z + pad).toFixed(1)}`;
  const line = track.samples.filter((_, i) => i % 2 === 0).map((s) => mapPoint(s.x, s.z)).join(" ");
  const pit = track.pit.samples.filter((_, i) => i % 2 === 0).map((s) => mapPoint(s.x, s.z)).join(" ");
  const start = track.pointAt(2, 0);
  return `<svg viewBox="0 0 ${w.toFixed(0)} ${h.toFixed(0)}" class="circuit-svg" aria-hidden="true"><polyline points="${line}"/><polyline class="pit" points="${pit}"/><circle cx="${(start.x - b.minX + pad).toFixed(1)}" cy="${(b.maxZ - start.z + pad).toFixed(1)}" r="8"/></svg>`;
}

function el(tag: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function block(tag: string, className: string, children: HTMLElement[]): HTMLElement {
  const node = el(tag, className);
  node.append(...children);
  return node;
}
