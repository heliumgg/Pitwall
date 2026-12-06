extends RefCounted
## Sky, sun, tonemap and a little glow. The sun is the only shadow caster.


static func build(parent: Node3D) -> void:
	var world := WorldEnvironment.new()
	world.name = "World"
	var env := Environment.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.16, 0.34, 0.68)
	sky_mat.sky_horizon_color = Color(0.73, 0.8, 0.86)
	sky_mat.ground_horizon_color = Color(0.45, 0.48, 0.4)
	sky_mat.ground_bottom_color = Color(0.14, 0.16, 0.12)
	sky_mat.sun_angle_max = 22.0
	sky_mat.sun_curve = 0.12
	var sky := Sky.new()
	sky.sky_material = sky_mat
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.72
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 1.08
	env.glow_enabled = true
	env.glow_intensity = 0.32
	env.glow_strength = 0.75
	env.glow_bloom = 0.08
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_EXPONENTIAL
	env.fog_density = 0.00028
	env.fog_light_color = Color(0.68, 0.74, 0.8)
	env.fog_aerial_perspective = 0.25
	world.environment = env
	parent.add_child(world)

	var sun := DirectionalLight3D.new()
	sun.name = "Sun"
	sun.rotation_degrees = Vector3(-38, 32, 0)
	sun.light_color = Color(1.0, 0.96, 0.9)
	sun.light_energy = 1.35
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = 420.0
	sun.directional_shadow_blend_splits = true
	sun.shadow_bias = 0.05
	parent.add_child(sun)

	var fill := DirectionalLight3D.new()
	fill.name = "Fill"
	fill.rotation_degrees = Vector3(-22, -140, 0)
	fill.light_color = Color(0.7, 0.78, 0.95)
	fill.light_energy = 0.22
	fill.shadow_enabled = false
	parent.add_child(fill)
