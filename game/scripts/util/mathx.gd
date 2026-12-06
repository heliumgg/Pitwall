class_name Mathx
extends RefCounted
## Small numeric helpers shared by the track, the AI and the UI.


static func wrap_pi(a: float) -> float:
	var x := fposmod(a + PI, TAU) - PI
	if x <= -PI + 1e-6:
		return PI
	return x


static func forward_delta(prev: float, next: float, length: float) -> float:
	var d := next - prev
	if d < -length * 0.5:
		d += length
	elif d > length * 0.5:
		d -= length
	return d


static func forward_dist(from_s: float, to_s: float, length: float) -> float:
	return fposmod(to_s - from_s, length)


static func passed_forward(prev_s: float, curr_s: float, mark: float, length: float) -> bool:
	var moved := fposmod(curr_s - prev_s, length)
	if moved <= 0.02 or moved > 40.0:
		return false
	var before := fposmod(mark - prev_s, length)
	return before <= moved


static func lerp_angle(a: float, b: float, t: float) -> float:
	return a + wrap_pi(b - a) * t


static func format_clock(t: float) -> String:
	if not is_finite(t) or t < 0.0:
		t = 0.0
	var m := int(t / 60.0)
	var s := int(t) % 60
	var ds := int(fmod(t, 1.0) * 10.0)
	return "%d:%02d.%d" % [m, s, ds]


static func format_lap(t: float) -> String:
	if t <= 0.0 or not is_finite(t):
		return "—"
	var m := int(t / 60.0)
	var s := t - float(m) * 60.0
	if m > 0:
		return "%d:%06.3f" % [m, s]
	return "%06.3f" % s


static func format_gap(seconds: float, valid: bool, laps_down: int) -> String:
	if laps_down >= 1:
		return "+%d LAP" % laps_down
	if not valid:
		return "LEADER"
	if seconds < 0.05:
		return "+0.000"
	if seconds < 10.0:
		return "+%.3f" % seconds
	return "+%.1f" % seconds


static func hash_string(s: String) -> int:
	var h := 2166136261
	for i in s.length():
		h = (h ^ s.unicode_at(i)) * 16777619
		h = h & 0xFFFFFFFF
	return h


class Rng:
	var state: int

	func _init(seed_value: int) -> void:
		state = seed_value & 0xFFFFFFFF
		if state == 0:
			state = 1

	func f() -> float:
		state = (state * 1664525 + 1013904223) & 0xFFFFFFFF
		return float(state) / 4294967296.0

	func range_f(a: float, b: float) -> float:
		return lerpf(a, b, f())
