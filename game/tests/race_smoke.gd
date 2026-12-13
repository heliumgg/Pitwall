extends SceneTree
## Headless multi-lap race.
## godot --headless --path game -s res://tests/race_smoke.gd

func _initialize() -> void:
	var code: int = await _run()
	quit(code)


func _run() -> int:
	print("PITWALL SMOKE")
	var engine := str(ProjectSettings.get_setting("physics/3d/physics_engine"))
	print("PHYSICS ", engine)
	Engine.time_scale = 4.0
	Engine.max_physics_steps_per_frame = 8
	var session := RaceSession.new()
	session.configure({
		"series_id": "open-wheel",
		"team_id": "vale",
		"laps": 4,
		"compounds": ["soft", "medium"],
		"seed": 12345,
		"instant_green": true,
		"auto_pit": true,
		"verbose": false,
		"force_pit": 0,
		"force_pit_compound": "hard",
		"weather": "changeable",
		"forecast": [0.0, 0.92, 0.0, 0.0],
	})
	root.add_child(session)
	await process_frame
	if session.cars.is_empty():
		print("FAIL session did not build a field")
		return 1
	print("TRACK %.0f m   cars %d   armed %s pit=%s" % [session.track.length, session.cars.size(), session.cars[0].driver_name, session.cars[0].pit_armed])
	var t0 := Time.get_ticks_msec()
	var crashed := false
	while session.phase != "complete":
		await process_frame
		if not crashed and session.race_time > 28.0:
			session.force_crash(8)
			crashed = true
		if session.race_time > 520.0 or Time.get_ticks_msec() - t0 > 240000:
			print("TIMEOUT sim=%.1f phase=%s" % [session.race_time, session.phase])
			break
	var wall := (Time.get_ticks_msec() - t0) / 1000.0
	var code := _evaluate(session, engine, wall)
	session.queue_free()
	if code != 0:
		return code
	if await _series_pass("gt") != 0:
		return 1
	if await _series_pass("endurance") != 0:
		return 1
	print("SMOKE PASS ALL")
	return 0


func _evaluate(session: RaceSession, engine: String, wall: float) -> int:
	var failed := false
	var finished := 0
	var retired := 0
	var min_laps := 999
	var wear := 0.0
	for car in session.cars:
		if car.retired:
			retired += 1
		if car.laps_completed >= 3 and not car.retired:
			finished += 1
		min_laps = mini(min_laps, car.laps_completed)
		if car.id != 0:
			wear = maxf(wear, car.wear_average())
		print("  #%s %-12s L%d pits=%d %s wear=%.3f fuel=%.1f rec=%d phase=%s %s" % [
			car.number, car.driver_name, car.laps_completed, car.pit_count, car.compound_letter,
			car.wear_average(), car.fuel, car.recoveries, car.phase, car.pit_label,
		])
	var spread := session.lateral_spread()
	var abs_sum := 0.0
	var abs_n := 0
	for rec in session.lateral_samples:
		abs_sum += absf(float(rec.lat))
		abs_n += 1
	var mean_abs := abs_sum / float(maxi(abs_n, 1))
	var pitted: RaceCar = session.cars[0]
	var recoveries := 0
	for car in session.cars:
		recoveries += car.recoveries
	var wet_peak := session.weather.peak if session.weather != null else 0.0
	print("RESULT finished=%d retired=%d min_laps=%d overtakes=%d spread=%.2f mean|lat|=%.2f pit0=%s compound=%s rec=%d wet=%.2f wetTyre=%s slickBack=%s wall=%.1fs sim=%.1fs" % [
		finished, retired, min_laps, session.on_track_overtakes, spread, mean_abs,
		str(pitted.pit_completed), pitted.compound_id, recoveries, wet_peak,
		str(session.saw_wet_tyre), str(session.saw_slick_return), wall, session.race_time,
	])
	if "Jolt" not in engine:
		_fail("physics engine is not Jolt (%s)" % engine)
		failed = true
	if session.track.length < 1600.0 or session.track.length > 3200.0:
		_fail("track length %.0f" % session.track.length)
		failed = true
	if finished < 8:
		_fail("only %d cars completed 3 laps" % finished)
		failed = true
	if session.on_track_overtakes < 1:
		_fail("no on-track overtakes")
		failed = true
	if spread < 0.85:
		_fail("lateral spread %.2f m is too tight" % spread)
		failed = true
	if mean_abs > 7.5:
		_fail("cars are not staying on the circuit (mean |lateral| %.2f m)" % mean_abs)
		failed = true
	if not pitted.pit_completed or pitted.pit_count < 1:
		_fail("pit stop did not complete (done=%s count=%d compound=%s)" % [str(pitted.pit_completed), pitted.pit_count, pitted.compound_id])
		failed = true
	if pitted.phase == "pit-lane" or pitted.phase == "pit-stop" or pitted.phase == "pit-exit" or pitted.laps_completed < 1:
		_fail("pit car did not rejoin (phase=%s laps=%d)" % [pitted.phase, pitted.laps_completed])
		failed = true
	if wear < 0.015:
		_fail("tyre wear did not accumulate (%.4f)" % wear)
		failed = true
	var victim: RaceCar = session.cars[8]
	if victim.damage.front_wing > 0.5 or not victim.damage.front_detached:
		_fail("crash did not damage the wing (%.2f)" % victim.damage.front_wing)
		failed = true
	if session.debris_spawned < 1:
		_fail("crash produced no debris")
		failed = true
	if not session.saw_yellow and not session.saw_sc:
		_fail("crash did not bring out yellow or VSC (flag=%s)" % session.flag)
		failed = true
	if pitted.wheel_service.size() != 4:
		_fail("crew stop has no per-wheel times")
		failed = true
	else:
		for service in pitted.wheel_service:
			if float(service) < 0.4:
				_fail("wheel time %.2f is not a real gun cycle" % float(service))
				failed = true
				break
	if wet_peak < 0.35:
		_fail("rain did not wet the track (peak %.2f)" % wet_peak)
		failed = true
	if not session.saw_wet_tyre:
		_fail("no car switched to an intermediate or a wet")
		failed = true
	if not session.saw_slick_return:
		_fail("no car switched back to a slick as the track dried")
		failed = true
	if session.max_speed < 80.0:
		_fail("top speed only %.0f km/h" % (session.max_speed * 3.6))
		failed = true
	else:
		print("TOP %.0f km/h" % (session.max_speed * 3.6))
	if failed:
		print("SMOKE FAIL")
		return 1
	print("SMOKE PASS")
	return 0


func _series_pass(series_id: String) -> int:
	print("SERIES ", series_id)
	Engine.time_scale = 4.0
	var laps := 2
	var session := RaceSession.new()
	session.configure({
		"series_id": series_id,
		"team_id": "vale",
		"laps": laps,
		"seed": 99,
		"instant_green": true,
		"auto_pit": series_id == "endurance",
		"verbose": false,
		"weather": "dry",
		"tod": "dynamic" if series_id == "endurance" else "day",
	})
	root.add_child(session)
	await process_frame
	var t0 := Time.get_ticks_msec()
	while session.phase != "complete":
		await process_frame
		if session.race_time > 420.0 or Time.get_ticks_msec() - t0 > 150000:
			print("TIMEOUT ", series_id, " sim=%.1f" % session.race_time)
			break
	var failed := false
	var finished := 0
	var labels := {}
	for car in session.cars:
		labels[car.class_label] = true
		if car.laps_completed >= laps and not car.retired:
			finished += 1
	if series_id == "gt":
		for car in session.cars:
			if car.archetype != "gt":
				_fail("GT car built as %s" % car.archetype)
				failed = true
				break
		if session.max_speed < 70.0:
			_fail("GT top speed only %.0f km/h" % (session.max_speed * 3.6))
			failed = true
	else:
		if not labels.has("HYP") or not labels.has("GT3"):
			_fail("endurance field is missing a class")
			failed = true
		if not session.saw_driver_swap:
			_fail("no endurance driver swap")
			failed = true
		if session.tod < 0.2:
			_fail("night cycle stayed at %.2f" % session.tod)
			failed = true
	var need := 8 if series_id == "gt" else 6
	if finished < need:
		_fail("%s finished %d" % [series_id, finished])
		failed = true
	print("SERIES %s finished=%d top=%.0f tod=%.2f swap=%s" % [series_id, finished, session.max_speed * 3.6, session.tod, session.saw_driver_swap])
	session.queue_free()
	await process_frame
	return 1 if failed else 0


func _fail(message: String) -> void:
	print("FAIL ", message)
