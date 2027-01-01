@tool
class_name Block
extends StaticBody3D
## A solid piece of the level. Its origin is the middle of its base, so it stands on the ground at y = 0.
## Change Size in the Inspector and the model and collision follow.

enum Look { PLAIN, LOG_WALL, CRATES, HUT }

@export var size := Vector3(2.0, 2.4, 0.5):
	set(value):
		size = value
		if is_node_ready():
			_build()
@export var look := Look.PLAIN:
	set(value):
		look = value
		if is_node_ready():
			_build()
@export var color := Color(0.4, 0.3, 0.2):
	set(value):
		color = value
		if is_node_ready():
			_build()


func _ready() -> void:
	_build()


func _build() -> void:
	for child in get_children(true):
		child.free()
	var collision := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = size
	collision.shape = box
	collision.position.y = size.y * 0.5
	_add(collision)
	match look:
		Look.PLAIN:
			_add_box(size, Vector3.UP * size.y * 0.5, color)
		Look.LOG_WALL:
			_build_logs()
		Look.CRATES:
			_build_crates()
		Look.HUT:
			_build_hut()


func _build_logs() -> void:
	var length := maxf(size.x, size.z)
	var along := Vector3.RIGHT if size.x >= size.z else Vector3.BACK
	var thickness := minf(size.x, size.z)
	var log_mesh := CylinderMesh.new()
	log_mesh.top_radius = thickness * 0.44
	log_mesh.bottom_radius = thickness * 0.5
	log_mesh.height = size.y
	log_mesh.radial_segments = 10
	log_mesh.material = _material(color)
	var count := maxi(int(length / (thickness * 0.9)), 1)
	var places: Array[Transform3D] = []
	for i in count:
		var extra := 0.12 * sin(i * 12.9)
		var at := along * ((i + 0.5) / count - 0.5) * length + Vector3.UP * (size.y * 0.5 + extra * 0.5)
		places.append(Transform3D(Basis.from_scale(Vector3(1.0, 1.0 + extra / size.y, 1.0)), at))
	_add(Foliage.plant_all(log_mesh, places))


func _build_crates() -> void:
	# Split the block into crates that are close to one metre wide.
	var columns := maxi(roundi(size.x / 1.1), 1)
	var rows := maxi(roundi(size.z / 1.1), 1)
	var cell := Vector3(size.x / columns, size.y, size.z / rows)
	for x in columns:
		for z in rows:
			var at := Vector3((x + 0.5) * cell.x - size.x * 0.5, 0.0, (z + 0.5) * cell.z - size.z * 0.5)
			var shade := color.darkened(0.12 * ((x + z) % 2))
			_add_box(cell - Vector3(0.1, 0.1, 0.1), at + Vector3.UP * size.y * 0.5, shade)
			for y: float in [0.09, size.y - 0.09]:
				_add_box(Vector3(cell.x - 0.02, 0.16, cell.z - 0.02), at + Vector3.UP * y, shade.darkened(0.3))


func _build_hut() -> void:
	_add_box(size, Vector3.UP * size.y * 0.5, color)
	for x: float in [-0.5, 0.5]:
		for z: float in [-0.5, 0.5]:
			_add_box(Vector3(0.25, size.y, 0.25), Vector3(x * size.x, size.y * 0.5, z * size.z), color.darkened(0.4))
	var roof := PrismMesh.new()
	roof.size = Vector3(size.z + 1.0, 1.2, size.x + 1.0)
	roof.material = _material(Color(0.33, 0.27, 0.14))
	var instance := MeshInstance3D.new()
	instance.mesh = roof
	instance.position.y = size.y + 0.6
	instance.rotation.y = PI * 0.5
	_add(instance)


func _add_box(box_size: Vector3, at: Vector3, box_color: Color) -> void:
	var mesh := BoxMesh.new()
	mesh.size = box_size
	mesh.material = _material(box_color)
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.position = at
	_add(instance)


func _material(base: Color) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = base
	material.roughness = 0.85
	return material


func _add(node: Node) -> void:
	add_child(node, false, Node.INTERNAL_MODE_FRONT)
