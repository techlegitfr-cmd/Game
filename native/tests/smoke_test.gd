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
	var player_yaw: float = player.rotation.y
	player.call("toggle_camera_mode")
	if str(player.call("get_camera_mode_name")) != "FREE" or camera_button.text != "FREE":
		push_error("Camera mode did not switch to free view.")
		quit(1)
		return
	player.call("apply_look_delta", Vector2(50.0, 0.0))
	if not is_equal_approx(player.rotation.y, player_yaw) or is_zero_approx(camera_rig.rotation.y):
		push_error("Free camera look changed player heading instead of orbiting.")
		quit(1)
		return
	player.call("toggle_camera_mode")
	if (
		str(player.call("get_camera_mode_name")) != "FPP"
		or camera_button.text != "FPP"
		or not is_equal_approx(camera_arm.spring_length, 0.08)
		or bool(player.get("_avatar").visible)
	):
		push_error("First-person camera mode did not hide the avatar and move into the correct view.")
		quit(1)
		return
	player.call("toggle_camera_mode")
	if (
		str(player.call("get_camera_mode_name")) != "3RD"
		or camera_button.text != "3RD"
		or not is_equal_approx(camera_arm.spring_length, 3.8)
		or not bool(player.get("_avatar").visible)
	):
		push_error("Camera mode did not return to third person.")
		quit(1)
		return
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
	var player_fit := _fitted_avatar_metrics(avatar)
	if absf(player_fit.x - 1.8) > 0.05 or absf(player_fit.y) > 0.03:
		push_error("Player avatar did not fit the expected height and floor alignment: %s" % player_fit)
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
	if teacher.find_children("*", "AnimationPlayer", true, false).is_empty():
		push_error("Teacher character model animations were not loaded.")
		quit(1)
		return
	var teacher_fit := _fitted_avatar_metrics(teacher.get_node("TeacherVisual/CharacterModel"))
	if absf(teacher_fit.x - 1.8) > 0.05 or absf(teacher_fit.y) > 0.03:
		push_error("Teacher avatar did not fit the expected height and floor alignment: %s" % teacher_fit)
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
		if opponent.find_children("*", "AnimationPlayer", true, false).is_empty():
			push_error("Fight character model animations were not loaded for %s." % opponent_id)
			quit(1)
			return
		if not opponent.find_children("*", "Label3D", true, false).is_empty():
			push_error("Fight opponents must not display floating caption text.")
			quit(1)
			return
		var opponent_fit := _fitted_avatar_metrics(opponent.get_node("OpponentVisual/CharacterModel"))
		if absf(opponent_fit.x - 1.8) > 0.05 or absf(opponent_fit.y) > 0.03:
			push_error("Fight avatar did not fit the expected height and floor alignment: %s" % opponent_fit)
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


func _fitted_avatar_metrics(visual: Node3D) -> Vector2:
	var lowest := INF
	var highest := -INF
	var to_visual := visual.global_transform.affine_inverse()
	for skeleton_node in visual.find_children("*", "Skeleton3D", true, false):
		var skeleton := skeleton_node as Skeleton3D
		var skeleton_to_visual := to_visual * skeleton.global_transform
		for bone_index in range(skeleton.get_bone_count()):
			var y := (skeleton_to_visual * skeleton.get_bone_global_pose(bone_index)).origin.y
			lowest = minf(lowest, y)
			highest = maxf(highest, y)
	if lowest == INF or highest == -INF:
		return Vector2(-1.0, -1.0)
	return Vector2((highest - lowest) * visual.scale.y, visual.position.y + lowest * visual.scale.y)
