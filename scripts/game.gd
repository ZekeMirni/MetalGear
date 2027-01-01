class_name Game
extends Node3D
## Runs one attempt at the level: the objective, the shared alarm, winning, losing and restarting.

signal changed
signal noise_made(at: Vector3, radius: float)

enum State { PLAYING, WON, CAUGHT }

## Seconds without being seen before the alarm is called off.
@export var alarm_duration := 12.0
@export var pickup_distance := 1.6
@export var exit_distance := 2.2

var state := State.PLAYING
var has_map := false
var alarm_left := 0.0
var times_detected := 0
var last_known := Vector3.ZERO

@onready var player: Player = $Player
@onready var level: Level = $Level


func _enter_tree() -> void:
	Controls.register()


func is_alarm() -> bool:
	return alarm_left > 0.0


func _physics_process(delta: float) -> void:
	if state != State.PLAYING:
		return
	if is_alarm():
		alarm_left = maxf(alarm_left - delta, 0.0)
		if not is_alarm():
			changed.emit()
	if not has_map and _near(level.map_item, pickup_distance):
		has_map = true
		level.map_item.hide()
		changed.emit()
	if has_map and not is_alarm() and _near(level.exit_point, exit_distance):
		_finish(State.WON)


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("restart"):
		restart()


## A guard has the player in sight. Starts the alarm, or keeps it from running out.
func report_sighting(at: Vector3) -> void:
	last_known = at
	var was_alarm := is_alarm()
	alarm_left = alarm_duration
	if not was_alarm:
		times_detected += 1
		changed.emit()


func make_noise(at: Vector3, radius: float) -> void:
	noise_made.emit(at, radius)
	var ring := NoiseRing.new()
	ring.radius = radius
	add_child(ring)
	ring.global_position = at + Vector3.UP * 0.06


func catch_player() -> void:
	if state == State.PLAYING:
		_finish(State.CAUGHT)


func restart() -> void:
	get_tree().paused = false
	get_tree().reload_current_scene()


func _finish(result: State) -> void:
	state = result
	player.active = false
	changed.emit()


func _near(node: Node3D, distance: float) -> bool:
	var offset := node.global_position - player.global_position
	return Vector2(offset.x, offset.z).length() < distance
