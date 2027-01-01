class_name Player
extends CharacterBody3D
## The infiltrator: walks, crouches, hugs walls, throws pebbles and fires a loud pistol.

const STAND_HEIGHT := 1.7
const CROUCH_HEIGHT := 0.95
const RADIUS := 0.35
const WALLS := 1
const GUARDS := 4
const MUZZLE_HEIGHT := 1.2

@export var walk_speed := 4.2
@export var crouch_speed := 2.1
@export var hug_speed := 1.9
@export var step_noise := 4.5
@export var pebble_noise := 10.0
@export var throw_distance := 8.0
@export var ammo := 6
## Loud enough to be heard across most of the outpost.
@export var shot_noise := 24.0
@export var shot_range := 16.0
## Shots bend towards a guard this close to where the player faces, in degrees.
@export var aim_assist := 14.0

var active := true
var crouched := false
var wall_normal := Vector3.ZERO
## Which way the player last slid along the wall. The camera looks ahead in this direction.
var hug_direction := Vector3.ZERO

var _step_timer := 0.0
var _throw_cooldown := 0.0
var _shot_cooldown := 0.0
var _pull_away := 0.0

@onready var game: Game = get_parent()
@onready var figure: Figure = $Figure
@onready var shape: CollisionShape3D = $CollisionShape3D


func _ready() -> void:
	shape.shape = shape.shape.duplicate()
	_set_crouched(false)


func is_hugging() -> bool:
	return wall_normal != Vector3.ZERO


func facing() -> Vector3:
	return -global_basis.z


## Points a guard looks for. Seeing any one of them counts as seeing the player.
func sight_points() -> Array[Vector3]:
	var height := CROUCH_HEIGHT if crouched else STAND_HEIGHT
	return [
		global_position + Vector3.UP * (height - 0.12),
		global_position + Vector3.UP * (height * 0.55),
	]


## Crouching inside tall ferns hides the player from anyone not right on top of them.
func is_concealed() -> bool:
	if not crouched:
		return false
	for patch: HidingPatch in get_tree().get_nodes_in_group("hiding_patch"):
		if patch.covers(global_position):
			return true
	return false


func _physics_process(delta: float) -> void:
	_throw_cooldown = maxf(_throw_cooldown - delta, 0.0)
	_shot_cooldown = maxf(_shot_cooldown - delta, 0.0)
	var direction := Vector3.ZERO
	if active:
		var input := Input.get_vector("move_left", "move_right", "move_up", "move_down")
		direction = Vector3(input.x, 0.0, input.y)
		if Input.is_action_just_pressed("crouch"):
			_set_crouched(not crouched)
		if Input.is_action_just_pressed("hug"):
			_toggle_hug()
		if Input.is_action_just_pressed("throw") and _throw_cooldown == 0.0:
			_throw_pebble()
		if Input.is_action_just_pressed("shoot") and _shot_cooldown == 0.0 and ammo > 0:
			_shoot()

	if is_hugging():
		_move_along_wall(direction, delta)
	else:
		_move_freely(direction, delta)
	velocity.y = 0.0 if is_on_floor() else velocity.y - 20.0 * delta
	move_and_slide()

	var ground_speed := Vector2(velocity.x, velocity.z).length()
	figure.animate(ground_speed, delta)
	_make_step_noise(ground_speed, delta)


func _move_freely(direction: Vector3, delta: float) -> void:
	var speed := crouch_speed if crouched else walk_speed
	velocity.x = move_toward(velocity.x, direction.x * speed, 30.0 * delta)
	velocity.z = move_toward(velocity.z, direction.z * speed, 30.0 * delta)
	if direction.length() > 0.1:
		_turn_to(direction, 14.0 * delta)


func _move_along_wall(direction: Vector3, delta: float) -> void:
	# Pulling away from the wall for a moment lets go of it.
	_pull_away = _pull_away + delta if direction.dot(wall_normal) > 0.7 else 0.0
	if _pull_away > 0.2:
		_release_wall()
		return
	_turn_to(wall_normal, 14.0 * delta)
	var tangent := wall_normal.cross(Vector3.UP)
	var along := direction.dot(tangent)
	var step := Vector3.ZERO
	if absf(along) > 0.2:
		hug_direction = tangent * signf(along)
		# Stop at the corner instead of sliding off the end of the wall.
		if _find_wall(global_position + hug_direction * 0.25, -wall_normal):
			step = tangent * along * hug_speed
	velocity.x = step.x
	velocity.z = step.z


func _toggle_hug() -> void:
	if is_hugging():
		_release_wall()
		return
	var nearest := 1.1
	for i in 16:
		var direction := facing().rotated(Vector3.UP, TAU * i / 16.0)
		var hit := _find_wall(global_position, direction)
		if hit and absf(hit.normal.y) < 0.1:
			var distance := global_position.distance_to(Vector3(hit.position.x, global_position.y, hit.position.z))
			if distance < nearest:
				nearest = distance
				wall_normal = Vector3(hit.normal.x, 0.0, hit.normal.z).normalized()
	if is_hugging():
		hug_direction = Vector3.ZERO
		_pull_away = 0.0
		# Close the gap so the player's back touches the wall.
		var hit := _find_wall(global_position, -wall_normal)
		if hit:
			var gap: float = (global_position - hit.position).dot(wall_normal) - RADIUS - 0.03
			move_and_collide(-wall_normal * maxf(gap, 0.0))


func _release_wall() -> void:
	wall_normal = Vector3.ZERO
	hug_direction = Vector3.ZERO


func _find_wall(from: Vector3, direction: Vector3) -> Dictionary:
	var start := from + Vector3.UP * 0.6
	var query := PhysicsRayQueryParameters3D.create(start, start + direction * 1.1, WALLS)
	return get_world_3d().direct_space_state.intersect_ray(query)


func _set_crouched(value: bool) -> void:
	# Nothing in this level is low enough to crawl under, so standing up is always possible.
	crouched = value
	var height := CROUCH_HEIGHT if crouched else STAND_HEIGHT
	(shape.shape as CapsuleShape3D).height = height
	shape.position.y = height * 0.5
	figure.crouched = crouched


func _turn_to(direction: Vector3, amount: float) -> void:
	rotation.y = rotate_toward(rotation.y, atan2(-direction.x, -direction.z), amount)


func _make_step_noise(speed: float, delta: float) -> void:
	if crouched or is_hugging() or speed < walk_speed * 0.6:
		_step_timer = 0.15
		return
	_step_timer -= delta
	if _step_timer <= 0.0:
		_step_timer = 0.5
		game.make_noise(global_position, step_noise)


func _throw_pebble() -> void:
	_throw_cooldown = 1.2
	var start := global_position + Vector3.UP * 1.2
	var target := start + facing() * throw_distance
	var query := PhysicsRayQueryParameters3D.create(start, target, WALLS)
	var hit := get_world_3d().direct_space_state.intersect_ray(query)
	if hit:
		target = hit.position - facing() * 0.3
	target.y = global_position.y

	var pebble := MeshInstance3D.new()
	var sphere := SphereMesh.new()
	sphere.radius = 0.08
	sphere.height = 0.16
	pebble.mesh = sphere
	game.add_child(pebble)
	var arc := func(t: float) -> void:
		pebble.global_position = start.lerp(target, t) + Vector3.UP * sin(t * PI) * 1.5
	var tween := pebble.create_tween()
	tween.tween_method(arc, 0.0, 1.0, 0.55)
	tween.tween_callback(game.make_noise.bind(target, pebble_noise))
	tween.tween_interval(1.5)
	tween.tween_callback(pebble.queue_free)


func _shoot() -> void:
	ammo -= 1
	_shot_cooldown = 0.6
	# Crouching behind a crate, the player rises just enough to fire over it.
	var start := global_position + Vector3.UP * MUZZLE_HEIGHT
	var end := start + _aim_direction() * shot_range
	var query := PhysicsRayQueryParameters3D.create(start, end, WALLS | GUARDS)
	var hit := get_world_3d().direct_space_state.intersect_ray(query)
	if hit:
		end = hit.position
		if hit.collider is Guard:
			(hit.collider as Guard).take_hit()
	_show_shot(start, end)
	game.make_noise(global_position, shot_noise)


func _aim_direction() -> Vector3:
	var best := facing()
	var best_angle := deg_to_rad(aim_assist)
	for guard: Guard in get_tree().get_nodes_in_group("guard"):
		var offset := guard.global_position - global_position
		offset.y = 0.0
		var angle := facing().angle_to(offset)
		if not guard.is_down() and angle < best_angle:
			best_angle = angle
			best = offset.normalized()
	return best


func _show_shot(start: Vector3, end: Vector3) -> void:
	var flash := OmniLight3D.new()
	flash.light_color = Color(1.0, 0.8, 0.45)
	flash.light_energy = 6.0
	flash.omni_range = 7.0
	game.add_child(flash)
	flash.global_position = start + facing() * 0.5

	var streak := BoxMesh.new()
	streak.size = Vector3(0.03, 0.03, maxf(start.distance_to(end), 0.1))
	var material := StandardMaterial3D.new()
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	material.albedo_color = Color(1.0, 0.9, 0.6)
	streak.material = material
	var tracer := MeshInstance3D.new()
	tracer.mesh = streak
	tracer.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	game.add_child(tracer)
	tracer.look_at_from_position((start + end) * 0.5, end)

	var tween := flash.create_tween()
	tween.tween_property(flash, "light_energy", 0.0, 0.12)
	tween.tween_callback(tracer.queue_free)
	tween.tween_callback(flash.queue_free)
