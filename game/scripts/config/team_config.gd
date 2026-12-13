class_name TeamConfig
extends Resource

@export var id: String = ""
@export var display_name: String = ""
@export var code: String = ""
@export var color: Color = Color.WHITE
@export var accent: Color = Color.BLACK
@export var car_pace: float = 1.0
## Multiplier on the pit stop. Lower is a sharper crew.
@export var crew: float = 1.0
@export var drivers: Array = []
## Empty uses the series car. Endurance sets "hypercar" or "gt3".
@export var race_class: String = ""
