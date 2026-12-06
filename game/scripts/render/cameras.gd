extends Node
## Pitwall monitors: TV, chase, onboard, helicopter, pit.

const MODES: Array[String] = ["tv", "chase", "onboard", "helicopter", "pit"]
const NAMES := {
	"tv": "TV",
	"chase": "CHASE",
	"onboard": "ONBOARD",
	"helicopter": "HELI",
	"pit": "PIT",
}

var mode: String = "tv"
var camera: Camera3D
var session: RaceSession
var close_chase := false
var _snap := true


func _ready() -> void:
	add_to_group("camera_rig")
	camera = Camera3D.new()
	camera.name = "Monitor"
	camera.current = true
	camera.fov = 48.0
	camera.near = 0.15
	camera.far = 4000.0
	add_child(camera)


func bind(race: RaceSession) -> void:
	session = race
	_snap = true


func unbind() -> void:
	session = null


func set_mode(next: String) -> void:
	if next == mode:
		return
	mode = next
	_snap = true


func cycle() -> void:
	var i := MODES.find(mode)
	set_mode(MODES[(i + 1) % MODES.size()])


func label() -> String:
	return str(NAMES.get(mode, mode))


func _process(delta: float) -> void:
	if session == null or session.track == null or camera == null:
		return
	var car := session.focus_car()
	if car == null:
		return
	var dt := delta
	match mode:
		"tv":
			_tv(car, dt)
		"chase":
			if close_chase:
				_follow(car, dt, 4.6, 1.7, 0.6, 0.45)
			else:
				_follow(car, dt, 9.0, 3.3, 6.0, 0.7)
		"onboard":
			_onboard(car, dt)
		"helicopter":
			_follow(car, dt, 22.0, 46.0, 4.0, 1.2)
		"pit":
			_pit(car, dt)
	_snap = false


func _tv(car: RaceCar, delta: float) -> void:
	var best: Dictionary = session.track.cameras[0]
	var best_d := INF
	for cam in session.track.cameras:
		var d := Vector2(float(cam.x) - car.global_position.x, float(cam.z) - car.global_position.z).length()
		if d < best_d:
			best_d = d
			best = cam
	var from := Vector3(float(best.x), float(best.y), float(best.z))
	var look := Vector3(float(best.look_x), float(best.look_y), float(best.look_z))
	if best_d < 220.0:
		look = car.global_position + Vector3.UP * 0.7
	_move(from, look, delta, 3.0)


func _follow(car: RaceCar, delta: float, back: float, up: float, look_ahead: float, look_up: float) -> void:
	var fwd := -car.global_basis.z
	fwd.y = 0.0
	if fwd.length_squared() < 0.001:
		fwd = Vector3(0, 0, 1)
	fwd = fwd.normalized()
	var from := car.global_position - fwd * back + Vector3.UP * up
	var look := car.global_position + fwd * look_ahead + Vector3.UP * look_up
	_move(from, look, delta, 4.5)


func _onboard(car: RaceCar, delta: float) -> void:
	var from := car.global_transform * Vector3(0.0, 0.48, -0.05)
	var look := car.global_transform * Vector3(0.0, 0.35, -8.0)
	_move(from, look, delta, 10.0)


func _pit(car: RaceCar, delta: float) -> void:
	var subject := car
	for other in session.cars:
		if other.phase == "pit-stop" or other.phase == "pit-lane":
			subject = other
			break
	var box: Dictionary = session.track.pit_boxes[subject.team_index]
	var right := Vector3(float(box.nx), 0.0, float(box.nz))
	var from := Vector3(float(box.x), 2.2, float(box.z)) - right * 9.0 + Vector3.UP * 1.1
	var look := subject.global_position + Vector3.UP * 0.55
	_move(from, look, delta, 3.5)


func _move(from: Vector3, look: Vector3, delta: float, sharpness: float) -> void:
	if _snap:
		camera.global_position = from
	else:
		var t := 1.0 - exp(-sharpness * delta)
		camera.global_position = camera.global_position.lerp(from, t)
	if camera.global_position.distance_squared_to(look) > 0.05:
		camera.look_at(look, Vector3.UP)
