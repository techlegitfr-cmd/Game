extends CharacterBody3D

signal interact_requested
signal attack_requested
signal heavy_attack_requested
signal health_changed(current: int, maximum: int)
signal stamina_changed(current: float, maximum: float)

@export var avatar_scene_path := "res://assets/people/arjun.glb"
@export var walk_speed := 4.0
@export var sprint_speed := 6.5
@export var crouch_speed := 2.0
@export var acceleration := 18.0
@export var jump_velocity := 4.5
@export var look_sensitivity := 0.003
@export var pitch_limit_degrees := 80.0
@export var third_person_distance := 3.8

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
var _first_person := false
var _hidden := false
var _blocking := false
var _dodge_timer := 0.0
var _pitch := 0.0
var _current_animation := ""
var _animation_player: AnimationPlayer
var _avatar: Node3D

@onready var camera_rig: Node3D = $CameraRig
@onready var camera: Camera3D = $CameraRig/Camera3D
@onready var collision_shape: CollisionShape3D = $CollisionShape3D

const STANDING_HEIGHT := 1.8
const CROUCHED_HEIGHT := 1.15


func _ready() -> void:
	_install_keyboard_controls()
	_load_avatar()
	_update_camera_mode()
	_update_collider(_crouching)


func _physics_process(delta: float) -> void:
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
	_update_avatar_animation(direction.length_squared(), sprinting, crouching)


func set_move_axis(axis: Vector2) -> void:
	move_axis = axis.limit_length(1.0)


func apply_look_delta(delta: Vector2) -> void:
	rotate_y(-delta.x * look_sensitivity)
	var pitch_limit := deg_to_rad(pitch_limit_degrees)
	_pitch = clampf(_pitch - delta.y * look_sensitivity, -pitch_limit, pitch_limit)
	camera_rig.rotation.x = _pitch


func set_sprinting(enabled: bool) -> void:
	_sprinting = enabled


func set_crouching(enabled: bool) -> void:
	_crouching = enabled
	if not is_sitting:
		camera_rig.position.y = 1.05 if enabled else 1.55


func set_hidden(enabled: bool) -> void:
	_hidden = enabled
	if _avatar != null:
		_avatar.visible = not _first_person and not _hidden


func sit_at(seat_position: Vector3, face_yaw: float) -> void:
	is_sitting = true
	global_position.x = seat_position.x
	global_position.z = seat_position.z
	rotation.y = face_yaw
	camera_rig.position.y = 1.05


func stand_up() -> void:
	is_sitting = false
	camera_rig.position.y = 1.05 if _crouching else 1.55


func toggle_camera_mode() -> void:
	_first_person = not _first_person
	_update_camera_mode()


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
		push_warning("Player avatar scene not found: %s" % avatar_scene_path)
		return
	var packed_avatar := load(avatar_scene_path) as PackedScene
	if packed_avatar == null:
		push_warning("Player avatar is not a PackedScene: %s" % avatar_scene_path)
		return
	var instance := packed_avatar.instantiate()
	$AvatarAnchor.add_child(instance)
	_avatar = instance as Node3D
	var players := instance.find_children("*", "AnimationPlayer", true, false)
	if not players.is_empty():
		_animation_player = players[0] as AnimationPlayer


func _update_camera_mode() -> void:
	camera.position = (
		Vector3(0.0, 0.0, 0.08)
		if _first_person
		else Vector3(0.0, 0.0, third_person_distance)
	)
	if _avatar != null:
		_avatar.visible = not _first_person and not _hidden


func _update_collider(crouching: bool) -> void:
	var capsule := collision_shape.shape as CapsuleShape3D
	if capsule == null:
		return
	capsule.height = CROUCHED_HEIGHT if crouching else STANDING_HEIGHT
	collision_shape.position.y = capsule.height * 0.5


func _update_avatar_animation(
	moving_amount: float, sprinting: bool, crouching: bool
) -> void:
	if _animation_player == null:
		return
	var wanted := "idle"
	if moving_amount > 0.01:
		wanted = "run" if sprinting and not crouching else "walk"
	elif crouching:
		wanted = "sit"
	var animation_name := _find_animation(wanted)
	if animation_name.is_empty() and wanted == "sit":
		animation_name = _find_animation("idle")
	if not animation_name.is_empty() and animation_name != _current_animation:
		_current_animation = animation_name
		_animation_player.get_animation(animation_name).loop_mode = Animation.LOOP_LINEAR
		_animation_player.play(animation_name)


func _find_animation(wanted: String) -> String:
	for animation_name in _animation_player.get_animation_list():
		var normalized := animation_name.to_lower().replace(" ", "_")
		if (
			normalized == wanted
			or normalized.ends_with("/" + wanted)
			or normalized.contains(wanted)
		):
			return animation_name
	return ""
