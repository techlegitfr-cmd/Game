extends CanvasLayer
class_name SettingsMenu

signal start_requested
signal quit_requested
signal menu_closed
signal settings_changed(settings: Dictionary)
signal settings_save_failed(error_code: int)

const CONFIG_PATH := "user://settings_menu.cfg"
const MENU_ICONS := {
	"play": preload("res://assets/ui/play.svg"),
	"settings": preload("res://assets/ui/settings.svg"),
	"quit": preload("res://assets/ui/quit.svg"),
	"back": preload("res://assets/ui/back.svg"),
}
const DEFAULT_SETTINGS := {
	"look_sensitivity": 1.0,
	"hud_visible": true,
	"hud_scale": 1.0,
	"hud_x": 0.02,
	"hud_y": 0.025,
	"touch_enabled": true,
	"touch_scale": 1.0,
	"touch_x": 0.72,
	"touch_y": 0.68,
}

@export var game_title := "HUS HUS HUS"
@export var quit_exits_application := true

var settings: Dictionary = {}
var hud_target: Control
var touch_hud_target: Control

var _root: Control
var _backdrop: ColorRect
var _card: PanelContainer
var _stack: VBoxContainer
var _screen: VBoxContainer
var _screen_mode := "menu"
var _accent := Color("#65e5c0")
var _text_primary := Color("#f0f5f7")
var _text_muted := Color("#9aaab5")


func _ready() -> void:
	layer = 100
	settings = _load_settings()
	_build_shell()
	_show_menu()
	get_viewport().size_changed.connect(_layout_card)
	_layout_card()


func open_menu() -> void:
	_screen_mode = "menu"
	_root.visible = true
	_show_menu()


func open_settings() -> void:
	_screen_mode = "settings"
	_root.visible = true
	_show_settings()


func close_menu() -> void:
	if _root != null:
		_root.visible = false
	menu_closed.emit()


func get_settings() -> Dictionary:
	return settings.duplicate(true)


func set_settings(values: Dictionary) -> void:
	if settings.is_empty():
		settings = _load_settings()
	for key in DEFAULT_SETTINGS:
		if values.has(key):
			settings[key] = _normalize_value(key, values[key])
	_save_settings()
	_settings_updated()
	if _screen_mode == "settings" and is_instance_valid(_stack):
		_show_settings()


func bind_hud(target: Control) -> void:
	hud_target = target
	apply_hud_settings(target)


func apply_hud_settings(target: Control) -> void:
	if not is_instance_valid(target):
		return
	target.visible = settings["hud_visible"]
	target.scale = Vector2.ONE * settings["hud_scale"]
	target.position = _normalized_position(target, settings["hud_x"], settings["hud_y"])


func bind_touch_hud(target: Control) -> void:
	touch_hud_target = target
	apply_touch_hud_settings(target)


func apply_touch_hud_settings(target: Control) -> void:
	if not is_instance_valid(target):
		return
	target.visible = settings["touch_enabled"]
	target.scale = Vector2.ONE * settings["touch_scale"]
	target.position = _normalized_position(target, settings["touch_x"], settings["touch_y"])


func _normalized_position(target: Control, x: float, y: float) -> Vector2:
	var parent_size := Vector2.ZERO
	if target.get_parent() is Control:
		parent_size = (target.get_parent() as Control).size
	else:
		parent_size = get_viewport().get_visible_rect().size
	var available_size := parent_size - target.size * target.scale
	return Vector2(maxf(available_size.x, 0.0) * x, maxf(available_size.y, 0.0) * y)


func _load_settings() -> Dictionary:
	var loaded := DEFAULT_SETTINGS.duplicate(true)
	var config := ConfigFile.new()
	if config.load(CONFIG_PATH) != OK:
		return loaded
	for key in DEFAULT_SETTINGS:
		if config.has_section_key("settings", key):
			loaded[key] = _normalize_value(key, config.get_value("settings", key))
	return loaded


func _save_settings() -> void:
	var config := ConfigFile.new()
	for key in DEFAULT_SETTINGS:
		config.set_value("settings", key, settings[key])
	var error := config.save(CONFIG_PATH)
	if error != OK:
		settings_save_failed.emit(error)


func _normalize_value(key: String, value: Variant) -> Variant:
	match key:
		"look_sensitivity":
			return clampf(float(value), 0.2, 3.0) if typeof(value) in [TYPE_FLOAT, TYPE_INT] else DEFAULT_SETTINGS[key]
		"hud_scale", "touch_scale":
			return clampf(float(value), 0.6, 1.6) if typeof(value) in [TYPE_FLOAT, TYPE_INT] else DEFAULT_SETTINGS[key]
		"hud_x", "hud_y", "touch_x", "touch_y":
			return clampf(float(value), 0.0, 1.0) if typeof(value) in [TYPE_FLOAT, TYPE_INT] else DEFAULT_SETTINGS[key]
		"hud_visible", "touch_enabled":
			return bool(value) if typeof(value) == TYPE_BOOL else DEFAULT_SETTINGS[key]
	return DEFAULT_SETTINGS.get(key, value)


func _settings_updated() -> void:
	if is_instance_valid(hud_target):
		apply_hud_settings(hud_target)
	if is_instance_valid(touch_hud_target):
		apply_touch_hud_settings(touch_hud_target)
	settings_changed.emit(get_settings())


func _build_shell() -> void:
	_root = Control.new()
	_root.name = "SettingsMenu"
	_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_root.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(_root)

	_backdrop = ColorRect.new()
	_backdrop.color = Color("#071018")
	_backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_backdrop.mouse_filter = Control.MOUSE_FILTER_STOP
	_root.add_child(_backdrop)

	var wash := ColorRect.new()
	wash.color = Color(0.08, 0.30, 0.31, 0.24)
	wash.anchor_left = 0.0
	wash.anchor_right = 1.0
	wash.anchor_top = 0.0
	wash.anchor_bottom = 0.48
	wash.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_root.add_child(wash)

	_card = PanelContainer.new()
	_card.name = "MenuCard"
	_card.add_theme_stylebox_override("panel", _card_style())
	_root.add_child(_card)

	var outer := MarginContainer.new()
	outer.add_theme_constant_override("margin_left", 30)
	outer.add_theme_constant_override("margin_right", 30)
	outer.add_theme_constant_override("margin_top", 25)
	outer.add_theme_constant_override("margin_bottom", 25)
	_card.add_child(outer)

	_stack = VBoxContainer.new()
	_stack.add_theme_constant_override("separation", 18)
	outer.add_child(_stack)


func _layout_card() -> void:
	if not is_instance_valid(_card):
		return
	var viewport_size := get_viewport().get_visible_rect().size
	var card_size := Vector2(minf(600.0, viewport_size.x - 28.0), minf(670.0, viewport_size.y - 28.0))
	_card.position = (viewport_size - card_size) * 0.5
	_card.size = card_size


func _show_menu() -> void:
	_clear_screen()
	_add_eyebrow(_stack, "ACADEMY • FIELD OPERATIONS")
	var title := _label(game_title, 33, _text_primary)
	_stack.add_child(title)
	var intro := _label("Your next chapter starts here.", 15, _text_muted)
	_stack.add_child(intro)
	_add_rule(_stack)

	_screen = VBoxContainer.new()
	_screen.add_theme_constant_override("separation", 12)
	_stack.add_child(_screen)
	_add_action_button(_screen, "ENTER THE WORLD", "01  /  PLAY", MENU_ICONS["play"], "Start the game", _on_start_pressed, true)
	_add_action_button(_screen, "SETTINGS", "02  /  PERSONALIZE", MENU_ICONS["settings"], "Open settings", _on_settings_pressed, false)
	_add_action_button(_screen, "QUIT GAME", "03  /  EXIT", MENU_ICONS["quit"], "Quit the game", _on_quit_pressed, false)

	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_stack.add_child(spacer)
	_add_rule(_stack)
	var footer := _label("LOCAL PROFILE     •     SETTINGS SAVED ON THIS DEVICE", 10, _text_muted)
	footer.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_stack.add_child(footer)
	_layout_card()


func _show_settings() -> void:
	_clear_screen()
	var heading := HBoxContainer.new()
	heading.alignment = BoxContainer.ALIGNMENT_BEGIN
	_stack.add_child(heading)
	var back := _small_button("BACK", MENU_ICONS["back"])
	back.pressed.connect(_show_menu)
	heading.add_child(back)
	var heading_title := _label("PLAYER SETTINGS", 23, _text_primary)
	heading_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	heading_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	heading.add_child(heading_title)
	_add_rule(_stack)

	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_stack.add_child(scroll)
	_screen = VBoxContainer.new()
	_screen.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_screen.add_theme_constant_override("separation", 11)
	scroll.add_child(_screen)

	_add_section_title(_screen, "LOOK & FEEL")
	_add_slider_row(_screen, "Look sensitivity", "look_sensitivity", "x", 0.2, 3.0, 0.05, 2)
	_add_section_title(_screen, "ON-SCREEN HUD")
	_add_toggle_row(_screen, "Show gameplay HUD", "hud_visible")
	_add_slider_row(_screen, "HUD size", "hud_scale", "x", 0.6, 1.6, 0.05, 2)
	_add_slider_row(_screen, "HUD position · horizontal", "hud_x", "%", 0.0, 1.0, 0.01, 0)
	_add_slider_row(_screen, "HUD position · vertical", "hud_y", "%", 0.0, 1.0, 0.01, 0)
	_add_section_title(_screen, "TOUCH CONTROLS")
	_add_toggle_row(_screen, "Enable touch HUD", "touch_enabled")
	_add_slider_row(_screen, "Touch controls size", "touch_scale", "x", 0.6, 1.6, 0.05, 2)
	_add_slider_row(_screen, "Touch controls · horizontal", "touch_x", "%", 0.0, 1.0, 0.01, 0)
	_add_slider_row(_screen, "Touch controls · vertical", "touch_y", "%", 0.0, 1.0, 0.01, 0)

	_add_rule(_stack)
	var hint := _label("POSITION USES NORMALIZED SCREEN COORDINATES", 10, _text_muted)
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_stack.add_child(hint)
	_layout_card()


func _clear_screen() -> void:
	for child in _stack.get_children():
		child.queue_free()


func _add_eyebrow(parent: Control, text: String) -> void:
	var eyebrow := _label(text, 11, _accent)
	parent.add_child(eyebrow)


func _add_rule(parent: Control) -> void:
	var rule := ColorRect.new()
	rule.color = Color("#263941")
	rule.custom_minimum_size.y = 1.0
	parent.add_child(rule)


func _add_section_title(parent: Control, text: String) -> void:
	var title := _label(text, 11, _accent)
	title.add_theme_constant_override("outline_size", 0)
	parent.add_child(title)


func _add_slider_row(
	parent: Control,
	title: String,
	key: String,
	suffix: String,
	min_value: float,
	max_value: float,
	increment: float,
	precision: int
) -> void:
	var column := VBoxContainer.new()
	column.add_theme_constant_override("separation", 4)
	parent.add_child(column)
	var labels := HBoxContainer.new()
	column.add_child(labels)
	var title_label := _label(title, 13, _text_primary)
	title_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	labels.add_child(title_label)
	var value_label := _label("", 12, _accent)
	value_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	labels.add_child(value_label)

	var slider := HSlider.new()
	slider.min_value = min_value
	slider.max_value = max_value
	slider.step = increment
	slider.value = float(settings[key])
	slider.custom_minimum_size.y = 20
	slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	slider.add_theme_color_override("grabber_color", _accent)
	slider.add_theme_color_override("grabber_highlight_color", Color("#a3ffe5"))
	slider.add_theme_color_override("font_color", _text_primary)
	value_label.text = _format_slider_value(float(slider.value), suffix, precision)
	slider.value_changed.connect(_on_slider_changed.bind(key, suffix, precision, value_label))
	column.add_child(slider)


func _add_toggle_row(parent: Control, title: String, key: String) -> void:
	var toggle := CheckButton.new()
	toggle.text = title
	toggle.button_pressed = bool(settings[key])
	toggle.add_theme_color_override("font_color", _text_primary)
	toggle.add_theme_color_override("font_hover_color", _text_primary)
	toggle.add_theme_color_override("font_pressed_color", _accent)
	toggle.toggled.connect(_on_toggle_changed.bind(key))
	parent.add_child(toggle)


func _add_action_button(
	parent: Control,
	title: String,
	detail: String,
	icon: Texture2D,
	description: String,
	action: Callable,
	primary: bool
) -> void:
	var button := Button.new()
	button.accessibility_name = title
	button.accessibility_description = description
	button.tooltip_text = description
	button.focus_mode = Control.FOCUS_ALL
	button.custom_minimum_size = Vector2(0, 64)
	button.alignment = HORIZONTAL_ALIGNMENT_LEFT
	button.text = "%s\n%s" % [title, detail]
	button.icon = icon
	button.add_theme_constant_override("icon_max_width", 28)
	button.icon_alignment = HORIZONTAL_ALIGNMENT_LEFT
	button.add_theme_font_size_override("font_size", 16)
	button.add_theme_color_override("font_color", Color("#071713") if primary else _text_primary)
	button.add_theme_color_override("font_hover_color", Color("#071713") if primary else _accent)
	button.add_theme_color_override("font_pressed_color", Color("#071713"))
	button.add_theme_color_override("icon_normal_color", Color("#071713") if primary else _accent)
	button.add_theme_color_override("icon_hover_color", Color("#071713"))
	button.add_theme_color_override("icon_pressed_color", Color("#071713"))
	button.add_theme_stylebox_override("normal", _button_style(primary, false))
	button.add_theme_stylebox_override("hover", _button_style(primary, true))
	button.add_theme_stylebox_override("pressed", _button_style(true, false))
	button.add_theme_stylebox_override("focus", _button_style(primary, false))
	button.pressed.connect(action)
	parent.add_child(button)


func _small_button(text: String, icon: Texture2D = null) -> Button:
	var button := Button.new()
	button.text = text
	button.icon = icon
	button.add_theme_constant_override("icon_max_width", 18)
	button.icon_alignment = HORIZONTAL_ALIGNMENT_LEFT
	button.accessibility_name = text
	button.tooltip_text = text
	button.flat = true
	button.add_theme_font_size_override("font_size", 12)
	button.add_theme_color_override("font_color", _accent)
	button.add_theme_color_override("font_hover_color", _text_primary)
	return button


func _label(text: String, font_size: int, color: Color) -> Label:
	var label := Label.new()
	label.text = text
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_color_override("font_color", color)
	return label


func _card_style() -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = Color("#101c25")
	style.border_color = Color("#2c4850")
	style.set_border_width_all(1)
	style.set_corner_radius_all(18)
	style.shadow_color = Color(0.0, 0.0, 0.0, 0.42)
	style.shadow_size = 26
	style.content_margin_left = 0
	style.content_margin_right = 0
	style.content_margin_top = 0
	style.content_margin_bottom = 0
	return style


func _button_style(primary: bool, hovered: bool) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = Color("#83f2ce") if primary else (Color("#1a2d37") if hovered else Color("#14232c"))
	style.border_color = Color("#83f2ce") if primary else Color("#2c454e")
	style.set_border_width_all(1)
	style.set_corner_radius_all(10)
	style.content_margin_left = 18
	style.content_margin_right = 18
	style.content_margin_top = 10
	style.content_margin_bottom = 10
	return style


func _format_slider_value(value: float, suffix: String, precision: int) -> String:
	if suffix == "%":
		value *= 100.0
	var format := "%." + str(precision) + "f%s"
	return format % [value, suffix]


func _on_slider_changed(value: float, key: String, suffix: String, precision: int, value_label: Label) -> void:
	settings[key] = _normalize_value(key, value)
	value_label.text = _format_slider_value(float(settings[key]), suffix, precision)
	_save_settings()
	_settings_updated()


func _on_toggle_changed(enabled: bool, key: String) -> void:
	settings[key] = enabled
	_save_settings()
	_settings_updated()


func _on_start_pressed() -> void:
	close_menu()
	start_requested.emit()


func _on_settings_pressed() -> void:
	open_settings()


func _on_quit_pressed() -> void:
	quit_requested.emit()
	if quit_exits_application:
		get_tree().quit()
