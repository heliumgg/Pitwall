extends Node3D
## Open-wheel silhouette built from primitives. Nose points along local -Z,
## which is the rigid body's forward axis.

var tyre_mat: StandardMaterial3D
var brake_mats: Array[StandardMaterial3D] = []


func build(car: RaceCar) -> void:
	name = "Visual"
	var paint := _paint(car.color)
	var accent := _paint(car.accent)
	accent.metallic = 0.35
	var carbon := _paint(Color(0.1, 0.11, 0.13))
	carbon.metallic = 0.25
	var dark := _paint(Color(0.05, 0.06, 0.07))
	tyre_mat = StandardMaterial3D.new()
	tyre_mat.albedo_color = car.compound_color
	tyre_mat.roughness = 0.55

	if car.archetype == "gt":
		_build_gt(paint, accent, carbon, dark)
	elif car.archetype == "prototype":
		_build_proto(paint, accent, carbon, dark)
	else:
		_build_formula(paint, accent, carbon, dark)

	var locals := [Vector3(-0.92, 0.02, -1.35), Vector3(0.92, 0.02, -1.35), Vector3(-0.92, 0.02, 1.25), Vector3(0.92, 0.02, 1.25)]
	if car.archetype == "open-wheel":
		locals = [Vector3(-0.84, 0.02, -1.42), Vector3(0.84, 0.02, -1.42), Vector3(-0.84, 0.02, 1.32), Vector3(0.84, 0.02, 1.32)]
	for i in locals.size():
		var local: Vector3 = locals[i]
		var pivot := Node3D.new()
		pivot.name = "wheel-%d" % i
		pivot.position = local
		_named["wheel-%d" % i] = pivot
		var tyre := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.33
		cyl.bottom_radius = 0.33
		cyl.height = 0.34
		tyre.mesh = cyl
		tyre.rotation_degrees = Vector3(0, 0, 90)
		tyre.material_override = _rubber()
		pivot.add_child(tyre)
		var wall := MeshInstance3D.new()
		var band := CylinderMesh.new()
		band.top_radius = 0.34
		band.bottom_radius = 0.34
		band.height = 0.08
		wall.mesh = band
		wall.rotation_degrees = Vector3(0, 0, 90)
		wall.material_override = tyre_mat
		pivot.add_child(wall)
		var rim := MeshInstance3D.new()
		var hub := CylinderMesh.new()
		hub.top_radius = 0.16
		hub.bottom_radius = 0.16
		hub.height = 0.36
		rim.mesh = hub
		rim.rotation_degrees = Vector3(0, 0, 90)
		rim.material_override = accent
		pivot.add_child(rim)
		add_child(pivot)
		car.add_wheel_visual(pivot)

	_lamps(car)
	for side in [-1.0, 1.0]:
		var disc := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.18
		cyl.bottom_radius = 0.18
		cyl.height = 0.04
		disc.mesh = cyl
		disc.rotation_degrees = Vector3(0, 0, 90)
		disc.position = Vector3(side * 0.72, 0.02, -1.15 if car.archetype == "open-wheel" else -1.05)
		var glow := StandardMaterial3D.new()
		glow.albedo_color = Color(0.25, 0.08, 0.05)
		glow.emission_enabled = true
		glow.emission = Color(1.0, 0.25, 0.05)
		glow.emission_energy_multiplier = 0.0
		disc.material_override = glow
		add_child(disc)
		brake_mats.append(glow)

	var number := Label3D.new()
	number.text = car.number
	number.font_size = 72
	number.pixel_size = 0.005
	number.position = Vector3(0, 0.46, 0.72)
	number.rotation_degrees = Vector3(-70, 0, 0)
	number.modulate = car.accent
	number.outline_size = 8
	add_child(number)


func _process(_delta: float) -> void:
	var car := get_parent() as RaceCar
	if car == null:
		return
	if tyre_mat != null:
		tyre_mat.albedo_color = car.compound_color
	var braking := car.cmd_brake > 0.2
	for mat in brake_mats:
		mat.emission_energy_multiplier = 4.0 if braking else 0.15
	var session := car.get_parent() as RaceSession
	var night := 0.0
	var rain := 0.0
	if session != null:
		night = clampf((session.tod - 0.32) / 0.35, 0.0, 1.0)
		if session.weather != null:
			rain = session.weather.rain
	for lamp in head_lamps:
		lamp.visible = night > 0.05
		lamp.light_energy = lerpf(0.0, 6.0, night)
	for lamp in tail_mats:
		lamp.emission_energy_multiplier = lerpf(0.4, 2.4, maxf(night, 0.2))
	if rain_mat != null:
		rain_mat.emission_energy_multiplier = 3.5 if rain > 0.15 else 0.0


var _body_parts: Array[MeshInstance3D] = []
var _named: Dictionary = {}
var head_lamps: Array[SpotLight3D] = []
var tail_mats: Array[StandardMaterial3D] = []
var rain_mat: StandardMaterial3D


func _build_formula(paint: Material, accent: Material, carbon: Material, dark: Material) -> void:
	_box(Vector3(1.15, 0.06, 3.6), Vector3(0, -0.02, 0.05), carbon, "floor")
	_box(Vector3(0.58, 0.32, 1.35), Vector3(0, 0.18, 0.05), paint, "chassis")
	_box(Vector3(0.34, 0.14, 0.9), Vector3(0, 0.08, -1.15), paint, "nose")
	_box(Vector3(0.2, 0.1, 0.7), Vector3(0, 0.05, -1.75), paint, "nose-tip")
	_box(Vector3(0.12, 0.08, 0.35), Vector3(0, 0.03, -2.15), paint, "")
	_box(Vector3(0.48, 0.28, 1.0), Vector3(0, 0.3, 0.78), paint, "engine")
	_box(Vector3(0.42, 0.16, 1.35), Vector3(-0.62, 0.06, 0.15), paint, "sidepod-l")
	_box(Vector3(0.42, 0.16, 1.35), Vector3(0.62, 0.06, 0.15), paint, "sidepod-r")
	_box(Vector3(0.28, 0.1, 0.4), Vector3(-0.55, 0.16, -0.55), dark, "")
	_box(Vector3(0.28, 0.1, 0.4), Vector3(0.55, 0.16, -0.55), dark, "")
	_box(Vector3(0.4, 0.1, 0.55), Vector3(0, 0.38, -0.05), dark, "cockpit")
	_box(Vector3(0.08, 0.025, 2.3), Vector3(0, 0.36, 0.2), accent, "stripe")
	_box(Vector3(1.95, 0.035, 0.42), Vector3(0, 0.0, -2.15), carbon, "front-wing")
	_box(Vector3(1.7, 0.02, 0.18), Vector3(0, 0.05, -2.02), accent, "front-flap")
	_box(Vector3(0.05, 0.32, 0.48), Vector3(-0.96, 0.1, -2.12), paint, "endplate-l")
	_box(Vector3(0.05, 0.32, 0.48), Vector3(0.96, 0.1, -2.12), paint, "endplate-r")
	_box(Vector3(0.55, 0.04, 0.7), Vector3(0, 0.0, 1.55), carbon, "")
	_box(Vector3(1.25, 0.04, 0.32), Vector3(0, 0.68, 1.85), carbon, "rear-wing")
	_box(Vector3(1.05, 0.025, 0.16), Vector3(0, 0.76, 1.72), accent, "rear-flap")
	_box(Vector3(0.04, 0.48, 0.4), Vector3(-0.58, 0.44, 1.8), paint, "rear-plate-l")
	_box(Vector3(0.04, 0.48, 0.4), Vector3(0.58, 0.44, 1.8), paint, "rear-plate-r")
	_box(Vector3(0.06, 0.42, 0.06), Vector3(-0.16, 0.48, -0.2), carbon, "halo")
	_box(Vector3(0.06, 0.42, 0.06), Vector3(0.16, 0.48, -0.2), carbon, "")
	_box(Vector3(0.46, 0.04, 0.08), Vector3(0, 0.68, -0.2), carbon, "halo-bar")
	var rain := _emissive_box(Vector3(0.16, 0.05, 0.05), Vector3(0, 0.42, 1.95), Color(1, 0.15, 0.05))
	rain_mat = rain.material_override as StandardMaterial3D


func _build_gt(paint: Material, accent: Material, carbon: Material, dark: Material) -> void:
	_box(Vector3(1.85, 0.28, 2.3), Vector3(0, 0.22, 0.05), paint, "chassis")
	_box(Vector3(1.7, 0.22, 0.7), Vector3(0, 0.2, -1.15), paint, "nose")
	_box(Vector3(1.72, 0.36, 1.15), Vector3(0, 0.48, 0.15), paint, "cabin")
	_box(Vector3(1.5, 0.08, 0.7), Vector3(0, 0.7, 0.05), paint, "")
	_box(Vector3(1.35, 0.16, 0.55), Vector3(0, 0.48, -0.15), _glass(), "glass")
	_box(Vector3(1.55, 0.2, 0.85), Vector3(0, 0.24, 1.15), paint, "engine")
	_box(Vector3(0.35, 0.2, 1.6), Vector3(-0.95, 0.18, 0.1), paint, "sidepod-l")
	_box(Vector3(0.35, 0.2, 1.6), Vector3(0.95, 0.18, 0.1), paint, "sidepod-r")
	_box(Vector3(1.9, 0.05, 0.35), Vector3(0, 0.08, -1.55), carbon, "front-wing")
	_box(Vector3(1.35, 0.04, 0.55), Vector3(0, 0.06, 1.7), carbon, "")
	_box(Vector3(1.45, 0.035, 0.28), Vector3(0, 0.72, 1.55), carbon, "rear-wing")
	_box(Vector3(0.04, 0.28, 0.22), Vector3(-0.62, 0.56, 1.55), paint, "rear-plate-l")
	_box(Vector3(0.04, 0.28, 0.22), Vector3(0.62, 0.56, 1.55), paint, "rear-plate-r")
	_box(Vector3(0.9, 0.03, 2.4), Vector3(0, 0.42, 0.1), accent, "stripe")
	_emissive_box(Vector3(0.28, 0.08, 0.06), Vector3(-0.55, 0.28, -1.45), Color(1, 0.95, 0.8))
	_emissive_box(Vector3(0.28, 0.08, 0.06), Vector3(0.55, 0.28, -1.45), Color(1, 0.95, 0.8))
	var tail_l := _emissive_box(Vector3(0.32, 0.08, 0.05), Vector3(-0.6, 0.32, 1.55), Color(1, 0.05, 0.02))
	var tail_r := _emissive_box(Vector3(0.32, 0.08, 0.05), Vector3(0.6, 0.32, 1.55), Color(1, 0.05, 0.02))
	tail_mats.append(tail_l.material_override as StandardMaterial3D)
	tail_mats.append(tail_r.material_override as StandardMaterial3D)
	_head_spots(Vector3(0, 0.32, -1.5))
	_box(Vector3(0.2, 0.08, 0.2), Vector3(0, 0.1, 1.4), dark, "")


func _build_proto(paint: Material, accent: Material, carbon: Material, dark: Material) -> void:
	_box(Vector3(1.7, 0.22, 2.6), Vector3(0, 0.16, 0.1), paint, "chassis")
	_box(Vector3(1.15, 0.16, 0.7), Vector3(0, 0.16, -1.35), paint, "nose")
	_box(Vector3(0.85, 0.28, 1.15), Vector3(0, 0.38, -0.15), paint, "cabin")
	_box(Vector3(0.7, 0.12, 0.7), Vector3(0, 0.48, -0.2), _glass(), "glass")
	_box(Vector3(0.08, 0.32, 0.9), Vector3(0, 0.48, 0.85), carbon, "")
	_box(Vector3(0.55, 0.2, 0.8), Vector3(0, 0.24, 1.25), paint, "engine")
	_box(Vector3(0.42, 0.18, 1.3), Vector3(-0.78, 0.22, 0.15), paint, "sidepod-l")
	_box(Vector3(0.42, 0.18, 1.3), Vector3(0.78, 0.22, 0.15), paint, "sidepod-r")
	_box(Vector3(1.75, 0.04, 0.28), Vector3(0, 0.08, -1.7), carbon, "front-wing")
	_box(Vector3(1.15, 0.03, 0.4), Vector3(0, 0.08, 1.55), carbon, "")
	_box(Vector3(1.35, 0.03, 0.22), Vector3(0, 0.62, 1.7), carbon, "rear-wing")
	_box(Vector3(0.04, 0.22, 0.2), Vector3(-0.6, 0.5, 1.7), paint, "rear-plate-l")
	_box(Vector3(0.04, 0.22, 0.2), Vector3(0.6, 0.5, 1.7), paint, "rear-plate-r")
	_emissive_box(Vector3(0.22, 0.06, 0.05), Vector3(-0.42, 0.22, -1.55), Color(1, 0.95, 0.75))
	_emissive_box(Vector3(0.22, 0.06, 0.05), Vector3(0.42, 0.22, -1.55), Color(1, 0.95, 0.75))
	var tail_l := _emissive_box(Vector3(0.26, 0.06, 0.04), Vector3(-0.55, 0.26, 1.6), Color(1, 0.04, 0.02))
	var tail_r := _emissive_box(Vector3(0.26, 0.06, 0.04), Vector3(0.55, 0.26, 1.6), Color(1, 0.04, 0.02))
	tail_mats.append(tail_l.material_override as StandardMaterial3D)
	tail_mats.append(tail_r.material_override as StandardMaterial3D)
	_head_spots(Vector3(0, 0.24, -1.6))
	_box(Vector3(0.16, 0.06, 0.16), Vector3(0, 0.08, 1.4), dark, "")


func _lamps(_car: RaceCar) -> void:
	pass


func _head_spots(at: Vector3) -> void:
	for side in [-1.0, 1.0]:
		var spot := SpotLight3D.new()
		spot.position = at + Vector3(0.32 * side, 0.0, 0.0)
		spot.rotation_degrees = Vector3(14.0, 0.0, 0.0)
		spot.spot_range = 36.0
		spot.spot_angle = 24.0
		spot.spot_attenuation = 0.6
		spot.light_color = Color(1.0, 0.96, 0.86)
		spot.light_energy = 0.0
		spot.shadow_enabled = false
		spot.visible = false
		add_child(spot)
		head_lamps.append(spot)


func _emissive_box(size: Vector3, pos: Vector3, color: Color) -> MeshInstance3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.emission_enabled = true
	mat.emission = color
	mat.emission_energy_multiplier = 0.6
	return _box(size, pos, mat, "")


func dent(local_point: Vector3, amount: float) -> void:
	for part in _body_parts:
		var mesh := part.mesh as ArrayMesh
		if mesh == null:
			continue
		var arrays := mesh.surface_get_arrays(0)
		var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var changed := false
		for i in verts.size():
			var world_v := part.transform * verts[i]
			var dist := world_v.distance_to(local_point)
			if dist > 0.85:
				continue
			var push := (world_v - local_point).normalized()
			if push.length_squared() < 0.01:
				push = Vector3.UP
			var inward := -push * amount * (1.0 - dist / 0.85) * 0.28
			verts[i] = part.transform.affine_inverse() * (world_v + inward)
			changed = true
		if not changed:
			continue
		arrays[Mesh.ARRAY_VERTEX] = verts
		var next := ArrayMesh.new()
		next.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		part.mesh = next


func detach(kind: String) -> void:
	var keys: Array = []
	if kind == "front-wing" or kind == "nose":
		keys = ["nose", "nose-tip", "front-wing", "front-flap", "endplate-l", "endplate-r"]
	elif kind == "rear-wing":
		keys = ["rear-wing", "rear-flap", "rear-plate-l", "rear-plate-r"]
	elif kind.begins_with("wheel"):
		keys = ["wheel-%s" % kind.substr(6)]
	for key in keys:
		if _named.has(key):
			(_named[key] as Node3D).visible = false


func _box(size: Vector3, pos: Vector3, mat: Material, part_name: String = "") -> MeshInstance3D:
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	var tool := SurfaceTool.new()
	tool.create_from(box, 0)
	mesh.mesh = tool.commit()
	mesh.position = pos
	mesh.material_override = mat
	mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	if part_name != "":
		mesh.name = part_name
		_named[part_name] = mesh
	if part_name in ["chassis", "nose", "sidepod-l", "sidepod-r", "engine", "cabin"]:
		_body_parts.append(mesh)
	add_child(mesh)
	return mesh


func _paint(color: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.metallic = 0.55
	mat.roughness = 0.32
	mat.clearcoat_enabled = true
	mat.clearcoat = 0.65
	mat.clearcoat_roughness = 0.18
	return mat


func _glass() -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.25, 0.38, 0.48)
	mat.metallic = 0.1
	mat.roughness = 0.05
	return mat


func _rubber() -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.08, 0.08, 0.09)
	mat.roughness = 0.78
	return mat
