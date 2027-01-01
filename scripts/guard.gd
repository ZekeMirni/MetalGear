class_name Guard
extends CharacterBody3D
## A patrolling guard. The headlamp is the guard's sight: what it lights up is what the guard can see.

enum State { PATROL, INVESTIGATE, CHASE, DOWN }

const WALLS := 1
const EYE_HEIGHT := 1.65
const LAMP_CALM := Color(1.0, 0.95, 0.8)
const LAMP_SUSPICIOUS := Color(1.0, 0.62, 0.15)
const LAMP_ALARM := Color(1.0, 0.16, 0.1)

## Parent of the Marker3D nodes that the guard walks between, in order.
@export var route: Node3D
@export var patrol_speed := 1.9
@export var investigate_speed := 2.4
@export var chase_speed := 3.7
@export var sight_range := 13.0
@export_range(5.0, 90.0) var sight_half_angle := 32.0
## How close a guard must be to notice someone crouching in ferns.
@export var concealed_range := 2.0
@export var catch_distance := 1.4
## Hits an alert guard can take. One is enough if the guard suspects nothing.
@export var toughness := 2

var state := State.PATROL
## 0 is unaware. At 1 the guard is certain and raises the alarm.
var awareness := 0.0
var sees_player := false

var _goal := Vector3.ZERO
var _route_index := 0
var _wait := 0.0
var _look_timer := 0.0
var _look_from := 0.0
var _rng := RandomNumberGenerator.new()

@onready var game: Game = get_parent()
@onready var agent: NavigationAgent3D = $NavigationAgent3D
@onready var figure: Figure = $Figure
@onready var lamp: SpotLight3D = $Lamp


func _ready() -> void:
	add_to_group("guard")
	lamp.spot_angle = sight_half_angle
	lamp.spot_range = sight_range * 1.25
	_goal = _route_point()
	game.noise_made.connect(hear)


func _physics_process(delta: float) -> void:
	if NavigationServer3D.map_get_iteration_id(agent.get_navigation_map()) == 0:
		return
	if is_down():
		return
	if game.state != Game.State.PLAYING:
		figure.animate(0.0, delta)
		return
	sees_player = can_see(game.player)
	_update_awareness(delta)
	match state:
		State.PATROL:
			_patrol(delta)
		State.INVESTIGATE:
			_investigate(delta)
		State.CHASE:
			_chase(delta)
	figure.animate(Vector2(velocity.x, velocity.z).length(), delta)
	lamp.light_color = lamp.light_color.lerp(_lamp_color(), 1.0 - exp(-10.0 * delta))


func is_down() -> bool:
	return state == State.DOWN


func take_hit() -> void:
	if is_down():
		return
	toughness -= 1
	if state != State.PATROL and toughness > 0:
		return
	state = State.DOWN
	sees_player = false
	awareness = 0.0
	velocity = Vector3.ZERO
	collision_layer = 0
	lamp.hide()
	var tween := figure.create_tween().set_parallel()
	tween.tween_property(figure, "rotation:x", PI * 0.5, 0.35)
	tween.tween_property(figure, "position:y", 0.25, 0.35)


func can_see(player: Player) -> bool:
	var eye := global_position + Vector3.UP * EYE_HEIGHT
	var reach := concealed_range if player.is_concealed() else sight_range
	for point in player.sight_points():
		var flat := Vector3(point.x - eye.x, 0.0, point.z - eye.z)
		if flat.length() > reach:
			continue
		if flat.length() > 0.3 and rad_to_deg(flat.angle_to(-global_basis.z)) > sight_half_angle:
			continue
		var query := PhysicsRayQueryParameters3D.create(eye, point, WALLS)
		if get_world_3d().direct_space_state.intersect_ray(query).is_empty():
			return true
	return false


func hear(at: Vector3, radius: float) -> void:
	if is_down() or sees_player or global_position.distance_to(at) > radius:
		return
	if state == State.CHASE:
		game.last_known = at
		_go_to(at)
	else:
		_start_investigating(at)


func _update_awareness(delta: float) -> void:
	var player := game.player
	if sees_player:
		var distance := global_position.distance_to(player.global_position)
		# Roughly a third of a second up close, and a second and a half at the edge of sight.
		awareness += delta * lerpf(3.0, 0.65, clampf(distance / sight_range, 0.0, 1.0))
		if awareness >= 1.0 or game.is_alarm():
			awareness = 1.0
			game.report_sighting(player.global_position)
			state = State.CHASE
			_go_to(player.global_position)
			if distance < catch_distance:
				game.catch_player()
		elif awareness > 0.35:
			_start_investigating(player.global_position)
	else:
		awareness = maxf(awareness - delta * 0.3, 0.0)


func _patrol(delta: float) -> void:
	if _wait > 0.0:
		_wait -= delta
		_stand(delta)
		if _wait <= 0.0:
			_route_index = (_route_index + 1) % route.get_child_count()
			_go_to(_route_point())
		return
	if _walk(patrol_speed, delta):
		_wait = 1.2


func _investigate(delta: float) -> void:
	if not _walk(investigate_speed, delta):
		_look_timer = 0.0
		_look_from = rotation.y
		return
	if _look_around(3.5, delta):
		state = State.PATROL
		_wait = 0.0
		_go_to(_route_point())


func _chase(delta: float) -> void:
	if not game.is_alarm():
		state = State.INVESTIGATE
		return
	if not _walk(chase_speed, delta):
		_look_timer = 0.0
		_look_from = rotation.y
		return
	# Lost them: look around here, then try somewhere close by.
	if _look_around(1.6, delta):
		var offset := Vector3.FORWARD.rotated(Vector3.UP, _rng.randf() * TAU) * _rng.randf_range(3.0, 6.0)
		_go_to(game.last_known + offset)


func _start_investigating(at: Vector3) -> void:
	state = State.INVESTIGATE
	_look_timer = 0.0
	_go_to(at)


func _go_to(at: Vector3) -> void:
	_goal = NavigationServer3D.map_get_closest_point(agent.get_navigation_map(), Vector3(at.x, 0.0, at.z))
	# The baked mesh floats half a metre up. NavigationAgent3D's path_height_offset undoes that for the path.
	_goal.y = 0.0


func _route_point() -> Vector3:
	return (route.get_child(_route_index) as Node3D).global_position


## Walks towards the goal and returns true once there.
func _walk(speed: float, delta: float) -> bool:
	if agent.target_position != _goal:
		agent.target_position = _goal
	var next := agent.get_next_path_position()
	if agent.is_navigation_finished():
		_stand(delta)
		return true
	var direction := next - global_position
	direction.y = 0.0
	direction = direction.normalized()
	rotation.y = rotate_toward(rotation.y, atan2(-direction.x, -direction.z), 5.0 * delta)
	# Slow down while turning, so the guard does not walk sideways.
	var ahead := clampf(direction.dot(-global_basis.z), 0.15, 1.0)
	velocity = Vector3(direction.x * speed * ahead, _fall(delta), direction.z * speed * ahead)
	move_and_slide()
	return false


func _stand(delta: float) -> void:
	velocity = Vector3(0.0, _fall(delta), 0.0)
	move_and_slide()


func _fall(delta: float) -> float:
	return 0.0 if is_on_floor() else velocity.y - 20.0 * delta


## Sweeps left and right on the spot and returns true when done.
func _look_around(duration: float, delta: float) -> bool:
	_look_timer += delta
	rotation.y = _look_from + sin(_look_timer / duration * TAU) * 1.3
	return _look_timer >= duration


func _lamp_color() -> Color:
	if state == State.CHASE:
		return LAMP_ALARM
	if state == State.INVESTIGATE:
		return LAMP_SUSPICIOUS
	return LAMP_CALM.lerp(LAMP_SUSPICIOUS, awareness)
