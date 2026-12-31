extends Node3D

signal caught(teacher_name: String)
signal defeated(teacher_name: String)

const AVATARS := {
	"coordinator": "kabir",
	"principal": "rohan",
	"sports": "arjun",
	"maths": "kabir",
	"hindi": "meera",
	"canteen": "zoya",
	"durgesh": "ananya",
}

@export var config: Dictionary = {}
@export var player: Node3D

var alert_state: String = "patrol"
var teacher_name: String = "Teacher"
var health := 100

var _waypoints: Array[Vector3] = []
var _waypoint_index := 0
var _patrol_speed := 2.5
var _chase_speed := 5.0
var _vision_range := 10.0
var _vision_angle_deg := 80.0
var _hearing_range := 8.0
var _catch_radius := 1.2
var _crouch_vision_scale := 0.58
var _last_known_player_position := Vector3.ZERO
var _investigation_target := Vector3.ZERO
var _state_timer := 0.0
var _lost_sight_timer := 0.0
var _has_investigation_target := false
var _did_catch := false
var _visual_root: Node3D
var _animation_player: AnimationPlayer
var _current_animation := ""


func configure(new_config: Dictionary, new_player: Node3D) -> void:
	config = new_config
	player = new_player
	add_to_group("native_teacher")
	teacher_name = str(config.get("name", "Teacher"))
	health = maxi(1, int(config.get("health", 100)))
	_patrol_speed = maxf(0.0, float(config.get("patrolSpeed", _patrol_speed)))
	_chase_speed = maxf(0.0, float(config.get("chaseSpeed", _chase_speed)))
	_vision_range = maxf(0.0, float(config.get("visionRange", _vision_range)))
	_vision_angle_deg = clampf(float(config.get("visionAngleDeg", _vision_angle_deg)), 0.0, 360.0)
	_hearing_range = maxf(0.0, float(config.get("hearingRange", _hearing_range)))
	_catch_radius = maxf(0.0, float(config.get("catchRadius", _catch_radius)))
	_waypoints.clear()

	var configured_waypoints: Variant = config.get("waypoints", [])
	if configured_waypoints is Array:
		for point: Variant in configured_waypoints:
			if point is Vector3:
				_waypoints.append(Vector3(point.x, 0.0, point.z))
			elif point is Array and point.size() >= 2:
				_waypoints.append(Vector3(float(point[0]), 0.0, float(point[1])))

	_waypoint_index = 0
	_state_timer = 0.0
	_lost_sight_timer = 0.0
	_has_investigation_target = false
	_did_catch = false
	alert_state = "patrol"

	if not _waypoints.is_empty():
		global_position = _waypoints[0]
		_last_known_player_position = _waypoints[0]
	_refresh_visual()


func take_damage(amount: int) -> void:
	if _did_catch:
		return
	health = maxi(0, health - maxi(0, amount))
	alert_state = "chase"
	if health == 0:
		emit_signal("defeated", teacher_name)
		queue_free()


func _ready() -> void:
	if not config.is_empty():
		_refresh_visual()


func _physics_process(delta: float) -> void:
	if _did_catch or not is_instance_valid(player):
		return

	var previous_position := global_position
	var is_hidden := bool(player.get_meta("hidden_in_locker", false))
	_update_awareness(delta)
	if not is_hidden and _is_caught_in_range():
		_did_catch = true
		emit_signal("caught", teacher_name)
		return

	var target := global_position
	var speed := 0.0
	match alert_state:
		"patrol":
			if not _waypoints.is_empty():
				target = _waypoints[_waypoint_index]
				speed = _patrol_speed
				if _horizontal_distance(global_position, target) < 0.35:
					_waypoint_index = (_waypoint_index + 1) % _waypoints.size()
					target = _waypoints[_waypoint_index]
		"suspicious":
			target = _last_known_player_position
		"chase":
			target = _last_known_player_position
			speed = _chase_speed
		"investigate":
			if _has_investigation_target:
				target = _investigation_target
				speed = _patrol_speed

	_move_toward_target(target, speed, delta)
	var moved_speed := _horizontal_distance(previous_position, global_position) / maxf(delta, 0.001)
	_update_visual_animation(moved_speed)


func _update_awareness(delta: float) -> void:
	if bool(player.get_meta("hidden_in_locker", false)):
		alert_state = "patrol"
		_state_timer = 0.0
		_lost_sight_timer = 0.0
		return

	var player_position := player.global_position
	var distance := _horizontal_distance(global_position, player_position)
	var crouching := _player_is_crouching()
	var can_see := _can_see_player(player_position, distance, crouching)
	var in_sight_cone := _is_in_sight_cone(player_position, distance, crouching)

	if can_see:
		_last_known_player_position = _ground_position(player_position)
		_lost_sight_timer = 0.0
		_state_timer = 0.0
		alert_state = "chase"
		return

	if alert_state == "chase":
		_lost_sight_timer += delta
		if _lost_sight_timer >= 3.0:
			_begin_investigation(_last_known_player_position)
		return

	if _player_making_noise(crouching) and distance <= _hearing_range:
		_begin_investigation(_ground_position(player_position))
		return

	if alert_state == "suspicious":
		_state_timer += delta
		if in_sight_cone and distance <= _vision_range:
			_last_known_player_position = _ground_position(player_position)
		if _state_timer >= 1.8:
			_begin_investigation(_last_known_player_position)
		return

	if in_sight_cone and distance <= _vision_range:
		_last_known_player_position = _ground_position(player_position)
		alert_state = "suspicious"
		_state_timer = 0.0
		return

	if alert_state == "investigate":
		_state_timer += delta
		if _has_investigation_target and _horizontal_distance(global_position, _investigation_target) <= 0.65:
			_has_investigation_target = false
			alert_state = "patrol"
			_state_timer = 0.0
		elif _state_timer >= 5.0:
			_has_investigation_target = false
			alert_state = "patrol"
			_state_timer = 0.0


func _can_see_player(player_position: Vector3, distance: float, crouching: bool) -> bool:
	var effective_range := _vision_range
	if crouching:
		effective_range *= _crouch_vision_scale
	if distance > effective_range or not _is_in_sight_cone(player_position, distance, crouching):
		return false
	return _has_line_of_sight(player_position)


func _is_in_sight_cone(player_position: Vector3, distance: float, crouching: bool) -> bool:
	var effective_range := _vision_range
	if crouching:
		effective_range *= _crouch_vision_scale
	if distance > effective_range or distance <= 0.001:
		return distance <= effective_range

	var to_player := _ground_position(player_position) - _ground_position(global_position)
	var forward := -global_transform.basis.z
	forward.y = 0.0
	if forward.length_squared() < 0.001:
		return true
	var half_angle := deg_to_rad(_vision_angle_deg * 0.5)
	return forward.normalized().angle_to(to_player.normalized()) <= half_angle


func _has_line_of_sight(player_position: Vector3) -> bool:
	var world := get_world_3d()
	if world == null:
		return true

	var origin := global_position + Vector3.UP * 1.45
	var target := player_position + Vector3.UP * 1.0
	var query := PhysicsRayQueryParameters3D.create(origin, target)
	query.collide_with_areas = true
	query.collide_with_bodies = true
	var hit := world.direct_space_state.intersect_ray(query)
	if hit.is_empty():
		return true

	var collider: Object = hit.get("collider")
	if collider == player:
		return true
	if collider is Node and (player.is_ancestor_of(collider) or collider.is_ancestor_of(player)):
		return true
	return false


func _player_is_crouching() -> bool:
	var value: Variant = _read_player_property([
		"is_crouching",
		"isCrouching",
		"crouching",
	])
	return bool(value)


func _player_making_noise(crouching: bool) -> bool:
	if crouching:
		return false
	if bool(_read_player_property(["is_running", "isRunning", "is_sprinting", "isSprinting", "is_making_noise"])):
		return true

	var noise_level: Variant = _read_player_property(["noise_level", "noiseLevel"])
	if noise_level is float or noise_level is int:
		if float(noise_level) > 0.0:
			return true

	var velocity: Variant = _read_player_property(["velocity", "linear_velocity"])
	if velocity is Vector3:
		return Vector2(velocity.x, velocity.z).length() > 1.0
	return false


func _read_player_property(property_names: Array) -> Variant:
	if not is_instance_valid(player):
		return null
	for property_info: Dictionary in player.get_property_list():
		var property_name := str(property_info.get("name", ""))
		if property_name in property_names:
			return player.get(property_name)
	return null


func _is_caught_in_range() -> bool:
	return _horizontal_distance(global_position, player.global_position) <= _catch_radius


func _begin_investigation(target: Vector3) -> void:
	_investigation_target = _ground_position(target)
	_has_investigation_target = true
	_state_timer = 0.0
	_lost_sight_timer = 0.0
	alert_state = "investigate"


func _move_toward_target(target: Vector3, speed: float, delta: float) -> void:
	var destination := _ground_position(target)
	var direction := destination - _ground_position(global_position)
	if direction.length_squared() > 0.0001:
		var yaw := atan2(direction.x, -direction.z)
		rotation.y = lerp_angle(rotation.y, yaw, minf(1.0, 7.0 * delta))
		if speed > 0.0:
			var step := minf(speed * delta, direction.length())
			global_position += direction.normalized() * step


func _refresh_visual() -> void:
	if not is_inside_tree() and not is_node_ready():
		return
	if is_instance_valid(_visual_root):
		_visual_root.queue_free()
	_visual_root = Node3D.new()
	_visual_root.name = "TeacherVisual"
	add_child(_visual_root)

	var avatar_path := _avatar_path_for_role(str(config.get("role", "")))
	if avatar_path.is_empty():
		push_error("No character model is mapped for teacher role '%s'." % str(config.get("role", "")))
		return
	if not ResourceLoader.exists(avatar_path):
		push_error("Teacher character model not found: %s" % avatar_path)
		return
	var avatar := load(avatar_path) as PackedScene
	if avatar == null:
		push_error("Teacher character model is not a PackedScene: %s" % avatar_path)
		return
	var instance := avatar.instantiate()
	if not instance is Node3D:
		instance.queue_free()
		push_error("Teacher character model root is not Node3D: %s" % avatar_path)
		return

	var visual := Node3D.new()
	visual.name = "CharacterModel"
	_visual_root.add_child(visual)
	visual.add_child(instance)
	if not _fit_avatar(visual, 1.8):
		_visual_root.queue_free()
		_visual_root = null
		push_error("Teacher character model has no usable 3D mesh: %s" % avatar_path)
		return
	var players := instance.find_children("*", "AnimationPlayer", true, false)
	if not players.is_empty():
		_animation_player = players[0] as AnimationPlayer
		_prepare_avatar_animations(instance as Node3D)
		_update_visual_animation(0.0)
	else:
		push_error("Teacher character model has no AnimationPlayer: %s" % avatar_path)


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
	var wanted := "walk" if moving_speed > 0.08 else "idle"
	var animation_name := _find_animation(wanted)
	if animation_name.is_empty():
		push_error("Teacher character is missing the required '%s' animation." % wanted)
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


func _avatar_path_for_role(role: String) -> String:
	if not AVATARS.has(role):
		return ""
	var avatar_name: String = AVATARS[role]
	return "res://assets/people/%s.glb" % avatar_name


func _ground_position(position: Vector3) -> Vector3:
	return Vector3(position.x, 0.0, position.z)


func _horizontal_distance(from: Vector3, to: Vector3) -> float:
	return Vector2(to.x - from.x, to.z - from.z).length()
