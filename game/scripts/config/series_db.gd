extends Node
## Autoload. Holds the series catalog for the menu, the session and the UI.

var series: Array[SeriesConfig] = []


func _init() -> void:
	series = SeriesCatalog.build_all()


func get_series(id: String) -> SeriesConfig:
	for entry in series:
		if entry.id == id:
			return entry
	push_error("Unknown series %s" % id)
	return series[0]


func unlocked() -> Array[SeriesConfig]:
	var out: Array[SeriesConfig] = []
	for entry in series:
		if entry.available:
			out.append(entry)
	return out
