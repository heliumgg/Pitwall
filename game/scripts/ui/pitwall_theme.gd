class_name PitwallTheme
extends RefCounted

const INK := Color("e8edf2")
const DIM := Color("8b97a6")
const BG := Color("0c1016")
const PANEL := Color("141a22")
const PANEL_HI := Color("1c2430")
const LINE := Color("2c3644")
const ACCENT := Color("ff5a1f")
const GOOD := Color("3dbe5a")


static func build() -> Theme:
	var theme := Theme.new()
	var display := _font("res://fonts/BarlowCondensed-SemiBold.ttf")
	var body := _font("res://fonts/BarlowCondensed-Medium.ttf")
	var mono := _font("res://fonts/IBMPlexMono-Medium.ttf")
	theme.default_font = body
	theme.default_font_size = 18
	theme.set_font("font", "Label", body)
	theme.set_font_size("font_size", "Label", 18)
	theme.set_color("font_color", "Label", INK)
	theme.set_font("font", "Button", display)
	theme.set_font_size("font_size", "Button", 18)
	theme.set_color("font_color", "Button", INK)
	theme.set_color("font_hover_color", "Button", Color.WHITE)
	theme.set_color("font_pressed_color", "Button", Color.WHITE)
	theme.set_color("font_disabled_color", "Button", DIM)
	theme.set_stylebox("normal", "Button", _button(PANEL_HI, LINE))
	theme.set_stylebox("hover", "Button", _button(Color("273140"), ACCENT))
	theme.set_stylebox("pressed", "Button", _button(ACCENT.darkened(0.15), ACCENT))
	theme.set_stylebox("disabled", "Button", _button(Color("12161c"), LINE))
	theme.set_stylebox("focus", "Button", _empty())
	theme.set_font("font", "RichTextLabel", body)
	if mono != null:
		theme.set_font("font", "LineEdit", mono)
	theme.set_constant("outline_size", "Label", 0)
	return theme


static func display_font() -> Font:
	return _font("res://fonts/BarlowCondensed-SemiBold.ttf")


static func mono_font() -> Font:
	return _font("res://fonts/IBMPlexMono-Medium.ttf")


static func _font(path: String) -> Font:
	if ResourceLoader.exists(path):
		return load(path)
	return ThemeDB.fallback_font


static func panel(bg: Color = PANEL, border: Color = LINE) -> StyleBoxFlat:
	var box := StyleBoxFlat.new()
	box.bg_color = bg
	box.border_color = border
	box.set_border_width_all(1)
	box.set_corner_radius_all(3)
	box.content_margin_left = 12
	box.content_margin_right = 12
	box.content_margin_top = 8
	box.content_margin_bottom = 8
	return box


static func _button(bg: Color, border: Color) -> StyleBoxFlat:
	var box := panel(bg, border)
	box.content_margin_left = 12
	box.content_margin_right = 12
	box.content_margin_top = 6
	box.content_margin_bottom = 6
	return box


static func _empty() -> StyleBoxEmpty:
	return StyleBoxEmpty.new()
