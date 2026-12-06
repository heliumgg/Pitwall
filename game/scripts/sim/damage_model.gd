class_name DamageModel
extends RefCounted
## Impact health. 1 is intact, 0 is destroyed.
## A hit below a real punch is ignored. Wings, floor, suspension and punctures
## change grip, drag, downforce and steering the way the browser prototype did.

var front_wing := 1.0
var rear_wing := 1.0
var floor := 1.0
var suspension := 1.0
var punctures: Array[bool] = [false, false, false, false]
var front_detached := false
var rear_detached := false
var nose_detached := false
var wheel_detached: Array[bool] = [false, false, false, false]
var hit_age := 99.0
var impacts := 0
var terminal := false


func register_impact(impulse: float, local_pos: Vector3) -> Dictionary:
	## local_pos uses the car mesh: -Z is the nose. The part rules treat +Z as the nose,
	## matching the prototype, so Z is flipped here.
	var out := {"damaged": false, "detach": ""}
	if impulse < 8000.0:
		return out
	impacts += 1
	var severity := clampf((impulse - 7500.0) / 14000.0, 0.08, 0.55)
	var lx := local_pos.x
	var ly := local_pos.y
	var lz := -local_pos.z
	var ax := absf(lx)
	var ay := absf(ly)
	var az := absf(lz)
	if az >= ax and az >= ay:
		if lz >= 0.0:
			front_wing = maxf(0.0, front_wing - severity)
			if severity > 0.28 and not nose_detached:
				nose_detached = true
				out.detach = "nose"
			elif front_wing < 0.22 and not front_detached:
				front_detached = true
				out.detach = "front-wing"
		else:
			rear_wing = maxf(0.0, rear_wing - severity * 0.85)
			if rear_wing < 0.25 and not rear_detached:
				rear_detached = true
				out.detach = "rear-wing"
	elif ay > ax and ly < 0.0:
		floor = maxf(0.0, floor - severity * 0.7)
	else:
		suspension = maxf(0.0, suspension - severity * 0.65)
		var index := (0 if lz >= 0.0 else 2) + (1 if lx >= 0.0 else 0)
		if severity > 0.18:
			punctures[index] = true
		if severity > 0.34 and not wheel_detached[index]:
			wheel_detached[index] = true
			out.detach = "wheel-%d" % index
		front_wing = maxf(0.0, front_wing - severity * 0.2)
	hit_age = 0.0
	terminal = _terminal()
	out.damaged = true
	return out


func modifiers() -> Dictionary:
	var holes := 0
	var left := 0
	var right := 0
	for i in 4:
		if punctures[i]:
			holes += 1
			if i % 2 == 0:
				left = 1
			else:
				right = 1
	var wing := minf(front_wing, rear_wing)
	return {
		"grip": maxf(0.42, (0.62 + 0.38 * suspension) * (1.0 - float(holes) * 0.12)),
		"drag": 1.0 + (1.0 - front_wing) * 0.16 + (1.0 - rear_wing) * 0.22,
		"downforce": maxf(0.4, (0.35 + 0.65 * front_wing) * (0.55 + 0.45 * floor) * (0.7 + 0.3 * wing)),
		"steer_pull": float(right - left) * 0.42,
	}


func repair_front() -> void:
	front_wing = 1.0
	front_detached = false
	nose_detached = false
	terminal = _terminal()


func age(dt: float) -> void:
	hit_age += dt


func _terminal() -> bool:
	var holes := 0
	for flat in punctures:
		if flat:
			holes += 1
	return suspension < 0.08 or holes >= 3 or (front_wing < 0.05 and rear_wing < 0.05 and floor < 0.35)
