extends Camera3D
## High camera that follows the player and looks ahead along a hugged wall.

@export var target: Player
@export var offset := Vector3(0.0, 20.0, 11.5)
@export var hug_look_ahead := 3.0

var _focus := Vector3.ZERO


func _ready() -> void:
	_focus = target.global_position
	_place()


func _process(delta: float) -> void:
	var wanted := target.global_position + target.hug_direction * hug_look_ahead
	_focus = _focus.lerp(wanted, 1.0 - exp(-5.0 * delta))
	_place()


func _place() -> void:
	global_position = _focus + offset
	look_at(_focus + Vector3(0.0, 0.5, -2.5))
