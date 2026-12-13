extends Node
## Rain streaks, spray, a darker reflective track, standing water, and the dry racing line.
## Meshes and particles are built here. Nothing is a generated texture.


var session: RaceSession
var _asphalt: StandardMaterial3D
var _line: MeshInstance3D
var _sky: ProceduralSkyMaterial
var _env: Environment
var _sun: DirectionalLight3D
var _rain: CPUParticles3D
var _spray: Array[CPUParticles3D] = []
var _floods: Array = []


func bind(race: RaceSession) -> void:
	session = race
	var visual := race.get_node_or_null("TrackVisual")
	if visual != null:
		var asphalt := visual.get_node_or_null("Asphalt") as MeshInstance3D
		if asphalt != null:
			_asphalt = asphalt.material_override as StandardMaterial3D
		_line = _opaque_strip(race, -0.7, 0.7, 0.074, Color(0.55, 0.58, 0.62))
	var world := race.get_node_or_null("World") as WorldEnvironment
	if world != null and world.environment != null:
		_env = world.environment
		if _env.sky != null:
			_sky = _env.sky.sky_material as ProceduralSkyMaterial
	var sun := race.get_node_or_null("Sun") as DirectionalLight3D
	_sun = sun
	_rain = _make_rain()
	add_child(_rain)
	_rain.visible = false
	for car in race.cars:
		var spray := _make_spray()
		spray.visible = false
		car.add_child(spray)
		_spray.append(spray)


func _process(_dt: float) -> void:
	if session == null or session.weather == null:
		return
	var wet := session.weather
	_paint(wet.rain, wet.wetness, wet.line_dry)
	var cam := get_viewport().get_camera_3d()
	if cam != null and _rain != null:
		_rain.global_position = cam.global_position
	if _rain != null:
		_rain.visible = wet.rain > 0.08
		_rain.emitting = wet.rain > 0.08
	for i in _spray.size():
		if i >= session.cars.size():
			break
		var car: RaceCar = session.cars[i]
		var spray := _spray[i]
		var spraying := car.local_wet > 0.22 and car.speed > 14.0 and car.phase == "racing"
		spray.visible = spraying
		spray.emitting = spraying


func _paint(rain: float, wetness: float, line_dry: float) -> void:
	var tod := 0.0 if session == null else session.tod
	if rain < 0.02 and wetness < 0.02 and tod < 0.02:
		return
	if _asphalt != null:
		_asphalt.albedo_color = Color(1, 1, 1).lerp(Color(0.28, 0.32, 0.38), wetness)
		_asphalt.roughness = lerpf(0.9, 0.14, wetness)
		_asphalt.metallic = lerpf(0.02, 0.55, wetness)
	if _line != null:
		_line.visible = wetness > 0.22 and line_dry > 0.28
	var day_top := Color(0.16, 0.34, 0.68).lerp(Color(0.22, 0.26, 0.32), rain)
	var dusk_top := Color(0.45, 0.22, 0.18)
	var night_top := Color(0.02, 0.03, 0.06)
	var day_hor := Color(0.73, 0.8, 0.86).lerp(Color(0.48, 0.52, 0.56), rain)
	var dusk_hor := Color(0.95, 0.45, 0.22)
	var night_hor := Color(0.05, 0.06, 0.1)
	if _sky != null:
		if tod < 0.5:
			var u := tod / 0.5
			_sky.sky_top_color = day_top.lerp(dusk_top, u)
			_sky.sky_horizon_color = day_hor.lerp(dusk_hor, u)
		else:
			var u := (tod - 0.5) / 0.5
			_sky.sky_top_color = dusk_top.lerp(night_top, u)
			_sky.sky_horizon_color = dusk_hor.lerp(night_hor, u)
	if _env != null:
		_env.fog_density = lerpf(0.00028, 0.0015, maxf(rain, tod * 0.6))
		_env.fog_light_color = Color(0.68, 0.74, 0.8).lerp(Color(0.08, 0.1, 0.16), tod)
		_env.ambient_light_energy = lerpf(0.72, 0.48, rain) * lerpf(1.0, 0.18, tod)
	if _sun != null:
		_sun.light_energy = lerpf(1.35, 0.42, rain) * lerpf(1.0, 0.02, tod)
		var sun_day := Color(1.0, 0.96, 0.9).lerp(Color(0.75, 0.78, 0.82), rain)
		_sun.light_color = sun_day.lerp(Color(1.0, 0.45, 0.2), clampf(tod * 1.6, 0.0, 1.0))
		_sun.rotation_degrees = Vector3(lerpf(-38.0, -4.0, tod), 32, 0)
	if _floods.is_empty():
		_floods = get_tree().get_nodes_in_group("flood_lamp")
	var flood := clampf((tod - 0.38) / 0.25, 0.0, 1.0)
	for lamp in _floods:
		if lamp is SpotLight3D:
			(lamp as SpotLight3D).visible = flood > 0.05
			(lamp as SpotLight3D).light_energy = lerpf(0.0, 8.0, flood)
		elif lamp is MeshInstance3D:
			var mat := (lamp as MeshInstance3D).material_override as StandardMaterial3D
			if mat != null:
				mat.emission_energy_multiplier = lerpf(0.15, 3.2, flood)


func _opaque_strip(race: RaceSession, lat0: float, lat1: float, y: float, color: Color) -> MeshInstance3D:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var samples: Array = race.track.samples
	var n := samples.size()
	var left: Array[Vector3] = []
	var right: Array[Vector3] = []
	for i in n:
		var s: float = samples[i].s
		var a: Dictionary = race.track.point_at(s, lat0)
		var b: Dictionary = race.track.point_at(s, lat1)
		left.append(Vector3(float(a.x), y, float(a.z)))
		right.append(Vector3(float(b.x), y, float(b.z)))
	for i in n:
		var j := (i + 1) % n
		_tri(st, left[i], right[i], left[j], color)
		_tri(st, right[i], right[j], left[j], color)
	var node := MeshInstance3D.new()
	node.name = "DryLine"
	node.mesh = st.commit()
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = color
	node.material_override = mat
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	node.visible = false
	add_child(node)
	return node


func _tri(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, color: Color) -> void:
	st.set_color(color)
	st.set_normal(Vector3.UP)
	st.add_vertex(a)
	st.set_color(color)
	st.set_normal(Vector3.UP)
	st.add_vertex(b)
	st.set_color(color)
	st.set_normal(Vector3.UP)
	st.add_vertex(c)


func _make_rain() -> CPUParticles3D:
	var drops := CPUParticles3D.new()
	drops.name = "Rain"
	drops.amount = 80
	drops.lifetime = 0.7
	drops.preprocess = 0.4
	drops.explosiveness = 0.0
	drops.local_coords = false
	drops.direction = Vector3(0.15, -1.0, 0.05)
	drops.spread = 8.0
	drops.gravity = Vector3(0, -18, 0)
	drops.initial_velocity_min = 10.0
	drops.initial_velocity_max = 16.0
	drops.emission_shape = CPUParticles3D.EMISSION_SHAPE_BOX
	drops.emission_box_extents = Vector3(28, 2, 22)
	drops.visibility_aabb = AABB(Vector3(-40, -20, -40), Vector3(80, 40, 80))
	var box := BoxMesh.new()
	box.size = Vector3(0.025, 0.42, 0.025)
	drops.mesh = box
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = Color(0.75, 0.8, 0.86, 0.55)
	mat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	drops.material_override = mat
	drops.emitting = false
	drops.position = Vector3(0, 8, 0)
	return drops


func _make_spray() -> CPUParticles3D:
	var spray := CPUParticles3D.new()
	spray.name = "Spray"
	spray.amount = 18
	spray.lifetime = 0.42
	spray.position = Vector3(0, 0.35, 1.45)
	spray.direction = Vector3(0, 0.35, 1)
	spray.spread = 22.0
	spray.gravity = Vector3(0, -6, 0)
	spray.initial_velocity_min = 3.0
	spray.initial_velocity_max = 8.0
	spray.scale_amount_min = 0.15
	spray.scale_amount_max = 0.45
	var ball := SphereMesh.new()
	ball.radius = 0.08
	ball.height = 0.16
	spray.mesh = ball
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = Color(0.82, 0.86, 0.9, 0.4)
	spray.material_override = mat
	spray.emitting = false
	return spray
