extends Node
## Autoload. The menu writes a race setup here; the session publishes live state.

signal setup_changed
signal race_started
signal race_finished

var series_id: String = "open-wheel"
var team_id: String = "vale"
var laps: int = 10
var compounds: PackedStringArray = PackedStringArray(["soft", "medium"])
var weather_mode: String = "changeable"
var tod_mode: String = "day"
var seed: int = 0
var sim_speed: float = 1.0
var paused: bool = false
var session: Node = null
var phase: String = "menu"


func select_series(id: String) -> void:
	var series := SeriesDB.get_series(id)
	if series == null or not series.available:
		return
	series_id = id
	if series.teams.size() > 0:
		team_id = series.teams[0].id
	laps = series.default_laps
	tod_mode = "dynamic" if series.night_racing else "day"
	setup_changed.emit()


func select_tod(mode: String) -> void:
	if mode != "day" and mode != "dusk" and mode != "night" and mode != "dynamic":
		return
	tod_mode = mode
	setup_changed.emit()


func select_team(id: String) -> void:
	team_id = id
	setup_changed.emit()


func select_laps(count: int) -> void:
	laps = count
	setup_changed.emit()


func select_weather(mode: String) -> void:
	if mode != "dry" and mode != "changeable" and mode != "wet":
		return
	weather_mode = mode
	setup_changed.emit()


func select_compound(car_slot: int, compound_id: String) -> void:
	if car_slot < 0 or car_slot > 1:
		return
	compounds[car_slot] = compound_id
	setup_changed.emit()


func set_speed(multiplier: float) -> void:
	sim_speed = multiplier
	paused = false
	_apply_time_scale()


func toggle_pause() -> void:
	paused = not paused
	_apply_time_scale()


func _apply_time_scale() -> void:
	if phase != "race":
		return
	Engine.time_scale = 0.0 if paused else sim_speed


func begin_race() -> void:
	phase = "race"
	paused = false
	Engine.time_scale = sim_speed
	race_started.emit()


func finish_race() -> void:
	phase = "results"
	Engine.time_scale = 1.0
	race_finished.emit()


func back_to_menu() -> void:
	phase = "menu"
	session = null
	paused = false
	sim_speed = 1.0
	Engine.time_scale = 1.0
	setup_changed.emit()
