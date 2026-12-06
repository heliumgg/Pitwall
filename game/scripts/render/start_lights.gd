extends Node3D
## Five start lights on the gantry. Lit red, then out.

var bulbs: Array[MeshInstance3D] = []


func _ready() -> void:
	_beam(Vector3(-6.4, 0.0, 0.0), Vector3(0.35, 5.2, 0.35))
	_beam(Vector3(6.4, 0.0, 0.0), Vector3(0.35, 5.2, 0.35))
	_beam(Vector3(0.0, 5.0, 0.0), Vector3(8.4, 0.28, 0.45))
	for i in 5:
		var bulb := MeshInstance3D.new()
		var sphere := SphereMesh.new()
		sphere.radius = 0.28
		sphere.height = 0.56
		bulb.mesh = sphere
		bulb.position = Vector3(-1.6 + float(i) * 0.8, 4.72, 0.32)
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(0.25, 0.05, 0.04)
		mat.emission_enabled = true
		mat.emission = Color(1.0, 0.12, 0.08)
		mat.emission_energy_multiplier = 0.0
		mat.roughness = 0.35
		bulb.material_override = mat
		add_child(bulb)
		bulbs.append(bulb)


func _process(_delta: float) -> void:
	var session := _find_session(self)
	if session == null:
		return
	for i in bulbs.size():
		var mat := bulbs[i].material_override as StandardMaterial3D
		var on: bool = i < int(session.lights) and not bool(session.lights_out) and str(session.phase) == "prestart"
		mat.emission_energy_multiplier = 4.5 if on else 0.0
		mat.albedo_color = Color(0.9, 0.12, 0.08) if on else Color(0.22, 0.05, 0.04)


func _beam(pos: Vector3, size: Vector3) -> void:
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mesh.mesh = box
	mesh.position = pos + Vector3(0, size.y * 0.5, 0) if size.y > size.x else pos
	mesh.material_override = _steel()
	add_child(mesh)


func _steel() -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.55, 0.58, 0.62)
	mat.metallic = 0.65
	mat.roughness = 0.35
	return mat


func _find_session(node: Node) -> Node:
	var current := node
	while current != null:
		if current is RaceSession:
			return current
		current = current.get_parent()
	return null
