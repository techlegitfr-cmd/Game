extends SceneTree


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var packed_scene := load("res://scenes/main.tscn") as PackedScene
	if packed_scene == null:
		push_error("Native main scene could not be loaded.")
		quit(1)
		return

	var game := packed_scene.instantiate()
	root.add_child(game)
	await process_frame

	var settings_menu: CanvasLayer = game.get("settings_menu")
	if settings_menu == null or not settings_menu.visible:
		push_error("The native main menu did not open.")
		quit(1)
		return
	var original_settings: Dictionary = settings_menu.call("get_settings")
	settings_menu.call(
		"set_settings",
		{
			"look_sensitivity": 1.5,
			"hud_visible": false,
			"touch_enabled": false,
		}
	)
	var player: Node = game.get_node("Player")
	if not is_equal_approx(float(player.get("look_sensitivity")), 0.0045):
		push_error("Look sensitivity settings were not applied to the player.")
		quit(1)
		return
	var camera_arm := player.get_node("CameraRig/CameraSpringArm") as SpringArm3D
	if camera_arm == null or not is_equal_approx(camera_arm.spring_length, 3.8):
		push_error("Third-person camera spring arm was not configured.")
		quit(1)
		return
	var camera_rig: Node3D = player.get_node("CameraRig")
	var camera_button := game.get("camera_mode_button") as Button
	var player_body := player as CharacterBody3D
	var icon_path := str(ProjectSettings.get_setting("application/config/icon", ""))
	var icon := Image.load_from_file(ProjectSettings.globalize_path(icon_path))
	if icon == null or icon.get_width() < 256 or icon.get_height() < 256:
		push_error("The native app icon is missing or invalid.")
		quit(1)
		return
	if bool(game.get("hud_root").visible):
		push_error("The HUD visibility setting was not applied.")
		quit(1)
		return
	settings_menu.call("set_settings", original_settings)
	settings_menu.call("_on_start_pressed")
	if not bool(game.get("game_running")) or bool(settings_menu.get("_root").visible):
		push_error("The main menu did not start native gameplay.")
		quit(1)
		return
	if game.get("audio_manager") == null:
		push_error("The native audio manager was not initialized.")
		quit(1)
		return
	var classroom_door_definitions: Array = []
	for door_definition: Dictionary in game.get("map_data").get("doors", []):
		if not bool(door_definition.get("classroomDoor", false)):
			continue
		classroom_door_definitions.append(door_definition)
		var door_node := game.get_node_or_null(str(door_definition.get("id", ""))) as Node3D
		if door_node == null or not door_node.has_method("toggle_door"):
			push_error("A classroom door was not built with its hinge controller.")
			quit(1)
			return
		door_node.call("toggle_door")
	if classroom_door_definitions.size() != 18:
		push_error("The school map does not contain two classroom doors per room.")
		quit(1)
		return
	await create_timer(0.35).timeout
	for door_definition: Dictionary in classroom_door_definitions:
		var door_node := game.get_node(str(door_definition.get("id", ""))) as Node3D
		var hinge := door_node.get_node("Hinge") as Node3D
		var collision := door_node.get_node("Hinge/Leaf/CollisionShape3D") as CollisionShape3D
		var expected_direction := -float(door_definition.get("inwardX", -1)) * float(door_definition.get("hingeSide", -1))
		if (
			not is_equal_approx(hinge.rotation.y, deg_to_rad(90.0) * expected_direction)
			or not collision.disabled
		):
			push_error("A classroom door did not open inward or clear its collision.")
			quit(1)
			return
		door_node.call("toggle_door")
	await create_timer(0.35).timeout
	for door_definition: Dictionary in classroom_door_definitions:
		var door_node := game.get_node(str(door_definition.get("id", ""))) as Node3D
		var hinge := door_node.get_node("Hinge") as Node3D
		var collision := door_node.get_node("Hinge/Leaf/CollisionShape3D") as CollisionShape3D
		if not is_zero_approx(hinge.rotation.y) or collision.disabled:
			push_error("A classroom door did not close and restore collision.")
			quit(1)
			return
	var camera := player.get_node("CameraRig/CameraSpringArm/Camera3D") as Camera3D
	await physics_frame
	var player_forward: Vector3 = -player_body.global_basis.z.normalized()
	var camera_forward := -camera.global_basis.z.normalized()
	if (
		str(player.call("get_camera_mode_name")) != "3RD"
		or camera.global_position.distance_to(player.global_position) < 3.4
		or player_forward.dot(camera_forward) < 0.99
	):
		push_error(
			"Third-person camera transform is invalid (position=%s, distance=%.3f, forward_dot=%.3f)." % [
				camera.global_position,
				camera.global_position.distance_to(player.global_position),
				player_forward.dot(camera_forward),
			]
		)
		quit(1)
		return
	var player_yaw: float = player.rotation.y
	player.call("toggle_camera_mode")
	await physics_frame
	if (
		str(player.call("get_camera_mode_name")) != "FREE"
		or not camera_button.tooltip_text.contains("FREE")
	):
		push_error("Camera mode did not switch to free view.")
		quit(1)
		return
	player.call("apply_look_delta", Vector2(50.0, 0.0))
	await physics_frame
	camera_forward = -camera.global_basis.z.normalized()
	if (
		not is_equal_approx(player.rotation.y, player_yaw)
		or is_zero_approx(camera_rig.rotation.y)
		or player_forward.dot(camera_forward) > 0.99
	):
		push_error("Free camera look did not orbit the camera independently of player heading.")
		quit(1)
		return
	player.call("toggle_camera_mode")
	await physics_frame
	camera_forward = -camera.global_basis.z.normalized()
	if (
		str(player.call("get_camera_mode_name")) != "FPP"
		or not camera_button.tooltip_text.contains("FPP")
		or not is_equal_approx(camera_arm.spring_length, 0.08)
		or bool(player.get("_avatar").visible)
		or camera.global_position.distance_to(camera_rig.global_position) > 0.15
		or player_forward.dot(camera_forward) < 0.99
	):
		push_error("First-person camera transform, visibility, or heading was incorrect.")
		quit(1)
		return
	player.call("toggle_camera_mode")
	await physics_frame
	camera_forward = -camera.global_basis.z.normalized()
	if (
		str(player.call("get_camera_mode_name")) != "3RD"
		or not camera_button.tooltip_text.contains("3RD")
		or not is_equal_approx(camera_arm.spring_length, 3.8)
		or not bool(player.get("_avatar").visible)
		or player_forward.dot(camera_forward) < 0.99
	):
		push_error("Camera mode did not restore the third-person transform.")
		quit(1)
		return
	var world_floor := game.get_node("WorldFloor/Visual") as MeshInstance3D
	var floor_material := world_floor.material_override as StandardMaterial3D
	if (
		floor_material == null
		or floor_material.albedo_texture == null
		or not floor_material.albedo_color.is_equal_approx(Color("#668653"))
	):
		push_error("The native school ground lost its original color or surface texture.")
		quit(1)
		return
	var solid_wall: Dictionary
	for wall: Dictionary in game.get("map_data").get("walls", []):
		if str(wall.get("kind", "")) == "solid":
			solid_wall = wall
			break
	var wall_node := game.get_node(str(solid_wall.get("id", "")))
	var wall_mesh := wall_node.get_node("Visual") as MeshInstance3D
	var wall_material := wall_mesh.material_override as StandardMaterial3D
	if (
		wall_material == null
		or wall_material.albedo_texture == null
		or not wall_material.albedo_color.is_equal_approx(Color("#d9c9a5"))
	):
		push_error("The school building material did not retain its original palette and texture.")
		quit(1)
		return
	var environments := game.find_children("*", "WorldEnvironment", true, false)
	if environments.is_empty():
		push_error("The original campus environment is missing.")
		quit(1)
		return
	var environment := (environments[0] as WorldEnvironment).environment
	if environment.background_mode != Environment.BG_COLOR or environment.background_color != Color("#8fb7d8"):
		push_error("The original campus sky color or lighting setup was not preserved.")
		quit(1)
		return

	var expectations := {
		"native_teacher": 7,
		"native_student": 9,
		"native_seat": 270,
		"native_pickup": 17,
	}
	for group_name: String in expectations:
		var actual := get_nodes_in_group(group_name).size()
		if actual != expectations[group_name]:
			push_error("%s count was %d, expected %d." % [group_name, actual, expectations[group_name]])
			quit(1)
			return

	var animation_players := player.find_children("*", "AnimationPlayer", true, false)
	if animation_players.is_empty():
		push_error("Player avatar animations were not imported.")
		quit(1)
		return
	var avatar: Node3D = player.get("_avatar")
	if avatar == null or avatar.find_children("*", "MeshInstance3D", true, false).is_empty():
		push_error("Player avatar did not load a fitted character mesh.")
		quit(1)
		return
	var player_animation := player.get("_animation_player") as AnimationPlayer
	if (
		not _has_stable_avatar_setup(avatar, player_animation)
		or avatar.position.y < 0.0
		or avatar.position.y > 1.8
	):
		push_error("Player avatar did not load with a stable fitted mesh, floor offset, and animation.")
		quit(1)
		return
	for required_animation in ["idle", "walk", "run", "sit"]:
		if str(player.call("_find_animation", required_animation)).is_empty():
			push_error("Player avatar is missing the %s animation." % required_animation)
			quit(1)
			return
	for animation_case in [
		[0.0, false, false, "idle"],
		[1.0, false, false, "walk"],
		[3.0, true, false, "run"],
		[0.0, false, true, "sit"],
	]:
		player.call(
			"_update_avatar_animation",
			animation_case[0],
			animation_case[1],
			animation_case[2]
		)
		if str(player.get("_current_animation")) != str(player.call("_find_animation", animation_case[3])):
			push_error("Player avatar selected the wrong %s animation." % animation_case[3])
			quit(1)
			return
	var model_root := avatar.get_child(0) as Node3D
	var model_root_start := model_root.position
	player_body.global_position = Vector3(0.0, 1.0, 40.0)
	player_body.velocity = Vector3.ZERO
	for _frame in range(12):
		await physics_frame
	var walking_start: Vector3 = player_body.global_position
	player.call("set_move_axis", Vector2(1.0, 0.0))
	for _frame in range(36):
		await physics_frame
	player.call("set_move_axis", Vector2.ZERO)
	await physics_frame
	var model_root_end := model_root.position
	if (
		player_body.global_position.distance_to(walking_start) < 0.5
		or absf(model_root_end.x - model_root_start.x) > 0.03
		or absf(model_root_end.z - model_root_start.z) > 0.03
		or str(player.get("_current_animation")) != str(player.call("_find_animation", "walk"))
	):
		push_error(
			"Walking failed (player_delta=%s, avatar_delta=%s, animation=%s, velocity=%s)." % [
				player_body.global_position - walking_start,
				model_root_end - model_root_start,
				player.get("_current_animation"),
				player_body.velocity,
			]
		)
		quit(1)
		return

	var seat: Node3D = get_nodes_in_group("native_seat")[0]
	var classmate: Node3D = get_nodes_in_group("native_student")[0]
	var classmate_animation_players := classmate.find_children("*", "AnimationPlayer", true, false)
	var classmate_is_sitting := false
	for classmate_animation in classmate_animation_players:
		var animation_player := classmate_animation as AnimationPlayer
		if animation_player.is_playing() and str(animation_player.current_animation).to_lower().contains("sit"):
			classmate_is_sitting = true
			break
	if classmate_animation_players.is_empty() or not classmate_is_sitting:
		push_error("Classmate sitting animations were not playing.")
		quit(1)
		return
	player.call("sit_at", seat.global_position, 0.0)
	if not bool(player.get("is_sitting")):
		push_error("Player could not sit on a classroom seat.")
		quit(1)
		return
	player.call("stand_up")

	var teacher: Node = get_nodes_in_group("native_teacher")[0]
	var teacher_animation_players := teacher.find_children("*", "AnimationPlayer", true, false)
	if teacher_animation_players.is_empty():
		push_error("Teacher character model animations were not loaded.")
		quit(1)
		return
	var teacher_visual := teacher.get_node("TeacherVisual/CharacterModel") as Node3D
	if not _has_stable_avatar_setup(teacher_visual, teacher_animation_players[0] as AnimationPlayer):
		push_error("Teacher avatar mesh, bind scale, or active animation was invalid.")
		quit(1)
		return
	var original_health := int(teacher.get("health"))
	teacher.call("take_damage", 10)
	if int(teacher.get("health")) != original_health - 10:
		push_error("Teacher damage was not applied.")
		quit(1)
		return

	var map_data: Dictionary = game.get("map_data")
	var interrogations: Array = map_data.get("interrogations", [])
	if interrogations.size() != 7 or interrogations[0].get("options", []).size() != 4:
		push_error("Teacher interrogation prompts or excuse choices are missing.")
		quit(1)
		return
	game.call("_on_teacher_caught", str(interrogations[0].get("teacherName", "")))
	if not bool(game.get("is_interrogating")) or not game.get("interrogation_panel").visible:
		push_error("Teacher catch did not open the native interrogation panel.")
		quit(1)
		return
	game.call("_answer_excuse", interrogations[0]["options"].filter(func(option: Dictionary) -> bool: return bool(option.get("isValid", false)))[0])
	if bool(game.get("is_interrogating")):
		push_error("A valid excuse did not resume gameplay.")
		quit(1)
		return

	for opponent_id in ["sports", "maths", "principal"]:
		game.call("_start_fight", opponent_id)
		if not bool(game.get("fight_mode")):
			push_error("Fight mode did not start for %s." % opponent_id)
			quit(1)
			return
		var opponent: Node = game.get("fight_opponent")
		var opponent_animation_players := opponent.find_children("*", "AnimationPlayer", true, false)
		if opponent_animation_players.is_empty():
			push_error("Fight character model animations were not loaded for %s." % opponent_id)
			quit(1)
			return
		if not opponent.find_children("*", "Label3D", true, false).is_empty():
			push_error("Fight opponents must not display floating caption text.")
			quit(1)
			return
		var opponent_visual := opponent.get_node("OpponentVisual/CharacterModel") as Node3D
		if not _has_stable_avatar_setup(
			opponent_visual, opponent_animation_players[0] as AnimationPlayer
		):
			push_error("Fight avatar mesh, bind scale, or active animation was invalid for %s." % opponent_id)
			quit(1)
			return
		var config: Dictionary = map_data["fightOpponents"][opponent_id]
		if int(opponent.get("max_health")) != int(config.get("maxHp")):
			push_error("Native opponent stats did not load for %s." % opponent_id)
			quit(1)
			return
		if opponent_id == "sports":
			var opponent_health := int(opponent.get("health"))
			game.call("_on_attack_requested")
			if int(opponent.get("health")) >= opponent_health:
				push_error("Player attack did not damage the fight opponent.")
				quit(1)
				return
			var stamina_before := float(player.get("stamina"))
			player.call("request_heavy_attack")
			if int(opponent.get("health")) >= opponent_health - 12 or float(player.get("stamina")) >= stamina_before:
				push_error("Heavy attacks must damage opponents and spend stamina.")
				quit(1)
				return
		game.call("_finish_fight", true, str(opponent.get("opponent_name")))

	var player_health := int(player.get("health"))
	player.call("set_blocking", true)
	player.call("receive_damage", 20)
	if int(player.get("health")) != player_health - 5:
		push_error("Blocking did not reduce incoming damage.")
		quit(1)
		return
	player.call("set_blocking", false)
	player.call("restore_health")
	player.call("dodge")
	player_health = int(player.get("health"))
	player.call("receive_damage", 20)
	if int(player.get("health")) != player_health:
		push_error("Dodging did not avoid incoming damage.")
		quit(1)
		return

	var invalid_options: Array = interrogations[0]["options"].filter(
		func(option: Dictionary) -> bool: return not bool(option.get("isValid", false))
	)
	for _strike in range(3):
		game.call("_on_teacher_caught", str(interrogations[0].get("teacherName", "")))
		game.call("_answer_excuse", invalid_options[0])
	if int(game.get("strikes")) != 3 or not bool(game.get("is_interrogating")):
		push_error("Three invalid excuses did not end the native game.")
		quit(1)
		return

	game.get("audio_manager").call("stop_all")
	game.queue_free()
	await process_frame
	await process_frame
	await create_timer(0.25).timeout
	print("Native game smoke test passed: world, player, teachers, classmates, seats, and pickups loaded.")
	quit()


func _has_stable_avatar_setup(visual: Node3D, animation_player: AnimationPlayer) -> bool:
	if (
		visual == null
		or animation_player == null
		or is_nan(visual.scale.x)
		or is_inf(visual.scale.x)
		or is_nan(visual.scale.y)
		or is_inf(visual.scale.y)
		or is_nan(visual.scale.z)
		or is_inf(visual.scale.z)
		or visual.scale.x <= 0.0
		or not is_equal_approx(visual.scale.x, visual.scale.y)
		or not is_equal_approx(visual.scale.x, visual.scale.z)
	):
		return false
	var meshes := visual.find_children("*", "MeshInstance3D", true, false)
	if meshes.is_empty():
		return false
	for mesh_node in meshes:
		if (mesh_node as MeshInstance3D).mesh == null:
			return false
	var animation_name := animation_player.current_animation
	return (
		animation_player.is_playing()
		and not animation_name.is_empty()
		and animation_player.get_animation(animation_name) != null
	)
