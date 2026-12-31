extends Node3D

const PLAYER_SCENE = preload("res://scenes/player.tscn")
const TEACHER_CONTROLLER = preload("res://scripts/teacher_controller.gd")
const FIGHT_OPPONENT_SCRIPT = preload("res://scripts/fight_opponent.gd")
const WORLD_BUILDER = preload("res://scripts/world_builder.gd")

var map_data: Dictionary = {}
var player: CharacterBody3D
var hud_label: Label
var message_label: Label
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
var last_message_time := 0.0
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

	for teacher_config: Dictionary in map_data.get("teachers", []):
		var teacher: Node3D = TEACHER_CONTROLLER.new()
		add_child(teacher)
		teacher.call("configure", teacher_config, player)
		teacher.connect("caught", _on_teacher_caught)

	_build_hud()
	_show_message("Explore the school. Avoid the teachers!", 5.0)


func _process(delta: float) -> void:
	if player == null:
		return
	_update_exploration()
	_update_pickups()
	if not escaped and explored_zones.size() == zone_targets.size():
		var distance_to_gate := Vector2(player.global_position.x, player.global_position.z).distance_to(Vector2(0.0, -41.0))
		if distance_to_gate < 3.0:
			escaped = true
			_show_message("You escaped the school!", 8.0)
			player.set_physics_process(false)
	if hud_label != null:
		hud_label.text = "HP %d/%d  Stamina %d%%\nZones: %d/%d   Keys: %d   Samosas: %d   Tiffins: %d   Strikes: %d/3" % [
			int(player.get("health")),
			int(player.get("max_health")),
			roundi(float(player.get("stamina"))),
			explored_zones.size(),
			zone_targets.size(),
			keys_collected,
			samosas_collected,
			tiffins_collected,
			strikes,
		]
	if fight_mode:
		_update_fight_hud()
	if last_message_time > 0.0:
		last_message_time -= delta
		if last_message_time <= 0.0 and message_label != null:
			message_label.text = ""


func _unhandled_input(event: InputEvent) -> void:
	if player == null:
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

	hud_label = Label.new()
	hud_label.position = Vector2(22, 18)
	hud_label.add_theme_font_size_override("font_size", 24)
	root.add_child(hud_label)

	message_label = Label.new()
	message_label.anchor_left = 0.2
	message_label.anchor_right = 0.8
	message_label.anchor_top = 0.08
	message_label.anchor_bottom = 0.18
	message_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	message_label.add_theme_font_size_override("font_size", 30)
	root.add_child(message_label)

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

	_add_action_button(root, "LOOK", 0.77, 0.74, func() -> void: player.call("toggle_camera_mode"))
	_add_action_button(root, "RUN", 0.88, 0.74, func() -> void: player.call("set_sprinting", true), func() -> void: player.call("set_sprinting", false))
	_add_action_button(root, "CROUCH", 0.77, 0.86, func() -> void: player.call("set_crouching", true), func() -> void: player.call("set_crouching", false))
	_add_action_button(root, "USE", 0.88, 0.86, func() -> void: player.emit_signal("interact_requested"))
	_add_action_button(root, "HIT", 0.66, 0.86, func() -> void: player.emit_signal("attack_requested"))
	_add_action_button(root, "HEAVY", 0.66, 0.74, func() -> void: player.call("request_heavy_attack"))
	_add_action_button(root, "DODGE", 0.55, 0.74, func() -> void: player.call("dodge"))
	_add_action_button(root, "BLOCK", 0.55, 0.86, func() -> void: player.call("set_blocking", true), func() -> void: player.call("set_blocking", false))
	fight_menu_button = _add_action_button(root, "FIGHT", 0.88, 0.2, _open_fight_menu)


func _add_action_button(
	parent: Control,
	label: String,
	left: float,
	top: float,
	on_down: Callable,
	on_up: Callable = Callable()
) -> Button:
	var button := Button.new()
	button.text = label
	button.anchor_left = left
	button.anchor_right = left + 0.1
	button.anchor_top = top
	button.anchor_bottom = top + 0.11
	button.add_theme_font_size_override("font_size", 19)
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
		_show_message("That opponent is unavailable.", 2.0)
		return
	_close_fight_menu()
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
	player.call("receive_damage", damage)
	_update_fight_hud()
	if int(player.get("health")) <= 0:
		_finish_fight(false, str(fight_opponent.get("opponent_name")))


func _on_fight_opponent_defeated(opponent_name: String) -> void:
	_finish_fight(true, opponent_name)


func _finish_fight(won: bool, opponent_name: String) -> void:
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
	_show_message(
		("%s defeated! You win." if won else "%s won the fight. Try again.") % opponent_name,
		4.0
	)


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
			_show_message("Discovered: " + zone_name, 2.5)
			if explored_zones.size() == zone_targets.size():
				_show_message("Every area explored! Find the exit.", 5.0)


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
			_show_message("Picked up a key.", 2.0)
		"samosa":
			samosas_collected += 1
			_show_message("Picked up a samosa.", 2.0)
		"tiffin":
			tiffins_collected += 1
			_show_message("Picked up a tiffin.", 2.0)
		_:
			_show_message("Picked up an item.", 2.0)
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
		_show_message("Nothing nearby to use.", 1.5)
		return
	if nearest.is_in_group("native_door"):
		nearest.visible = not nearest.visible
		var collision := nearest.get_node_or_null("CollisionShape3D")
		if collision is CollisionShape3D:
			collision.set_deferred("disabled", not nearest.visible)
		_show_message("Door " + ("opened." if nearest.visible else "closed."), 1.5)
		return
	if nearest.is_in_group("native_locker"):
		hidden_in_locker = not hidden_in_locker
		player.set_meta("hidden_in_locker", hidden_in_locker)
		player.call("set_hidden", hidden_in_locker)
		_show_message("Hidden in locker." if hidden_in_locker else "Left the locker.", 2.0)
		return
	if nearest.is_in_group("native_seat"):
		if bool(player.get("is_sitting")):
			player.call("stand_up")
			_show_message("You stood up.", 1.5)
		else:
			var seat_definition: Dictionary = nearest.get_meta("native_def", {})
			player.call("sit_at", nearest.global_position, float(seat_definition.get("faceYaw", 0.0)))
			_show_message("You sat down. Move to stand up.", 2.0)
		return
	if nearest.has_method("interact"):
		nearest.call("interact", player)
		_show_message("Used " + str(nearest.get_meta("native_def", {}).get("label", "object")) + ".", 2.0)
	elif nearest.is_in_group("native_pickup"):
		_collect_pickup(nearest)
	else:
		_show_message("This item is not available yet.", 2.0)


func _on_attack_requested() -> void:
	if fight_mode and is_instance_valid(fight_opponent):
		fight_opponent.call("take_damage", 12)
		_update_fight_hud()
		return
	_damage_nearest_teacher(35)


func _on_heavy_attack_requested() -> void:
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
		_show_message("Move closer to a teacher to attack.", 1.5)
	elif nearest.has_method("take_damage"):
		nearest.call("take_damage", damage)
		_show_message("You hit " + str(nearest.get("teacher_name")) + ".", 1.5)
	else:
		_show_message("No fight target nearby.", 1.5)


func _on_teacher_caught(teacher_name: String) -> void:
	if is_interrogating or fight_mode:
		return
	var interrogation: Dictionary
	for candidate: Dictionary in map_data.get("interrogations", []):
		if str(candidate.get("teacherName", "")) == teacher_name:
			interrogation = candidate
			break
	if interrogation.is_empty():
		_show_message(teacher_name + " caught you!", 4.0)
		return

	is_interrogating = true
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
		_show_message(str(option.get("reply", "Return to class.")), 3.0)
	else:
		strikes += 1
		_show_message(str(option.get("reply", "That excuse did not work.")), 3.0)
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


func _show_message(message: String, duration: float) -> void:
	if message_label != null:
		message_label.text = message
	last_message_time = duration
