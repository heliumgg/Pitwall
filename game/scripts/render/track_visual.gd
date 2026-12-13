extends RefCounted
## Code-built circuit: asphalt, kerbs, grass, gravel, walls, pit boxes, trees.
## No imported models or generated images. Vertex colours and flat materials only.


static func build(parent: Node3D, track: Circuit, series: SeriesConfig) -> void:
	var root := Node3D.new()
	root.name = "TrackVisual"
	parent.add_child(root)

	var ground := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(2600, 2200)
	ground.mesh = plane
	ground.position = Vector3(track.bounds.position.x + track.bounds.size.x * 0.5, -0.2, track.bounds.position.y + track.bounds.size.y * 0.5)
	ground.material_override = _mat(Color(0.16, 0.28, 0.15), 0.95)
	ground.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(ground)

	var outer := track.half_width + track.kerb + track.runoff
	root.add_child(_ribbon_node(track, -outer - 18.0, -outer, 0.0, Color(0.2, 0.38, 0.18), "GrassFarL", false))
	root.add_child(_ribbon_node(track, outer, outer + 18.0, 0.0, Color(0.2, 0.38, 0.18), "GrassFarR", false))
	root.add_child(_ribbon_node(track, -(track.half_width + track.kerb), -track.half_width, 0.02, Color(0.22, 0.4, 0.2), "RunoffL", false))
	root.add_child(_ribbon_node(track, track.half_width + track.kerb, track.half_width + track.kerb + track.runoff * 0.45, 0.02, Color(0.45, 0.38, 0.26), "Gravel", false))
	root.add_child(_ribbon_node(track, track.half_width + track.kerb + track.runoff * 0.45, outer, 0.01, Color(0.22, 0.4, 0.2), "RunoffR", false))
	root.add_child(_ribbon_node(track, -track.half_width, track.half_width, 0.06, Color(0.22, 0.23, 0.25), "Asphalt", true))
	root.add_child(_ribbon_node(track, -track.half_width - track.kerb, -track.half_width, 0.075, Color(0.85, 0.12, 0.1), "KerbL", false, true))
	root.add_child(_ribbon_node(track, track.half_width, track.half_width + track.kerb, 0.075, Color(0.85, 0.12, 0.1), "KerbR", false, true))
	root.add_child(_edge(track, -track.half_width + 0.22, Color(0.92, 0.93, 0.95)))
	root.add_child(_edge(track, track.half_width - 0.22, Color(0.92, 0.93, 0.95)))
	root.add_child(_pit_strip(track))
	root.add_child(_walls(track))
	root.add_child(_start_line(track))
	_grid(root, track)
	_garages(root, track, series)
	_trees(root, track)
	_stands(root, track)
	_lights(root, track)
	_scenery(root, track)


static func _ribbon_node(track: Circuit, lat0: float, lat1: float, y: float, color: Color, node_name: String, vary: bool, stripe: bool = false) -> MeshInstance3D:
	var mesh := _ribbon(track, lat0, lat1, y, color, vary, stripe, true)
	var node := MeshInstance3D.new()
	node.name = node_name
	node.mesh = mesh
	var mat := _mat(Color.WHITE, 0.9 if not stripe else 0.5)
	mat.vertex_color_use_as_albedo = true
	node.material_override = mat
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return node


static func _ribbon(track: Circuit, lat0: float, lat1: float, y: float, color: Color, vary: bool, stripe: bool, looped: bool) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var n: int = track.samples.size()
	var left: Array[Vector3] = []
	var right: Array[Vector3] = []
	for i in n:
		var s: float = track.samples[i].s
		var a: Dictionary = track.point_at(s, lat0)
		var b: Dictionary = track.point_at(s, lat1)
		left.append(Vector3(float(a.x), y, float(a.z)))
		right.append(Vector3(float(b.x), y, float(b.z)))
	var count := n if looped else n - 1
	for i in count:
		var j := (i + 1) % n
		var tint := color
		if stripe:
			var band := int(track.samples[i].s / 3.2) % 2
			tint = Color(0.93, 0.94, 0.95) if band == 0 else Color(0.78, 0.1, 0.08)
		elif vary:
			var wobble := 0.92 + float((i * 17) % 9) * 0.012
			tint = Color(color.r * wobble, color.g * wobble, color.b * wobble)
		# CCW when viewed from above: forward × right points up.
		_tri(st, left[i], right[i], left[j], tint)
		_tri(st, right[i], right[j], left[j], tint)
	return st.commit()


static func _pit_strip(track: Circuit) -> MeshInstance3D:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var pts: Array[Vector3] = []
	var rights: Array[Vector3] = []
	for sample in track.pit_samples:
		var left := Vector3(sample.x - sample.nx * track.pit_half_width, 0.025, sample.z - sample.nz * track.pit_half_width)
		var right := Vector3(sample.x + sample.nx * track.pit_half_width, 0.025, sample.z + sample.nz * track.pit_half_width)
		pts.append(left)
		rights.append(right)
	var tint := Color(0.13, 0.14, 0.16)
	for i in pts.size() - 1:
		_tri(st, pts[i], pts[i + 1], rights[i], tint)
		_tri(st, rights[i], pts[i + 1], rights[i + 1], tint)
	st.generate_normals()
	var node := MeshInstance3D.new()
	node.name = "PitLane"
	node.mesh = st.commit()
	var mat := _mat(Color.WHITE, 0.88)
	mat.vertex_color_use_as_albedo = true
	node.material_override = mat
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return node


static func _walls(track: Circuit) -> MeshInstance3D:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for w in track.walls:
		var fwd := Vector3(sin(float(w.yaw)), 0.0, cos(float(w.yaw)))
		var basis := Basis.looking_at(fwd, Vector3.UP)
		var center := Vector3(float(w.x), float(w.hy), float(w.z))
		var size := Vector3(float(w.hx) * 2.0, float(w.hy) * 2.0, float(w.hz) * 2.0)
		_box(st, center, size, basis, Color(0.45, 0.47, 0.5))
		var cap := size * Vector3(0.96, 0.08, 0.98)
		var cap_c := center + Vector3.UP * (size.y * 0.46)
		_box(st, cap_c, cap, basis, Color(0.82, 0.16, 0.12))
	st.generate_normals()
	var node := MeshInstance3D.new()
	node.name = "Walls"
	node.mesh = st.commit()
	var mat := _mat(Color.WHITE, 0.72, 0.08)
	mat.vertex_color_use_as_albedo = true
	node.material_override = mat
	return node


static func _edge(track: Circuit, lat: float, color: Color) -> MeshInstance3D:
	return _ribbon_node(track, lat - 0.1, lat + 0.1, 0.09, color, "Edge", false)


static func _start_line(track: Circuit) -> MeshInstance3D:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var strips := 14
	for i in strips:
		var lat0 := lerpf(-track.half_width, track.half_width, float(i) / float(strips))
		var lat1 := lerpf(-track.half_width, track.half_width, float(i + 1) / float(strips))
		var a: Dictionary = track.point_at(-0.7, lat0)
		var b: Dictionary = track.point_at(0.7, lat0)
		var c: Dictionary = track.point_at(0.7, lat1)
		var d: Dictionary = track.point_at(-0.7, lat1)
		var col := Color(0.95, 0.95, 0.96) if i % 2 == 0 else Color(0.08, 0.08, 0.09)
		var y := 0.04
		_tri(st, Vector3(a.x, y, a.z), Vector3(b.x, y, b.z), Vector3(d.x, y, d.z), col)
		_tri(st, Vector3(b.x, y, b.z), Vector3(c.x, y, c.z), Vector3(d.x, y, d.z), col)
	st.generate_normals()
	var node := MeshInstance3D.new()
	node.name = "StartLine"
	node.mesh = st.commit()
	var mat := _mat(Color.WHITE, 0.4)
	mat.vertex_color_use_as_albedo = true
	node.material_override = mat
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return node


static func _grid(root: Node3D, track: Circuit) -> void:
	var mesh := BoxMesh.new()
	mesh.size = Vector3(0.7, 0.02, 2.4)
	var mat := _mat(Color(0.92, 0.92, 0.94), 0.45)
	for slot in track.grid:
		var mark := MeshInstance3D.new()
		mark.mesh = mesh
		mark.material_override = mat
		var fwd := Vector3(float(slot.tx), 0.0, float(slot.tz))
		mark.global_transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), Vector3(float(slot.x), 0.04, float(slot.z)))
		mark.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		root.add_child(mark)


static func _garages(root: Node3D, track: Circuit, series: SeriesConfig) -> void:
	for i in track.pit_boxes.size():
		var box: Dictionary = track.pit_boxes[i]
		var team: TeamConfig = series.teams[i] if i < series.teams.size() else null
		var color := team.color if team != null else Color(0.3, 0.3, 0.3)
		var code := team.code if team != null else "BOX"
		var fwd := Vector3(float(box.tx), 0.0, float(box.tz))
		var right := Vector3(float(box.nx), 0.0, float(box.nz))
		var origin := Vector3(float(box.x), 0.0, float(box.z)) + right * (track.pit_half_width + 2.4)
		var basis := Basis.looking_at(fwd, Vector3.UP)
		var stall := Node3D.new()
		stall.name = "Garage_%s" % code
		stall.global_transform = Transform3D(basis, origin)
		root.add_child(stall)
		_local_box(stall, Vector3(7.2, 0.18, 4.6), Vector3(0, 3.15, 0), color.darkened(0.35))
		_local_box(stall, Vector3(0.25, 3.0, 4.6), Vector3(-3.4, 1.5, 0), Color(0.2, 0.21, 0.24))
		_local_box(stall, Vector3(0.25, 3.0, 4.6), Vector3(3.4, 1.5, 0), Color(0.2, 0.21, 0.24))
		_local_box(stall, Vector3(7.0, 2.6, 0.25), Vector3(0, 1.4, 2.2), color.darkened(0.15))
		_local_box(stall, Vector3(6.4, 0.7, 0.12), Vector3(0, 2.55, 2.05), color)
		var label := Label3D.new()
		label.text = code
		label.font_size = 96
		label.pixel_size = 0.012
		label.position = Vector3(0, 2.5, 1.9)
		label.modulate = Color(0.96, 0.96, 0.94)
		label.outline_modulate = Color(0, 0, 0, 0.65)
		label.outline_size = 12
		stall.add_child(label)
		for c in 4:
			var crew := MeshInstance3D.new()
			crew.name = "CrewGun%d" % c
			var capsule := CapsuleMesh.new()
			capsule.radius = 0.22
			capsule.height = 1.15
			crew.mesh = capsule
			crew.material_override = _mat(color.lightened(0.15) if c % 2 == 0 else Color(0.12, 0.13, 0.15), 0.7)
			crew.position = Vector3(-1.7 + float(c) * 1.1, 0.9, 3.2)
			stall.add_child(crew)
		for j in 2:
			var jack := MeshInstance3D.new()
			jack.name = "CrewJack%d" % j
			var capsule := CapsuleMesh.new()
			capsule.radius = 0.22
			capsule.height = 1.2
			jack.mesh = capsule
			jack.material_override = _mat(Color(0.85, 0.45, 0.1), 0.6)
			jack.position = Vector3(-0.7 + float(j) * 1.4, 0.9, 3.6)
			stall.add_child(jack)
		stall.set_script(load("res://scripts/render/pit_crew.gd"))
		stall.set_meta("team_index", i)


static func _trees(root: Node3D, track: Circuit) -> void:
	var trunk_mesh := CylinderMesh.new()
	trunk_mesh.top_radius = 0.18
	trunk_mesh.bottom_radius = 0.28
	trunk_mesh.height = 2.4
	var crown_mesh := SphereMesh.new()
	crown_mesh.radius = 2.1
	crown_mesh.height = 4.2
	var trunk_mm := MultiMesh.new()
	var crown_mm := MultiMesh.new()
	var spots: Array[Transform3D] = []
	var s := 30.0
	while s < track.length:
		var blocked := false
		for gap in track.pit_gaps:
			if s > float(gap.a) - 30.0 and s < float(gap.b) + 40.0:
				blocked = true
		if not blocked:
			var pose: Dictionary = track.point_at(s, track.wall_lat + 6.5)
			var xf := Transform3D(Basis.IDENTITY, Vector3(float(pose.x), 0.0, float(pose.z)))
			spots.append(xf)
		s += 48.0
	trunk_mm.transform_format = MultiMesh.TRANSFORM_3D
	trunk_mm.mesh = trunk_mesh
	trunk_mm.instance_count = spots.size()
	crown_mm.transform_format = MultiMesh.TRANSFORM_3D
	crown_mm.mesh = crown_mesh
	crown_mm.instance_count = spots.size()
	for i in spots.size():
		var base: Transform3D = spots[i]
		trunk_mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, base.origin + Vector3.UP * 1.2))
		crown_mm.set_instance_transform(i, Transform3D(Basis.IDENTITY, base.origin + Vector3.UP * 3.6))
	var trunks := MultiMeshInstance3D.new()
	trunks.multimesh = trunk_mm
	trunks.material_override = _mat(Color(0.28, 0.2, 0.12), 0.9)
	root.add_child(trunks)
	var crowns := MultiMeshInstance3D.new()
	crowns.multimesh = crown_mm
	crowns.material_override = _mat(Color(0.14, 0.32, 0.16), 0.86)
	root.add_child(crowns)


static func _stands(root: Node3D, track: Circuit) -> void:
	var sites := [track.length * 0.18, track.length * 0.42, track.length * 0.67]
	var colors := [Color(0.18, 0.22, 0.3), Color(0.25, 0.18, 0.16), Color(0.16, 0.22, 0.2)]
	for i in sites.size():
		var pose: Dictionary = track.point_at(sites[i], -(track.wall_lat + 8.0))
		var fwd := Vector3(float(pose.tx), 0.0, float(pose.tz))
		var stand := Node3D.new()
		stand.global_transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), Vector3(float(pose.x), 0.0, float(pose.z)))
		root.add_child(stand)
		for step in 4:
			_local_box(stand, Vector3(8.0, 1.1, 2.4), Vector3(0, 0.55 + float(step) * 1.05, -1.2 - float(step) * 2.1), colors[i].lightened(float(step) * 0.04))


static func _scenery(root: Node3D, track: Circuit) -> void:
	var pit_side := signf(track.pit_lateral)
	if pit_side == 0.0:
		pit_side = 1.0
	var gantry_pose: Dictionary = track.point_at(track.pit_entry_s + 20.0, pit_side * (track.half_width + 2.0))
	var gantry_fwd := Vector3(float(gantry_pose.tx), 0.0, float(gantry_pose.tz))
	var gantry := Node3D.new()
	gantry.name = "PitGantry"
	gantry.global_transform = Transform3D(Basis.looking_at(gantry_fwd, Vector3.UP), Vector3(float(gantry_pose.x), 0.0, float(gantry_pose.z)))
	root.add_child(gantry)
	_local_box(gantry, Vector3(0.35, 6.5, 0.35), Vector3(-6.5, 3.2, 0), Color(0.75, 0.76, 0.78))
	_local_box(gantry, Vector3(0.35, 6.5, 0.35), Vector3(6.5, 3.2, 0), Color(0.75, 0.76, 0.78))
	_local_box(gantry, Vector3(14.0, 0.45, 0.8), Vector3(0, 6.4, 0), Color(0.2, 0.22, 0.26))
	var tower_pose: Dictionary = track.point_at(track.pit_entry_s + 70.0, pit_side * (track.wall_lat + 10.0))
	var tower := Node3D.new()
	tower.name = "RaceControl"
	var tower_fwd := Vector3(float(tower_pose.tx), 0.0, float(tower_pose.tz))
	tower.global_transform = Transform3D(Basis.looking_at(tower_fwd, Vector3.UP), Vector3(float(tower_pose.x), 0.0, float(tower_pose.z)))
	root.add_child(tower)
	_local_box(tower, Vector3(4.2, 14.0, 4.2), Vector3(0, 7.0, 0), Color(0.16, 0.18, 0.22))
	_local_box(tower, Vector3(3.4, 1.6, 0.2), Vector3(0, 11.5, 2.05), Color(0.55, 0.75, 0.85))
	_local_box(tower, Vector3(5.2, 0.4, 5.2), Vector3(0, 14.2, 0), Color(0.3, 0.32, 0.36))
	var s := 180.0
	while s < track.length - 80.0:
		var pose: Dictionary = track.point_at(s, -track.wall_lat - 1.2)
		var board := Node3D.new()
		var fwd := Vector3(float(pose.tx), 0.0, float(pose.tz))
		board.global_transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), Vector3(float(pose.x), 0.0, float(pose.z)))
		root.add_child(board)
		_local_box(board, Vector3(0.12, 1.3, 0.9), Vector3(0, 0.9, 0), Color(0.9, 0.9, 0.92))
		if int(s / 40.0) % 3 == 0:
			var bollard := MeshInstance3D.new()
			var cyl := CylinderMesh.new()
			cyl.top_radius = 0.12
			cyl.bottom_radius = 0.12
			cyl.height = 0.7
			bollard.mesh = cyl
			bollard.position = Vector3(0.8, 0.35, 0)
			var stripe := int(s / 40.0) % 2
			bollard.material_override = _mat(Color(0.85, 0.1, 0.08) if stripe == 0 else Color(0.95, 0.95, 0.95), 0.5)
			board.add_child(bollard)
		if int(s / 220.0) % 4 == 0:
			var pole := Node3D.new()
			var flood_pose: Dictionary = track.point_at(s, -(track.wall_lat + 6.0))
			var ff := Vector3(float(flood_pose.tx), 0.0, float(flood_pose.tz))
			pole.global_transform = Transform3D(Basis.looking_at(ff, Vector3.UP), Vector3(float(flood_pose.x), 0.0, float(flood_pose.z)))
			root.add_child(pole)
			_local_box(pole, Vector3(0.28, 16.0, 0.28), Vector3(0, 8.0, 0), Color(0.7, 0.72, 0.75))
			_local_box(pole, Vector3(3.2, 0.25, 0.6), Vector3(0, 16.0, 0), Color(0.25, 0.26, 0.3))
			var lamp := MeshInstance3D.new()
			lamp.name = "FloodLamp"
			var bulb := BoxMesh.new()
			bulb.size = Vector3(2.4, 0.18, 0.35)
			lamp.mesh = bulb
			lamp.position = Vector3(0, 16.0, 0)
			var glow := StandardMaterial3D.new()
			glow.emission_enabled = true
			glow.emission = Color(1.0, 0.95, 0.8)
			glow.emission_energy_multiplier = 0.2
			lamp.material_override = glow
			lamp.add_to_group("flood_lamp")
			pole.add_child(lamp)
			var spot := SpotLight3D.new()
			spot.position = Vector3(0, 15.7, 0)
			spot.rotation_degrees = Vector3(-62.0, 90.0, 0.0)
			spot.spot_range = 48.0
			spot.spot_angle = 38.0
			spot.light_color = Color(1.0, 0.95, 0.82)
			spot.light_energy = 0.0
			spot.shadow_enabled = false
			spot.add_to_group("flood_lamp")
			pole.add_child(spot)
		s += 220.0
	for hill_s in [track.length * 0.3, track.length * 0.55, track.length * 0.8]:
		var hill_pose: Dictionary = track.point_at(hill_s, track.wall_lat + 40.0)
		var hill := MeshInstance3D.new()
		var sphere := SphereMesh.new()
		sphere.radius = 18.0
		sphere.height = 22.0
		hill.mesh = sphere
		hill.position = Vector3(float(hill_pose.x), -6.0, float(hill_pose.z))
		hill.material_override = _mat(Color(0.18, 0.32, 0.16), 0.9)
		root.add_child(hill)


static func _lights(root: Node3D, track: Circuit) -> void:
	var pose: Dictionary = track.point_at(8.0, 0.0)
	var fwd := Vector3(float(pose.tx), 0.0, float(pose.tz))
	var gantry := Node3D.new()
	gantry.name = "StartLights"
	gantry.set_script(load("res://scripts/render/start_lights.gd"))
	gantry.global_transform = Transform3D(Basis.looking_at(fwd, Vector3.UP), Vector3(float(pose.x), 0.0, float(pose.z)))
	root.add_child(gantry)


static func _local_box(parent: Node3D, size: Vector3, pos: Vector3, color: Color) -> void:
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mesh.mesh = box
	mesh.position = pos
	mesh.material_override = _mat(color, 0.7, 0.04)
	parent.add_child(mesh)


static func _tri(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, color: Color) -> void:
	st.set_normal(Vector3.UP)
	st.set_color(color)
	st.add_vertex(a)
	st.set_normal(Vector3.UP)
	st.set_color(color)
	st.add_vertex(b)
	st.set_normal(Vector3.UP)
	st.set_color(color)
	st.add_vertex(c)


static func _box(st: SurfaceTool, center: Vector3, size: Vector3, basis: Basis, color: Color) -> void:
	var hx := size.x * 0.5
	var hy := size.y * 0.5
	var hz := size.z * 0.5
	var corners: Array[Vector3] = []
	for x in [-hx, hx]:
		for y in [-hy, hy]:
			for z in [-hz, hz]:
				corners.append(center + basis * Vector3(x, y, z))
	# Corner order: x,y,z with x fastest? I nested x then y then z, so index = x*4 + y*2 + z.
	# 0 (- - -), 1 (- - +), 2 (- + -), 3 (- + +), 4 (+ - -), 5 (+ - +), 6 (+ + -), 7 (+ + +)
	var faces := [
		[0, 2, 6, 4], # -Z
		[1, 5, 7, 3], # +Z
		[0, 4, 5, 1], # -Y
		[2, 3, 7, 6], # +Y
		[0, 1, 3, 2], # -X
		[4, 6, 7, 5], # +X
	]
	for face in faces:
		var a: Vector3 = corners[face[0]]
		var b: Vector3 = corners[face[1]]
		var c: Vector3 = corners[face[2]]
		var d: Vector3 = corners[face[3]]
		_tri(st, a, b, c, color)
		_tri(st, a, c, d, color)


static func _mat(color: Color, rough: float, metal: float = 0.0) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = rough
	mat.metallic = metal
	return mat
