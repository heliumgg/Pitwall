class_name RacingLine
extends RefCounted
## One optimal line baked from curvature, plus a per-driver line that uses the width.
## Drivers do not share a single offset: lane preference, apex shift and width usage differ.

var track: Circuit
var lat: PackedFloat32Array = PackedFloat32Array()
var length: float = 1.0
var usable: float = 4.5


func build(circuit: Circuit) -> void:
	track = circuit
	length = circuit.length
	usable = maxf(2.2, circuit.half_width - 1.8)
	var n := circuit.samples.size()
	var raw := PackedFloat32Array()
	raw.resize(n)
	for i in n:
		var sample: Circuit.Sample = circuit.samples[i]
		var k_here: float = sample.curvature
		var k_ahead: float = float(circuit.point_at(sample.s + 48.0, 0.0).curvature)
		var k_behind: float = float(circuit.point_at(sample.s - 28.0, 0.0).curvature)
		var target := 0.0
		if absf(k_here) > 0.0042:
			target = signf(k_here) * usable * 0.94
		elif absf(k_ahead) > 0.0036:
			target = -signf(k_ahead) * usable * 0.9
		elif absf(k_behind) > 0.003:
			target = -signf(k_behind) * usable * 0.62
		raw[i] = target
	for _pass in range(14):
		var tmp := raw.duplicate()
		for i in n:
			tmp[i] = (raw[(i - 1 + n) % n] + raw[i] * 2.0 + raw[(i + 1) % n]) / 4.0
		raw = tmp
	lat = raw
	for i in n:
		circuit.samples[i].line_lat = lat[i]


func optimal_at(s: float) -> float:
	if lat.is_empty():
		return 0.0
	s = fposmod(s, length)
	var i := track._index_near(s)
	var a: Circuit.Sample = track.samples[i]
	var b: Circuit.Sample = track.samples[(i + 1) % track.samples.size()]
	var span := length - a.s if i == track.samples.size() - 1 else maxf(0.001, b.s - a.s)
	var t := clampf(s - a.s, 0.0, span) / span
	return lerpf(lat[i], lat[(i + 1) % lat.size()], t)


func driver_lateral(s: float, car: RaceCar, extra: float) -> float:
	var opt := optimal_at(s + car.apex_shift)
	var curv := absf(float(track.point_at(s, 0.0).curvature))
	var straight := clampf(1.0 - curv / 0.008, 0.0, 1.0)
	var skill := clampf((car.pace - 0.968) / 0.032, 0.0, 1.0)
	var adhere := lerpf(0.58, 1.0, skill)
	var line := opt * adhere * car.width_use
	line += car.lane_bias * lerpf(0.55, 1.0, straight)
	line += sin(car.wobble_phase + s * 0.012) * (1.0 - car.consistency) * 0.55
	line += extra
	return clampf(line, -usable, usable)
