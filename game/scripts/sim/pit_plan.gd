class_name PitPlan
extends RefCounted
## Crew stop critical path, ported from the browser prototype.
## Four guns run together. A wing change holds the jacks. A slow gun or a
## cross-thread only delays that corner. A safety car makes the stop shorter.


static func build(base_sec: float, crew: float, wing: bool, under_sc: bool, rand: Mathx.Rng) -> Dictionary:
	var crew_k := clampf(crew, 0.75, 1.3)
	var nominal := base_sec * crew_k
	if under_sc:
		nominal *= 0.86
	nominal = maxf(2.4, nominal)
	var jacks_up := minf(0.42, nominal * 0.16)
	var release_tail := 0.28
	var wheel_end := nominal - release_tail
	var p_slow := (0.03 if under_sc else 0.06) * crew_k
	var p_cross := (0.01 if under_sc else 0.025) * crew_k
	var spans: Array[float] = []
	var slowest := 0
	for i in 4:
		spans.append(0.86 + rand.f() * 0.14)
		if spans[i] > spans[slowest]:
			slowest = i
	spans[slowest] = 1.0
	var wheels: Array = []
	for index in 4:
		var roll := rand.f()
		var fault := "none"
		var extra := 0.0
		if roll < p_slow:
			fault = "slow-gun"
			extra = 0.7
		elif roll < p_slow + p_cross:
			fault = "cross-thread"
			extra = 1.15
		var gun_on := jacks_up + 0.03 + float(index) * 0.012
		var service := maxf(0.55, (wheel_end - gun_on) * spans[index]) + extra
		wheels.append({
			"fault": fault,
			"gun_on": gun_on,
			"off": gun_on + service * 0.34,
			"on": gun_on + service * 0.62,
			"done": gun_on + service,
		})
	var wheels_done := 0.0
	for wheel in wheels:
		wheels_done = maxf(wheels_done, float(wheel.done))
	var wing_done := wheels_done + 5.2 if wing else 0.0
	var work_done := maxf(wheels_done, wing_done)
	var jacks_down := work_done + 0.12
	var release_light := jacks_down + 0.14
	var stationary := release_light + 0.08
	return {
		"under_sc": under_sc,
		"wing": wing,
		"jacks_up": jacks_up,
		"jacks_down": jacks_down,
		"release_light": release_light,
		"stationary": stationary,
		"wing_done": wing_done,
		"wheels_done": wheels_done,
		"wheels": wheels,
		"label": "ON MARKS",
	}


static func label_at(plan: Dictionary, elapsed: float, held: bool) -> String:
	if held and elapsed >= float(plan.stationary):
		return "UNSAFE"
	if elapsed < float(plan.jacks_up) - 0.08:
		return "ON MARKS"
	if elapsed < float(plan.jacks_up):
		return "JACKS"
	if bool(plan.wing) and elapsed < float(plan.wing_done) and elapsed >= float(plan.wheels_done):
		return "WING"
	if elapsed < maxf(float(plan.wheels_done), float(plan.wing_done) if bool(plan.wing) else 0.0):
		return "GUNS"
	if elapsed < float(plan.jacks_down):
		return "DOWN"
	if elapsed + 0.02 < float(plan.release_light):
		return "LIGHT"
	return "GO"
