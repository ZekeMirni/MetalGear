@tool
class_name HidingPatch
extends Node3D
## A rectangle of tall ferns. Crouching inside it hides the player.

@export var size := Vector2(3.0, 3.0):
	set(value):
		size = value
		if is_node_ready():
			_grow()


func _ready() -> void:
	add_to_group("hiding_patch")
	_grow()


func covers(point: Vector3) -> bool:
	var local := to_local(point)
	return absf(local.x) <= size.x * 0.5 and absf(local.z) <= size.y * 0.5


func _grow() -> void:
	for child in get_children(true):
		child.free()
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(size) + int(position.x * 10.0)
	var places: Array[Transform3D] = []
	var columns := int(size.x / 0.62)
	var rows := int(size.y / 0.62)
	for x in columns:
		for z in rows:
			var at := Vector3(
				((x + 0.5) / columns - 0.5) * size.x + rng.randf_range(-0.15, 0.15), 0.0,
				((z + 0.5) / rows - 0.5) * size.y + rng.randf_range(-0.15, 0.15))
			var turned := Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * rng.randf_range(0.95, 1.25))
			places.append(Transform3D(turned, at))
	add_child(Foliage.plant_all(Foliage.fern(), places), false, Node.INTERNAL_MODE_FRONT)
