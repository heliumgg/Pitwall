extends Node
## Boots the menu, owns the race session, and drives the demo capture path.

var ui: CanvasLayer
var cameras: Node
var session: RaceSession
var _demo := false
var _crash_demo := false
var _g2_capture := false
var _g3_capture := false
var _g4_capture := false
var _force_rain := false
var _g4_mark := 0
var _capture_dir := ""
var _capture_phase := 0
var _settle := 0
var _play_until := 0.0


func _ready() -> void:
	ui = preload("res://scripts/ui/pitwall_ui.gd").new()
	add_child(ui)
	cameras = preload("res://scripts/render/cameras.gd").new()
	add_child(cameras)
	RaceState.race_started.connect(_start_race)
	RaceState.race_finished.connect(_on_finished_signal)
	RaceState.setup_changed.connect(_on_menu)
	_read_args()
	if _g4_capture:
		_capture_phase = 40
		ui.show_screen("start")
	elif _demo:
		RaceState.seed = 7
		RaceState.laps = 8
		RaceState.compounds = PackedStringArray(["soft", "medium"])
		RaceState.begin_race()
	else:
		ui.show_screen("start")


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		match event.keycode:
			KEY_1:
				RaceState.set_speed(1.0)
			KEY_2:
				RaceState.set_speed(2.0)
			KEY_4:
				RaceState.set_speed(4.0)
			KEY_SPACE:
				RaceState.toggle_pause()
			KEY_C:
				if cameras.has_method("cycle"):
					cameras.cycle()
			KEY_B:
				_box_focus()
			KEY_F:
				if session != null:
					session.force_crash(session.focus_id)
			KEY_R:
				if session != null and session.weather != null:
					session.weather.toggle()
			KEY_N:
				if session != null:
					var order := ["day", "dusk", "night", "dynamic"]
					var i := order.find(session.tod_mode)
					session.tod_mode = order[(i + 1) % order.size()]


func _start_race() -> void:
	_clear_session()
	session = RaceSession.new()
	var seed := RaceState.seed if RaceState.seed != 0 else (randi() % 1000000) + 1
	session.configure({
		"series_id": RaceState.series_id,
		"team_id": RaceState.team_id,
		"laps": RaceState.laps,
		"compounds": [RaceState.compounds[0], RaceState.compounds[1]],
		"seed": seed,
		"instant_green": _demo,
		"auto_pit": true,
		"weather": RaceState.weather_mode,
		"force_rain": _force_rain or RaceState.weather_mode == "wet",
		"tod": RaceState.tod_mode,
	})
	add_child(session)
	RaceState.session = session
	if cameras.has_method("bind"):
		cameras.bind(session)
	session.race_over.connect(_on_race_over)
	ui.show_screen("hud")
	if _g2_capture:
		_capture_phase = 10
	elif _g3_capture:
		_capture_phase = 30
	elif _g4_capture and _capture_phase == 40:
		_capture_phase = 41
	elif _demo:
		_capture_phase = 1


func _on_race_over() -> void:
	if _demo:
		return
	_show_results()


func _show_results() -> void:
	if session == null:
		return
	var note := "Fastest lap  %s  %s" % [session.fastest_driver, Mathx.format_lap(session.fastest_lap)]
	ui.show_results(session.results, note)
	RaceState.finish_race()


func _on_finished_signal() -> void:
	pass


func _on_menu() -> void:
	if RaceState.phase == "menu":
		_clear_session()
		ui.show_screen("start")
		if ui.has_method("_refresh_start"):
			ui._refresh_start()


func _clear_session() -> void:
	if cameras.has_method("unbind"):
		cameras.unbind()
	if session != null:
		session.queue_free()
		session = null
	RaceState.session = null


func _box_focus() -> void:
	if session == null:
		return
	var car := session.focus_car()
	if car != null and car.player:
		if car.pit_armed:
			session.cancel_pit(car.id)
		else:
			session.request_pit(car.id, car.pit_compound_id)


func _read_args() -> void:
	var args := OS.get_cmdline_user_args()
	var i := 0
	while i < args.size():
		if args[i] == "--demo":
			_demo = true
		elif args[i] == "--crash":
			_demo = true
			_crash_demo = true
		elif args[i] == "--rain":
			_demo = true
			_force_rain = true
			RaceState.weather_mode = "wet"
		elif args[i] == "--dusk":
			_demo = true
			RaceState.tod_mode = "dusk"
		elif args[i] == "--night":
			_demo = true
			RaceState.tod_mode = "night"
		elif args[i].begins_with("--series="):
			var which := args[i].substr(9)
			if which == "formula" or which == "open-wheel":
				RaceState.series_id = "open-wheel"
			elif which == "gt":
				RaceState.series_id = "gt"
			elif which == "endurance":
				RaceState.series_id = "endurance"
			var picked := SeriesDB.get_series(RaceState.series_id)
			if picked != null:
				RaceState.laps = picked.default_laps
				if picked.teams.size() > 0:
					RaceState.team_id = picked.teams[0].id
				if RaceState.tod_mode == "day" and picked.night_racing:
					RaceState.tod_mode = "dynamic"
		elif args[i] == "--g4-capture" and i + 1 < args.size():
			_g4_capture = true
			_capture_phase = 40
			i += 1
			_capture_dir = args[i]
		elif args[i] == "--g3-capture" and i + 1 < args.size():
			_demo = true
			_g3_capture = true
			_force_rain = true
			_capture_phase = 30
			RaceState.weather_mode = "wet"
			i += 1
			_capture_dir = args[i]
		elif args[i] == "--g2-capture" and i + 1 < args.size():
			_demo = true
			_g2_capture = true
			_capture_phase = 10
			i += 1
			_capture_dir = args[i]
		elif args[i] == "--capture" and i + 1 < args.size():
			_demo = true
			i += 1
			_capture_dir = args[i]
		i += 1


func _process(_delta: float) -> void:
	if _crash_demo and session != null and session.race_time > 4.0 and session.debris_spawned == 0:
		session.force_crash(session.focus_id)
	if _g4_capture and _capture_dir != "":
		_g4_shots()
		return
	if _g3_capture and session != null and _capture_dir != "":
		_g3_shots()
		return
	if _g2_capture and session != null and _capture_dir != "":
		_g2_shots()
		return
	if not _demo or session == null or _capture_dir == "":
		return


func _g4_shots() -> void:
	if _capture_phase == 40:
		_settle += 1
		if _settle == 3:
			_shot("pitwall-series.png")
			RaceState.series_id = "gt"
			RaceState.tod_mode = "day"
			RaceState.laps = 6
			RaceState.team_id = "vale"
			_demo = true
			_settle = 0
			_capture_phase = 41
			RaceState.begin_race()
	elif _capture_phase == 41 and session != null:
		Engine.max_physics_steps_per_frame = 4
		_settle += 1
		if _settle == 3 and cameras.has_method("set_mode"):
			cameras.set_mode("chase")
		elif _settle == 5:
			_shot("pitwall-gt.png")
			_clear_session()
			RaceState.series_id = "endurance"
			RaceState.tod_mode = "dusk"
			RaceState.laps = 8
			RaceState.team_id = "vale"
			_demo = true
			_settle = 0
			_g4_mark = Time.get_ticks_msec()
			_capture_phase = 42
			RaceState.begin_race()
	elif _capture_phase == 42 and session != null:
		Engine.max_physics_steps_per_frame = 4
		var elapsed := Time.get_ticks_msec() - _g4_mark
		if _settle == 0 and elapsed > 3500:
			if cameras.has_method("set_mode"):
				cameras.set_mode("helicopter")
			ui.visible = true
			_shot("pitwall-endurance.png")
			_settle = 1
		elif elapsed > 14000:
			get_tree().quit()


func _g3_shots() -> void:
	Engine.time_scale = 1.0
	Engine.max_physics_steps_per_frame = 6
	if _capture_phase == 30 and session.race_time > 1.5 and session.weather != null and session.weather.rain > 0.35:
		if cameras.has_method("set_mode"):
			cameras.set_mode("chase")
		_capture_phase = 31
		_settle = 0
	elif _capture_phase == 31:
		_settle += 1
		if _settle == 3:
			_shot("pitwall-desk.png")
		elif _settle == 5:
			ui.visible = false
			cameras.close_chase = true
			cameras.set_mode("tv")
			cameras.set_mode("chase")
		elif _settle == 8:
			_shot("pitwall-wet.png")
		elif _settle == 10:
			ui.visible = true
			cameras.close_chase = false
			cameras.set_mode("helicopter")
		elif _settle == 13:
			_shot("pitwall-radar.png")
		elif _settle > 16:
			get_tree().quit()


func _g2_shots() -> void:
	Engine.time_scale = 1.0
	Engine.max_physics_steps_per_frame = 1
	if _capture_phase == 10 and session.race_time > 2.5 and session.debris_spawned == 0:
		session.force_crash(session.focus_id)
		if cameras.has_method("set_mode"):
			cameras.set_mode("chase")
		_capture_phase = 11
		_settle = 0
	elif _capture_phase == 11:
		_settle += 1
		if _settle == 28:
			ui.visible = false
		elif _settle == 48:
			_shot("pitwall-crash.png")
		elif _settle == 52:
			ui.visible = false
			cameras.close_chase = true
			cameras.set_mode("chase")
		elif _settle == 78:
			ui.visible = false
			_shot("pitwall-damage.png")
		elif _settle == 96:
			ui.visible = true
			var players := session.player_cars()
			var id := 0
			if not players.is_empty():
				id = int(players[0].id)
			session.debug_open_pit(id)
			cameras.set_mode("pit")
			_capture_phase = 12
			_settle = 0
	elif _capture_phase == 12:
		_settle += 1
		if _settle == 8:
			ui.visible = true
		elif _settle == 50:
			_shot("pitwall-pitstop.png")
		elif _settle > 70:
			get_tree().quit()
	if _capture_phase == 1 and session.race_time > 0.2:
		RenderingServer.render_loop_enabled = false
		Engine.time_scale = 20.0
		Engine.max_physics_steps_per_frame = 48
		_capture_phase = 2
	elif _capture_phase == 2 and session.race_time >= 170.0:
		Engine.time_scale = 1.0
		Engine.max_physics_steps_per_frame = 8
		RenderingServer.render_loop_enabled = true
		_capture_phase = 3
		_settle = 0
		_play_until = session.race_time + 9.0
		if cameras.has_method("set_mode"):
			cameras.set_mode("tv")
	elif _capture_phase == 3:
		_settle += 1
		if _settle == 8:
			_shot("pitwall-main.png")
		elif _settle == 14:
			cameras.set_mode("chase")
			ui.visible = false
		elif _settle == 22:
			_shot("pitwall-cars.png")
			ui.visible = true
			cameras.set_mode("tv")
		elif _settle == 30:
			_shot("pitwall-timing.png")
		elif session.race_time >= _play_until and _settle > 40:
			get_tree().quit()


func _shot(file_name: String) -> void:
	var image := get_viewport().get_texture().get_image()
	var path := _capture_dir.path_join(file_name)
	image.save_png(path)
	print("SHOT ", path)
