extends Node3D
## Four gunners and two jack operators. They step in when a car of this team is on the marks.

var _home: Array[Vector3] = []
var _members: Array[Node3D] = []


func _ready() -> void:
	for child in get_children():
		if str(child.name).begins_with("Crew"):
			_members.append(child)
			_home.append(child.position)


func _process(_delta: float) -> void:
	var session := _session()
	if session == null or _members.is_empty():
		return
	var team := int(get_meta("team_index", -1))
	var car: RaceCar = null
	for candidate in session.cars:
		if candidate.team_index == team and candidate.phase == "pit-stop":
			car = candidate
			break
	for i in _members.size():
		var home := _home[i]
		var target := home
		if car != null and not car.pit_plan.is_empty():
			var elapsed := car.pit_timer
			var plan: Dictionary = car.pit_plan
			var nose := -car.global_basis.z
			var side := car.global_basis.x
			var at := car.global_position
			if str(_members[i].name).begins_with("CrewJack"):
				var up := elapsed >= float(plan.jacks_up) and elapsed < float(plan.jacks_down)
				var end := -1.0 if i % 2 == 0 else 1.0
				var stand := at + nose * end * (1.55 if up else 2.3) + Vector3.UP * 0.9
				target = to_local(stand)
			elif i < int(plan.wheels.size()):
				var wheel: Dictionary = plan.wheels[i]
				var working := elapsed >= float(wheel.gun_on) and elapsed < float(wheel.done)
				var end := -1.0 if i < 2 else 1.0
				var hand := -1.0 if i % 2 == 0 else 1.0
				var reach := 0.95 if working else 1.7
				var stand := at + nose * end * 1.35 + side * hand * reach + Vector3.UP * 0.9
				target = to_local(stand)
		_members[i].position = _members[i].position.lerp(target, 0.2)


func _session() -> Node:
	var node := get_parent()
	while node != null:
		if node is RaceSession:
			return node
		node = node.get_parent()
	return null
