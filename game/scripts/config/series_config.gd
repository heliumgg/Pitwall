class_name SeriesConfig
extends Resource
## One championship. Open Wheel is the unlocked F1-style sprint.
## Endurance and GT stay in the catalog, locked, until a later milestone.

@export var id: String = ""
@export var display_name: String = ""
@export var short_name: String = ""
@export var available: bool = false
@export var blurb: String = ""
@export var pit_lane_speed: float = 22.2
@export var race_lengths: PackedInt32Array = PackedInt32Array()
@export var default_laps: int = 10
@export var refuel_allowed: bool = false
@export var driver_stints: bool = false
@export var multi_class: bool = false
@export var night_racing: bool = false
@export var weather: bool = false
@export var car_class: Resource
## Second class for a multi-class series. Endurance puts GT3 cars in here.
@export var gt_class: Resource
@export var compounds: Array = []
@export var teams: Array = []
