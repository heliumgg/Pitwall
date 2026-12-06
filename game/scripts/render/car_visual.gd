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

	_box(Vector3(1.15, 0.06, 3.5), Vector3(0, -0.02, 0.05), carbon)
	_box(Vector3(0.62, 0.34, 1.4), Vector3(0, 0.16, 0.05), paint)
	_box(Vector3(0.3, 0.16, 1.2), Vector3(0, 0.06, -1.45), paint)
	_box(Vector3(0.16, 0.1, 0.42), Vector3(0, 0.03, -2.2), paint)
	_box(Vector3(0.5, 0.3, 1.05), Vector3(0, 0.28, 0.72), paint)
	_box(Vector3(0.46, 0.24, 1.4), Vector3(-0.58, 0.08, 0.1), paint)
	_box(Vector3(0.46, 0.24, 1.4), Vector3(0.58, 0.08, 0.1), paint)
	_box(Vector3(0.42, 0.12, 0.62), Vector3(0, 0.36, -0.12), dark)
	_box(Vector3(0.1, 0.025, 2.2), Vector3(0, 0.34, 0.15), accent)
	_box(Vector3(1.95, 0.035, 0.42), Vector3(0, 0.0, -2.15), carbon)
	_box(Vector3(1.7, 0.02, 0.2), Vector3(0, 0.045, -2.02), accent)
	_box(Vector3(0.05, 0.32, 0.48), Vector3(-0.96, 0.08, -2.12), paint)
	_box(Vector3(0.05, 0.32, 0.48), Vector3(0.96, 0.08, -2.12), paint)
	_box(Vector3(1.25, 0.04, 0.32), Vector3(0, 0.62, 1.85), carbon)
	_box(Vector3(1.05, 0.025, 0.16), Vector3(0, 0.7, 1.72), accent)
	_box(Vector3(0.04, 0.42, 0.4), Vector3(-0.58, 0.42, 1.8), paint)
	_box(Vector3(0.04, 0.42, 0.4), Vector3(0.58, 0.42, 1.8), paint)
	_box(Vector3(0.08, 0.55, 0.08), Vector3(0, 0.5, -0.15), carbon)
	_box(Vector3(0.55, 0.04, 0.08), Vector3(0, 0.72, -0.15), carbon)

	var locals := [Vector3(-0.84, 0.02, -1.42), Vector3(0.84, 0.02, -1.42), Vector3(-0.84, 0.02, 1.32), Vector3(0.84, 0.02, 1.32)]
	for local in locals:
		var pivot := Node3D.new()
		pivot.position = local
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

	for side in [-1.0, 1.0]:
		var brake := MeshInstance3D.new()
		var lamp := BoxMesh.new()
		lamp.size = Vector3(0.12, 0.06, 0.05)
		brake.mesh = lamp
		brake.position = Vector3(side * 0.28, 0.2, 1.95)
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(0.4, 0.02, 0.02)
		mat.emission_enabled = true
		mat.emission = Color(1.0, 0.05, 0.02)
		mat.emission_energy_multiplier = 0.0
		brake.material_override = mat
		add_child(brake)
		brake_mats.append(mat)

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
		mat.emission_energy_multiplier = 3.2 if braking else 0.0


func _box(size: Vector3, pos: Vector3, mat: Material) -> void:
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mesh.mesh = box
	mesh.position = pos
	mesh.material_override = mat
	mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	add_child(mesh)


func _paint(color: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.metallic = 0.55
	mat.roughness = 0.32
	mat.clearcoat_enabled = true
	mat.clearcoat = 0.65
	mat.clearcoat_roughness = 0.18
	return mat


func _rubber() -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.08, 0.08, 0.09)
	mat.roughness = 0.78
	return mat
