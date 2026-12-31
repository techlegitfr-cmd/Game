class_name NativeFightOpponent
extends Node3D

signal attack_requested(damage: int)
signal defeated(opponent_name: String)

const AVATARS := {
	"sports": "arjun",
	"maths": "kabir",
	"principal": "rohan",
}

var config: Dictionary = {}
var player: Node3D
var opponent_name := "Opponent"
var role := ""
var health := 100
var max_health := 100

var _damage_light := 8
var _move_speed := 4.0
var _aggression := 1.0
var _attack_range := 2.25
var _attack_cooldown := 0.0
var _is_defeated := false
var _visual_root: Node3D
var _animation_player: AnimationPlayer
var _current_animation := ""


func configure(new_config: Dictionary, new_player: Node3D) -> void:
	config = new_config
	player = new_player
	opponent_name = str(config.get("name", "Opponent"))
	role = str(config.get("role", ""))
	max_health = maxi(1, int(config.get("maxHp", 100)))
	health = max_health
	_damage_light = maxi(0, int(config.get("damageLight", 8)))
	_move_speed = maxf(0.0, float(config.get("speed", 4.0)))
	_aggression = maxf(0.0, float(config.get("aggression", 1.0)))
	_attack_cooldown = 0.0
	_is_defeated = false
	name = opponent_name

	if is_inside_tree() or is_node_ready():
		_refresh_visual()


func take_damage(amount: int) -> void:
	if _is_defeated:
		return
	health = maxi(0, health - maxi(0, amount))
	if health == 0:
		_is_defeated = true
		defeated.emit(opponent_name)
		queue_free()


func _ready() -> void:
	if not config.is_empty():
		_refresh_visual()


func _physics_process(delta: float) -> void:
	if _is_defeated or not is_instance_valid(player):
		return

	var previous_position := global_position
	_attack_cooldown = maxf(0.0, _attack_cooldown - delta)
	var direction := player.global_position - global_position
	direction.y = 0.0
	var distance := direction.length()
	var flat_direction := Vector3.ZERO
	if distance > 0.001:
		flat_direction = direction / distance
		rotation.y = lerp_angle(
			rotation.y,
			atan2(flat_direction.x, -flat_direction.z),
			minf(1.0, 8.0 * delta)
		)
	if distance > _attack_range and _move_speed > 0.0:
		var step := minf(_move_speed * delta, distance - _attack_range)
		global_position += flat_direction * step
	elif _attack_cooldown <= 0.0:
		attack_requested.emit(_damage_light)
		_attack_cooldown = maxf(0.45, 1.5 / maxf(_aggression, 0.1))
	var moved_speed := Vector2(
		global_position.x - previous_position.x,
		global_position.z - previous_position.z
	).length() / maxf(delta, 0.001)
	_update_visual_animation(moved_speed)


func _refresh_visual() -> void:
	if not is_inside_tree() and not is_node_ready():
		return
	if is_instance_valid(_visual_root):
		_visual_root.queue_free()
	_visual_root = Node3D.new()
	_visual_root.name = "OpponentVisual"
	add_child(_visual_root)

	var avatar_path := _avatar_path_for_role(role)
	if avatar_path.is_empty():
		push_error("No character model is mapped for fight role '%s'." % role)
	elif not ResourceLoader.exists(avatar_path):
		push_error("Fight character model not found: %s" % avatar_path)
	else:
		var avatar := load(avatar_path) as PackedScene
		if avatar == null:
			push_error("Fight character model is not a PackedScene: %s" % avatar_path)
		else:
			var instance := avatar.instantiate()
			if not instance is Node3D:
				instance.queue_free()
				push_error("Fight character model root is not Node3D: %s" % avatar_path)
			else:
				var visual := Node3D.new()
				visual.name = "CharacterModel"
				_visual_root.add_child(visual)
				visual.add_child(instance)
				if not _fit_avatar(visual, 1.8):
					visual.queue_free()
					push_error("Fight character model has no usable 3D mesh: %s" % avatar_path)
				else:
					var players := instance.find_children("*", "AnimationPlayer", true, false)
					if not players.is_empty():
						_animation_player = players[0] as AnimationPlayer
						_prepare_avatar_animations(instance as Node3D)
						_update_visual_animation(0.0)
					else:
						push_error("Fight character model has no AnimationPlayer: %s" % avatar_path)

func _fit_avatar(visual: Node3D, target_height: float) -> bool:
	var mesh_instances := visual.find_children("*", "MeshInstance3D", true, false)
	if mesh_instances.is_empty():
		return false
	var bounds := AABB()
	var has_bounds := false
	var skeletons := visual.find_children("*", "Skeleton3D", true, false)
	for child in skeletons:
		var skeleton := child as Skeleton3D
		var to_visual := visual.global_transform.affine_inverse() * skeleton.global_transform
		for bone_index in range(skeleton.get_bone_count()):
			var point := to_visual * skeleton.get_bone_global_pose(bone_index).origin
			if not has_bounds:
				bounds = AABB(point, Vector3.ZERO)
				has_bounds = true
			else:
				bounds = bounds.expand(point)
	if not has_bounds:
		for child in mesh_instances:
			var mesh_instance := child as MeshInstance3D
			if mesh_instance.mesh == null:
				continue
			var mesh_bounds := mesh_instance.get_aabb()
			var to_visual := visual.global_transform.affine_inverse() * mesh_instance.global_transform
			for x in [mesh_bounds.position.x, mesh_bounds.end.x]:
				for y in [mesh_bounds.position.y, mesh_bounds.end.y]:
					for z in [mesh_bounds.position.z, mesh_bounds.end.z]:
						var point := to_visual * Vector3(x, y, z)
						if not has_bounds:
							bounds = AABB(point, Vector3.ZERO)
							has_bounds = true
						else:
							bounds = bounds.expand(point)
	if not has_bounds or bounds.size.y <= 0.1:
		return false

	var fit_scale := target_height / bounds.size.y
	visual.scale = Vector3.ONE * fit_scale
	visual.position.y = -bounds.position.y * fit_scale
	return true


func _update_visual_animation(moving_speed: float) -> void:
	if _animation_player == null:
		return
	var wanted := "idle"
	if moving_speed > 0.08:
		wanted = "run" if moving_speed > 2.5 else "walk"
	var animation_name := _find_animation(wanted)
	if animation_name.is_empty():
		push_error("Fight character is missing the required '%s' animation." % wanted)
		return
	if animation_name == _current_animation:
		return
	_current_animation = animation_name
	var animation := _animation_player.get_animation(animation_name)
	animation.loop_mode = Animation.LOOP_PINGPONG if wanted == "idle" else Animation.LOOP_LINEAR
	_animation_player.play(animation_name, 0.18)


func _prepare_avatar_animations(model: Node3D) -> void:
	var animation_root := _animation_player.get_node_or_null(_animation_player.root_node)
	for animation_name in _animation_player.get_animation_list():
		var animation := _animation_player.get_animation(animation_name)
		var short_name := animation_name.to_lower().get_slice(
			"/", animation_name.get_slice_count("/") - 1
		)
		if short_name in ["idle", "sit"]:
			animation.length = minf(animation.length, 2.9)
		for track_index in range(animation.get_track_count()):
			if animation.track_get_type(track_index) != Animation.TYPE_POSITION_3D:
				continue
			var track_path := animation.track_get_path(track_index)
			var target: Node
			if animation_root != null:
				target = animation_root.get_node_or_null(
					NodePath(track_path.get_concatenated_names())
				)
			if target != model:
				continue
			if animation.track_get_key_count(track_index) == 0:
				continue
			for key_index in range(animation.track_get_key_count(track_index)):
				var root_position: Vector3 = animation.track_get_key_value(track_index, key_index)
				root_position.x = 0.0
				root_position.z = 0.0
				animation.track_set_key_value(track_index, key_index, root_position)


func _find_animation(wanted: String) -> String:
	var candidates: Array[String] = []
	for animation_name in _animation_player.get_animation_list():
		var normalized := animation_name.to_lower().replace(" ", "_")
		var short_name := normalized.get_slice("/", normalized.get_slice_count("/") - 1)
		if short_name == wanted:
			return animation_name
		if short_name.split("_").has(wanted):
			candidates.append(animation_name)
	return candidates[0] if not candidates.is_empty() else ""


func _avatar_path_for_role(opponent_role: String) -> String:
	if not AVATARS.has(opponent_role):
		return ""
	return "res://assets/people/%s.glb" % AVATARS[opponent_role]
