class_name RaceCar
extends RigidBody3D
## Raycast-suspension rigid body. Jolt resolves collisions with cars, walls and debris.
## Roll and pitch stay locked in normal driving and release for a moment after a big hit,
## so a crash can spin, flip or roll the car without upsetting the rest of the field.

const RADIUS := 0.33
const REST := 0.22
const RAY_LEN := 0.9
const STIFF := 52000.0
const DAMP := 9000.0

var damage := DamageModel.new()
var pending_hits: Array = []
var _hit_cool := 0.0
var speed_limit := 400.0
var invert_time := 0.0
var repair_wing := false
var pit_plan: Dictionary = {}
var pit_label := ""
var pit_held := false
var pit_penalty := ""
var wheel_service: Array[float] = []

var id: int = 0
var team_index: int = 0
var team_id: String = ""
var team_name: String = ""
var team_code: String = ""
var color: Color = Color.WHITE
var accent: Color = Color.BLACK
var driver_name: String = ""
var number: String = "0"
var player: bool = false
var pace: float = 1.0
var aggression: float = 0.5
var consistency: float = 0.9
var car_pace: float = 1.0
var crew: float = 1.0
var lane_bias: float = 0.0
var lane_sign: float = 1.0
var apex_shift: float = 0.0
var width_use: float = 1.0
var wobble_phase: float = 0.0
var tyre_mu: float = 1.6
var down_k: float = 2.3
var drag_k: float = 1.05
var max_engine: float = 11500.0
var max_power: float = 680000.0
var max_brake: float = 18000.0
var base_mass: float = 798.0
var fuel_per_lap: float = 4.4
var fuel_capacity: float = 110.0
var pit_speed: float = 22.2
var pit_base: float = 3.15
var rng: Mathx.Rng

var compound_id: String = "medium"
var compound_grip: float = 1.0
var compound_wet: float = 0.66
var compound_color: Color = Color.WHITE
var compound_letter: String = "M"
var local_wet: float = 0.0
var used_wet: bool = false
var stack_ok: bool = false
var archetype: String = "open-wheel"
var class_id: String = "ow-01"
var class_label: String = "F1"
var class_order: int = 0
var class_place: int = 1
var blue_flag: bool = false
var stamina: float = 1.0
var driver_index: int = 0
var driver_names: PackedStringArray = PackedStringArray()
var swap_driver: bool = false
var wear_per_meter: float = 0.00003
var tyre_wear: Array = [0.0, 0.0, 0.0, 0.0]
var tyre_temp: float = 72.0
var fuel: float = 40.0
var pace_mode: String = "standard"
var engine_mul: float = 1.0

var phase: String = "grid"
var pit_armed: bool = false
var pit_compound_id: String = "medium"
var pit_count: int = 0
var pit_timer: float = 0.0
var pit_duration: float = 3.2
var pit_completed: bool = false
var box_s_pit: float = 0.0
var pit_hint: int = 0

var s: float = 0.0
var lateral: float = 0.0
var hint: int = 0
var travel: float = 0.0
var prev_travel: float = 0.0
var crossings: int = 0
var laps_completed: int = 0
var last_lap: float = -1.0
var best_lap: float = -1.0
var lap_start: float = 0.0
var speed: float = 0.0
var finished: bool = false
var retired: bool = false
var finish_time: float = -1.0
var release_time: float = 0.0
var stuck_time: float = 0.0
var recoveries: int = 0
var gap_valid: bool = false
var gap_s: float = 0.0
var interval_valid: bool = false
var interval_s: float = 0.0
var place: int = 1
var stamps: Dictionary = {}
var last_stamp_bucket: int = -1

var attack_side: float = 1.0
var attack_until: float = -1.0
var defend_side: float = 1.0
var defend_until: float = -1.0
var mistake_timer: float = 0.0
var mistake_side: float = 1.0

var cmd_throttle: float = 0.0
var cmd_brake: float = 0.0
var cmd_aim: Vector3 = Vector3.ZERO
var cmd_mu: float = 1.4
var cmd_drag_scale: float = 1.0
var cmd_yaw_ff: float = 0.0
var cmd_nx: float = 0.0
var cmd_nz: float = 1.0
var cmd_hold: Vector3 = Vector3.ZERO
var launch_speed: float = 0.0
var pending_recover: Dictionary = {}

var _wheels: Array[Vector3] = []
var _visual_wheels: Array[Node3D] = []
var _ready_body := false


func setup(data: Dictionary) -> void:
	for key in data.keys():
		set(key, data[key])
	lane_sign = 1.0 if lane_bias >= 0.0 else -1.0
	mass = base_mass + fuel
	can_sleep = false
	continuous_cd = true
	axis_lock_angular_x = true
	axis_lock_angular_z = true
	contact_monitor = true
	max_contacts_reported = 8
	linear_damp_mode = RigidBody3D.DAMP_MODE_REPLACE
	linear_damp = 0.0
	angular_damp_mode = RigidBody3D.DAMP_MODE_REPLACE
	angular_damp = 0.35
	gravity_scale = 1.0
	collision_layer = 4
	collision_mask = 2 | 4
	var material := PhysicsMaterial.new()
	material.friction = 0.12
	material.bounce = 0.04
	physics_material_override = material
	center_of_mass_mode = RigidBody3D.CENTER_OF_MASS_MODE_CUSTOM
	center_of_mass = Vector3(0.0, -0.12, 0.05)
	if not _ready_body:
		_build_collider()
		_ready_body = true
	freeze = phase == "grid" or phase == "pit-stop"
	freeze_mode = RigidBody3D.FREEZE_MODE_KINEMATIC


func add_wheel_visual(node: Node3D) -> void:
	_visual_wheels.append(node)


func wear_grip() -> float:
	var w := 0.0
	for value in tyre_wear:
		w += float(value)
	w /= 4.0
	if w < 0.55:
		return lerpf(1.0, 0.97, w / 0.55)
	var t := clampf((w - 0.55) / 0.45, 0.0, 1.0)
	return lerpf(0.97, 0.62, t * t)


func wear_average() -> float:
	var w := 0.0
	for value in tyre_wear:
		w += float(value)
	return w / 4.0


func temp_grip() -> float:
	var d := absf(tyre_temp - 98.0)
	if d < 16.0:
		return 1.0
	return clampf(1.0 - (d - 16.0) / 100.0, 0.84, 1.0)


func pace_speed_mul() -> float:
	var base := 1.0
	match pace_mode:
		"push":
			base = 1.02
		"save":
			base = 0.965
	var tired := lerpf(0.9, 1.0, clampf(stamina, 0.0, 1.0))
	if stamina < 0.35:
		tired *= 0.97
	return base * tired


func wear_mul() -> float:
	match pace_mode:
		"push":
			return 1.38
		"save":
			return 0.72
		_:
			return 1.0


func fuel_mul() -> float:
	match pace_mode:
		"push":
			return 1.12
		"save":
			return 0.82
		_:
			return 1.0


func _build_collider() -> void:
	var shape := BoxShape3D.new()
	shape.size = Vector3(1.82, 0.4, 4.55)
	var col := CollisionShape3D.new()
	col.shape = shape
	col.position = Vector3(0.0, 0.06, 0.05)
	add_child(col)
	_wheels = [
		Vector3(-0.84, 0.0, -1.42),
		Vector3(0.84, 0.0, -1.42),
		Vector3(-0.84, 0.0, 1.32),
		Vector3(0.84, 0.0, 1.32),
	]


func _process(delta: float) -> void:
	if _visual_wheels.is_empty():
		return
	var spin := speed / RADIUS * delta
	for i in _visual_wheels.size():
		var wheel := _visual_wheels[i]
		wheel.rotate_object_local(Vector3.RIGHT, spin)


func _integrate_forces(state: PhysicsDirectBodyState3D) -> void:
	if not pending_recover.is_empty():
		var p := pending_recover
		pending_recover = {}
		var facing := Vector3(float(p.tx), 0.0, float(p.tz))
		state.transform = Transform3D(Basis.looking_at(facing, Vector3.UP), Vector3(float(p.x), 0.55, float(p.z)))
		state.linear_velocity = facing.normalized() * 16.0
		state.angular_velocity = Vector3.ZERO
		return
	if phase == "grid" or phase == "pit-stop" or retired:
		state.linear_velocity = Vector3.ZERO
		state.angular_velocity = Vector3.ZERO
		return

	var basis := state.transform.basis
	var fwd := -basis.z
	fwd.y = 0.0
	if fwd.length_squared() < 0.0001:
		fwd = Vector3(0.0, 0.0, 1.0)
	fwd = fwd.normalized()
	var right := basis.x
	right.y = 0.0
	if right.length_squared() < 0.0001:
		right = Vector3(1.0, 0.0, 0.0)
	right = right.normalized()

	var vel := state.linear_velocity
	var flat := Vector3(vel.x, 0.0, vel.z)
	if flat.length() > 98.0 and basis.y.dot(Vector3.UP) > 0.55:
		flat = flat.normalized() * 98.0
		vel.x = flat.x
		vel.z = flat.z
		vel.y = clampf(vel.y, -6.0, 6.0)
		state.linear_velocity = vel
	var v_long := vel.dot(fwd)
	var v_lat := vel.dot(right)
	speed = v_long

	if launch_speed > 0.0:
		state.linear_velocity = fwd * launch_speed
		launch_speed = 0.0
		v_long = state.linear_velocity.dot(fwd)
		v_lat = state.linear_velocity.dot(right)

	var space := state.get_space_state()
	var origin := state.transform.origin
	var load := 0.0
	var wheels_hit := 0
	for wheel in _wheels:
		var from := state.transform * wheel
		var to := from + Vector3.DOWN * RAY_LEN
		var query := PhysicsRayQueryParameters3D.create(from, to)
		query.collision_mask = 1
		query.exclude = [get_rid()]
		var hit := space.intersect_ray(query)
		if hit.is_empty():
			continue
		var dist := from.distance_to(hit.position)
		var compression := (REST + RADIUS) - dist
		if compression <= 0.0:
			continue
		compression = minf(compression, 0.22)
		var offset: Vector3 = hit.position - origin
		var point_vel := state.linear_velocity + state.angular_velocity.cross(offset)
		var damp_f := clampf(-point_vel.y * DAMP, -mass * 5.0, mass * 5.0)
		var force := compression * STIFF + damp_f
		if force > 0.0:
			force = minf(force, mass * 22.0)
			state.apply_force(Vector3.UP * force, offset)
			load += force
			wheels_hit += 1

	var vel_y := state.linear_velocity
	var upright_now := basis.y.dot(Vector3.UP) > 0.82
	if origin.y < 0.16 or (upright_now and origin.y > 1.6):
		var planted_at := state.transform
		planted_at.origin.y = 0.44 if upright_now else 0.28
		state.transform = planted_at
		vel_y.y = 0.0
		state.linear_velocity = vel_y
		origin.y = planted_at.origin.y
	elif wheels_hit >= 3 and vel_y.y > 0.35:
		vel_y.y *= 0.15
		state.linear_velocity = vel_y
	elif origin.y > 1.05:
		vel_y.y = minf(vel_y.y, 0.0)
		state.linear_velocity = vel_y
		state.apply_central_force(Vector3.DOWN * mass * 40.0)

	var down := down_k * v_long * absf(v_long)
	state.apply_central_force(Vector3.DOWN * down)
	if load < mass * 4.0:
		load = mass * 9.81
	load += down

	var mu := maxf(0.28, cmd_mu)
	var max_f := mu * maxf(load, mass * 7.0)
	var engine := cmd_throttle * minf(max_engine, max_power / maxf(absf(v_long), 7.0)) * engine_mul * car_pace
	if fuel <= 0.05:
		engine *= 0.2
	var brake := cmd_brake * max_brake
	var mods := damage.modifiers()
	var drag := drag_k * cmd_drag_scale * float(mods.drag) * v_long * absf(v_long)
	var oppose := signf(v_long) if absf(v_long) > 0.35 else 1.0
	var long_f := engine - brake * oppose - drag
	var lat_f := clampf(-v_lat * mass * 4.5, -max_f, max_f)
	var long_c := clampf(long_f, -max_f, max_f)
	var drive_cap := max_f * (0.82 if cmd_brake < 0.2 else 0.55)
	long_c = clampf(long_c, -drive_cap, drive_cap)
	var lat_cap := sqrt(maxf(0.0, max_f * max_f - long_c * long_c))
	lat_f = clampf(lat_f, -lat_cap, lat_cap)
	state.apply_central_force(fwd * long_c + right * lat_f)
	var rail := Vector3(cmd_nx, 0.0, cmd_nz)
	var planted := damage.hit_age > 1.15 and basis.y.dot(Vector3.UP) > 0.45
	if rail.length_squared() > 0.2 and planted and phase != "grid" and phase != "pit-stop" and phase != "retired":
		rail = rail.normalized()
		var hold := cmd_hold - origin
		hold.y = 0.0
		var lat_err := hold.dot(rail)
		var v_rail := state.linear_velocity.dot(rail)
		var pull := clampf(lat_err * 5.0 - v_rail * 4.5, -12.0, 12.0)
		state.apply_central_force(rail * pull * mass)

	var aim := cmd_aim - origin
	aim.y = 0.0
	if aim.length_squared() > 1.0:
		var aim_yaw := atan2(aim.x, aim.z)
		var heading := atan2(fwd.x, fwd.z)
		var err := Mathx.wrap_pi(aim_yaw - heading)
		var max_rate := lerpf(1.6, 0.85, clampf(absf(v_long) / 60.0, 0.0, 1.0))
		var desired := clampf(err * 2.6 + cmd_yaw_ff + float(damage.modifiers().steer_pull) * 0.8, -max_rate, max_rate)
		var av := state.angular_velocity
		var blend := 0.28 if damage.hit_age > 1.0 else 0.04
		av.y = lerpf(av.y, desired, blend)
		state.angular_velocity = av

	damage.age(1.0 / 60.0)
	if _hit_cool > 0.0:
		_hit_cool -= 1.0 / 60.0
	_collect_contacts(state)
	var upright_enough := basis.y.dot(Vector3.UP) > 0.72
	var loose := damage.hit_age < 1.8 or not upright_enough
	axis_lock_angular_x = not loose
	axis_lock_angular_z = not loose
	if not loose:
		var spin := state.angular_velocity
		spin.x = 0.0
		spin.z = 0.0
		state.angular_velocity = spin
	else:
		var align := basis.y.cross(Vector3.UP)
		state.apply_torque(align * mass * 1.2)


func _collect_contacts(state: PhysicsDirectBodyState3D) -> void:
	if _hit_cool > 0.0 or phase == "grid" or phase == "pit-stop" or phase == "pit-lane" or phase == "pit-exit":
		return
	for i in state.get_contact_count():
		var impulse := state.get_contact_impulse(i).length()
		if impulse < 48000.0:
			continue
		var local: Vector3 = state.get_contact_local_position(i)
		var other := state.get_contact_collider_object(i)
		var kind := "wall"
		if other is RaceCar:
			kind = "car"
		elif other != null and str(other.name).begins_with("Debris"):
			kind = "debris"
		pending_hits.append({"impulse": impulse, "local": local, "kind": kind, "point": state.get_contact_collider_position(i)})
		_hit_cool = 0.25
		return
