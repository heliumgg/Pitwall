extends Node
## Boots the menu, owns the race session, and drives the demo capture path.

var ui: CanvasLayer
var cameras: Node
var session: RaceSession
var _demo := false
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
	if _demo:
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
	})
	add_child(session)
	RaceState.session = session
	if cameras.has_method("bind"):
		cameras.bind(session)
	session.race_over.connect(_on_race_over)
	ui.show_screen("hud")
	if _demo:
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
		elif args[i] == "--capture" and i + 1 < args.size():
			_demo = true
			i += 1
			_capture_dir = args[i]
		i += 1


func _process(_delta: float) -> void:
	if not _demo or session == null or _capture_dir == "":
		return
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
