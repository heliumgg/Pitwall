class_name CompoundConfig
extends Resource

@export var id: String = ""
@export var label: String = ""
@export var letter: String = ""
@export var color: Color = Color.WHITE
@export var ink: Color = Color.BLACK
## Dry-track multiplier on the class tyre mu.
@export var grip: float = 1.0
## Standing-water multiplier. Weather arrives in a later milestone.
@export var wet_grip: float = 1.0
## Wear added per metre at stress = 1. The cliff starts near 0.55.
@export var wear_per_meter: float = 0.00003
