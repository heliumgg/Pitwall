class_name DriverAI
extends RefCounted
## Racing brain. Pure pursuit on a personal line, with braking points, traffic,
## slipstream, defence and the occasional mistake. Avoidance is steering and
## throttle, not a hard constraint, so contact stays physically possible.


func decide(car: RaceCar, track: Circuit, line: RacingLine, cars: Array, race_time: float, dt: float) -> void:
	if car.phase == "grid" or car.phase == "pit-stop" or car.retired:
		car.cmd_throttle = 0.0
		car.cmd_brake = 1.0
		return

	var follow_pit := car.phase == "pit-lane" or car.phase == "pit-exit"
	var dist_entry := Mathx.forward_dist(car.s, track.pit_entry_s, track.length)
	if car.pit_armed and car.phase == "racing" and dist_entry < 36.0:
		follow_pit = true

	var surface := track.surface_grip(car.lateral, car.phase != "racing")
	var tyre := car.compound_grip * (1.0 - car.local_wet) + car.compound_wet * car.local_wet
	var mu := car.tyre_mu * tyre * car.wear_grip() * car.temp_grip() * surface * float(car.damage.modifiers().grip) * float(car.damage.modifiers().downforce)
	car.cmd_mu = mu

	var target := _plan_speed(car, track, mu)
	target *= car.pace_speed_mul()

	if car.pit_armed and car.phase == "racing" and dist_entry < 320.0:
		var pit_v: float = car.pit_speed
		target = minf(target, sqrt(pit_v * pit_v + 2.0 * 9.2 * dist_entry))

	var pit_proj := {}
	if follow_pit or car.phase == "pit-lane" or car.phase == "pit-exit":
		pit_proj = track.pit_project(car.global_position.x, car.global_position.z, car.pit_hint)
		car.pit_hint = int(pit_proj.index)
		target = minf(target, car.pit_speed)
		if car.phase == "pit-lane":
			target = minf(target, _box_speed(car, cars, float(pit_proj.s_pit)))

	if car.finished:
		target = minf(target, 28.0)
	target = minf(target, car.speed_limit)

	var extra := 0.0
	var throttle_scale := 1.0
	var drag_scale := 1.0
	if car.phase == "racing" and not follow_pit:
		var traffic := _traffic(car, track, cars, race_time, target)
		extra = float(traffic.extra)
		throttle_scale = float(traffic.throttle_scale)
		drag_scale = float(traffic.drag_scale)
		target = minf(target, float(traffic.target))

	if car.mistake_timer > 0.0 and car.phase == "racing":
		extra += car.mistake_side * 1.7
		target *= 1.06
		car.mistake_timer = maxf(0.0, car.mistake_timer - dt)
	elif car.phase == "racing" and car.mistake_timer <= 0.0:
		var chance := (1.0 - car.consistency) * 0.16 * dt * (2.2 if car.stamina < 0.35 else 1.0)
		if car.rng.f() < chance:
			car.mistake_timer = car.rng.range_f(0.4, 0.95)
			car.mistake_side = 1.0 if car.rng.f() > 0.5 else -1.0

	if absf(car.lateral) > track.half_width and car.phase == "racing" and not follow_pit:
		var over := absf(car.lateral) - track.half_width
		target = minf(target, lerpf(18.0, 8.0, clampf(over / 8.0, 0.0, 1.0)))
		extra -= signf(car.lateral) * lerpf(2.4, 5.0, clampf(over / 6.0, 0.0, 1.0))

	var look := clampf(7.0 + maxf(car.speed, 0.0) * 0.18, 9.0, 18.0)
	if absf(car.lateral) > 2.2:
		look = 8.0
		target = minf(target, 34.0)
	if absf(car.lateral) > 4.5:
		look = 6.0
		target = minf(target, 24.0)
	car.cmd_yaw_ff = float(track.point_at(car.s + 12.0, 0.0).curvature) * maxf(car.speed, 0.0) * 0.65
	if follow_pit:
		look = minf(look, 14.0)
		car.cmd_yaw_ff *= 0.35
		var s_pit := float(pit_proj.s_pit) if not pit_proj.is_empty() else 0.0
		var aim: Dictionary = track.pit_pose_at(s_pit + look)
		var hold: Dictionary = track.pit_pose_at(s_pit)
		car.cmd_aim = Vector3(float(aim.x), 0.45, float(aim.z))
		car.cmd_hold = Vector3(float(hold.x), 0.0, float(hold.z))
		car.cmd_nx = float(hold.nx)
		car.cmd_nz = float(hold.nz)
	else:
		var aim_lat := line.driver_lateral(car.s + look, car, extra)
		var hold_lat := line.driver_lateral(car.s, car, extra * 0.65)
		var edge := track.half_width - 1.1
		aim_lat = clampf(aim_lat, -edge, edge)
		hold_lat = clampf(hold_lat, -edge, edge)
		if car.finished:
			aim_lat = clampf(signf(track.pit_lateral) * (track.half_width - 1.4), -line.usable, line.usable)
			hold_lat = aim_lat
		var aim_pose: Dictionary = track.point_at(car.s + look, aim_lat)
		var hold_pose: Dictionary = track.point_at(car.s, hold_lat)
		car.cmd_aim = Vector3(float(aim_pose.x), 0.45, float(aim_pose.z))
		car.cmd_hold = Vector3(float(hold_pose.x), 0.0, float(hold_pose.z))
		car.cmd_nx = float(hold_pose.nx)
		car.cmd_nz = float(hold_pose.nz)

	var err_v := target - maxf(-2.0, car.speed)
	if err_v > 0.55:
		car.cmd_throttle = clampf(0.22 + err_v / 7.5, 0.0, 1.0) * throttle_scale
		car.cmd_brake = 0.0
	elif err_v < -0.7:
		car.cmd_throttle = 0.0
		car.cmd_brake = clampf(-err_v / 9.5, 0.0, 1.0)
	else:
		car.cmd_throttle = 0.48 * throttle_scale
		car.cmd_brake = 0.0
	if throttle_scale < 0.4:
		car.cmd_brake = maxf(car.cmd_brake, 0.22)
	car.cmd_drag_scale = drag_scale


func _box_speed(car: RaceCar, cars: Array, s_pit: float) -> float:
	var occupied := false
	for other in cars:
		if other == car:
			continue
		if other.team_index == car.team_index and other.phase == "pit-stop":
			occupied = true
			break
	var hold := car.box_s_pit - 16.0 if occupied else car.box_s_pit
	var along := s_pit - hold
	if along < -0.6:
		return sqrt(maxf(0.0, -along) * 2.0 * 5.5)
	return 0.0


func _plan_speed(car: RaceCar, track: Circuit, mu: float) -> float:
	var scale := clampf(car.pace, 0.94, 1.03)
	var clear := true
	var look := 0.0
	while look < 200.0:
		if absf(float(track.point_at(car.s + look, 0.0).curvature)) > 0.007:
			clear = false
			break
		look += 25.0
	if clear:
		return 94.0 * scale * car.car_pace
	var cap := 96.0 * scale * car.car_pace
	var mass := maxf(400.0, car.mass)
	var a_plan := lerpf(15.0, 18.0, car.aggression) * clampf(mu / 1.45, 0.8, 1.05)
	var d := 0.0
	while d <= 280.0:
		var k := absf(float(track.point_at(car.s + d, 0.0).curvature))
		var v_corner := _corner_speed(k, mu, mass, car.down_k) * scale * 0.93
		var v_need := sqrt(v_corner * v_corner + 2.0 * a_plan * d)
		cap = minf(cap, v_need)
		d += 8.0
	return cap


func _corner_speed(kappa: float, mu: float, mass: float, down_k: float) -> float:
	var k := absf(kappa)
	if k < 0.0016:
		return 200.0
	var aero := (mu * down_k) / mass
	var denom := k - aero
	if denom <= 0.0012:
		return 180.0
	return sqrt((mu * 9.81) / denom)


func _traffic(car: RaceCar, track: Circuit, cars: Array, race_time: float, target: float) -> Dictionary:
	var extra := 0.0
	var throttle_scale := 1.0
	var drag_scale := 1.0
	var straight := absf(float(track.point_at(car.s + 12.0, 0.0).curvature)) < 0.011
	var ahead: RaceCar = null
	var ahead_dist := 40.0
	for raw in cars:
		var other := raw as RaceCar
		if other == car or other.retired:
			continue
		if other.phase != "racing":
			continue
		var delta: float = other.travel - car.travel
		var dlat: float = other.lateral - car.lateral
		if absf(delta) < 8.0 and absf(dlat) < 2.7 and absf(delta) > 0.4:
			var away := signf(car.lateral - other.lateral)
			if away == 0.0:
				away = -signf(dlat) if dlat != 0.0 else (1.0 if car.id % 2 == 0 else -1.0)
			extra += away * 1.15
			if delta > 0.4 and absf(dlat) < 1.85:
				throttle_scale = minf(throttle_scale, 0.62)
		if delta > 2.0 and delta < ahead_dist:
			ahead = other
			ahead_dist = delta
		if delta > 4.0 and delta < 18.0 and absf(dlat) < 2.3 and straight:
			drag_scale = 0.7
		if delta < -2.0 and delta > -16.0 and straight and other.speed > car.speed - 3.0:
			var cover := signf(other.lateral - car.lateral)
			if cover == 0.0:
				cover = 1.0 if car.id % 2 == 0 else -1.0
			if race_time >= car.defend_until:
				car.defend_side = cover
				car.defend_until = race_time + 1.3
	var lapping := ahead != null and ahead.class_order > car.class_order and ahead_dist < 28.0
	if lapping and absf(ahead.lateral - car.lateral) > 1.8:
		throttle_scale = maxf(throttle_scale, 0.95)
	elif lapping and straight and absf(car.lateral) < 2.0:
		var side := -signf(car.lateral) if absf(car.lateral) > 1.2 else (-1.0 if ahead.lateral > 0.3 else 1.0)
		extra += side * 0.6
		throttle_scale = maxf(throttle_scale, 0.95)
	elif car.blue_flag:
		extra *= 0.2
	elif ahead != null and straight and ahead_dist < 18.0 and (target > ahead.speed + 0.45 or car.speed > ahead.speed - 0.2):
		if race_time >= car.attack_until:
			var side := -1.0 if ahead.lateral > 0.25 else (1.0 if ahead.lateral < -0.25 else car.lane_sign)
			if absf(car.lateral + side * 2.8) > track.half_width - 0.4:
				side *= -1.0
			car.attack_side = side
			car.attack_until = race_time + lerpf(1.6, 2.8, car.aggression)
		extra += car.attack_side * lerpf(2.3, 3.4, car.aggression)
	elif ahead != null and ahead_dist < 9.0 and absf(ahead.lateral - car.lateral) < 2.1:
		target = minf(target, ahead.speed + 0.45)
		if ahead_dist < 4.5:
			throttle_scale = minf(throttle_scale, 0.28)
	if race_time < car.defend_until and car.attack_until <= race_time and not car.blue_flag:
		extra += car.defend_side * lerpf(1.15, 2.0, car.aggression)
	return {
		"extra": extra,
		"throttle_scale": throttle_scale,
		"drag_scale": drag_scale,
		"target": target,
	}
