class_name RaceSession
extends Node3D
## One race. Cars are Jolt rigid bodies; the player only calls the pitwall.

signal race_over

var track: Circuit
var line: RacingLine
var series: SeriesConfig
var car_class: CarClassConfig
var cars: Array = []
var order: Array = []
var laps: int = 10
var seed_value: int = 1
var race_time: float = 0.0
var phase: String = "prestart"
var lights: int = 0
var lights_out: bool = false
var rng: Mathx.Rng
var auto_pit: bool = true
var player_team: String = "vale"
var on_track_overtakes: int = 0
var max_speed: float = 0.0
var flag: String = "green"
var yellow_sector: int = 0
var debris: Array = []
var debris_spawned: int = 0
var saw_yellow := false
var saw_sc := false
var saw_wet_tyre := false
var saw_slick_return := false
var weather: Weather
var tod := 0.0
var tod_mode := "day"
var saw_driver_swap := false
var _pair_leader: Dictionary = {}
var _incident_until: float = 0.0
var _clear_since: float = 0.0
var lateral_samples: Array = []
var results: Array = []
var fastest_driver: String = ""
var fastest_lap: float = -1.0
var focus_id: int = 0
var verbose: bool = false

var _opts: Dictionary = {}
var _lights_out_at: float = 3.2
var _brain := DriverAI.new()
var _sample_acc: float = 0.0
var _log_acc: float = 0.0
var _done_emitted: bool = false
var _compounds: Dictionary = {}


func configure(opts: Dictionary) -> void:
	_opts = opts


func _ready() -> void:
	_start()


func request_pit(car_id: int, compound_id: String) -> void:
	if car_id < 0 or car_id >= cars.size():
		return
	var car: RaceCar = cars[car_id]
	if car.retired or car.finished:
		return
	if car.phase == "pit-lane" or car.phase == "pit-stop" or car.phase == "pit-exit":
		return
	car.pit_armed = true
	car.pit_compound_id = compound_id


func cancel_pit(car_id: int) -> void:
	if car_id < 0 or car_id >= cars.size():
		return
	var car: RaceCar = cars[car_id]
	if car.phase == "racing" or car.phase == "grid":
		car.pit_armed = false


func set_pace(car_id: int, mode: String) -> void:
	if car_id < 0 or car_id >= cars.size():
		return
	if mode != "push" and mode != "standard" and mode != "save":
		return
	cars[car_id].pace_mode = mode


func focus_car() -> RaceCar:
	if cars.is_empty():
		return null
	return cars[clampi(focus_id, 0, cars.size() - 1)]


func player_cars() -> Array:
	var out: Array = []
	for car in cars:
		if car.player:
			out.append(car)
	return out


func lateral_spread() -> float:
	var buckets := {}
	for rec in lateral_samples:
		var b := int(float(rec.s) / 50.0)
		if not buckets.has(b):
			buckets[b] = []
		buckets[b].append(float(rec.lat))
	var acc := 0.0
	var n := 0
	for key in buckets.keys():
		var vals: Array = buckets[key]
		if vals.size() < 12:
			continue
		var mean := 0.0
		for v in vals:
			mean += float(v)
		mean /= float(vals.size())
		var varc := 0.0
		for v in vals:
			varc += (float(v) - mean) * (float(v) - mean)
		varc /= float(vals.size())
		acc += sqrt(varc)
		n += 1
	if n == 0:
		return 0.0
	return acc / float(n)


func _start() -> void:
	var series_id := str(_opts.get("series_id", "open-wheel"))
	series = _series_by_id(series_id)
	if series == null or not series.available:
		push_error("Series is not available: %s" % series_id)
		return
	car_class = series.car_class as CarClassConfig
	laps = int(_opts.get("laps", series.default_laps))
	player_team = str(_opts.get("team_id", "vale"))
	seed_value = int(_opts.get("seed", 1))
	if seed_value == 0:
		seed_value = 1
	auto_pit = bool(_opts.get("auto_pit", true))
	verbose = bool(_opts.get("verbose", false))
	rng = Mathx.Rng.new(seed_value)
	for compound in series.compounds:
		_compounds[compound.id] = compound
	track = Circuit.build()
	line = RacingLine.new()
	line.build(track)
	tod_mode = str(_opts.get("tod", "day"))
	weather = Weather.new()
	var preset: Array = _opts.get("forecast", [])
	weather.setup(laps, seed_value, str(_opts.get("weather", "changeable")), preset, track.length)
	if bool(_opts.get("force_rain", false)):
		weather.force_on()
	_build_static()
	_build_field()
	var instant := bool(_opts.get("instant_green", false))
	_lights_out_at = 0.04 if instant else 2.7 + rng.f() * 0.45
	for car in cars:
		car.release_time = 0.0 if instant else _lights_out_at + car.release_time
		if instant:
			car.release_time = 0.0
	if not _is_headless():
		var dress = load("res://scripts/render/track_visual.gd")
		if dress != null:
			dress.build(self, track, series)
		var cars_vis = load("res://scripts/render/car_visual.gd")
		if cars_vis != null:
			for car in cars:
				var vis = cars_vis.new()
				car.add_child(vis)
				vis.build(car)
		var sky = load("res://scripts/render/world_dress.gd")
		if sky != null:
			sky.build(self)
		var sky_view := Node.new()
		sky_view.set_script(load("res://scripts/render/weather_view.gd"))
		sky_view.name = "WeatherView"
		add_child(sky_view)
		sky_view.bind(self)
	if _opts.has("force_pit") and not cars.is_empty():
		request_pit(int(_opts.force_pit), str(_opts.get("force_pit_compound", "hard")))
	if verbose:
		print("TRACK %.0fm  samples %d  pit %.0fm  boxes %d" % [track.length, track.samples.size(), track.pit_length, track.pit_boxes.size()])


func _physics_process(delta: float) -> void:
	if phase == "complete" or track == null:
		return
	race_time += delta
	_update_lights()
	_flags(delta)
	_tick_weather(delta)
	_tick_clock(delta)
	_blue_flags()
	for car in cars:
		_release(car)
		_consume_hits(car)
		car.speed_limit = 400.0
		if flag == "yellow":
			car.speed_limit = 52.0
		elif flag == "sc":
			car.speed_limit = 36.0
		if car.global_basis.y.dot(Vector3.UP) < -0.25 and car.phase == "racing":
			car.invert_time += delta
			if car.invert_time > 3.0:
				_retire(car, "ROLLED")
		else:
			car.invert_time = 0.0
		if car.damage.terminal and car.phase == "racing":
			_retire(car, "DAMAGE")
		if absf(car.speed) < 100.0 and car.global_basis.y.dot(Vector3.UP) > 0.7:
			max_speed = maxf(max_speed, absf(car.speed))
		if car.phase == "grid":
			continue
		var old_s: float = car.s
		var old_travel: float = car.travel
		_progress(car)
		var ds: float = car.travel - old_travel
		car.local_wet = weather.local_at(car.s, car.lateral) if weather != null else 0.0
		if series.driver_stints and car.phase == "racing":
			car.stamina = maxf(0.0, car.stamina - delta / 80.0)
		_tyres_and_fuel(car, ds, delta)
		_pits(car, old_s, delta)
		_stuck(car, delta)
		if car.phase != "pit-stop" and not car.retired:
			_brain.decide(car, track, line, cars, race_time, delta)
	_rank()
	_sample(delta)
	_update_ai_pits()
	if verbose:
		_log_acc += delta
		if _log_acc >= 8.0:
			_log_acc = 0.0
			_log_line()
	_maybe_finish()


func _release(car: RaceCar) -> void:
	if car.phase != "grid":
		return
	if not lights_out or race_time < car.release_time:
		return
	car.phase = "racing"
	car.freeze = false
	car.lap_start = race_time


func _progress(car: RaceCar) -> void:
	var pos := car.global_position
	var proj := track.project(pos.x, pos.z, car.hint)
	var new_s := float(proj.s)
	var prev := car.s
	car.hint = int(proj.index)
	car.lateral = float(proj.lateral)
	var ds := Mathx.forward_delta(prev, new_s, track.length)
	if float(proj.distance) > 18.0 or ds > 30.0 or ds < -12.0:
		ds = 0.0
		if float(proj.distance) > 18.0:
			new_s = prev
	car.travel += ds
	if Mathx.passed_forward(prev, new_s, 0.0, track.length) and car.phase != "grid":
		car.crossings += 1
		if car.crossings == 1:
			car.lap_start = race_time
		else:
			var lap_t := race_time - car.lap_start
			if lap_t > 8.0:
				car.last_lap = lap_t
				if car.best_lap < 0.0 or lap_t < car.best_lap:
					car.best_lap = lap_t
			car.lap_start = race_time
			car.laps_completed = car.crossings - 1
			if car.laps_completed >= laps and not car.finished:
				car.finished = true
				car.finish_time = race_time
	car.s = new_s
	var bucket := int(car.travel / 10.0)
	if bucket > car.last_stamp_bucket:
		for b in range(car.last_stamp_bucket + 1, bucket + 1):
			car.stamps[b] = race_time
		car.last_stamp_bucket = bucket


func _tyres_and_fuel(car: RaceCar, ds: float, delta: float) -> void:
	if car.phase == "pit-stop" or car.retired:
		return
	var dist := maxf(0.0, ds)
	var stress := clampf(0.3 + car.cmd_brake * 0.75 + absf(car.angular_velocity.y) * 0.35, 0.25, 1.65)
	var steer_hint := clampf(car.angular_velocity.y, -1.0, 1.0)
	for i in 4:
		var side := 1.0
		if i == 0 or i == 2:
			side = 1.0 + maxf(steer_hint, 0.0) * 0.45
		else:
			side = 1.0 + maxf(-steer_hint, 0.0) * 0.45
		car.tyre_wear[i] = minf(1.0, float(car.tyre_wear[i]) + car.wear_per_meter * dist * stress * side * car.wear_mul())
	car.tyre_temp += (stress * 16.0 - (car.tyre_temp - 64.0) * 0.22) * delta
	var wet := car.local_wet
	if car.compound_id == "intermediate" and wet < 0.28:
		car.tyre_temp += (1.0 - wet / 0.28) * 18.0 * delta
		for i in 4:
			car.tyre_wear[i] = minf(1.0, float(car.tyre_wear[i]) + car.wear_per_meter * dist * 0.65)
	elif car.compound_id == "wet" and wet < 0.42:
		car.tyre_temp += (1.0 - wet / 0.42) * 12.0 * delta
		for i in 4:
			car.tyre_wear[i] = minf(1.0, float(car.tyre_wear[i]) + car.wear_per_meter * dist * 0.4)
	elif _slick(car.compound_id) and wet > 0.3:
		car.tyre_temp -= 10.0 * wet * delta
		for i in 4:
			car.tyre_wear[i] = minf(1.0, float(car.tyre_wear[i]) + car.wear_per_meter * dist * wet * 0.5)
	car.tyre_temp = clampf(car.tyre_temp, 35.0, 145.0)
	var burn := (car.fuel_per_lap / track.length) * dist * car.fuel_mul() * (0.35 + 0.65 * car.cmd_throttle)
	car.fuel = maxf(0.0, car.fuel - burn)
	car.engine_mul = 0.22 if car.fuel <= 0.05 else 1.0
	var target_mass := car.base_mass + car.fuel
	if absf(car.mass - target_mass) > 0.35:
		car.mass = target_mass


func _pits(car: RaceCar, old_s: float, delta: float) -> void:
	if car.retired or car.finished:
		return
	if car.pit_armed and car.phase == "racing" and Mathx.passed_forward(old_s, car.s, track.pit_entry_s, track.length):
		car.phase = "pit-lane"
		car.pit_armed = false
	if car.phase == "pit-lane":
		var proj := track.pit_project(car.global_position.x, car.global_position.z, car.pit_hint)
		car.pit_hint = int(proj.index)
		var along := float(proj.s_pit) - car.box_s_pit
		var occupied := _box_occupied(car)
		if not occupied and along > -6.0 and absf(car.speed) < 1.45:
			_begin_stop(car)
		elif not occupied and along > 8.0 and absf(car.speed) < 2.2:
			_begin_stop(car)
	if car.phase == "pit-stop":
		car.pit_timer += delta
		_advance_stop(car)
	if car.phase == "pit-exit":
		car.pit_timer += delta
		var exit_proj := track.pit_project(car.global_position.x, car.global_position.z, car.pit_hint)
		car.pit_hint = int(exit_proj.index)
		var merged := float(exit_proj.s_track) >= track.pit_exit_s - 12.0
		var on_track := absf(car.lateral) < track.half_width + 4.0
		if merged or on_track or car.pit_timer > 14.0:
			if not on_track and not merged:
				car.pending_recover = track.point_at(track.pit_exit_s + 36.0, 0.0)
				car.launch_speed = 24.0
			car.phase = "racing"


func _begin_stop(car: RaceCar) -> void:
	car.phase = "pit-stop"
	car.freeze = true
	car.linear_velocity = Vector3.ZERO
	car.angular_velocity = Vector3.ZERO
	car.pit_timer = 0.0
	car.pit_held = false
	car.pit_penalty = ""
	var under := flag == "sc" or flag == "yellow"
	car.pit_plan = PitPlan.build(car.pit_base, car.crew, car.repair_wing, under, car.rng)
	car.pit_duration = float(car.pit_plan.stationary)
	if car.swap_driver:
		car.pit_duration += 5.0
		car.pit_plan["stationary"] = float(car.pit_plan.stationary) + 5.0
	car.pit_label = "ON MARKS"
	car.wheel_service = []
	for wheel in car.pit_plan.wheels:
		car.wheel_service.append(float(wheel.done) - float(wheel.gun_on))
	car.speed = 0.0


func _advance_stop(car: RaceCar) -> void:
	if car.pit_plan.is_empty():
		_complete_stop(car)
		return
	var elapsed := car.pit_timer
	var stationary := float(car.pit_plan.stationary)
	if elapsed >= stationary and not car.pit_held:
		if _release_unsafe(car):
			car.pit_held = true
			car.pit_penalty = "UNSAFE +5s"
			car.pit_duration = elapsed + 5.0
			car.pit_label = "UNSAFE"
			return
		_complete_stop(car)
		return
	if car.pit_held and elapsed >= car.pit_duration and not _release_unsafe(car):
		_complete_stop(car)
		return
	car.pit_label = PitPlan.label_at(car.pit_plan, elapsed, car.pit_held)


func _release_unsafe(car: RaceCar) -> bool:
	for other in cars:
		if other == car or other.retired:
			continue
		if other.phase != "pit-lane" and other.phase != "pit-exit":
			continue
		if absf(other.speed) < 8.0:
			continue
		var ahead: float = float(other.s) - car.s
		if ahead < -4.0 or ahead > 22.0:
			continue
		return true
	return false


func _complete_stop(car: RaceCar) -> void:
	var next_id := car.pit_compound_id if _compounds.has(car.pit_compound_id) else "medium"
	_apply_compound(car, next_id)
	car.tyre_wear = [0.02, 0.02, 0.02, 0.02]
	car.tyre_temp = 76.0
	car.damage.punctures = [false, false, false, false]
	for i in 4:
		car.damage.wheel_detached[i] = false
	if car.repair_wing or (not car.pit_plan.is_empty() and bool(car.pit_plan.get("wing", false))):
		car.damage.repair_front()
	car.repair_wing = false
	if car.swap_driver and car.driver_names.size() > 1:
		car.driver_index = (car.driver_index + 1) % car.driver_names.size()
		car.driver_name = car.driver_names[car.driver_index]
		car.stamina = 1.0
		car.swap_driver = false
		saw_driver_swap = true
	car.pit_count += 1
	car.pit_completed = true
	car.phase = "pit-exit"
	car.freeze = false
	car.pit_timer = 0.0
	car.pending_recover = track.pit_pose_at(car.box_s_pit + 22.0)
	car.launch_speed = 18.0


func _box_occupied(car: RaceCar) -> bool:
	for other in cars:
		if other != car and other.team_index == car.team_index and other.phase == "pit-stop":
			return true
	return false


func _stuck(car: RaceCar, delta: float) -> void:
	if car.phase != "racing" or car.finished:
		car.stuck_time = 0.0
		return
	var off := absf(car.lateral) > track.wall_lat + 2.5
	if off or absf(car.speed) < 1.7:
		car.stuck_time += delta
	else:
		car.stuck_time = maxf(0.0, car.stuck_time - delta * 2.0)
	if car.stuck_time < (1.2 if off else 4.5):
		return
	var lat := clampf(car.lateral, -(track.half_width - 1.6), track.half_width - 1.6)
	car.pending_recover = track.point_at(car.s, lat)
	car.stuck_time = 0.0
	car.recoveries += 1
	if verbose:
		print("RECOVER car %s (%d)" % [car.driver_name, car.recoveries])
	if car.recoveries >= 4:
		car.retired = true
		car.phase = "retired"
		car.freeze = true


func _rank() -> void:
	var prev := {}
	for car in cars:
		prev[car.id] = car.prev_travel
	order = cars.duplicate()
	order.sort_custom(func(a: RaceCar, b: RaceCar) -> bool:
		if a.retired != b.retired:
			return not a.retired
		return a.travel > b.travel
	)
	for i in order.size():
		order[i].place = i + 1
	var class_counts := {}
	for car in order:
		if car.retired:
			continue
		var n := int(class_counts.get(car.class_id, 0)) + 1
		class_counts[car.class_id] = n
		car.class_place = n
	for i in cars.size():
		for j in range(i + 1, cars.size()):
			var a: RaceCar = cars[i]
			var b: RaceCar = cars[j]
			if a.phase != "racing" or b.phase != "racing" or a.finished or b.finished:
				continue
			var key := "%d-%d" % [mini(a.id, b.id), maxi(a.id, b.id)]
			var leader_id := a.id if a.travel > b.travel else b.id
			var margin := absf(a.travel - b.travel)
			if margin < 12.0:
				continue
			if not _pair_leader.has(key):
				_pair_leader[key] = leader_id
			elif int(_pair_leader[key]) != leader_id:
				_pair_leader[key] = leader_id
				on_track_overtakes += 1
	var leader: RaceCar = order[0]
	for i in order.size():
		var car: RaceCar = order[i]
		if car == leader or car.retired:
			car.gap_valid = false
			car.gap_s = 0.0
		else:
			_set_gap(car, leader, true)
		if i == 0 or car.retired:
			car.interval_valid = false
			car.interval_s = 0.0
		else:
			_set_gap(car, order[i - 1], false)
		car.prev_travel = car.travel


func _set_gap(car: RaceCar, ahead: RaceCar, to_leader: bool) -> void:
	var bucket := int(car.travel / 10.0)
	var gap := maxf(0.0, (ahead.travel - car.travel) / maxf(car.speed, 18.0))
	if ahead.stamps.has(bucket):
		gap = maxf(0.0, race_time - float(ahead.stamps[bucket]))
	if to_leader:
		car.gap_valid = true
		car.gap_s = gap
	else:
		car.interval_valid = true
		car.interval_s = gap


func _sample(delta: float) -> void:
	_sample_acc += delta
	if _sample_acc < 0.25:
		return
	_sample_acc = 0.0
	for car in cars:
		if car.phase == "racing" and not car.finished:
			lateral_samples.append({"s": car.s, "lat": car.lateral})


func _maybe_finish() -> void:
	if phase == "prestart":
		return
	for car in cars:
		if not car.finished and not car.retired:
			return
	phase = "complete"
	_build_results()
	if not _done_emitted:
		_done_emitted = true
		race_over.emit()


func _build_results() -> void:
	var rows: Array = cars.duplicate()
	rows.sort_custom(func(a: RaceCar, b: RaceCar) -> bool:
		if a.retired != b.retired:
			return not a.retired
		if a.laps_completed != b.laps_completed:
			return a.laps_completed > b.laps_completed
		if a.finish_time >= 0.0 and b.finish_time >= 0.0:
			return a.finish_time < b.finish_time
		return a.travel > b.travel
	)
	results.clear()
	fastest_lap = -1.0
	fastest_driver = ""
	var winner: RaceCar = rows[0]
	for i in rows.size():
		var car: RaceCar = rows[i]
		if car.best_lap > 0.0 and (fastest_lap < 0.0 or car.best_lap < fastest_lap):
			fastest_lap = car.best_lap
			fastest_driver = car.driver_name
		var gap_label := "LEADER"
		if i > 0:
			if car.retired:
				gap_label = "DNF"
			elif winner.finish_time >= 0.0 and car.finish_time >= 0.0 and car.laps_completed == winner.laps_completed:
				gap_label = Mathx.format_gap(car.finish_time - winner.finish_time, true, 0)
			elif car.laps_completed < winner.laps_completed:
				gap_label = "+%d LAP" % (winner.laps_completed - car.laps_completed)
			else:
				gap_label = Mathx.format_gap(maxf(0.0, winner.travel - car.travel) / 40.0, true, 0)
		results.append({
			"position": i + 1,
			"number": car.number,
			"driver": car.driver_name,
			"team": car.team_name,
			"color": car.color,
			"player": car.player,
			"laps": car.laps_completed,
			"gap": gap_label,
			"best": car.best_lap,
			"pits": car.pit_count,
			"compound": car.compound_letter,
			"retired": car.retired,
		})


func _update_lights() -> void:
	if lights_out:
		return
	var marks: Array[float] = [0.35, 0.85, 1.3, 1.75, 2.2]
	var count := 0
	for mark in marks:
		if race_time >= mark and race_time < _lights_out_at:
			count += 1
	lights = count
	if race_time >= _lights_out_at:
		lights_out = true
		lights = 0
		phase = "green"


func _build_static() -> void:
	var ground := StaticBody3D.new()
	ground.name = "Ground"
	ground.collision_layer = 1
	ground.collision_mask = 0
	var gshape := CollisionShape3D.new()
	var boundary := WorldBoundaryShape3D.new()
	boundary.plane = Plane(Vector3.UP, 0.0)
	gshape.shape = boundary
	ground.add_child(gshape)
	add_child(ground)

	var walls := StaticBody3D.new()
	walls.name = "Walls"
	walls.collision_layer = 2
	walls.collision_mask = 0
	var mat := PhysicsMaterial.new()
	mat.friction = 0.35
	mat.bounce = 0.08
	walls.physics_material_override = mat
	for w in track.walls:
		var col := CollisionShape3D.new()
		var box := BoxShape3D.new()
		box.size = Vector3(float(w.hx) * 2.0, float(w.hy) * 2.0, float(w.hz) * 2.0)
		col.shape = box
		var fwd := Vector3(sin(float(w.yaw)), 0.0, cos(float(w.yaw)))
		col.transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), Vector3(float(w.x), float(w.y), float(w.z)))
		walls.add_child(col)
	add_child(walls)


func _build_field() -> void:
	var entries: Array = []
	var team_index := 0
	for team in series.teams:
		var slot := 0
		for driver in team.drivers:
			var score: float = float(driver.pace) * float(team.car_pace) * rng.range_f(0.99, 1.01)
			entries.append({
				"team": team,
				"team_index": team_index,
				"driver": driver,
				"slot": slot,
				"score": score,
			})
			slot += 1
		team_index += 1
	entries.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return float(a.score) > float(b.score)
	)
	var chosen: Array = _opts.get("compounds", ["soft", "medium"])
	var cycle := ["soft", "medium", "hard", "soft", "medium", "hard", "soft", "medium", "soft", "hard"]
	var lanes := {
		"moreau": -0.4, "varga": 1.75, "okonkwo": -1.65, "hale": 0.7,
		"ishikawa": -2.05, "novak": 1.2, "berg": -0.95, "duarte": 2.05,
		"costa": 0.2, "adler": -1.25,
	}
	for i in entries.size():
		var entry: Dictionary = entries[i]
		var team: TeamConfig = entry.team
		var driver: DriverConfig = entry.driver
		var spec: CarClassConfig = car_class
		if series.multi_class and str(team.race_class) == "gt3" and series.gt_class != null:
			spec = series.gt_class as CarClassConfig
		var car := RaceCar.new()
		car.name = "Car_%s" % driver.id
		car.archetype = spec.archetype
		car.class_id = spec.id
		if spec.archetype == "gt":
			car.class_label = "GT3"
			car.class_order = 1
		elif spec.archetype == "prototype":
			car.class_label = "HYP"
			car.class_order = 0
		else:
			car.class_label = "F1"
			car.class_order = 0
		for mate in team.drivers:
			car.driver_names.append(mate.display_name)
		car.driver_index = int(entry.slot) % maxi(car.driver_names.size(), 1)
		car.add_to_group("race_car")
		var compound_id: String = cycle[i % cycle.size()]
		if team.id == player_team and int(entry.slot) < chosen.size():
			compound_id = str(chosen[int(entry.slot)])
		var h := Mathx.hash_string(driver.id)
		var reaction := 0.0 if bool(_opts.get("instant_green", false)) else (0.05 + (1.0 - driver.consistency) * 0.2 + rng.f() * 0.32)
		car.setup({
			"id": i,
			"team_index": int(entry.team_index),
			"team_id": team.id,
			"team_name": team.display_name,
			"team_code": team.code,
			"color": team.color,
			"accent": team.accent,
			"driver_name": driver.display_name,
			"number": str(int(entry.team_index) * 2 + int(entry.slot) + 1),
			"player": team.id == player_team,
			"pace": driver.pace,
			"aggression": driver.aggression,
			"consistency": driver.consistency,
			"car_pace": team.car_pace,
			"crew": team.crew,
			"lane_bias": float(lanes.get(driver.id, 0.0)),
			"apex_shift": lerpf(-14.0, 14.0, float((h >> 8) % 1000) / 999.0),
			"width_use": lerpf(0.78, 1.0, clampf((driver.pace - 0.97) / 0.03, 0.0, 1.0)),
			"wobble_phase": float(h % 628) / 100.0,
			"tyre_mu": spec.tyre_mu,
			"down_k": spec.down_k,
			"drag_k": spec.drag_k,
			"max_engine": spec.max_engine_force,
			"max_power": spec.max_power_w,
			"max_brake": spec.max_brake_force,
			"base_mass": spec.mass_kg,
			"fuel_per_lap": spec.fuel_kg_per_lap,
			"fuel_capacity": spec.fuel_capacity_kg,
			"pit_speed": series.pit_lane_speed,
			"pit_base": spec.pit_stop_base_sec,
			"rng": Mathx.Rng.new(seed_value + i * 17 + 3),
			"fuel": minf(spec.fuel_capacity_kg, spec.fuel_kg_per_lap * float(laps) + 8.0),
			"release_time": reaction,
			"phase": "grid",
		})
		_apply_compound(car, compound_id)
		car.pit_compound_id = "medium" if compound_id == "soft" else ("hard" if compound_id == "medium" else "medium")
		var slot: Dictionary = track.grid[i]
		var box: Dictionary = track.pit_boxes[int(entry.team_index)]
		car.box_s_pit = float(box.s_pit)
		add_child(car)
		var fwd := Vector3(float(slot.tx), 0.0, float(slot.tz))
		car.global_transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), Vector3(float(slot.x), 0.46, float(slot.z)))
		var proj := track.project(car.global_position.x, car.global_position.z, 0)
		car.s = float(proj.s)
		car.lateral = float(proj.lateral)
		car.hint = int(proj.index)
		car.travel = car.s
		car.prev_travel = car.s
		if team.id == player_team and focus_id == 0 and int(entry.slot) == 0:
			focus_id = car.id
		cars.append(car)
	_ai_plan()


func _ai_plan() -> void:
	if not auto_pit:
		return
	for car in cars:
		if car.player:
			continue
		var stop_lap := 4
		if car.compound_id == "soft":
			stop_lap = maxi(2, int(round(float(laps) * 0.42)))
		elif car.compound_id == "medium":
			stop_lap = maxi(3, int(round(float(laps) * 0.62)))
		else:
			stop_lap = maxi(4, int(round(float(laps) * 0.8)))
		car.set_meta("stop_lap", stop_lap)


func _update_ai_pits() -> void:
	if not auto_pit or phase != "green":
		return
	for car in cars:
		if car.player or car.pit_armed or car.finished or car.retired:
			continue
		if car.phase != "racing":
			continue
		if series.driver_stints and car.stamina < 0.5 and car.laps_completed >= 1 and car.driver_names.size() > 1:
			car.swap_driver = true
			car.pit_armed = true
			continue
		if _consider_weather(car):
			continue
		if car.laps_completed >= laps - 1:
			continue
		if _consider_cheap_stop(car):
			continue
		var stop_lap := int(car.get_meta("stop_lap", 99))
		if car.laps_completed >= stop_lap or car.wear_average() > 0.56:
			car.pit_armed = true


func _tick_clock(delta: float) -> void:
	if tod_mode == "dusk":
		tod = 0.48
	elif tod_mode == "night":
		tod = 1.0
	elif tod_mode == "dynamic" and series.night_racing:
		tod = clampf(race_time / 160.0, 0.0, 1.0)
	else:
		tod = 0.0


func _blue_flags() -> void:
	for car in cars:
		car.blue_flag = false
	if not series.multi_class:
		return
	for car in cars:
		if car.retired or car.phase != "racing":
			continue
		for other in cars:
			if other == car or other.retired or other.class_order >= car.class_order:
				continue
			var behind: float = car.travel - float(other.travel)
			if behind > 0.0 and behind < 32.0:
				car.blue_flag = true
				break


func _tick_weather(delta: float) -> void:
	if weather == null:
		return
	var on_line := 0
	var leader_laps := 0
	for car in cars:
		if car.phase == "racing" and absf(car.lateral) < 1.55:
			on_line += 1
		leader_laps = maxi(leader_laps, car.laps_completed)
	weather.tick(delta, leader_laps, on_line)


func _slick(id: String) -> bool:
	return id == "soft" or id == "medium" or id == "hard"


func _can_reach_entry(car: RaceCar) -> bool:
	var to_entry := Mathx.forward_dist(car.s, track.pit_entry_s, track.length)
	return to_entry > 70.0 and to_entry < track.length * 0.92


func _consider_weather(car: RaceCar) -> bool:
	if weather == null or not _can_reach_entry(car):
		return false
	var local := weather.section_wet(car.s)
	var slick := _slick(car.compound_id)
	var gamble := 0.06 if car.team_index % 2 == 0 else 0.0
	var inter_at := 0.28 + float(car.team_index) * 0.045 - gamble
	var wet_at := 0.66 + float(car.team_index) * 0.03
	var rival := false
	for other in cars:
		if other == car or other.place > car.place:
			continue
		if other.compound_id == "intermediate" or other.compound_id == "wet":
			rival = true
		elif other.pit_armed and (other.pit_compound_id == "intermediate" or other.pit_compound_id == "wet"):
			rival = true
	if rival:
		inter_at -= 0.08
	var next := ""
	var next_index := mini(weather.forecast.size() - 1, car.laps_completed + 1)
	var next_chance := weather.forecast[next_index] if next_index >= 0 else 0.0
	if slick and local > wet_at:
		next = "wet"
	elif slick and local > inter_at:
		next = "intermediate"
	elif slick and car.team_index % 2 == 0 and next_chance > 0.55 and local > 0.06 and car.laps_completed >= 1:
		next = "intermediate"
	elif car.compound_id == "intermediate" and local > wet_at:
		next = "wet"
	elif not slick and local < 0.14 and weather.rain < 0.18:
		next = "medium"
	if next == "" or next == car.compound_id:
		return false
	car.pit_armed = true
	car.pit_compound_id = next
	if next == "intermediate" or next == "wet":
		saw_wet_tyre = true
	elif not _slick(car.compound_id):
		saw_slick_return = true
	return true


func _consider_cheap_stop(car: RaceCar) -> bool:
	if flag != "sc" and flag != "yellow":
		return false
	if car.laps_completed < 1 or car.wear_average() < 0.36:
		return false
	if not _can_reach_entry(car):
		return false
	var next := car.pit_compound_id
	if car.local_wet > 0.66:
		next = "wet"
	elif car.local_wet > 0.3:
		next = "intermediate"
	car.pit_armed = true
	car.pit_compound_id = next
	return true


func desk_for(car: RaceCar) -> Dictionary:
	var wet := car.local_wet
	var wear := car.wear_average()
	var per_lap := car.wear_per_meter * track.length * 0.85
	var remain := maxf(0.0, 0.55 - wear) / maxf(per_lap, 0.001)
	var window := "Window L%d–L%d" % [car.laps_completed + 1 + int(remain), car.laps_completed + 2 + int(remain)]
	if flag == "sc" or flag == "yellow":
		window = "SC window · cheap stop"
	elif wet > 0.3 and _slick(car.compound_id):
		window = "Window now · rain"
	elif not _slick(car.compound_id) and wet < 0.16:
		window = "Drying · slicks next"
	var stop := car.pit_base * (0.86 if flag == "sc" or flag == "yellow" else 1.0)
	if car.repair_wing:
		stop += 5.2
	var lane := track.pit_length / maxf(car.pit_speed, 8.0)
	var racing := track.pit_length / maxf(absf(car.speed), 45.0)
	var loss := maxf(14.0, lane + stop - racing)
	return {
		"radio": _radio(car),
		"window": window,
		"loss": loss,
		"rejoin": _rejoin_text(car, loss),
	}


func _radio(car: RaceCar) -> String:
	if car.retired:
		return "That's the car."
	if car.phase == "pit-stop":
		return "Stopped. Working the wheels."
	if car.pit_armed and (car.pit_compound_id == "intermediate" or car.pit_compound_id == "wet"):
		return "Box this lap. No grip on these."
	if car.wear_average() > 0.55:
		return "Tyres are gone."
	if weather != null and weather.rain > 0.55:
		return "Heavy rain. I can't see the apex."
	if weather != null and weather.rain > 0.18:
		return "It's starting to rain."
	if car.local_wet > 0.4 and _slick(car.compound_id):
		return "No grip. The track is wet."
	if not _slick(car.compound_id) and car.local_wet < 0.16:
		return "It's drying. The line is there."
	if car.pit_armed:
		return "Box confirmed."
	if car.stack_ok:
		return "Stack is on if the other car is in."
	return "Copy. Tyres are fine."


func _rejoin_text(car: RaceCar, loss: float) -> String:
	var speed := maxf(absf(car.speed), 30.0)
	var to_entry := Mathx.forward_dist(car.s, track.pit_entry_s, track.length)
	var t := to_entry / speed + loss
	var ahead: RaceCar = null
	var ahead_gap := 9999.0
	for other in cars:
		if other == car or other.retired:
			continue
		var pred := fposmod(other.s + maxf(absf(other.speed), 12.0) * t, track.length)
		var gap_m := Mathx.forward_dist(track.pit_exit_s, pred, track.length)
		if gap_m > track.length * 0.45:
			continue
		var gap_t := gap_m / maxf(absf(other.speed), 12.0)
		if gap_t < ahead_gap:
			ahead_gap = gap_t
			ahead = other
	if ahead == null:
		return "rejoin clear"
	return "rejoin behind %s +%.1fs" % [ahead.number, ahead_gap]


func _apply_compound(car: RaceCar, id: String) -> void:
	var compound: CompoundConfig = _compounds.get(id, _compounds.get("medium"))
	car.compound_id = compound.id
	car.compound_grip = compound.grip
	car.compound_wet = compound.wet_grip
	car.compound_color = compound.color
	car.compound_letter = compound.letter
	car.wear_per_meter = compound.wear_per_meter
	if compound.id == "intermediate" or compound.id == "wet":
		car.used_wet = true
		saw_wet_tyre = true
	elif car.used_wet:
		saw_slick_return = true


func _log_line() -> void:
	var bits: PackedStringArray = []
	for car in order:
		bits.append("%s p%d L%d %s %.0fkmh lat%.1f" % [car.number, car.place, car.laps_completed, car.phase, car.speed * 3.6, car.lateral])
	print("t=%.1f  %s" % [race_time, " | ".join(bits)])


func force_crash(id: int) -> void:
	if id < 0 or id >= cars.size():
		return
	var car: RaceCar = cars[id]
	if car.retired or car.phase == "grid":
		return
	var side := 1.0 if car.id % 2 == 0 else -1.0
	var pose := track.point_at(car.s, side * (track.wall_lat - 1.4))
	car.global_position = Vector3(float(pose.x), 0.46, float(pose.z))
	car.linear_velocity = Vector3(float(pose.nx), 2.4, float(pose.nz)) * side * 22.0
	car.angular_velocity = Vector3(side * 3.2, side * 1.4, 1.6)
	var local := Vector3(0.15, 0.05, -1.7)
	car.damage.register_impact(24000.0, local)
	car.damage.front_wing = 0.12
	car.damage.front_detached = true
	car.damage.nose_detached = true
	car.damage.punctures[0] = true
	car.damage.hit_age = 0.0
	_spawn_debris(car, "front-wing", local, car.color)
	_spawn_debris(car, "nose", local + Vector3(0, 0.1, -0.4), car.color)
	_notify_visual(car, local, 24000.0, "front-wing")
	_raise_flag(car)


func debug_open_pit(id: int) -> void:
	if id < 0 or id >= cars.size():
		return
	var car: RaceCar = cars[id]
	if phase != "green":
		lights_out = true
		phase = "green"
		race_time = maxf(race_time, 1.0)
	var box: Dictionary = track.pit_boxes[car.team_index]
	var fwd := Vector3(float(box.tx), 0.0, float(box.tz))
	car.global_transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), Vector3(float(box.x), 0.46, float(box.z)))
	car.s = float(box.s_track) if box.has("s_track") else car.s
	car.phase = "pit-lane"
	car.repair_wing = true
	_begin_stop(car)


func _consume_hits(car: RaceCar) -> void:
	for hit in car.pending_hits:
		var local: Vector3 = hit.local
		var impulse := float(hit.impulse)
		if str(hit.kind) == "debris" and impulse > 7000.0:
			car.damage.punctures[car.id % 4] = true
		var result := car.damage.register_impact(impulse, local)
		if bool(result.damaged):
			var part := str(result.detach)
			if part != "":
				_spawn_debris(car, part, local, car.color)
			_notify_visual(car, local, impulse, part)
			_raise_flag(car)
	car.pending_hits.clear()


func _spawn_debris(car: RaceCar, kind: String, local: Vector3, color: Color) -> void:
	debris_spawned += 1
	var body := RigidBody3D.new()
	body.name = "Debris_%d" % debris_spawned
	body.mass = 9.0 if kind.begins_with("wheel") else 4.5
	body.collision_layer = 4
	body.collision_mask = 1 | 2 | 4
	body.continuous_cd = true
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = Vector3(1.1, 0.08, 0.4) if "wing" in kind else Vector3(0.45, 0.22, 0.55)
	col.shape = shape
	body.add_child(col)
	if not _is_headless():
		var mesh := MeshInstance3D.new()
		var box := BoxMesh.new()
		box.size = shape.size
		mesh.mesh = box
		var mat := StandardMaterial3D.new()
		mat.albedo_color = color
		mat.roughness = 0.45
		mesh.material_override = mat
		body.add_child(mesh)
		_burst(car.global_transform * local, color)
	add_child(body)
	body.global_transform = car.global_transform * Transform3D(Basis.IDENTITY, local)
	body.apply_impulse(Vector3(rng.range_f(-1, 1), 2.2, rng.range_f(-1, 1)) * 7.0)
	body.angular_velocity = Vector3(rng.range_f(-4, 4), rng.range_f(-3, 3), rng.range_f(-4, 4))
	debris.append({"body": body, "born": race_time})


func _burst(at: Vector3, color: Color) -> void:
	var sparks := CPUParticles3D.new()
	sparks.one_shot = true
	sparks.explosiveness = 0.9
	sparks.amount = 28
	sparks.lifetime = 0.45
	sparks.direction = Vector3.UP
	sparks.spread = 70.0
	sparks.initial_velocity_min = 2.0
	sparks.initial_velocity_max = 9.0
	sparks.gravity = Vector3(0, -12, 0)
	var mesh := BoxMesh.new()
	mesh.size = Vector3(0.06, 0.06, 0.12)
	sparks.mesh = mesh
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(1.0, 0.75, 0.3)
	mat.emission_enabled = true
	mat.emission = Color(1.0, 0.55, 0.15)
	mat.emission_energy_multiplier = 3.0
	sparks.material_override = mat
	add_child(sparks)
	sparks.global_position = at
	sparks.emitting = true
	var smoke := CPUParticles3D.new()
	smoke.one_shot = true
	smoke.amount = 16
	smoke.lifetime = 1.4
	smoke.explosiveness = 0.4
	var puff := SphereMesh.new()
	puff.radius = 0.18
	puff.height = 0.36
	smoke.mesh = puff
	var fog := StandardMaterial3D.new()
	fog.albedo_color = Color(0.25, 0.25, 0.28, 0.45)
	fog.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fog.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	smoke.material_override = fog
	add_child(smoke)
	smoke.global_position = at + Vector3(0, 0.4, 0)
	smoke.emitting = true


func _notify_visual(car: RaceCar, local: Vector3, impulse: float, part: String) -> void:
	var vis := car.get_node_or_null("Visual")
	if vis == null:
		return
	if vis.has_method("dent"):
		vis.dent(local, clampf(impulse / 28000.0, 0.15, 0.85))
	if part != "" and vis.has_method("detach"):
		vis.detach(part)


func _raise_flag(car: RaceCar) -> void:
	if phase != "green":
		return
	var sector := 1
	if car.s > track.sector_end.x:
		sector = 2 if car.s < track.sector_end.y else 3
	yellow_sector = sector
	if flag == "green":
		flag = "yellow"
	_incident_until = maxf(_incident_until, race_time + 10.0)
	saw_yellow = true


func _flags(delta: float) -> void:
	var now := race_time
	var blocked := false
	for piece in debris:
		var body: Node3D = piece.body
		if not is_instance_valid(body):
			continue
		var proj := track.project(body.global_position.x, body.global_position.z, 0)
		if absf(float(proj.lateral)) < 3.2 and body.global_position.y < 1.4:
			blocked = true
	for raw in cars:
		var car := raw as RaceCar
		if car.retired:
			continue
		var up: float = car.global_basis.y.dot(Vector3.UP)
		if up < 0.0 or (car.phase == "racing" and absf(car.speed) < 1.0 and car.damage.hit_age < 2.5 and absf(car.lateral) < track.half_width):
			blocked = true
	if blocked and phase == "green":
		if flag == "green":
			flag = "yellow"
			saw_yellow = true
			_incident_until = now + 8.0
		elif flag == "yellow" and now > _incident_until:
			flag = "sc"
			saw_sc = true
		_clear_since = 0.0
	else:
		_clear_since += delta
		if flag != "green" and (_clear_since > 4.0 or now > _incident_until + 6.0):
			flag = "green"
			yellow_sector = 0
	var kept: Array = []
	for piece in debris:
		var body: Node = piece.body
		if not is_instance_valid(body):
			continue
		if now - float(piece.born) > 18.0:
			body.queue_free()
			continue
		kept.append(piece)
	debris = kept


func _retire(car: RaceCar, reason: String) -> void:
	if car.retired:
		return
	car.retired = true
	car.phase = "retired"
	car.freeze = true
	car.pit_label = reason
	_raise_flag(car)


func _series_by_id(id: String) -> SeriesConfig:
	for entry in SeriesCatalog.build_all():
		if entry.id == id:
			return entry
	return null


func _is_headless() -> bool:
	return DisplayServer.get_name() == "headless"
