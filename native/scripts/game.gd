extends Node3D

const PLAYER_SCENE = preload("res://scenes/player.tscn")
const TEACHER_CONTROLLER = preload("res://scripts/teacher_controller.gd")
const FIGHT_OPPONENT_SCRIPT = preload("res://scripts/fight_opponent.gd")
const WORLD_BUILDER = preload("res://scripts/world_builder.gd")
const SETTINGS_MENU_SCRIPT = preload("res://scripts/settings_menu.gd")
const AUDIO_MANAGER_SCRIPT = preload("res://scripts/audio_manager.gd")
const UI_ICONS := {
	"camera": preload("res://assets/ui/camera.svg"),
	"sprint": preload("res://assets/ui/sprint.svg"),
	"crouch": preload("res://assets/ui/crouch.svg"),
	"interact": preload("res://assets/ui/interact.svg"),
	"attack": preload("res://assets/ui/attack.svg"),
	"heavy": preload("res://assets/ui/heavy.svg"),
	"dodge": preload("res://assets/ui/dodge.svg"),
	"block": preload("res://assets/ui/block.svg"),
	"menu": preload("res://assets/ui/menu.svg"),
	"fight": preload("res://assets/ui/fight.svg"),
	"health": preload("res://assets/ui/health.svg"),
	"stamina": preload("res://assets/ui/stamina.svg"),
	"explore": preload("res://assets/ui/explore.svg"),
}

var map_data: Dictionary = {}
var player: CharacterBody3D
var hud_health_bar: ProgressBar
var hud_stamina_bar: ProgressBar
var hud_progress_label: Label
var hud_root: Control
var touch_hud: Control
var camera_mode_button: Button
var settings_menu: CanvasLayer
var audio_manager: Node
var interrogation_panel: PanelContainer
var interrogation_question: Label
var interrogation_options: VBoxContainer
var fight_panel: PanelContainer
var fight_options: VBoxContainer
var fight_hud_label: Label
var fight_menu_button: Button
var fight_opponent: Node3D
var explored_zones: Dictionary = {}
var keys_collected := 0
var samosas_collected := 0
var tiffins_collected := 0
var hidden_in_locker := false
var escaped := false
var strikes := 0
var is_interrogating := false
var fight_mode := false
var game_running := false
var touch_enabled := true
var _footstep_elapsed := 0.0
var move_touch_id := -1
var look_touch_id := -1
var move_touch_origin := Vector2.ZERO

var zone_targets: Array[Dictionary] = [
	{"name": "Class 10-A", "position": Vector2(-30.5, -7.2)},
	{"name": "Class 10-B", "position": Vector2(-30.5, 3.8)},
	{"name": "Class 10-C", "position": Vector2(-30.5, 14.8)},
	{"name": "Class 12-D", "position": Vector2(16.4, -7.2)},
	{"name": "Class 12-C", "position": Vector2(16.4, 3.8)},
	{"name": "Class 12-A1", "position": Vector2(16.4, 14.8)},
	{"name": "Class 12-B", "position": Vector2(32.0, -7.2)},
	{"name": "Class 12-B1", "position": Vector2(32.0, 3.8)},
	{"name": "Class 12-A", "position": Vector2(32.0, 14.8)},
	{"name": "Central Campus", "position": Vector2(-5.0, 2.5)},
	{"name": "Principal Office", "position": Vector2(-14.0, -23.0)},
	{"name": "Fees Counter", "position": Vector2(12.0, -23.0)},
	{"name": "Main North Corridor", "position": Vector2(0.0, -17.0)},
	{"name": "Boys Washroom", "position": Vector2(-14.0, 24.0)},
	{"name": "Girls Washroom", "position": Vector2(-6.0, 24.0)},
	{"name": "School Main Yard", "position": Vector2(0.0, -35.0)},
]


func _ready() -> void:
	var map_file := FileAccess.open("res://data/school_map.json", FileAccess.READ)
	if map_file == null:
		push_error("Could not open the native school map data.")
		return
	var parsed: Variant = JSON.parse_string(map_file.get_as_text())
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("Native school map data is not a JSON object.")
		return
	map_data = parsed

	WORLD_BUILDER.build(self, map_data)
	player = PLAYER_SCENE.instantiate()
	add_child(player)
	var spawn: Dictionary = map_data.get("playerSpawn", {"x": -30.5, "z": 3.8, "yaw": 0.0})
	player.global_position = Vector3(float(spawn.get("x", -30.5)), 1.0, float(spawn.get("z", 3.8)))
	player.rotation.y = float(spawn.get("yaw", 0.0))
	player.connect("interact_requested", _on_interact_requested)
	player.connect("attack_requested", _on_attack_requested)
	player.connect("heavy_attack_requested", _on_heavy_attack_requested)
	player.connect("health_changed", _on_player_stats_changed)
	player.connect("stamina_changed", _on_player_stats_changed)
	player.connect("camera_mode_changed", _on_camera_mode_changed)

	for teacher_config: Dictionary in map_data.get("teachers", []):
		var teacher: Node3D = TEACHER_CONTROLLER.new()
		add_child(teacher)
		teacher.call("configure", teacher_config, player)
		teacher.connect("caught", _on_teacher_caught)

	_build_hud()
	audio_manager = AUDIO_MANAGER_SCRIPT.new()
	add_child(audio_manager)
	settings_menu = SETTINGS_MENU_SCRIPT.new()
	add_child(settings_menu)
	settings_menu.start_requested.connect(_on_start_requested)
	settings_menu.settings_changed.connect(_on_settings_changed)
	_on_settings_changed(settings_menu.call("get_settings"))
	call_deferred("_apply_saved_settings")
	player.set_physics_process(false)
	for teacher in get_tree().get_nodes_in_group("native_teacher"):
		teacher.set_physics_process(false)


func _apply_saved_settings() -> void:
	if is_instance_valid(settings_menu):
		_on_settings_changed(settings_menu.call("get_settings"))


func _on_settings_changed(settings: Dictionary) -> void:
	touch_enabled = bool(settings.get("touch_enabled", true))
	if is_instance_valid(player):
		player.set(
			"look_sensitivity",
			0.003 * clampf(float(settings.get("look_sensitivity", 1.0)), 0.2, 3.0)
		)
	if is_instance_valid(settings_menu):
		settings_menu.call("apply_hud_settings", hud_root)
		settings_menu.call("apply_touch_hud_settings", touch_hud)
		var is_mobile := OS.has_feature("android") or OS.has_feature("ios")
		touch_hud.visible = touch_enabled and is_mobile


func _on_start_requested() -> void:
	game_running = true
	player.set_physics_process(true)
	for teacher in get_tree().get_nodes_in_group("native_teacher"):
		teacher.set_physics_process(true)
	audio_manager.call("play_sfx", &"menu_confirm")
	audio_manager.call("play_music", &"campus", 1.0)


func _open_pause_menu() -> void:
	if is_interrogating or fight_mode or not is_instance_valid(settings_menu):
		return
	game_running = false
	player.set_physics_process(false)
	for teacher in get_tree().get_nodes_in_group("native_teacher"):
		teacher.set_physics_process(false)
	audio_manager.call("play_sfx", &"menu_open")
	audio_manager.call("stop_music", 0.5)
	settings_menu.call("open_menu")


func _update_footsteps(delta: float) -> void:
	_footstep_elapsed = maxf(0.0, _footstep_elapsed - delta)
	var horizontal_speed := Vector2(player.velocity.x, player.velocity.z).length()
	if player.is_on_floor() and horizontal_speed > 0.8 and _footstep_elapsed <= 0.0:
		audio_manager.call("play_sfx", &"footstep")
		_footstep_elapsed = 0.42 if bool(player.get("is_running")) else 0.58


func _process(delta: float) -> void:
	if player == null or not game_running:
		return
	_update_exploration()
	_update_pickups()
	_update_footsteps(delta)
	if not escaped and explored_zones.size() == zone_targets.size():
		var distance_to_gate := Vector2(player.global_position.x, player.global_position.z).distance_to(Vector2(0.0, -41.0))
		if distance_to_gate < 3.0:
			escaped = true
			audio_manager.call("play_sfx", &"menu_confirm")
			player.set_physics_process(false)
	if hud_health_bar != null:
		hud_health_bar.max_value = float(player.get("max_health"))
		hud_health_bar.value = float(player.get("health"))
	if hud_stamina_bar != null:
		hud_stamina_bar.max_value = float(player.get("max_stamina"))
		hud_stamina_bar.value = float(player.get("stamina"))
	if hud_progress_label != null:
		hud_progress_label.text = "%02d / %02d" % [explored_zones.size(), zone_targets.size()]
	if fight_mode:
		_update_fight_hud()


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		if game_running and not is_interrogating and not fight_mode:
			_open_pause_menu()
		return
	if player == null or not game_running or not touch_enabled:
		return
	var screen_width := get_viewport().get_visible_rect().size.x
	if event is InputEventScreenTouch:
		if event.pressed:
			if event.position.x < screen_width * 0.48 and move_touch_id == -1:
				move_touch_id = event.index
				move_touch_origin = event.position
				player.call("set_move_axis", Vector2.ZERO)
			elif event.position.x >= screen_width * 0.48 and look_touch_id == -1:
				look_touch_id = event.index
		else:
			if event.index == move_touch_id:
				move_touch_id = -1
				player.call("set_move_axis", Vector2.ZERO)
			if event.index == look_touch_id:
				look_touch_id = -1
	elif event is InputEventScreenDrag:
		if event.index == move_touch_id:
			var displacement: Vector2 = (event.position - move_touch_origin) / 90.0
			player.call("set_move_axis", Vector2(displacement.x, -displacement.y).limit_length(1.0))
		elif event.index == look_touch_id:
			player.call("apply_look_delta", event.relative)


func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	var root := Control.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(root)

	hud_root = Control.new()
	hud_root.name = "GameplayHUD"
	hud_root.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	hud_root.custom_minimum_size = Vector2(260, 92)
	hud_root.size = hud_root.custom_minimum_size
	root.add_child(hud_root)
	var stats_panel := PanelContainer.new()
	stats_panel.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var stats_style := StyleBoxFlat.new()
	stats_style.bg_color = Color(0.035, 0.075, 0.09, 0.78)
	stats_style.border_color = Color(0.25, 0.72, 0.62, 0.72)
	stats_style.set_border_width_all(1)
	stats_style.set_corner_radius_all(10)
	stats_style.content_margin_left = 12
	stats_style.content_margin_right = 12
	stats_style.content_margin_top = 8
	stats_style.content_margin_bottom = 8
	stats_panel.add_theme_stylebox_override("panel", stats_style)
	hud_root.add_child(stats_panel)
	var stats_column := VBoxContainer.new()
	stats_column.add_theme_constant_override("separation", 5)
	stats_panel.add_child(stats_column)
	hud_health_bar = _add_stat_bar(stats_column, "health", Color("#71e0ae"))
	hud_stamina_bar = _add_stat_bar(stats_column, "stamina", Color("#7bc8ff"))
	hud_progress_label = Label.new()
	hud_progress_label.accessibility_name = "Exploration progress"
	hud_progress_label.accessibility_description = "Number of school areas explored"
	hud_progress_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	hud_progress_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hud_progress_label.add_theme_font_size_override("font_size", 13)
	hud_progress_label.add_theme_color_override("font_color", Color("#d9e6e8"))
	var progress_row := HBoxContainer.new()
	progress_row.add_theme_constant_override("separation", 8)
	stats_column.add_child(progress_row)
	var explore_icon := _add_hud_icon(progress_row, UI_ICONS["explore"], "Exploration progress")
	explore_icon.custom_minimum_size = Vector2(16, 16)
	progress_row.add_child(hud_progress_label)

	interrogation_panel = PanelContainer.new()
	interrogation_panel.anchor_left = 0.18
	interrogation_panel.anchor_right = 0.82
	interrogation_panel.anchor_top = 0.25
	interrogation_panel.anchor_bottom = 0.75
	interrogation_panel.visible = false
	root.add_child(interrogation_panel)
	var interrogation_column := VBoxContainer.new()
	interrogation_panel.add_child(interrogation_column)
	interrogation_question = Label.new()
	interrogation_question.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	interrogation_question.add_theme_font_size_override("font_size", 24)
	interrogation_column.add_child(interrogation_question)
	interrogation_options = VBoxContainer.new()
	interrogation_column.add_child(interrogation_options)

	fight_panel = PanelContainer.new()
	fight_panel.anchor_left = 0.2
	fight_panel.anchor_right = 0.8
	fight_panel.anchor_top = 0.2
	fight_panel.anchor_bottom = 0.8
	fight_panel.visible = false
	root.add_child(fight_panel)
	var fight_column := VBoxContainer.new()
	fight_panel.add_child(fight_column)
	var fight_title := Label.new()
	fight_title.text = "Choose a fight opponent"
	fight_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	fight_title.add_theme_font_size_override("font_size", 28)
	fight_column.add_child(fight_title)
	fight_options = VBoxContainer.new()
	fight_column.add_child(fight_options)
	var cancel_button := Button.new()
	cancel_button.text = "Cancel"
	cancel_button.pressed.connect(_close_fight_menu)
	fight_column.add_child(cancel_button)

	fight_hud_label = Label.new()
	fight_hud_label.anchor_left = 0.55
	fight_hud_label.anchor_right = 0.98
	fight_hud_label.anchor_top = 0.12
	fight_hud_label.anchor_bottom = 0.22
	fight_hud_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	fight_hud_label.add_theme_font_size_override("font_size", 22)
	fight_hud_label.visible = false
	root.add_child(fight_hud_label)

	touch_hud = Control.new()
	touch_hud.name = "TouchHUD"
	touch_hud.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	touch_hud.custom_minimum_size = Vector2(302, 226)
	touch_hud.size = touch_hud.custom_minimum_size
	root.add_child(touch_hud)
	var action_backing := Panel.new()
	action_backing.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	action_backing.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var backing_style := StyleBoxFlat.new()
	backing_style.bg_color = Color(0.025, 0.055, 0.07, 0.52)
	backing_style.border_color = Color(0.22, 0.58, 0.54, 0.36)
	backing_style.set_border_width_all(1)
	backing_style.set_corner_radius_all(19)
	action_backing.add_theme_stylebox_override("panel", backing_style)
	touch_hud.add_child(action_backing)
	camera_mode_button = _add_action_button(
		touch_hud, "camera", "Camera view · change view mode", 0, 0,
		func() -> void: player.call("toggle_camera_mode")
	)
	_add_action_button(
		touch_hud, "interact", "Interact", 1, 0,
		func() -> void: player.emit_signal("interact_requested")
	)
	fight_menu_button = _add_action_button(touch_hud, "fight", "Choose a fight opponent", 2, 0, _open_fight_menu)
	_add_action_button(touch_hud, "menu", "Pause and settings", 3, 0, _open_pause_menu)
	_add_action_button(touch_hud, "dodge", "Dodge", 0, 1, func() -> void: player.call("dodge"))
	_add_action_button(touch_hud, "heavy", "Heavy attack", 1, 1, func() -> void: player.call("request_heavy_attack"))
	_add_action_button(
		touch_hud, "attack", "Attack", 2, 1,
		func() -> void: player.emit_signal("attack_requested")
	)
	_add_action_button(
		touch_hud, "block", "Block", 3, 1,
		func() -> void: player.call("set_blocking", true),
		func() -> void: player.call("set_blocking", false)
	)
	_add_action_button(
		touch_hud, "crouch", "Crouch", 1, 2,
		func() -> void: player.call("set_crouching", true),
		func() -> void: player.call("set_crouching", false)
	)
	_add_action_button(
		touch_hud, "sprint", "Sprint", 2, 2,
		func() -> void: player.call("set_sprinting", true),
		func() -> void: player.call("set_sprinting", false)
	)


func _on_camera_mode_changed(mode: String) -> void:
	if is_instance_valid(camera_mode_button):
		camera_mode_button.tooltip_text = "Camera view · currently %s · tap to change" % mode
		camera_mode_button.accessibility_description = "Currently %s. Activate to change camera view." % mode


func _add_stat_bar(parent: Control, icon_name: String, color: Color) -> ProgressBar:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	parent.add_child(row)
	var stat_icon := _add_hud_icon(row, UI_ICONS[icon_name], "%s level" % icon_name.capitalize())
	stat_icon.custom_minimum_size = Vector2(18, 18)
	stat_icon.modulate = color
	var bar := ProgressBar.new()
	bar.accessibility_name = icon_name.capitalize()
	bar.accessibility_description = "%s level" % icon_name.capitalize()
	bar.tooltip_text = "%s level" % icon_name.capitalize()
	bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bar.custom_minimum_size.y = 12
	bar.show_percentage = false
	bar.add_theme_stylebox_override("background", _bar_style(Color("#18272d")))
	bar.add_theme_stylebox_override("fill", _bar_style(color))
	row.add_child(bar)
	return bar


func _add_hud_icon(parent: Control, texture: Texture2D, description: String) -> TextureRect:
	var icon := TextureRect.new()
	icon.texture = texture
	icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	icon.tooltip_text = description
	parent.add_child(icon)
	return icon


func _bar_style(color: Color) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = color
	style.set_corner_radius_all(6)
	return style


func _add_action_button(
	parent: Control,
	icon_name: String,
	description: String,
	column: int,
	row: int,
	on_down: Callable,
	on_up: Callable = Callable()
) -> Button:
	var button := Button.new()
	button.name = "Action%d%d" % [row, column]
	button.accessibility_name = description
	button.accessibility_description = description
	button.tooltip_text = description
	button.focus_mode = Control.FOCUS_ALL
	button.icon = UI_ICONS[icon_name]
	button.add_theme_constant_override("icon_max_width", 32)
	button.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
	button.position = Vector2(9 + column * 70, 8 + row * 70)
	button.custom_minimum_size = Vector2(64, 64)
	button.size = button.custom_minimum_size
	var normal_style := StyleBoxFlat.new()
	normal_style.bg_color = Color(0.045, 0.11, 0.13, 0.88)
	normal_style.border_color = Color(0.3, 0.76, 0.67, 0.68)
	normal_style.set_border_width_all(1)
	normal_style.set_corner_radius_all(16)
	normal_style.shadow_color = Color(0, 0, 0, 0.22)
	normal_style.shadow_size = 3
	button.add_theme_stylebox_override("normal", normal_style)
	var hover_style := normal_style.duplicate() as StyleBoxFlat
	hover_style.bg_color = Color(0.13, 0.31, 0.31, 0.95)
	hover_style.border_color = Color("#83f2ce")
	button.add_theme_stylebox_override("hover", hover_style)
	button.add_theme_stylebox_override("focus", hover_style)
	var pressed_style := StyleBoxFlat.new()
	pressed_style.bg_color = Color("#65d9b5")
	pressed_style.border_color = Color("#b3ffe8")
	pressed_style.set_border_width_all(2)
	pressed_style.set_corner_radius_all(16)
	button.add_theme_stylebox_override("pressed", pressed_style)
	parent.add_child(button)
	if on_up.is_valid():
		button.button_down.connect(on_down)
		button.button_up.connect(on_up)
	else:
		button.pressed.connect(on_down)
	return button


func _open_fight_menu() -> void:
	if is_interrogating or fight_mode:
		return
	audio_manager.call("play_sfx", &"menu_open")
	for child in fight_options.get_children():
		child.queue_free()
	var opponent_configs: Dictionary = map_data.get("fightOpponents", {})
	for opponent_id in opponent_configs:
		var config: Dictionary = opponent_configs[opponent_id]
		var button := Button.new()
		button.text = "%s — %s" % [config.get("name", opponent_id), config.get("title", "")]
		button.pressed.connect(_start_fight.bind(str(opponent_id)))
		fight_options.add_child(button)
	fight_panel.visible = true
	player.set_physics_process(false)


func _close_fight_menu() -> void:
	if fight_panel != null:
		fight_panel.visible = false
	if not fight_mode and is_instance_valid(player):
		player.set_physics_process(true)


func _start_fight(opponent_id: String) -> void:
	var opponent_configs: Dictionary = map_data.get("fightOpponents", {})
	if not opponent_configs.has(opponent_id):
		_close_fight_menu()
		audio_manager.call("play_sfx", &"menu_cancel")
		return
	_close_fight_menu()
	audio_manager.call("play_sfx", &"menu_confirm")
	fight_mode = true
	fight_menu_button.visible = false
	player.set_physics_process(true)
	player.call("restore_health")
	var arena: Dictionary = map_data.get("fightArena", {})
	var player_spawn: Dictionary = arena.get("playerSpawn", {"x": -5.0, "z": 6.2})
	var enemy_spawn: Dictionary = arena.get("teacherSpawn", {"x": -5.0, "z": -1.4})
	player.global_position = Vector3(float(player_spawn.get("x", -5.0)), 1.0, float(player_spawn.get("z", 6.2)))
	player.velocity = Vector3.ZERO
	for teacher in get_tree().get_nodes_in_group("native_teacher"):
		teacher.visible = false
		teacher.set_physics_process(false)

	var opponent: Node3D = FIGHT_OPPONENT_SCRIPT.new()
	add_child(opponent)
	opponent.global_position = Vector3(float(enemy_spawn.get("x", -5.0)), 0.0, float(enemy_spawn.get("z", -1.4)))
	opponent.call("configure", opponent_configs[opponent_id], player)
	opponent.connect("attack_requested", _on_fight_opponent_attack)
	opponent.connect("defeated", _on_fight_opponent_defeated)
	fight_opponent = opponent
	fight_hud_label.visible = true
	_update_fight_hud()


func _on_fight_opponent_attack(damage: int) -> void:
	if not fight_mode:
		return
	audio_manager.call("play_sfx", &"hit")
	player.call("receive_damage", damage)
	_update_fight_hud()
	if int(player.get("health")) <= 0:
		_finish_fight(false, str(fight_opponent.get("opponent_name")))


func _on_fight_opponent_defeated(opponent_name: String) -> void:
	_finish_fight(true, opponent_name)


func _finish_fight(won: bool, _opponent_name: String) -> void:
	if not fight_mode:
		return
	fight_mode = false
	fight_hud_label.visible = false
	fight_menu_button.visible = true
	if is_instance_valid(fight_opponent) and not fight_opponent.is_queued_for_deletion():
		fight_opponent.queue_free()
	fight_opponent = null
	for teacher in get_tree().get_nodes_in_group("native_teacher"):
		teacher.visible = true
		teacher.set_physics_process(true)
	player.set_physics_process(true)
	player.call("restore_health")
	var spawn: Dictionary = map_data.get("playerSpawn", {"x": -30.5, "z": 3.8})
	player.global_position = Vector3(float(spawn.get("x", -30.5)), 1.0, float(spawn.get("z", 3.8)))
	player.velocity = Vector3.ZERO
	audio_manager.call("play_sfx", &"menu_confirm" if won else &"menu_cancel")


func _update_fight_hud() -> void:
	if fight_hud_label == null or not fight_mode or not is_instance_valid(fight_opponent):
		return
	fight_hud_label.text = "%s  HP %d/%d\nYou  HP %d/%d  Stamina %d%%" % [
		str(fight_opponent.get("opponent_name")),
		int(fight_opponent.get("health")),
		int(fight_opponent.get("max_health")),
		int(player.get("health")),
		int(player.get("max_health")),
		roundi(float(player.get("stamina"))),
	]


func _on_player_stats_changed(_current: float = 0.0, _maximum: float = 0.0) -> void:
	_update_fight_hud()


func _update_exploration() -> void:
	var player_position := Vector2(player.global_position.x, player.global_position.z)
	for zone: Dictionary in zone_targets:
		var zone_name: String = zone["name"]
		if not explored_zones.has(zone_name) and player_position.distance_to(zone["position"]) < 7.0:
			explored_zones[zone_name] = true
			if explored_zones.size() == zone_targets.size():
				audio_manager.call("play_sfx", &"menu_confirm")


func _update_pickups() -> void:
	for pickup in get_tree().get_nodes_in_group("native_pickup"):
		if not is_instance_valid(pickup):
			continue
		if player.global_position.distance_to(pickup.global_position) < 1.5:
			_collect_pickup(pickup)


func _collect_pickup(pickup: Node) -> void:
	var definition: Dictionary = pickup.get_meta("native_def", {})
	match str(definition.get("kind", "")):
		"key":
			keys_collected += 1
		"samosa":
			samosas_collected += 1
		"tiffin":
			tiffins_collected += 1
	audio_manager.call("play_sfx", &"pickup")
	pickup.queue_free()


func _on_interact_requested() -> void:
	var nearest: Node3D
	var nearest_distance := 2.4
	for group_name in ["native_door", "native_locker", "native_seat", "native_pickup"]:
		for candidate in get_tree().get_nodes_in_group(group_name):
			if not candidate is Node3D or not is_instance_valid(candidate):
				continue
			var distance := player.global_position.distance_to(candidate.global_position)
			if distance < nearest_distance:
				nearest = candidate
				nearest_distance = distance
	if nearest == null:
		return
	if nearest.is_in_group("native_door"):
		if nearest.has_method("toggle_door"):
			nearest.call("toggle_door")
		else:
			nearest.visible = not nearest.visible
			var collision := nearest.get_node_or_null("CollisionShape3D")
			if collision is CollisionShape3D:
				collision.set_deferred("disabled", not nearest.visible)
		audio_manager.call("play_sfx", &"interaction")
		return
	if nearest.is_in_group("native_locker"):
		hidden_in_locker = not hidden_in_locker
		player.set_meta("hidden_in_locker", hidden_in_locker)
		player.call("set_hidden", hidden_in_locker)
		audio_manager.call("play_sfx", &"interaction")
		return
	if nearest.is_in_group("native_seat"):
		if bool(player.get("is_sitting")):
			player.call("stand_up")
		else:
			var seat_definition: Dictionary = nearest.get_meta("native_def", {})
			player.call("sit_at", nearest.global_position, float(seat_definition.get("faceYaw", 0.0)))
		audio_manager.call("play_sfx", &"interaction")
		return
	if nearest.has_method("interact"):
		nearest.call("interact", player)
		audio_manager.call("play_sfx", &"interaction")
	elif nearest.is_in_group("native_pickup"):
		_collect_pickup(nearest)


func _on_attack_requested() -> void:
	audio_manager.call("play_sfx", &"attack")
	if fight_mode and is_instance_valid(fight_opponent):
		fight_opponent.call("take_damage", 12)
		_update_fight_hud()
		return
	_damage_nearest_teacher(35)


func _on_heavy_attack_requested() -> void:
	audio_manager.call("play_sfx", &"heavy_attack")
	if fight_mode and is_instance_valid(fight_opponent):
		fight_opponent.call("take_damage", 24)
		_update_fight_hud()
		return
	_damage_nearest_teacher(55)


func _damage_nearest_teacher(damage: int) -> void:
	var nearest: Node3D
	var nearest_distance := 2.5
	for teacher in get_tree().get_nodes_in_group("native_teacher"):
		if not teacher is Node3D:
			continue
		var distance := player.global_position.distance_to(teacher.global_position)
		if distance < nearest_distance:
			nearest = teacher
			nearest_distance = distance
	if nearest == null:
		return
	elif nearest.has_method("take_damage"):
		nearest.call("take_damage", damage)
		audio_manager.call("play_sfx", &"hit")
	else:
		return


func _on_teacher_caught(teacher_name: String) -> void:
	if is_interrogating or fight_mode:
		return
	var interrogation: Dictionary
	for candidate: Dictionary in map_data.get("interrogations", []):
		if str(candidate.get("teacherName", "")) == teacher_name:
			interrogation = candidate
			break
	if interrogation.is_empty():
		audio_manager.call("play_sfx", &"hit")
		return

	is_interrogating = true
	audio_manager.call("play_sfx", &"menu_open")
	player.set_physics_process(false)
	for teacher in get_tree().get_nodes_in_group("native_teacher"):
		teacher.set_physics_process(false)
	interrogation_question.text = teacher_name + "\n" + str(interrogation.get("question", "Why are you outside class?"))
	for child in interrogation_options.get_children():
		child.queue_free()
	for option: Dictionary in interrogation.get("options", []):
		var button := Button.new()
		button.text = str(option.get("text", ""))
		button.add_theme_font_size_override("font_size", 20)
		button.pressed.connect(_answer_excuse.bind(option))
		interrogation_options.add_child(button)
	interrogation_panel.visible = true


func _answer_excuse(option: Dictionary) -> void:
	if bool(option.get("isValid", false)):
		audio_manager.call("play_sfx", &"menu_confirm")
	else:
		strikes += 1
		audio_manager.call("play_sfx", &"menu_cancel")
		var spawn: Dictionary = map_data.get("playerSpawn", {"x": -30.5, "z": 3.8})
		player.global_position = Vector3(float(spawn.get("x", -30.5)), 1.0, float(spawn.get("z", 3.8)))
		player.velocity = Vector3.ZERO
		hidden_in_locker = false
		player.set_meta("hidden_in_locker", false)
		player.call("set_hidden", false)

	if strikes >= 3:
		interrogation_question.text = "Three strikes. Game over!"
		for child in interrogation_options.get_children():
			child.queue_free()
		var restart_button := Button.new()
		restart_button.text = "Restart"
		restart_button.pressed.connect(func() -> void: get_tree().reload_current_scene())
		interrogation_options.add_child(restart_button)
		return

	interrogation_panel.visible = false
	is_interrogating = false
	player.set_physics_process(true)
	for teacher in get_tree().get_nodes_in_group("native_teacher"):
		teacher.set_physics_process(true)
