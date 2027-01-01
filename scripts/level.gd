class_name Level
extends NavigationRegion3D
## The outpost. Walls and cover are Block nodes in level.tscn. Scenery is planted here around them.

## Half the width and depth of the walkable area.
const HALF := Vector2(16.0, 19.0)

@onready var map_item: Node3D = $MapItem
@onready var exit_point: Node3D = $ExitPoint


func _ready() -> void:
	bake_navigation_mesh(false)
	_plant_jungle()


func _process(_delta: float) -> void:
	map_item.rotation.y += _delta


func _plant_jungle() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	var crowns: Array[Transform3D] = []
	var trunks: Array[Transform3D] = []
	var plants: Array[Transform3D] = []
	var ferns: Array[Transform3D] = []
	for i in 620:
		var at := Vector3(rng.randf_range(-27.0, 27.0), 0.0, rng.randf_range(-19.0, 27.0))
		var outside := maxf(absf(at.x) - HALF.x, at.z - HALF.y)
		if outside < 0.3:
			continue
		var turned := Basis(Vector3.UP, rng.randf() * TAU)
		# No tall trees to the south: they would stand between the camera and the player.
		if i % 4 == 0 and outside > 1.0 and at.z < 9.0:
			var height := rng.randf_range(4.5, 8.0)
			trunks.append(Transform3D(Basis.from_scale(Vector3(1.0, height, 1.0)), at + Vector3.UP * height * 0.5))
			crowns.append(Transform3D(turned.scaled(Vector3.ONE * rng.randf_range(0.8, 1.2)), at + Vector3.UP * height))
		elif i % 2 == 0:
			plants.append(Transform3D(turned.scaled(Vector3.ONE * rng.randf_range(1.0, 1.9)), at))
		else:
			ferns.append(Transform3D(turned.scaled(Vector3.ONE * rng.randf_range(0.8, 1.5)), at))
	# Small tufts inside the play area. They are too low to hide in.
	for i in 90:
		var at := Vector3(rng.randf_range(-15.5, 15.5), 0.0, rng.randf_range(-13.0, 18.5))
		ferns.append(Transform3D(Basis(Vector3.UP, rng.randf() * TAU).scaled(Vector3.ONE * rng.randf_range(0.2, 0.35)), at))

	var trunk := CylinderMesh.new()
	trunk.top_radius = 0.16
	trunk.bottom_radius = 0.28
	trunk.height = 1.0
	trunk.radial_segments = 10
	var bark := StandardMaterial3D.new()
	bark.albedo_color = Color(0.24, 0.18, 0.12)
	bark.roughness = 0.95
	trunk.material = bark
	add_child(Foliage.plant_all(trunk, trunks))
	add_child(Foliage.plant_all(Foliage.palm_crown(), crowns))
	add_child(Foliage.plant_all(Foliage.broad_plant(), plants))
	add_child(Foliage.plant_all(Foliage.fern(), ferns))
