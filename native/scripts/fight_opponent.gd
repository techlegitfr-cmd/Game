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
var title := ""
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


func configure(new_config: Dictionary, new_player: Node3D) -> void:
	config = new_config
	player = new_player
	opponent_name = str(config.get("name", "Opponent"))
	title = str(config.get("title", ""))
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
	_refresh_visual()


func _physics_process(delta: float) -> void:
	if _is_defeated or not is_instance_valid(player):
		return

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


func _refresh_visual() -> void:
	if not is_inside_tree() and not is_node_ready():
		return
	if is_instance_valid(_visual_root):
		_visual_root.queue_free()
	_visual_root = Node3D.new()
	_visual_root.name = "OpponentVisual"
	add_child(_visual_root)

	var avatar_path := _avatar_path_for_role(role)
	var avatar: PackedScene
	if not avatar_path.is_empty() and ResourceLoader.exists(avatar_path):
		avatar = load(avatar_path) as PackedScene
	if avatar != null:
		var instance := avatar.instantiate()
		if instance is Node3D:
			_visual_root.add_child(instance)
		else:
			instance.queue_free()
			_add_capsule_fallback()
	else:
		_add_capsule_fallback()

	if not title.is_empty():
		var label := Label3D.new()
		label.name = "OpponentTitle"
		label.text = "%s\n%s" % [opponent_name, title]
		label.position.y = 2.35
		label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		label.font_size = 32
		label.outline_size = 6
		_visual_root.add_child(label)


func _add_capsule_fallback() -> void:
	var capsule := MeshInstance3D.new()
	capsule.name = "OpponentCapsule"
	var mesh := CapsuleMesh.new()
	mesh.radius = 0.42
	mesh.height = 1.8
	capsule.mesh = mesh
	capsule.position.y = 0.9

	var colors := {
		"sports": Color("#4f8c66"),
		"maths": Color("#5478a8"),
		"principal": Color("#8e5d57"),
	}
	var material := StandardMaterial3D.new()
	material.albedo_color = colors.get(role, Color("#8065a8"))
	material.roughness = 0.72
	capsule.material_override = material
	_visual_root.add_child(capsule)


func _avatar_path_for_role(opponent_role: String) -> String:
	if not AVATARS.has(opponent_role):
		return ""
	return "res://assets/people/%s.glb" % AVATARS[opponent_role]
