extends CharacterBody3D

signal interact_requested
signal attack_requested
signal heavy_attack_requested
signal health_changed(current: int, maximum: int)
signal stamina_changed(current: float, maximum: float)
signal camera_mode_changed(mode: String)

@export var avatar_scene_path := "res://assets/people/arjun.glb"
@export var walk_speed := 4.0
@export var sprint_speed := 6.5
@export var crouch_speed := 2.0
@export var acceleration := 18.0
@export var jump_velocity := 4.5
@export var look_sensitivity := 0.003
@export var pitch_limit_degrees := 80.0
@export var third_person_distance := 3.8

enum CameraMode { THIRD_PERSON, FREE_VIEW, FIRST_PERSON }

var move_axis: Vector2 = Vector2.ZERO
var is_crouching: bool:
	get:
		return _crouching or Input.is_action_pressed("crouch")
var is_running: bool:
	get:
		return (_sprinting or Input.is_action_pressed("sprint")) and Vector2(velocity.x, velocity.z).length() > 0.6
var is_sitting := false
var health := 100
var max_health := 100
var stamina := 100.0
var max_stamina := 100.0
var _sprinting := false
var _crouching := false
var _camera_mode := CameraMode.THIRD_PERSON
var _hidden := false
var _blocking := false
var _dodge_timer := 0.0
var _pitch := 0.0
var _pending_look_delta := Vector2.ZERO
var _current_animation := ""
var _animation_player: AnimationPlayer
var _avatar: Node3D

@onready var camera_rig: Node3D = $CameraRig
@onready var camera_arm: SpringArm3D = $CameraRig/CameraSpringArm
@onready var camera: Camera3D = $CameraRig/CameraSpringArm/Camera3D
@onready var collision_shape: CollisionShape3D = $CollisionShape3D

const STANDING_HEIGHT := 1.8
const CROUCHED_HEIGHT := 1.15


func _ready() -> void:
	_install_keyboard_controls()
	_load_avatar()
	_update_camera_mode()
	_update_collider(_crouching)


func _physics_process(delta: float) -> void:
	_apply_pending_look()
	var keyboard_axis := Input.get_vector(
		"move_left", "move_right", "move_forward", "move_back"
	)
	var axis := keyboard_axis if keyboard_axis.length_squared() > 0.0 else move_axis
	axis = axis.limit_length(1.0)
	if is_sitting:
		if axis.length_squared() > 0.01:
			stand_up()
		else:
			velocity = Vector3.ZERO
			move_and_slide()
			_update_avatar_animation(0.0, false, true)
			return

	var sprinting := _sprinting or Input.is_action_pressed("sprint")
	var crouching := _crouching or Input.is_action_pressed("crouch")
	camera_rig.position.y = 1.05 if crouching or is_sitting else 1.55
	var can_sprint := sprinting and not crouching and stamina > 0.0
	if can_sprint and axis.length_squared() > 0.0:
		_set_stamina(stamina - 24.0 * delta)
	else:
		_set_stamina(stamina + 15.0 * delta)
	if _dodge_timer > 0.0:
		_dodge_timer = maxf(0.0, _dodge_timer - delta)
	if Input.is_action_just_pressed("camera_mode"):
		toggle_camera_mode()
	if Input.is_action_just_pressed("interact"):
		interact_requested.emit()
	if Input.is_action_just_pressed("attack"):
		attack_requested.emit()
	if Input.is_action_just_pressed("heavy_attack"):
		request_heavy_attack()
	if Input.is_action_pressed("block"):
		set_blocking(true)
	elif _blocking:
		set_blocking(false)

	var local_direction := Vector3(axis.x, 0.0, axis.y)
	var direction := (global_transform.basis * local_direction).normalized()
	var speed := crouch_speed if crouching else (sprint_speed if can_sprint else walk_speed)
	if _dodge_timer > 0.0:
		direction = -global_transform.basis.z
		direction.y = 0.0
		speed = 9.0
	var target_velocity := direction * speed
	velocity.x = move_toward(velocity.x, target_velocity.x, acceleration * delta)
	velocity.z = move_toward(velocity.z, target_velocity.z, acceleration * delta)

	if is_on_floor():
		if Input.is_action_just_pressed("jump"):
			velocity.y = jump_velocity
		elif velocity.y < 0.0:
			velocity.y = 0.0
	else:
		velocity.y -= float(ProjectSettings.get_setting("physics/3d/default_gravity", 9.8)) * delta

	move_and_slide()
	_update_collider(crouching)
	_update_avatar_animation(Vector2(velocity.x, velocity.z).length(), can_sprint, crouching)


func set_move_axis(axis: Vector2) -> void:
	move_axis = axis.limit_length(1.0)


func apply_look_delta(delta: Vector2) -> void:
	_pending_look_delta += delta


func _apply_pending_look() -> void:
	if _pending_look_delta.is_zero_approx():
		return
	var look_delta := _pending_look_delta
	_pending_look_delta = Vector2.ZERO
	if _camera_mode == CameraMode.FREE_VIEW:
		camera_rig.rotation.y = wrapf(
			camera_rig.rotation.y - look_delta.x * look_sensitivity,
			-PI,
			PI
		)
	else:
		rotation.y = wrapf(rotation.y - look_delta.x * look_sensitivity, -PI, PI)
	var pitch_limit := deg_to_rad(pitch_limit_degrees)
	_pitch = clampf(_pitch - look_delta.y * look_sensitivity, -pitch_limit, pitch_limit)
	camera_rig.rotation.x = _pitch


func set_sprinting(enabled: bool) -> void:
	_sprinting = enabled


func set_crouching(enabled: bool) -> void:
	_crouching = enabled


func set_hidden(enabled: bool) -> void:
	_hidden = enabled
	if _avatar != null:
		_avatar.visible = _camera_mode != CameraMode.FIRST_PERSON and not _hidden


func sit_at(seat_position: Vector3, face_yaw: float) -> void:
	is_sitting = true
	global_position.x = seat_position.x
	global_position.z = seat_position.z
	rotation.y = face_yaw
	camera_rig.position.y = 1.05
	reset_physics_interpolation()


func stand_up() -> void:
	is_sitting = false


func toggle_camera_mode() -> void:
	_camera_mode = (_camera_mode + 1) % 3
	_update_camera_mode()


func get_camera_mode_name() -> String:
	match _camera_mode:
		CameraMode.FREE_VIEW:
			return "FREE"
		CameraMode.FIRST_PERSON:
			return "FPP"
	return "3RD"


func _input(event: InputEvent) -> void:
	if event is InputEventMouseMotion:
		if (
			Input.mouse_mode == Input.MOUSE_MODE_CAPTURED
			or Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT)
		):
			apply_look_delta(event.relative)
	elif event is InputEventMouseButton and event.pressed:
		if event.button_index == MOUSE_BUTTON_LEFT:
			attack_requested.emit()
		elif event.button_index == MOUSE_BUTTON_RIGHT:
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _install_keyboard_controls() -> void:
	_add_key_action("move_left", KEY_A)
	_add_key_action("move_right", KEY_D)
	_add_key_action("move_forward", KEY_W)
	_add_key_action("move_back", KEY_S)
	_add_key_action("jump", KEY_SPACE)
	_add_key_action("sprint", KEY_SHIFT)
	_add_key_action("crouch", KEY_CTRL)
	_add_key_action("camera_mode", KEY_V)
	_add_key_action("interact", KEY_E)
	_add_key_action("attack", KEY_F)
	_add_key_action("heavy_attack", KEY_G)
	_add_key_action("block", KEY_B)


func request_heavy_attack() -> void:
	if stamina < 25.0:
		return
	_set_stamina(stamina - 25.0)
	heavy_attack_requested.emit()


func set_blocking(enabled: bool) -> void:
	_blocking = enabled


func dodge() -> void:
	if stamina < 18.0:
		return
	_set_stamina(stamina - 18.0)
	_dodge_timer = 0.45


func receive_damage(amount: int) -> void:
	if _dodge_timer > 0.0 or health <= 0:
		return
	var damage := maxi(0, amount)
	if _blocking:
		damage = maxi(1, roundi(float(damage) * 0.25))
		_set_stamina(stamina - 10.0)
	health = maxi(0, health - damage)
	health_changed.emit(health, max_health)


func restore_health() -> void:
	health = max_health
	health_changed.emit(health, max_health)


func _set_stamina(value: float) -> void:
	var updated := clampf(value, 0.0, max_stamina)
	if is_equal_approx(updated, stamina):
		return
	stamina = updated
	stamina_changed.emit(stamina, max_stamina)


func _add_key_action(action: StringName, keycode: Key) -> void:
	if not InputMap.has_action(action):
		InputMap.add_action(action)
		var key_event := InputEventKey.new()
		key_event.physical_keycode = keycode
		InputMap.action_add_event(action, key_event)


func _load_avatar() -> void:
	if not ResourceLoader.exists(avatar_scene_path):
		push_error("Player avatar scene not found: %s" % avatar_scene_path)
		return
	var packed_avatar := load(avatar_scene_path) as PackedScene
	if packed_avatar == null:
		push_error("Player avatar is not a PackedScene: %s" % avatar_scene_path)
		return
	var instance := packed_avatar.instantiate()
	if not instance is Node3D:
		instance.queue_free()
		push_error("Player avatar scene root is not Node3D: %s" % avatar_scene_path)
		return

	var model := instance as Node3D
	var visual := Node3D.new()
	visual.name = "CharacterModel"
	$AvatarAnchor.add_child(visual)
	visual.add_child(model)
	if not _fit_avatar(visual, 1.8):
		visual.queue_free()
		push_error("Player avatar has no usable 3D mesh: %s" % avatar_scene_path)
		return
	_avatar = visual
	var players := instance.find_children("*", "AnimationPlayer", true, false)
	if not players.is_empty():
		_animation_player = players[0] as AnimationPlayer
		_prepare_avatar_animations(model)
	else:
		push_error("Player avatar has no AnimationPlayer: %s" % avatar_scene_path)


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


func _prepare_avatar_animations(model: Node3D) -> void:
	var animation_root := _animation_player.get_node_or_null(_animation_player.root_node)
	for animation_name in _animation_player.get_animation_list():
		var animation := _animation_player.get_animation(animation_name)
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


func _update_camera_mode() -> void:
	var first_person := _camera_mode == CameraMode.FIRST_PERSON
	camera_arm.spring_length = 0.08 if first_person else third_person_distance
	camera.position.z = 0.0 if first_person else -third_person_distance
	if _avatar != null:
		_avatar.visible = _camera_mode != CameraMode.FIRST_PERSON and not _hidden
	if _camera_mode != CameraMode.FREE_VIEW:
		camera_rig.rotation.y = 0.0
	camera_mode_changed.emit(get_camera_mode_name())


func _update_collider(crouching: bool) -> void:
	var capsule := collision_shape.shape as CapsuleShape3D
	if capsule == null:
		return
	capsule.height = CROUCHED_HEIGHT if crouching else STANDING_HEIGHT
	collision_shape.position.y = capsule.height * 0.5


func _update_avatar_animation(
	moving_speed: float, sprinting: bool, crouching: bool
) -> void:
	if _animation_player == null:
		return
	var wanted := "idle"
	if moving_speed > 0.08:
		wanted = "run" if sprinting and not crouching else "walk"
	elif crouching:
		wanted = "sit"
	var animation_name := _find_animation(wanted)
	if animation_name.is_empty():
		push_error("Player avatar is missing the required '%s' animation." % wanted)
		return
	if animation_name != _current_animation:
		_current_animation = animation_name
		var animation := _animation_player.get_animation(animation_name)
		animation.loop_mode = (
			Animation.LOOP_PINGPONG if wanted in ["idle", "sit"] else Animation.LOOP_LINEAR
		)
		_animation_player.play(animation_name, 0.18)


func _find_animation(wanted: String) -> String:
	var candidates: Array[String] = []
	for animation_name in _animation_player.get_animation_list():
		var normalized := animation_name.to_lower().replace(" ", "_")
		var short_name := normalized.get_slice("/", normalized.get_slice_count("/") - 1)
		if short_name == wanted:
			return animation_name
		if short_name.split("_").has(wanted):
			candidates.append(animation_name)
	if not candidates.is_empty():
		return candidates[0]
	return ""
