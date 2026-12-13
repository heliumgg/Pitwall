extends CanvasLayer
## Pitwall overlay: start, live timing, car cards, results. Built in code.

var theme: Theme
var display: Font
var mono: Font

var start_root: Control
var hud_root: Control
var results_root: Control

var series_buttons: Array[Button] = []
var team_buttons: Array[Button] = []
var lap_buttons: Array[Button] = []
var weather_buttons: Array[Button] = []
var tod_buttons: Array[Button] = []
var compound_buttons: Array = []
var start_blurb: Label

var tower_rows: Array = []
var clock_label: Label
var lap_label: Label
var cam_label: Label
var speed_buttons: Array[Button] = []
var pause_button: Button
var car_cards: Array = []
var selected_compound: Dictionary = {}
var tower_panel: PanelContainer
var cards_box: HBoxContainer
var radar_box: HBoxContainer
var radar_label: Label
var radar_bars: Array[ColorRect] = []

var result_list: VBoxContainer
var result_note: Label


func _ready() -> void:
	layer = 20
	theme = PitwallTheme.build()
	display = PitwallTheme.display_font()
	mono = PitwallTheme.mono_font()
	_build_start()
	_build_hud()
	_build_results()
	show_screen("start")
	_refresh_start()


func show_screen(which: String) -> void:
	start_root.visible = which == "start"
	hud_root.visible = which == "hud"
	results_root.visible = which == "results"


func show_results(rows: Array, note: String) -> void:
	for child in result_list.get_children():
		child.queue_free()
	for row in rows:
		result_list.add_child(_result_row(row))
	result_note.text = note
	show_screen("results")


func _process(_delta: float) -> void:
	if hud_root.visible:
		_fit_hud()
		_refresh_hud()


func _build_start() -> void:
	start_root = Control.new()
	start_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	start_root.theme = theme
	add_child(start_root)
	var bg := ColorRect.new()
	bg.color = PitwallTheme.BG
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	start_root.add_child(bg)
	var margin := MarginContainer.new()
	margin.set_anchors_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 48)
	margin.add_theme_constant_override("margin_right", 48)
	margin.add_theme_constant_override("margin_top", 36)
	margin.add_theme_constant_override("margin_bottom", 28)
	start_root.add_child(margin)
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 14)
	margin.add_child(col)
	col.add_child(_title("PITWALL", 64))
	var sub := Label.new()
	sub.text = "You run the team. The cars do the driving."
	sub.add_theme_color_override("font_color", PitwallTheme.DIM)
	col.add_child(sub)
	col.add_child(_section("SERIES"))
	var series_row := HBoxContainer.new()
	series_row.add_theme_constant_override("separation", 10)
	col.add_child(series_row)
	for series in SeriesDB.series:
		var button := Button.new()
		button.text = series.display_name.to_upper()
		button.toggle_mode = true
		button.disabled = not series.available
		button.custom_minimum_size = Vector2(200, 72)
		button.set_meta("series_id", series.id)
		button.pressed.connect(_on_series.bind(series.id))
		series_row.add_child(button)
		series_buttons.append(button)
		if not series.available:
			button.text = "%s\nLOCKED" % series.short_name
	start_blurb = Label.new()
	start_blurb.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	start_blurb.add_theme_color_override("font_color", PitwallTheme.DIM)
	col.add_child(start_blurb)
	col.add_child(_section("TEAM"))
	var team_row := HBoxContainer.new()
	team_row.add_theme_constant_override("separation", 8)
	col.add_child(team_row)
	for team in SeriesDB.get_series("open-wheel").teams:
		var button := Button.new()
		button.text = team.code
		button.tooltip_text = team.display_name
		button.toggle_mode = true
		button.custom_minimum_size = Vector2(92, 48)
		button.pressed.connect(_on_team.bind(team.id))
		button.add_theme_color_override("font_color", team.color)
		team_row.add_child(button)
		team_buttons.append(button)
	col.add_child(_section("DISTANCE"))
	var lap_row := HBoxContainer.new()
	lap_row.add_theme_constant_override("separation", 8)
	col.add_child(lap_row)
	for count in SeriesDB.get_series("open-wheel").race_lengths:
		var button := Button.new()
		button.text = "%d LAPS" % count
		button.toggle_mode = true
		button.custom_minimum_size = Vector2(120, 42)
		button.set_meta("laps", count)
		button.pressed.connect(_on_lap_button.bind(button))
		lap_row.add_child(button)
		lap_buttons.append(button)
	col.add_child(_section("TIME OF DAY"))
	var tod_row := HBoxContainer.new()
	tod_row.add_theme_constant_override("separation", 8)
	col.add_child(tod_row)
	for mode in ["day", "dusk", "night", "dynamic"]:
		var button := Button.new()
		button.text = mode.to_upper()
		button.toggle_mode = true
		button.custom_minimum_size = Vector2(120, 42)
		button.pressed.connect(_on_tod.bind(mode))
		tod_row.add_child(button)
		tod_buttons.append(button)
	col.add_child(_section("WEATHER"))
	var weather_row := HBoxContainer.new()
	weather_row.add_theme_constant_override("separation", 8)
	col.add_child(weather_row)
	for mode in ["dry", "changeable", "wet"]:
		var button := Button.new()
		button.text = mode.to_upper()
		button.toggle_mode = true
		button.custom_minimum_size = Vector2(150, 42)
		button.pressed.connect(_on_weather.bind(mode))
		weather_row.add_child(button)
		weather_buttons.append(button)
	col.add_child(_section("STARTING TYRES"))
	for slot in 2:
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 8)
		col.add_child(row)
		var who := Label.new()
		who.custom_minimum_size.x = 140
		who.text = "CAR %d" % (slot + 1)
		row.add_child(who)
		var buttons: Array[Button] = []
		for compound in SeriesDB.get_series("open-wheel").compounds:
			var button := Button.new()
			button.text = compound.letter
			button.tooltip_text = compound.label
			button.toggle_mode = true
			button.custom_minimum_size = Vector2(52, 40)
			button.add_theme_color_override("font_color", compound.color)
			button.pressed.connect(_on_compound.bind(slot, compound.id))
			row.add_child(button)
			buttons.append(button)
		compound_buttons.append(buttons)
	var start := Button.new()
	start.text = "START RACE"
	start.custom_minimum_size = Vector2(220, 52)
	start.pressed.connect(func() -> void: RaceState.begin_race())
	col.add_child(start)


func _build_hud() -> void:
	hud_root = Control.new()
	hud_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.theme = theme
	add_child(hud_root)

	var top := PanelContainer.new()
	top.mouse_filter = Control.MOUSE_FILTER_STOP
	top.add_theme_stylebox_override("panel", PitwallTheme.panel(Color(0.05, 0.07, 0.1, 0.88)))
	top.set_anchors_preset(Control.PRESET_TOP_WIDE)
	top.offset_left = 12
	top.offset_top = 10
	top.offset_right = -12
	top.offset_bottom = 62
	hud_root.add_child(top)
	var top_row := HBoxContainer.new()
	top.add_child(top_row)
	var word := _title("PITWALL", 28)
	word.custom_minimum_size.x = 120
	top_row.add_child(word)
	lap_label = Label.new()
	lap_label.custom_minimum_size.x = 160
	top_row.add_child(lap_label)
	clock_label = _mono_label("0:00.0", 120)
	top_row.add_child(clock_label)
	top_row.add_child(_spacer())
	for speed in [1.0, 2.0, 4.0]:
		var button := Button.new()
		button.text = "%dx" % int(speed)
		button.toggle_mode = true
		button.custom_minimum_size = Vector2(52, 32)
		button.pressed.connect(func() -> void: RaceState.set_speed(speed))
		top_row.add_child(button)
		speed_buttons.append(button)
	pause_button = Button.new()
	pause_button.text = "PAUSE"
	pause_button.custom_minimum_size = Vector2(84, 32)
	pause_button.pressed.connect(func() -> void: RaceState.toggle_pause())
	top_row.add_child(pause_button)
	cam_label = _mono_label("TV", 110)
	cam_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	top_row.add_child(cam_label)

	radar_box = HBoxContainer.new()
	radar_box.set_anchors_preset(Control.PRESET_TOP_WIDE)
	radar_box.offset_left = 16
	radar_box.offset_top = 66
	radar_box.offset_right = -460
	radar_box.offset_bottom = 96
	radar_box.add_theme_constant_override("separation", 3)
	radar_box.alignment = BoxContainer.ALIGNMENT_END
	hud_root.add_child(radar_box)
	radar_label = _mono_label("RADAR", 72)
	radar_label.add_theme_font_size_override("font_size", 13)
	radar_label.add_theme_color_override("font_color", PitwallTheme.DIM)
	radar_box.add_child(radar_label)

	var cams := HBoxContainer.new()
	cams.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	cams.offset_left = 12
	cams.offset_top = -52
	cams.offset_right = 520
	cams.offset_bottom = -12
	cams.mouse_filter = Control.MOUSE_FILTER_STOP
	hud_root.add_child(cams)
	for mode in ["tv", "chase", "onboard", "helicopter", "pit"]:
		var button := Button.new()
		button.text = mode.to_upper() if mode != "helicopter" else "HELI"
		button.custom_minimum_size = Vector2(96, 36)
		button.pressed.connect(_on_camera.bind(mode))
		cams.add_child(button)

	tower_panel = PanelContainer.new()
	tower_panel.mouse_filter = Control.MOUSE_FILTER_STOP
	tower_panel.add_theme_stylebox_override("panel", PitwallTheme.panel(Color(0.05, 0.07, 0.1, 0.9)))
	tower_panel.set_anchors_preset(Control.PRESET_RIGHT_WIDE)
	tower_panel.offset_left = -400
	tower_panel.offset_top = 100
	tower_panel.offset_right = -8
	tower_panel.offset_bottom = -8
	hud_root.add_child(tower_panel)
	var tower := tower_panel
	var tower_col := VBoxContainer.new()
	tower_col.name = "TowerCol"
	tower_col.add_theme_constant_override("separation", 2)
	tower.add_child(tower_col)
	var header := _tower_header()
	header.name = "TowerHead"
	tower_col.add_child(header)
	for i in 10:
		var row := _tower_row()
		tower_col.add_child(row.panel)
		tower_rows.append(row)

	cards_box = HBoxContainer.new()
	cards_box.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	cards_box.offset_left = 12
	cards_box.offset_top = -292
	cards_box.offset_right = 860
	cards_box.offset_bottom = -58
	cards_box.mouse_filter = Control.MOUSE_FILTER_STOP
	cards_box.add_theme_constant_override("separation", 10)
	hud_root.add_child(cards_box)
	var cards := cards_box
	for slot in 2:
		var card := _car_card()
		cards.add_child(card.panel)
		car_cards.append(card)


func _build_results() -> void:
	results_root = Control.new()
	results_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	results_root.theme = theme
	add_child(results_root)
	var dim := ColorRect.new()
	dim.color = Color(0.02, 0.03, 0.05, 0.72)
	dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	results_root.add_child(dim)
	var panel := PanelContainer.new()
	panel.set_anchors_preset(Control.PRESET_CENTER)
	panel.offset_left = -460
	panel.offset_top = -320
	panel.offset_right = 460
	panel.offset_bottom = 320
	panel.add_theme_stylebox_override("panel", PitwallTheme.panel(PitwallTheme.PANEL, PitwallTheme.LINE))
	results_root.add_child(panel)
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 8)
	panel.add_child(col)
	col.add_child(_title("RESULT", 40))
	result_note = Label.new()
	result_note.add_theme_color_override("font_color", PitwallTheme.ACCENT)
	col.add_child(result_note)
	result_list = VBoxContainer.new()
	result_list.add_theme_constant_override("separation", 2)
	col.add_child(result_list)
	var back := Button.new()
	back.text = "BACK TO MENU"
	back.custom_minimum_size = Vector2(200, 44)
	back.pressed.connect(func() -> void: RaceState.back_to_menu())
	col.add_child(back)


func _refresh_start() -> void:
	var series := SeriesDB.get_series(RaceState.series_id)
	for button in series_buttons:
		button.button_pressed = str(button.get_meta("series_id")) == RaceState.series_id
	start_blurb.text = series.blurb if series != null else ""
	var teams: Array = series.teams if series != null else []
	for i in team_buttons.size():
		var button := team_buttons[i]
		var team: TeamConfig = teams[i] if i < teams.size() else null
		button.visible = team != null
		if team != null:
			button.text = team.code
			button.tooltip_text = team.display_name
			button.add_theme_color_override("font_color", team.color)
			button.button_pressed = team.id == RaceState.team_id
	var lengths: PackedInt32Array = series.race_lengths if series != null else PackedInt32Array()
	for i in lap_buttons.size():
		var button := lap_buttons[i]
		button.visible = i < lengths.size()
		if i < lengths.size():
			button.text = "%d LAPS" % int(lengths[i])
			button.set_meta("laps", int(lengths[i]))
			button.button_pressed = int(lengths[i]) == RaceState.laps
	for button in weather_buttons:
		button.button_pressed = button.text == RaceState.weather_mode.to_upper()
	for button in tod_buttons:
		button.button_pressed = button.text == RaceState.tod_mode.to_upper()
	for slot in compound_buttons.size():
		var buttons: Array = compound_buttons[slot]
		var selected := RaceState.compounds[slot]
		for button in buttons:
			button.button_pressed = button.text == _letter(selected)


func _refresh_hud() -> void:
	var session := RaceState.session as RaceSession
	if session == null or session.cars.is_empty():
		return
	var leader_lap := 1
	for car in session.cars:
		leader_lap = maxi(leader_lap, car.laps_completed + 1)
	var flag := ""
	if session.flag == "yellow":
		flag = "  YELLOW S%d" % session.yellow_sector
	elif session.flag == "sc":
		flag = "  VSC"
	lap_label.text = "LAP %d / %d%s" % [mini(leader_lap, session.laps), session.laps, flag]
	clock_label.text = Mathx.format_clock(session.race_time)
	_paint_radar(session)
	var rig := get_tree().get_first_node_in_group("camera_rig")
	if rig != null and rig.has_method("label"):
		cam_label.text = rig.label()
	for i in speed_buttons.size():
		var speed: float = [1.0, 2.0, 4.0][i]
		speed_buttons[i].button_pressed = not RaceState.paused and is_equal_approx(RaceState.sim_speed, speed)
	pause_button.text = "RESUME" if RaceState.paused else "PAUSE"
	for i in mini(tower_rows.size(), session.order.size()):
		_fill_tower(tower_rows[i], session.order[i], session)
	var players := session.player_cars()
	for i in car_cards.size():
		if i < players.size():
			car_cards[i].panel.visible = true
			_fill_card(car_cards[i], players[i], session)
		else:
			car_cards[i].panel.visible = false


func _fit_hud() -> void:
	var size := get_viewport().get_visible_rect().size
	var w := size.x
	var h := size.y
	var tower_w := clampf(w * 0.30, 336.0, 520.0)
	if w < 1400.0:
		tower_w = minf(348.0, w * 0.30)
	tower_panel.offset_left = -tower_w - 8.0
	tower_panel.offset_top = 100.0
	radar_box.offset_right = -tower_w - 16.0
	var card_top := 248.0 if h < 820.0 else 300.0
	cards_box.offset_top = -card_top
	cards_box.offset_right = w - tower_w - 24.0
	var content := tower_w - 36.0
	var fixed := 22.0 + 8.0 + 26.0 + 22.0 + 22.0 + 32.0 + 28.0
	var remain := maxf(120.0, content - fixed)
	var gap_w := remain * 0.22
	var last_w := remain * 0.24
	var driver_w := remain - gap_w * 2.0 - last_w
	var font := 13 if w < 1500.0 else 15
	for row in tower_rows:
		row.pos.custom_minimum_size.x = 22
		row.num.custom_minimum_size.x = 26
		row.driver.custom_minimum_size.x = driver_w
		row.gap.custom_minimum_size.x = gap_w
		row.interval.custom_minimum_size.x = gap_w
		row.last.custom_minimum_size.x = last_w
		row.tyre.custom_minimum_size.x = 22
		row.pits.custom_minimum_size.x = 22
		row.klass.custom_minimum_size.x = 32
		for key in ["pos", "num", "driver", "gap", "interval", "last", "tyre", "pits", "klass"]:
			row[key].add_theme_font_size_override("font_size", font)
	var head := tower_panel.get_node_or_null("TowerCol/TowerHead")
	if head != null:
		var widths := [22.0, 8.0, 26.0, driver_w, gap_w, gap_w, last_w, 22.0, 22.0, 32.0]
		var i := 0
		for child in head.get_children():
			if i < widths.size() and child is Control:
				(child as Control).custom_minimum_size.x = widths[i]
			i += 1


func _paint_radar(session: RaceSession) -> void:
	if session.weather == null:
		return
	var forecast := session.weather.forecast
	while radar_bars.size() < forecast.size():
		var bar := ColorRect.new()
		bar.custom_minimum_size = Vector2(8, 4)
		bar.size_flags_vertical = Control.SIZE_SHRINK_END
		bar.color = Color(0.45, 0.62, 0.82)
		radar_box.add_child(bar)
		radar_bars.append(bar)
	var leader_lap := 1
	for car in session.cars:
		leader_lap = maxi(leader_lap, car.laps_completed + 1)
	for i in radar_bars.size():
		var bar: ColorRect = radar_bars[i]
		bar.visible = i < forecast.size()
		if i >= forecast.size():
			continue
		var chance := forecast[i]
		bar.custom_minimum_size = Vector2(8, maxf(3.0, chance * 22.0))
		var now := i + 1 == leader_lap
		bar.color = PitwallTheme.ACCENT if now else Color(0.45, 0.62, 0.82).lerp(Color(0.55, 0.7, 0.9), chance)
	var wet_pct := int(round(session.weather.wetness * 100.0))
	radar_label.text = "RADAR  %d%%" % wet_pct if session.weather.rain > 0.12 else "RADAR"


func _fill_tower(row: Dictionary, car: RaceCar, session: RaceSession) -> void:
	var focused: bool = session.focus_id == car.id
	row.panel.add_theme_stylebox_override("panel", PitwallTheme.panel(
		Color(0.22, 0.12, 0.08, 0.95) if focused else (Color(0.16, 0.1, 0.1, 0.7) if car.player else Color(0, 0, 0, 0)),
		PitwallTheme.ACCENT if focused else Color(0, 0, 0, 0)
	))
	row.pos.text = str(car.place)
	row.swatch.color = car.color
	row.num.text = car.number
	row.driver.text = car.driver_name
	row.gap.text = "LEADER" if not car.gap_valid else Mathx.format_gap(car.gap_s, true, 0)
	row.interval.text = "—" if not car.interval_valid else Mathx.format_gap(car.interval_s, true, 0)
	row.last.text = Mathx.format_lap(car.last_lap)
	row.tyre.text = car.compound_letter
	row.tyre.add_theme_color_override("font_color", car.compound_color)
	row.pits.text = str(car.pit_count)
	var badge := "F" if car.class_label == "F1" else ("H" if car.class_label == "HYP" else "G")
	row.klass.text = "%s%d" % [badge, car.class_place]
	row.klass.add_theme_color_override("font_color", Color(0.95, 0.55, 0.2) if badge == "H" else (Color(0.45, 0.75, 1.0) if badge == "G" else PitwallTheme.DIM))
	if car.retired:
		row.gap.text = "OUT"


func _fill_card(card: Dictionary, car: RaceCar, session: RaceSession) -> void:
	card.title.text = "%s  %s" % [car.number, car.driver_name]
	card.team.text = "%s   P%d   %s" % [car.team_code, car.place, _phase_label(car)]
	if car.phase == "pit-stop" and not car.wheel_service.is_empty():
		var bits: PackedStringArray = []
		for service in car.wheel_service:
			bits.append("%.2f" % float(service))
		card.team.text = "%s  %s  %s" % [car.pit_label, car.pit_penalty, " ".join(bits)]
	card.team.add_theme_color_override("font_color", car.color)
	var desk: Dictionary = session.desk_for(car)
	card.radio.text = str(desk.radio)
	card.desk.text = "%s   ·   loss %.0fs   ·   %s" % [str(desk.window), float(desk.loss), str(desk.rejoin)]
	card.fuel.text = "FUEL  %.0f kg" % car.fuel
	card.temp.text = "TEMP  %.0f°" % car.tyre_temp
	card.fuel_fill.anchor_right = clampf(car.fuel / maxf(car.fuel_capacity, 1.0), 0.02, 1.0)
	var temp_t := clampf((car.tyre_temp - 35.0) / 110.0, 0.02, 1.0)
	card.temp_fill.anchor_right = temp_t
	card.temp_fill.color = Color(0.35, 0.6, 0.95).lerp(Color(0.9, 0.25, 0.15), temp_t)
	card.wear_fill.anchor_right = clampf(1.0 - car.wear_average(), 0.02, 1.0)
	card.wear_fill.color = car.compound_color
	for i in 4:
		card.wheels[i].anchor_right = clampf(1.0 - float(car.tyre_wear[i]), 0.02, 1.0)
		card.wheels[i].color = car.compound_color.lerp(Color(0.9, 0.2, 0.15), float(car.tyre_wear[i]))
	for mode in ["push", "standard", "save"]:
		card.pace[mode].button_pressed = car.pace_mode == mode
	card.box.text = "CANCEL" if car.pit_armed else "BOX"
	card.stack.button_pressed = car.stack_ok
	card.stack.text = "STACKED" if car.stack_ok else "STACK"
	var stints := session.series != null and session.series.driver_stints
	card.swap.visible = stints
	card.swap.button_pressed = car.swap_driver
	card.swap.text = "SWAP ON" if car.swap_driver else "SWAP"
	card.stamina_fill.anchor_right = clampf(car.stamina, 0.02, 1.0)
	card.stamina_fill.color = Color(0.35, 0.8, 0.45).lerp(Color(0.9, 0.3, 0.15), 1.0 - car.stamina)
	var choice := str(selected_compound.get(car.id, car.pit_compound_id))
	for id in card.tyres.keys():
		card.tyres[id].button_pressed = id == choice


func _phase_label(car: RaceCar) -> String:
	match car.phase:
		"grid":
			return "GRID"
		"pit-lane":
			return "PIT LANE"
		"pit-stop":
			return "STOP %.1f" % maxf(0.0, car.pit_duration - car.pit_timer)
		"pit-exit":
			return "PIT EXIT"
		"retired":
			return "OUT"
		"finished":
			return "FIN"
		_:
			if car.pit_armed:
				return "BOX %s" % car.pit_compound_id.to_upper()
			return "%.0f KM/H" % maxf(0.0, car.speed * 3.6)


func _on_series(id: String) -> void:
	RaceState.select_series(id)
	_refresh_start()


func _on_team(id: String) -> void:
	RaceState.select_team(id)
	_refresh_start()


func _on_tod(mode: String) -> void:
	RaceState.select_tod(mode)
	_refresh_start()


func _on_weather(mode: String) -> void:
	RaceState.select_weather(mode)
	_refresh_start()


func _on_lap_button(button: Button) -> void:
	RaceState.select_laps(int(button.get_meta("laps")))
	_refresh_start()


func _on_laps(count: int) -> void:
	RaceState.select_laps(count)
	_refresh_start()


func _on_compound(slot: int, id: String) -> void:
	RaceState.select_compound(slot, id)
	_refresh_start()


func _on_camera(mode: String) -> void:
	var rig := get_tree().get_first_node_in_group("camera_rig")
	if rig != null and rig.has_method("set_mode"):
		rig.set_mode(mode)


func _letter(id: String) -> String:
	var compound := SeriesCatalog.compound_by_id(SeriesDB.get_series("open-wheel"), id)
	return compound.letter if compound != null else "?"


func _title(text: String, size: int) -> Label:
	var label := Label.new()
	label.text = text
	label.add_theme_font_override("font", display)
	label.add_theme_font_size_override("font_size", size)
	label.add_theme_color_override("font_color", PitwallTheme.INK)
	return label


func _section(text: String) -> Label:
	var label := Label.new()
	label.text = text
	label.add_theme_font_override("font", display)
	label.add_theme_font_size_override("font_size", 14)
	label.add_theme_color_override("font_color", PitwallTheme.ACCENT)
	return label


func _mono_label(text: String, width: float) -> Label:
	var label := Label.new()
	label.text = text
	label.custom_minimum_size.x = width
	if mono != null:
		label.add_theme_font_override("font", mono)
	label.add_theme_font_size_override("font_size", 16)
	return label


func _spacer() -> Control:
	var control := Control.new()
	control.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return control


func _tower_header() -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	for spec in [["P", 22], ["", 8], ["NO", 26], ["DRIVER", 90], ["GAP", 56], ["INT", 56], ["LAST", 60], ["TY", 22], ["ST", 22], ["CL", 32]]:
		var label := Label.new()
		label.text = spec[0]
		label.custom_minimum_size.x = spec[1]
		label.add_theme_font_size_override("font_size", 13)
		label.add_theme_color_override("font_color", PitwallTheme.DIM)
		if mono != null:
			label.add_theme_font_override("font", mono)
		row.add_child(label)
	return row


func _tower_row() -> Dictionary:
	var panel := PanelContainer.new()
	panel.mouse_filter = Control.MOUSE_FILTER_STOP
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 6)
	panel.add_child(row)
	var data := {"panel": panel}
	data.pos = _cell(row, 28)
	var swatch := ColorRect.new()
	swatch.custom_minimum_size = Vector2(8, 18)
	swatch.color = Color.WHITE
	row.add_child(swatch)
	data.swatch = swatch
	data.num = _cell(row, 32)
	data.driver = _cell(row, 120)
	data.gap = _cell(row, 72)
	data.interval = _cell(row, 72)
	data.last = _cell(row, 78)
	data.tyre = _cell(row, 22)
	data.pits = _cell(row, 22)
	data.klass = _cell(row, 32)
	panel.gui_input.connect(func(event: InputEvent) -> void:
		if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
			var session := RaceState.session as RaceSession
			if session == null:
				return
			for car in session.cars:
				if car.driver_name == data.driver.text:
					session.focus_id = car.id
	)
	return data


func _cell(row: HBoxContainer, width: float) -> Label:
	var label := Label.new()
	label.custom_minimum_size.x = width
	label.add_theme_font_size_override("font_size", 16)
	if mono != null:
		label.add_theme_font_override("font", mono)
	row.add_child(label)
	return label


func _car_card() -> Dictionary:
	var panel := PanelContainer.new()
	panel.custom_minimum_size = Vector2(360, 214)
	panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	panel.add_theme_stylebox_override("panel", PitwallTheme.panel(Color(0.05, 0.07, 0.1, 0.92)))
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 4)
	panel.add_child(col)
	var card := {"panel": panel, "pace": {}, "tyres": {}, "wheels": []}
	card.title = _title("", 20)
	col.add_child(card.title)
	card.team = Label.new()
	col.add_child(card.team)
	card.radio = Label.new()
	card.radio.add_theme_color_override("font_color", PitwallTheme.ACCENT)
	card.radio.add_theme_font_size_override("font_size", 15)
	col.add_child(card.radio)
	var wear_bg := ColorRect.new()
	wear_bg.custom_minimum_size = Vector2(0, 8)
	wear_bg.color = Color(1, 1, 1, 0.08)
	col.add_child(wear_bg)
	var fill := ColorRect.new()
	fill.color = PitwallTheme.ACCENT
	fill.set_anchors_preset(Control.PRESET_FULL_RECT)
	wear_bg.add_child(fill)
	card.wear_fill = fill
	var wheels := HBoxContainer.new()
	wheels.add_theme_constant_override("separation", 4)
	col.add_child(wheels)
	for i in 4:
		var bg := ColorRect.new()
		bg.custom_minimum_size = Vector2(48, 6)
		bg.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		bg.color = Color(1, 1, 1, 0.08)
		wheels.add_child(bg)
		var wfill := ColorRect.new()
		wfill.set_anchors_preset(Control.PRESET_FULL_RECT)
		wfill.color = Color.WHITE
		bg.add_child(wfill)
		card.wheels.append(wfill)
	var stats := HBoxContainer.new()
	col.add_child(stats)
	card.fuel = Label.new()
	card.fuel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card.temp = Label.new()
	stats.add_child(card.fuel)
	stats.add_child(card.temp)
	var meters := HBoxContainer.new()
	meters.add_theme_constant_override("separation", 6)
	col.add_child(meters)
	card.fuel_fill = _meter(meters, Color(0.92, 0.55, 0.18))
	card.temp_fill = _meter(meters, Color(0.9, 0.25, 0.15))
	card.stamina_fill = _meter(meters, Color(0.35, 0.8, 0.45))
	card.desk = Label.new()
	card.desk.add_theme_font_size_override("font_size", 13)
	card.desk.add_theme_color_override("font_color", PitwallTheme.DIM)
	if mono != null:
		card.desk.add_theme_font_override("font", mono)
	col.add_child(card.desk)
	var pace_row := HBoxContainer.new()
	pace_row.add_theme_constant_override("separation", 4)
	col.add_child(pace_row)
	for mode in ["push", "standard", "save"]:
		var button := Button.new()
		button.text = mode.to_upper() if mode != "standard" else "STD"
		button.toggle_mode = true
		button.custom_minimum_size = Vector2(64, 28)
		button.pressed.connect(_set_pace.bind(card, mode))
		pace_row.add_child(button)
		card.pace[mode] = button
	var tyre_row := HBoxContainer.new()
	tyre_row.add_theme_constant_override("separation", 4)
	col.add_child(tyre_row)
	for compound in SeriesDB.get_series("open-wheel").compounds:
		var button := Button.new()
		button.text = compound.letter
		button.toggle_mode = true
		button.custom_minimum_size = Vector2(36, 28)
		button.add_theme_color_override("font_color", compound.color)
		button.pressed.connect(_pick_tyre.bind(card, compound.id))
		tyre_row.add_child(button)
		card.tyres[compound.id] = button
	card.box = Button.new()
	card.box.text = "BOX"
	card.box.custom_minimum_size = Vector2(64, 28)
	card.box.pressed.connect(_box.bind(card))
	tyre_row.add_child(card.box)
	var wing := Button.new()
	wing.text = "WING"
	wing.toggle_mode = true
	wing.custom_minimum_size = Vector2(64, 28)
	wing.pressed.connect(_toggle_wing.bind(card))
	tyre_row.add_child(wing)
	card.wing = wing
	var stack := Button.new()
	stack.text = "STACK"
	stack.toggle_mode = true
	stack.custom_minimum_size = Vector2(78, 28)
	stack.pressed.connect(_toggle_stack.bind(card))
	tyre_row.add_child(stack)
	card.stack = stack
	var swap := Button.new()
	swap.text = "SWAP"
	swap.toggle_mode = true
	swap.custom_minimum_size = Vector2(64, 28)
	swap.pressed.connect(_toggle_swap.bind(card))
	tyre_row.add_child(swap)
	card.swap = swap
	return card


func _meter(row: HBoxContainer, color: Color) -> ColorRect:
	var bg := ColorRect.new()
	bg.custom_minimum_size = Vector2(0, 6)
	bg.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bg.color = Color(1, 1, 1, 0.08)
	row.add_child(bg)
	var fill := ColorRect.new()
	fill.set_anchors_preset(Control.PRESET_FULL_RECT)
	fill.color = color
	bg.add_child(fill)
	return fill


func _card_car(card: Dictionary) -> RaceCar:
	var session := RaceState.session as RaceSession
	if session == null:
		return null
	for car in session.player_cars():
		if "%s  %s" % [car.number, car.driver_name] == card.title.text:
			return car
	return null


func _set_pace(card: Dictionary, mode: String) -> void:
	var car := _card_car(card)
	var session := RaceState.session as RaceSession
	if car != null and session != null:
		session.set_pace(car.id, mode)


func _pick_tyre(card: Dictionary, id: String) -> void:
	var car := _card_car(card)
	if car != null:
		selected_compound[car.id] = id


func _toggle_swap(card: Dictionary) -> void:
	var car := _card_car(card)
	if car != null and car.phase != "pit-stop":
		car.swap_driver = not car.swap_driver


func _toggle_stack(card: Dictionary) -> void:
	var car := _card_car(card)
	if car != null and car.phase != "pit-stop":
		car.stack_ok = not car.stack_ok


func _toggle_wing(card: Dictionary) -> void:
	var car := _card_car(card)
	if car != null and car.phase != "pit-stop":
		car.repair_wing = not car.repair_wing


func _box(card: Dictionary) -> void:
	var car := _card_car(card)
	var session := RaceState.session as RaceSession
	if car == null or session == null:
		return
	if car.pit_armed:
		session.cancel_pit(car.id)
		return
	var choice := str(selected_compound.get(car.id, car.pit_compound_id))
	session.request_pit(car.id, choice)


func _result_row(row: Dictionary) -> HBoxContainer:
	var line := HBoxContainer.new()
	line.add_theme_constant_override("separation", 8)
	var bits := [
		["%d" % int(row.position), 28],
		[str(row.number), 36],
		[str(row.driver), 140],
		[str(row.gap), 90],
		[Mathx.format_lap(float(row.best)), 90],
		["P%d" % int(row.pits), 40],
		[str(row.compound), 28],
	]
	for spec in bits:
		var label := _mono_label(spec[0], spec[1])
		if bool(row.player):
			label.add_theme_color_override("font_color", PitwallTheme.ACCENT)
		line.add_child(label)
	return line
