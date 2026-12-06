class_name Circuit
extends RefCounted
## Pitwall GP. A filleted loop of about 2.45 km with a pit lane, boxes and walls.
## Ported from the browser prototype so the layout stays the reference circuit.

const PITWALL_GP: Array = [
	{"x": 0.0, "z": 0.0, "r": 42.0},
	{"x": 560.0, "z": 6.0, "r": 72.0},
	{"x": 780.0, "z": 170.0, "r": 58.0},
	{"x": 840.0, "z": 400.0, "r": 96.0},
	{"x": 660.0, "z": 590.0, "r": 52.0},
	{"x": 390.0, "z": 630.0, "r": 84.0},
	{"x": 150.0, "z": 500.0, "r": 44.0},
	{"x": 40.0, "z": 310.0, "r": 34.0},
	{"x": 90.0, "z": 140.0, "r": 40.0},
	{"x": -30.0, "z": 36.0, "r": 46.0},
]

var name: String = "Pitwall GP"
var samples: Array = []
var length: float = 0.0
var half_width: float = 6.5
var kerb: float = 1.45
var runoff: float = 6.2
var wall_lat: float = 0.0
var pit_samples: Array = []
var pit_length: float = 0.0
var pit_entry_s: float = 0.0
var pit_exit_s: float = 0.0
var pit_lateral: float = 0.0
var pit_half_width: float = 3.15
var pit_boxes: Array = []
var pit_gaps: Array = []
var walls: Array = []
var grid: Array = []
var cameras: Array = []
var bounds: Rect2 = Rect2()
var sector_end: Vector2 = Vector2.ZERO


static func build() -> Circuit:
	var circuit := Circuit.new()
	circuit._build()
	return circuit


func _build() -> void:
	var raw: Array = _fillet_loop(PITWALL_GP, 3.0)
	if raw.size() < 20:
		push_error("Circuit fillet produced an empty centerline")
	samples = _dress(raw)
	var straight: Dictionary = _longest_straight(samples)
	if float(straight.length) < 340.0:
		push_error("Pit straight is only %.0fm" % float(straight.length))
	var behind: float = minf(155.0, float(straight.length) * 0.36)
	var finish_s: float = float(straight.s0) + behind
	samples = _rebase(samples, finish_s)
	_finalize()
	length = _loop_length(samples)
	_apply_curvature(samples, length)

	var straight_after: float = float(straight.length) - behind
	pit_entry_s = minf(130.0, maxf(90.0, straight_after * 0.34))
	pit_exit_s = maxf(pit_entry_s + 150.0, straight_after - 32.0)
	wall_lat = half_width + kerb + runoff
	pit_lateral = wall_lat + 7.4
	_build_pit()
	_build_walls()
	_build_grid()
	_build_cameras()
	var min_x := INF
	var max_x := -INF
	var min_z := INF
	var max_z := -INF
	for sample in samples:
		min_x = minf(min_x, sample.x)
		max_x = maxf(max_x, sample.x)
		min_z = minf(min_z, sample.z)
		max_z = maxf(max_z, sample.z)
	bounds = Rect2(min_x, min_z, max_x - min_x, max_z - min_z)
	sector_end = Vector2(length / 3.0, 2.0 * length / 3.0)
	_assert_sane()


func point_at(s: float, lateral: float) -> Dictionary:
	s = fposmod(s, length)
	var i := _index_near(s)
	var a: Sample = samples[i]
	var b: Sample = samples[(i + 1) % samples.size()]
	var span := length - a.s if i == samples.size() - 1 else maxf(0.001, b.s - a.s)
	var t := clampf(s - a.s, 0.0, span) / span
	var tx := a.tx + (b.tx - a.tx) * t
	var tz := a.tz + (b.tz - a.tz) * t
	var mag := maxf(0.0001, sqrt(tx * tx + tz * tz))
	var nx := a.nx + (b.nx - a.nx) * t
	var nz := a.nz + (b.nz - a.nz) * t
	var nmag := maxf(0.0001, sqrt(nx * nx + nz * nz))
	tx /= mag
	tz /= mag
	nx /= nmag
	nz /= nmag
	return {
		"x": a.x + (b.x - a.x) * t + nx * lateral,
		"z": a.z + (b.z - a.z) * t + nz * lateral,
		"tx": tx,
		"tz": tz,
		"nx": nx,
		"nz": nz,
		"yaw": atan2(tx, tz),
		"curvature": lerpf(a.curvature, b.curvature, t),
		"line_lat": lerpf(a.line_lat, b.line_lat, t),
		"s": s,
	}


func curvature_ahead(s: float, distance: float) -> float:
	var peak := 0.0
	var d := 0.0
	while d <= distance:
		var pose := point_at(s + d, 0.0)
		peak = maxf(peak, absf(float(pose.curvature)))
		d += 8.0
	return peak


func project(x: float, z: float, hint: int) -> Dictionary:
	var n := samples.size()
	var best := _score_segment(x, z, posmod(hint, n))
	for k in range(-16, 17):
		var scored := _score_segment(x, z, posmod(hint + k, n))
		if float(scored.dist2) < float(best.dist2):
			best = scored
	if float(best.dist2) > 36.0:
		for i in n:
			var scored := _score_segment(x, z, i)
			if float(scored.dist2) < float(best.dist2):
				best = scored
	var lateral := (x - float(best.px)) * float(best.nx) + (z - float(best.pz)) * float(best.nz)
	return {
		"s": float(best.s),
		"lateral": lateral,
		"index": int(best.i),
		"distance": sqrt(float(best.dist2)),
	}


func pit_project(x: float, z: float, hint: int) -> Dictionary:
	var n := pit_samples.size()
	if n < 2:
		return {"s_pit": 0.0, "s_track": 0.0, "lateral": 0.0, "index": 0}
	var best_i := 0
	var best_d := INF
	var best_t := 0.0
	var h := clampi(hint, 0, n - 2)
	for scan in range(2):
		var from_i := h - 8 if scan == 0 else 0
		var to_i := h + 8 if scan == 0 else n - 2
		for k in range(from_i, to_i + 1):
			var i := clampi(k, 0, n - 2)
			var sa: PitSample = pit_samples[i]
			var sb: PitSample = pit_samples[i + 1]
			var abx := sb.x - sa.x
			var abz := sb.z - sa.z
			var ab2 := abx * abx + abz * abz
			if ab2 < 0.0001:
				ab2 = 1.0
			var t := clampf(((x - sa.x) * abx + (z - sa.z) * abz) / ab2, 0.0, 1.0)
			var px := sa.x + abx * t
			var pz := sa.z + abz * t
			var d2 := (x - px) * (x - px) + (z - pz) * (z - pz)
			if d2 < best_d:
				best_d = d2
				best_i = i
				best_t = t
		if scan == 0 and best_d <= 144.0:
			break
	var a: PitSample = pit_samples[best_i]
	var b: PitSample = pit_samples[mini(n - 1, best_i + 1)]
	var px := lerpf(a.x, b.x, best_t)
	var pz := lerpf(a.z, b.z, best_t)
	return {
		"s_pit": lerpf(a.s_pit, b.s_pit, best_t),
		"s_track": lerpf(a.s_track, b.s_track, best_t),
		"lateral": (x - px) * a.nx + (z - pz) * a.nz,
		"index": best_i,
	}


func pit_pose_at(s_pit: float) -> Dictionary:
	if pit_samples.is_empty():
		return {"x": 0.0, "z": 0.0, "tx": 0.0, "tz": 1.0, "nx": 1.0, "nz": 0.0}
	var s := clampf(s_pit, 0.0, pit_length)
	var i := 0
	while i < pit_samples.size() - 2 and pit_samples[i + 1].s_pit < s:
		i += 1
	var a: PitSample = pit_samples[i]
	var b: PitSample = pit_samples[mini(pit_samples.size() - 1, i + 1)]
	var span := b.s_pit - a.s_pit
	if absf(span) < 0.0001:
		span = 1.0
	var t := clampf((s - a.s_pit) / span, 0.0, 1.0)
	return {
		"x": lerpf(a.x, b.x, t),
		"z": lerpf(a.z, b.z, t),
		"tx": lerpf(a.tx, b.tx, t),
		"tz": lerpf(a.tz, b.tz, t),
		"nx": lerpf(a.nx, b.nx, t),
		"nz": lerpf(a.nz, b.nz, t),
	}


func surface_grip(lateral: float, in_pit: bool) -> float:
	if in_pit:
		return 1.0
	var a := absf(lateral)
	if a <= half_width:
		return 1.0
	if a <= half_width + kerb:
		return 0.9
	if a <= half_width + kerb + runoff * 0.55:
		return 0.46
	return 0.36


func _score_segment(x: float, z: float, i: int) -> Dictionary:
	var n := samples.size()
	var a: Sample = samples[i]
	var b: Sample = samples[(i + 1) % n]
	var abx := b.x - a.x
	var abz := b.z - a.z
	var ab2 := abx * abx + abz * abz
	if ab2 < 0.0001:
		ab2 = 1.0
	var t := clampf(((x - a.x) * abx + (z - a.z) * abz) / ab2, 0.0, 1.0)
	var px := a.x + abx * t
	var pz := a.z + abz * t
	var dx := x - px
	var dz := z - pz
	var span := length - a.s if i == n - 1 else b.s - a.s
	return {
		"i": i,
		"dist2": dx * dx + dz * dz,
		"s": a.s + span * t,
		"px": px,
		"pz": pz,
		"nx": a.nx,
		"nz": a.nz,
	}


func _index_near(s: float) -> int:
	var lo := 0
	var hi := samples.size() - 1
	while lo < hi:
		var mid := (lo + hi + 1) >> 1
		if samples[mid].s <= s:
			lo = mid
		else:
			hi = mid - 1
	return lo


func _fillet_loop(knots: Array, step: float) -> Array:
	var n := knots.size()
	var fillets: Array = []
	for i in n:
		var prev: Dictionary = knots[(i - 1 + n) % n]
		var curr: Dictionary = knots[i]
		var next: Dictionary = knots[(i + 1) % n]
		var in_x := float(curr.x) - float(prev.x)
		var in_z := float(curr.z) - float(prev.z)
		var in_l := maxf(0.0001, sqrt(in_x * in_x + in_z * in_z))
		in_x /= in_l
		in_z /= in_l
		var out_x := float(next.x) - float(curr.x)
		var out_z := float(next.z) - float(curr.z)
		var out_l := maxf(0.0001, sqrt(out_x * out_x + out_z * out_z))
		out_x /= out_l
		out_z /= out_l
		var cross := in_x * out_z - in_z * out_x
		var dot := clampf(in_x * out_x + in_z * out_z, -1.0, 1.0)
		var phi := atan2(cross, dot)
		var abs_phi := absf(phi)
		if abs_phi < 0.05:
			fillets.append({
				"p0x": float(curr.x), "p0z": float(curr.z),
				"p1x": float(curr.x), "p1z": float(curr.z),
				"cx": float(curr.x), "cz": float(curr.z),
				"r": 0.0, "a0": 0.0, "sweep": 0.0, "skip": true,
			})
			continue
		var d := float(curr.r) * tan(abs_phi * 0.5)
		var max_d := minf(in_l, out_l) * 0.46
		if d > max_d:
			d = max_d
		var r := d / tan(abs_phi * 0.5)
		var p0x := float(curr.x) - in_x * d
		var p0z := float(curr.z) - in_z * d
		var p1x := float(curr.x) + out_x * d
		var p1z := float(curr.z) + out_z * d
		var side := signf(cross)
		if side == 0.0:
			side = 1.0
		var lx := -in_z
		var lz := in_x
		var cx := p0x + lx * side * r
		var cz := p0z + lz * side * r
		var a0 := atan2(p0z - cz, p0x - cx)
		var a1 := atan2(p1z - cz, p1x - cx)
		var sweep := a1 - a0
		if side > 0.0:
			while sweep <= 0.0:
				sweep += TAU
		else:
			while sweep >= 0.0:
				sweep -= TAU
		fillets.append({
			"p0x": p0x, "p0z": p0z, "p1x": p1x, "p1z": p1z,
			"cx": cx, "cz": cz, "r": r, "a0": a0, "sweep": sweep, "skip": false,
		})

	var points: Array = []
	var push := func(px: float, pz: float) -> void:
		if not points.is_empty():
			var last: Vector2 = points[points.size() - 1]
			if last.distance_squared_to(Vector2(px, pz)) < 0.04:
				return
		points.append(Vector2(px, pz))
	for i in n:
		var f: Dictionary = fillets[i]
		var nxt: Dictionary = fillets[(i + 1) % n]
		if bool(f.skip):
			push.call(float(f.p0x), float(f.p0z))
		else:
			var arc_len := absf(float(f.sweep)) * float(f.r)
			var steps := maxi(2, int(ceil(arc_len / step)))
			for s in range(steps + 1):
				var a := float(f.a0) + float(f.sweep) * (float(s) / float(steps))
				push.call(float(f.cx) + cos(a) * float(f.r), float(f.cz) + sin(a) * float(f.r))
		var dist := Vector2(float(nxt.p0x) - float(f.p1x), float(nxt.p0z) - float(f.p1z)).length()
		var straight_steps := maxi(1, int(ceil(dist / step)))
		for s in range(1, straight_steps):
			var t := float(s) / float(straight_steps)
			push.call(lerpf(float(f.p1x), float(nxt.p0x), t), lerpf(float(f.p1z), float(nxt.p0z), t))
	return points


func _dress(raw: Array) -> Array:
	var dressed: Array = []
	for p in raw:
		var sample := Sample.new()
		sample.x = p.x
		sample.z = p.y
		dressed.append(sample)
	_stamp_frame(dressed)
	return dressed


func _stamp_frame(list: Array) -> void:
	var n := list.size()
	var s := 0.0
	list[0].s = 0.0
	for i in range(1, n):
		var a: Sample = list[i - 1]
		var b: Sample = list[i]
		s += sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z))
		b.s = s
	for i in n:
		var a: Sample = list[(i - 1 + n) % n]
		var b: Sample = list[(i + 1) % n]
		var tx := b.x - a.x
		var tz := b.z - a.z
		var mag := maxf(0.0001, sqrt(tx * tx + tz * tz))
		tx /= mag
		tz /= mag
		var sample: Sample = list[i]
		sample.tx = tx
		sample.tz = tz
		sample.nx = tz
		sample.nz = -tx


func _loop_length(list: Array) -> float:
	var last: Sample = list[list.size() - 1]
	var first: Sample = list[0]
	return last.s + sqrt((first.x - last.x) * (first.x - last.x) + (first.z - last.z) * (first.z - last.z))


func _finalize() -> void:
	_stamp_frame(samples)


func _longest_straight(list: Array) -> Dictionary:
	var total := _loop_length(list)
	var n := list.size()
	var best := {"s0": 0.0, "s1": 0.0, "length": 0.0}
	var i := 0
	while i < n:
		if absf(_curvature_at(list, i, total)) >= 0.004:
			i += 1
			continue
		var s0: float = list[i].s
		var j := i
		while j < n and absf(_curvature_at(list, j, total)) < 0.004:
			j += 1
		var s1: float = list[j].s if j < n else total
		if s1 - s0 > float(best.length):
			best = {"s0": s0, "s1": s1, "length": s1 - s0}
		i = j
	return best


func _curvature_at(list: Array, i: int, total: float) -> float:
	var n := list.size()
	var a: Sample = list[(i - 1 + n) % n]
	var b: Sample = list[(i + 1) % n]
	var h0 := atan2(a.tx, a.tz)
	var h1 := atan2(b.tx, b.tz)
	var dh := Mathx.wrap_pi(h1 - h0)
	var ds := fposmod(b.s - a.s, total)
	if ds < 1.0:
		ds = maxf(1.0, total / float(n))
	return dh / ds


func _rebase(list: Array, finish_s: float) -> Array:
	var total := _loop_length(list)
	var target := fposmod(finish_s, total)
	var idx := 0
	for i in list.size():
		if list[i].s <= target:
			idx = i
	var a: Sample = list[idx]
	var b: Sample = list[(idx + 1) % list.size()]
	var span := total - a.s if idx == list.size() - 1 else b.s - a.s
	var t := clampf((target - a.s) / span, 0.0, 1.0) if span > 0.001 else 0.0
	var start := Vector2(lerpf(a.x, b.x, t), lerpf(a.z, b.z, t))
	var rotated: Array = [start]
	for k in range(1, list.size()):
		var index := (idx + k) % list.size()
		if index == idx:
			break
		var sample: Sample = list[index]
		rotated.append(Vector2(sample.x, sample.z))
	var filtered: Array = []
	for i in rotated.size():
		var p: Vector2 = rotated[i]
		if i == 0 or p.distance_squared_to(start) > 0.25:
			filtered.append(p)
	return _dress(filtered)


func _apply_curvature(list: Array, total: float) -> void:
	var n := list.size()
	var curved: PackedFloat32Array = PackedFloat32Array()
	curved.resize(n)
	for i in n:
		curved[i] = _curvature_at(list, i, total)
	var tmp: PackedFloat32Array = PackedFloat32Array()
	tmp.resize(n)
	for smooth_i in range(3):
		for i in n:
			tmp[i] = (
				curved[(i - 2 + n) % n]
				+ curved[(i - 1 + n) % n] * 2.0
				+ curved[i] * 3.0
				+ curved[(i + 1) % n] * 2.0
				+ curved[(i + 2) % n]
			) / 9.0
		for i in n:
			curved[i] = tmp[i]
	for i in n:
		list[i].curvature = curved[i]


func _build_pit() -> void:
	var s_start := pit_entry_s
	var s_end := pit_exit_s + 30.0
	pit_samples.clear()
	var s_pit := 0.0
	var prev_x := 0.0
	var prev_z := 0.0
	var s := s_start
	while s <= s_end:
		var enter := _smoothstep(pit_entry_s, pit_entry_s + 78.0, s)
		var exit_blend := 1.0 - _smoothstep(pit_exit_s - 24.0, pit_exit_s + 36.0, s)
		var lat := pit_lateral * minf(enter, exit_blend)
		var pose := point_at(s, lat)
		if not pit_samples.is_empty():
			s_pit += sqrt((float(pose.x) - prev_x) * (float(pose.x) - prev_x) + (float(pose.z) - prev_z) * (float(pose.z) - prev_z))
		prev_x = float(pose.x)
		prev_z = float(pose.z)
		var sample := PitSample.new()
		sample.x = prev_x
		sample.z = prev_z
		sample.s_track = s
		sample.s_pit = s_pit
		sample.tx = float(pose.tx)
		sample.tz = float(pose.tz)
		sample.nx = float(pose.nx)
		sample.nz = float(pose.nz)
		sample.lateral = lat
		pit_samples.append(sample)
		s += 3.0
	pit_length = s_pit
	pit_boxes.clear()
	var box_start := pit_entry_s + 78.0
	var box_end := pit_exit_s - 48.0
	for team in 5:
		var s_track := box_start + ((box_end - box_start) * (float(team) + 0.5)) / 5.0
		var pose := point_at(s_track, pit_lateral)
		var s_box := 0.0
		var best := INF
		for p in pit_samples:
			var d := absf(p.s_track - s_track)
			if d < best:
				best = d
				s_box = p.s_pit
		pit_boxes.append({
			"team_index": team,
			"s_track": s_track,
			"s_pit": s_box,
			"x": float(pose.x),
			"z": float(pose.z),
			"yaw": float(pose.yaw),
			"tx": float(pose.tx),
			"tz": float(pose.tz),
			"nx": float(pose.nx),
			"nz": float(pose.nz),
		})
	var entry_cross := pit_entry_s
	var exit_cross := pit_exit_s
	for p in pit_samples:
		if p.lateral >= wall_lat:
			entry_cross = p.s_track
			break
	for i in range(pit_samples.size() - 1, -1, -1):
		if pit_samples[i].lateral >= wall_lat:
			exit_cross = pit_samples[i].s_track
			break
	pit_gaps = [
		{"a": entry_cross - 22.0, "b": entry_cross + 22.0},
		{"a": exit_cross - 22.0, "b": exit_cross + 22.0},
	]


func _build_walls() -> void:
	walls.clear()
	var hy := 0.85
	var step := 10.0
	var s := 0.0
	while s < length:
		var pose := point_at(s + step * 0.5, 0.0)
		var mid := s + step * 0.5
		var blocked := false
		for gap in pit_gaps:
			if mid > float(gap.a) and mid < float(gap.b):
				blocked = true
				break
		_push_wall(pose, -wall_lat, hy, step)
		if not blocked:
			_push_wall(pose, wall_lat, hy, step)
		s += step
	var i := 0
	while i < pit_samples.size() - 1:
		var a: PitSample = pit_samples[i]
		if a.lateral >= wall_lat - 0.5:
			var b: PitSample = pit_samples[mini(pit_samples.size() - 1, i + 3)]
			var span := sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z)) * 1.7
			walls.append({
				"x": (a.x + b.x) * 0.5 + a.nx * (pit_half_width + 1.05),
				"y": hy,
				"z": (a.z + b.z) * 0.5 + a.nz * (pit_half_width + 1.05),
				"hx": 0.36,
				"hy": hy,
				"hz": maxf(2.2, span * 0.5),
				"yaw": atan2(a.tx, a.tz),
			})
		i += 3


func _push_wall(pose: Dictionary, lat: float, hy: float, step: float) -> void:
	walls.append({
		"x": float(pose.x) + float(pose.nx) * lat,
		"y": hy,
		"z": float(pose.z) + float(pose.nz) * lat,
		"hx": 0.55,
		"hy": hy,
		"hz": step * 0.58,
		"yaw": float(pose.yaw),
	})


func _build_grid() -> void:
	var k := float(point_at(220.0, 0.0).curvature)
	var side := signf(k)
	if side == 0.0:
		side = 1.0
	var inside := side * minf(2.35, half_width - 3.4)
	grid.clear()
	for i in 10:
		var s := length - 24.0 - float(i) * 8.6
		var lateral := inside if i % 2 == 0 else -inside * 0.92
		var pose := point_at(s, lateral)
		grid.append({
			"index": i,
			"s": s,
			"lateral": lateral,
			"x": float(pose.x),
			"z": float(pose.z),
			"yaw": float(pose.yaw),
			"tx": float(pose.tx),
			"tz": float(pose.tz),
		})


func _build_cameras() -> void:
	var pit_side := signf(pit_lateral)
	if pit_side == 0.0:
		pit_side = 1.0
	var start := point_at(20.0, pit_side * (wall_lat + 5.0))
	var start_look := point_at(160.0, 0.0)
	var hairpin_s := 0.0
	var hairpin_k := 0.0
	var sweeper_s := length * 0.4
	var sweeper_score := INF
	var s := 200.0
	while s < length - 40.0:
		var k := absf(float(point_at(s, 0.0).curvature))
		if k > hairpin_k:
			hairpin_k = k
			hairpin_s = s
		var score := absf(k - 0.01)
		if s > length * 0.35 and s < length * 0.7 and score < sweeper_score:
			sweeper_score = score
			sweeper_s = s
		s += 8.0
	var hair := point_at(hairpin_s, 0.0)
	var hair_k := float(hair.curvature)
	var hair_side := -signf(hair_k if absf(hair_k) > 0.0001 else 1.0)
	var hair_cam := point_at(hairpin_s - 16.0, hair_side * (wall_lat + 3.0))
	var sweep := point_at(sweeper_s, 0.0)
	var sweep_k := float(sweep.curvature)
	var sweep_side := -signf(sweep_k if absf(sweep_k) > 0.0001 else 1.0)
	var sweep_cam := point_at(sweeper_s - 24.0, sweep_side * (wall_lat + 6.0))
	cameras = [
		_cam("tv-start", "T-CAM START", start, 6.5, start_look, 0.8),
		_cam("tv-hairpin", "T-CAM HAIRPIN", hair_cam, 4.2, hair, 0.6),
		_cam("tv-sweeper", "T-CAM SWEEP", sweep_cam, 8.0, sweep, 0.7),
	]


func _cam(id: String, cam_name: String, at: Dictionary, y: float, look: Dictionary, look_y: float) -> Dictionary:
	return {
		"id": id,
		"name": cam_name,
		"x": float(at.x),
		"y": y,
		"z": float(at.z),
		"look_x": float(look.x),
		"look_y": look_y,
		"look_z": float(look.z),
	}


func _assert_sane() -> void:
	if length < 1600.0 or length > 3200.0:
		push_error("Unexpected circuit length %.0fm" % length)
	var n := samples.size()
	var i := 0
	while i < n:
		var j := i + 8
		while j < n:
			var ds := absf(samples[j].s - samples[i].s)
			ds = minf(ds, length - ds)
			if ds >= 40.0:
				var d := sqrt((samples[j].x - samples[i].x) ** 2 + (samples[j].z - samples[i].z) ** 2)
				if d < 26.0:
					push_error("Circuit pinches to %.1fm" % d)
			j += 2
		i += 2
	if pit_boxes.size() != 5:
		push_error("Expected one pit box per team")
	if pit_exit_s - pit_entry_s < 140.0:
		push_error("Pit lane is too short")


func _smoothstep(edge0: float, edge1: float, x: float) -> float:
	var t := clampf((x - edge0) / maxf(0.0001, edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)


class Sample:
	var x: float
	var z: float
	var s: float
	var tx: float
	var tz: float
	var nx: float
	var nz: float
	var curvature: float
	var line_lat: float


class PitSample:
	var x: float
	var z: float
	var s_track: float
	var s_pit: float
	var tx: float
	var tz: float
	var nx: float
	var nz: float
	var lateral: float
