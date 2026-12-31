extends Node3D

@export var open_direction := 1.0
@export var swing_degrees := 90.0
@export var swing_duration := 0.28

@onready var _hinge: Node3D = $Hinge
@onready var _collision: CollisionShape3D = $Hinge/Leaf/CollisionShape3D

var _is_open := false
var _swing: Tween


func toggle_door() -> void:
	if _swing != null and _swing.is_running():
		return

	_is_open = not _is_open
	if _is_open:
		_collision.set_deferred("disabled", true)

	var target_angle := deg_to_rad(swing_degrees) * open_direction if _is_open else 0.0
	_swing = create_tween()
	_swing.set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
	_swing.tween_property(_hinge, "rotation:y", target_angle, swing_duration)
	if not _is_open:
		_swing.tween_callback(_enable_collision)


func _enable_collision() -> void:
	_collision.set_deferred("disabled", false)
