class_name SeriesCatalog
extends RefCounted
## Builds the three series as Resources. Open Wheel is unlocked.
## Endurance and GT stay in the catalog so a later milestone can flip `available`.


static func build_all() -> Array[SeriesConfig]:
	return [open_wheel(), endurance(), gt()]


static func open_wheel() -> SeriesConfig:
	var series := SeriesConfig.new()
	series.id = "open-wheel"
	series.display_name = "Open Wheel"
	series.short_name = "OW"
	series.available = true
	series.blurb = "F1-style sprint. No refuelling. Softs fall off if you leave them out."
	series.pit_lane_speed = 22.2
	series.race_lengths = PackedInt32Array([6, 10, 15])
	series.default_laps = 10
	series.refuel_allowed = false
	series.weather = true
	series.car_class = _class({
		"id": "ow-01",
		"display_name": "OW-01",
		"archetype": "open-wheel",
		"mass_kg": 798.0,
		"wheelbase": 3.45,
		"track_width": 1.72,
		"length": 5.6,
		"width": 2.0,
		"height": 1.05,
		"ride_height": 0.50,
		"max_engine_force": 11500.0,
		"max_power_w": 680000.0,
		"max_brake_force": 18000.0,
		"drag_k": 1.05,
		"down_k": 2.35,
		"tyre_mu": 1.65,
		"max_steer_rad": 0.46,
		"fuel_capacity_kg": 110.0,
		"fuel_kg_per_lap": 4.4,
		"refuel_kg_per_sec": 0.0,
		"pit_stop_base_sec": 3.15,
	})
	series.compounds = [
		_compound("soft", "Soft", "S", "#ff3b30", "#fff8f6", 1.035, 0.62, 0.000052),
		_compound("medium", "Medium", "M", "#ffd23a", "#1a1404", 0.988, 0.66, 0.000027),
		_compound("hard", "Hard", "H", "#f4f5f7", "#16181d", 0.948, 0.70, 0.000016),
		_compound("intermediate", "Inter", "I", "#3dbe5a", "#06210f", 0.90, 0.98, 0.000022),
		_compound("wet", "Wet", "W", "#3aa0ff", "#041018", 0.74, 1.05, 0.000034),
	]
	series.teams = _open_wheel_teams()
	return series


static func endurance() -> SeriesConfig:
	var series := SeriesConfig.new()
	series.id = "endurance"
	series.display_name = "Endurance"
	series.short_name = "END"
	series.available = false
	series.blurb = "Multi-class, driver stints, refuelling, and night running. Not in this build."
	series.pit_lane_speed = 22.2
	series.race_lengths = PackedInt32Array([20, 40])
	series.default_laps = 20
	series.refuel_allowed = true
	series.driver_stints = true
	series.multi_class = true
	series.night_racing = true
	series.weather = true
	series.car_class = _class({
		"id": "hypercar",
		"display_name": "Hypercar",
		"archetype": "prototype",
		"mass_kg": 1030.0,
		"wheelbase": 3.2,
		"track_width": 1.66,
		"length": 5.1,
		"width": 2.0,
		"height": 1.15,
		"ride_height": 0.46,
		"max_engine_force": 9800.0,
		"max_power_w": 520000.0,
		"max_brake_force": 18000.0,
		"drag_k": 0.72,
		"down_k": 2.8,
		"tyre_mu": 1.55,
		"max_steer_rad": 0.4,
		"fuel_capacity_kg": 90.0,
		"fuel_kg_per_lap": 5.6,
		"refuel_kg_per_sec": 3.2,
		"pit_stop_base_sec": 2.7,
	})
	series.compounds = [
		_compound("soft", "Soft", "S", "#ff3b30", "#fff8f6", 1.02, 0.64, 0.00004),
		_compound("medium", "Medium", "M", "#ffd23a", "#1a1404", 0.99, 0.68, 0.00002),
		_compound("hard", "Hard", "H", "#f4f5f7", "#16181d", 0.96, 0.72, 0.000012),
	]
	series.teams = []
	return series


static func gt() -> SeriesConfig:
	var series := SeriesConfig.new()
	series.id = "gt"
	series.display_name = "GT"
	series.short_name = "GT"
	series.available = false
	series.blurb = "Closed-cockpit sprint racing. Heavier cars, shorter stops. Not in this build."
	series.pit_lane_speed = 22.2
	series.race_lengths = PackedInt32Array([8, 12])
	series.default_laps = 12
	series.car_class = _class({
		"id": "gt3",
		"display_name": "GT3",
		"archetype": "gt",
		"mass_kg": 1280.0,
		"wheelbase": 2.7,
		"track_width": 1.7,
		"length": 4.7,
		"width": 2.05,
		"height": 1.25,
		"ride_height": 0.42,
		"max_engine_force": 8600.0,
		"max_power_w": 410000.0,
		"max_brake_force": 16000.0,
		"drag_k": 0.62,
		"down_k": 1.15,
		"tyre_mu": 1.48,
		"max_steer_rad": 0.48,
		"fuel_capacity_kg": 110.0,
		"fuel_kg_per_lap": 6.2,
		"refuel_kg_per_sec": 2.6,
		"pit_stop_base_sec": 2.9,
	})
	series.compounds = [
		_compound("soft", "Soft", "S", "#ff3b30", "#fff8f6", 1.02, 0.64, 0.000048),
		_compound("medium", "Medium", "M", "#ffd23a", "#1a1404", 0.985, 0.68, 0.000026),
		_compound("hard", "Hard", "H", "#f4f5f7", "#16181d", 0.95, 0.72, 0.000015),
	]
	series.teams = []
	return series


static func compound_by_id(series: SeriesConfig, id: String) -> CompoundConfig:
	for c in series.compounds:
		var compound := c as CompoundConfig
		if compound and compound.id == id:
			return compound
	return series.compounds[0] as CompoundConfig


static func _compound(id: String, label: String, letter: String, color: String, ink: String, grip: float, wet: float, wear: float) -> CompoundConfig:
	var c := CompoundConfig.new()
	c.id = id
	c.label = label
	c.letter = letter
	c.color = Color(color)
	c.ink = Color(ink)
	c.grip = grip
	c.wet_grip = wet
	c.wear_per_meter = wear
	return c


static func _class(data: Dictionary) -> CarClassConfig:
	var c := CarClassConfig.new()
	for key in data.keys():
		c.set(key, data[key])
	return c


static func _driver(id: String, display_name: String, pace: float, aggression: float, consistency: float) -> DriverConfig:
	var d := DriverConfig.new()
	d.id = id
	d.display_name = display_name
	d.pace = pace
	d.aggression = aggression
	d.consistency = consistency
	return d


static func _team(id: String, display_name: String, code: String, color: String, accent: String, car_pace: float, crew: float, drivers: Array) -> TeamConfig:
	var t := TeamConfig.new()
	t.id = id
	t.display_name = display_name
	t.code = code
	t.color = Color(color)
	t.accent = Color(accent)
	t.car_pace = car_pace
	t.crew = crew
	t.drivers = drivers
	return t


static func _open_wheel_teams() -> Array[Resource]:
	# Pace gaps are deliberately small: a clean stop and a tyre call can jump a slightly quicker car.
	return [
		_team("vale", "Vale Motorsport", "VAL", "#d0121a", "#f4f1ea", 1.0, 0.94, [
			_driver("moreau", "A. MOREAU", 1.0, 0.62, 0.94),
			_driver("varga", "L. VARGA", 0.984, 0.78, 0.86),
		]),
		_team("northstar", "Northstar GP", "NOR", "#2f6fed", "#d7e6ff", 0.998, 0.98, [
			_driver("okonkwo", "S. OKONKWO", 0.996, 0.70, 0.90),
			_driver("hale", "M. HALE", 0.98, 0.55, 0.92),
		]),
		_team("aureole", "Aureole Racing", "AUR", "#f0a202", "#1a1206", 0.996, 1.0, [
			_driver("ishikawa", "R. ISHIKAWA", 0.993, 0.66, 0.91),
			_driver("novak", "P. NOVAK", 0.978, 0.84, 0.80),
		]),
		_team("kiteworks", "Kiteworks", "KIT", "#7a3cff", "#d6ff4a", 0.994, 1.04, [
			_driver("berg", "C. BERG", 0.99, 0.58, 0.93),
			_driver("duarte", "N. DUARTE", 0.976, 0.88, 0.78),
		]),
		_team("sable", "Sable Arrow", "SAB", "#2a3038", "#ff6a2a", 0.993, 1.08, [
			_driver("costa", "E. COSTA", 0.988, 0.74, 0.85),
			_driver("adler", "J. ADLER", 0.974, 0.50, 0.90),
		]),
	]
