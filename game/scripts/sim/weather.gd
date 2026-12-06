class_name Weather
extends RefCounted
## Per-lap rain forecast, a shower that builds and fades, and water per section.
## The racing line dries first once the rain eases. Standing water sits in a few sections.

const SECTIONS := 24

var rain := 0.0
var wetness := 0.0
var line_dry := 0.0
var peak := 0.0
var mode := "changeable"
var length := 1.0
var forecast: PackedFloat32Array = PackedFloat32Array()
var sections: PackedFloat32Array = PackedFloat32Array()
var puddle: PackedFloat32Array = PackedFloat32Array()
var forced := false


func setup(race_laps: int, seed_value: int, weather_mode: String, preset: Array, track_length: float) -> void:
	mode = weather_mode
	length = maxf(track_length, 1.0)
	var rng := Mathx.Rng.new(seed_value + 17)
	sections.resize(SECTIONS)
	puddle.resize(SECTIONS)
	for i in SECTIONS:
		puddle[i] = rng.range_f(0.78, 1.22)
		sections[i] = 0.0
	forecast.resize(maxi(race_laps, 1))
	if not preset.is_empty():
		for i in forecast.size():
			forecast[i] = float(preset[mini(i, preset.size() - 1)])
	elif mode == "dry":
		forecast.fill(0.0)
	elif mode == "wet":
		for i in forecast.size():
			forecast[i] = 0.86 if i % 2 == 0 else 0.74
		_soak_now(0.82)
	elif race_laps < 6:
		forecast.fill(0.0)
	else:
		var start := 2 + int(rng.f() * float(maxi(1, race_laps - 4)))
		var span := 1 + int(rng.f() * 2.0)
		for i in forecast.size():
			var lap := i + 1
			if lap >= start and lap < start + span:
				forecast[i] = rng.range_f(0.62, 0.96)
			else:
				forecast[i] = rng.f() * 0.1


func tick(dt: float, lap_index: int, cars_on_line: int) -> void:
	if forecast.is_empty():
		return
	var index := clampi(lap_index, 0, forecast.size() - 1)
	var target := forecast[index]
	rain += (clampf(target, 0.0, 1.0) - rain) * minf(1.0, dt * 0.22)
	rain = clampf(rain, 0.0, 1.0)
	var soak := rain * 0.92
	wetness += (soak - wetness) * minf(1.0, dt * 0.1)
	wetness = clampf(wetness, 0.0, 1.0)
	for i in SECTIONS:
		var goal := soak * puddle[i]
		sections[i] += (goal - sections[i]) * minf(1.0, dt * 0.09)
		sections[i] = clampf(sections[i], 0.0, 1.15)
	var dry_push := (1.0 - rain) * 0.28 + minf(1.0, float(cars_on_line) / 4.0) * 0.22
	var rewet := rain * 0.4
	line_dry += (dry_push * (1.0 - line_dry) - rewet * line_dry) * minf(1.0, dt * 0.18)
	line_dry = clampf(line_dry, 0.0, 1.0)
	peak = maxf(peak, wetness)


func section_wet(s: float) -> float:
	if sections.is_empty():
		return 0.0
	var u := fposmod(s, length) / length
	var index := clampi(int(u * float(SECTIONS)), 0, SECTIONS - 1)
	return clampf(sections[index], 0.0, 1.0)


func local_at(s: float, lateral: float) -> float:
	if sections.is_empty():
		return 0.0
	var u := fposmod(s, length) / length
	var index := clampi(int(u * float(SECTIONS)), 0, SECTIONS - 1)
	var wet := sections[index]
	if absf(lateral) < 1.55:
		wet *= 1.0 - line_dry * 0.7
	return clampf(wet, 0.0, 1.0)


func grip(dry_grip: float, wet_grip: float, wet: float) -> float:
	var w := clampf(wet, 0.0, 1.0)
	return dry_grip * (1.0 - w) + wet_grip * w


func force_on() -> void:
	forced = true
	for i in forecast.size():
		forecast[i] = 0.9
	_soak_now(0.72)


func force_off() -> void:
	forced = false
	for i in forecast.size():
		forecast[i] = 0.0


func toggle() -> void:
	if rain > 0.35 or forced:
		force_off()
	else:
		force_on()


func _soak_now(amount: float) -> void:
	rain = 0.9
	wetness = amount
	for i in SECTIONS:
		sections[i] = amount * puddle[i]
