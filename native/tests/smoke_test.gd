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

	var player: Node = game.get_node("Player")
	var animation_players := player.find_children("*", "AnimationPlayer", true, false)
	if animation_players.is_empty():
		push_error("Player avatar animations were not imported.")
		quit(1)
		return
	for required_animation in ["idle", "walk", "run", "sit"]:
		var found := false
		for animation_player in animation_players:
			for animation_name in animation_player.get_animation_list():
				if str(animation_name).to_lower().contains(required_animation):
					found = true
					break
			if found:
				break
		if not found:
			push_error("Player avatar is missing the %s animation." % required_animation)
			quit(1)
			return

	var seat: Node3D = get_nodes_in_group("native_seat")[0]
	player.call("sit_at", seat.global_position, 0.0)
	if not bool(player.get("is_sitting")):
		push_error("Player could not sit on a classroom seat.")
		quit(1)
		return
	player.call("stand_up")

	var teacher: Node = get_nodes_in_group("native_teacher")[0]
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

	print("Native game smoke test passed: world, player, teachers, classmates, seats, and pickups loaded.")
	quit()
