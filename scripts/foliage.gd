class_name Foliage
## Builds placeholder jungle plants out of bent leaf strips.

static var _leaf_material: StandardMaterial3D
static var _fern: ArrayMesh
static var _palm_crown: ArrayMesh
static var _broad: ArrayMesh


static func fern() -> ArrayMesh:
	if not _fern:
		_fern = _rosette(11, 1.05, 0.2, 1.15, 0.75, Color(0.10, 0.30, 0.09), Color(0.35, 0.58, 0.20))
	return _fern


static func broad_plant() -> ArrayMesh:
	if not _broad:
		_broad = _rosette(8, 1.0, 0.42, 0.8, 0.7, Color(0.05, 0.22, 0.12), Color(0.18, 0.45, 0.22))
	return _broad


static func palm_crown() -> ArrayMesh:
	if not _palm_crown:
		_palm_crown = _rosette(13, 3.2, 0.5, 1.0, 2.3, Color(0.06, 0.22, 0.07), Color(0.28, 0.48, 0.16))
	return _palm_crown


static func plant_all(mesh: Mesh, places: Array[Transform3D]) -> MultiMeshInstance3D:
	var multimesh := MultiMesh.new()
	multimesh.transform_format = MultiMesh.TRANSFORM_3D
	multimesh.mesh = mesh
	multimesh.instance_count = places.size()
	for i in places.size():
		multimesh.set_instance_transform(i, places[i])
	var instance := MultiMeshInstance3D.new()
	instance.multimesh = multimesh
	return instance


## Leaves in a circle. Each one rises from the middle, then droops towards its tip.
static func _rosette(leaves: int, length: float, width: float, rise: float, droop: float,
		base: Color, tip: Color) -> ArrayMesh:
	const SEGMENTS := 7
	var tool := SurfaceTool.new()
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	for leaf in leaves:
		var turn := Basis(Vector3.UP, TAU * leaf / leaves + 0.35 * sin(leaf * 5.1))
		var reach := length * (0.85 + 0.15 * sin(leaf * 2.3))
		for s in SEGMENTS:
			var near := _leaf_row(float(s) / SEGMENTS, reach, width, rise, droop)
			var far := _leaf_row(float(s + 1) / SEGMENTS, reach, width, rise, droop)
			var near_color := base.lerp(tip, float(s) / SEGMENTS)
			var far_color := base.lerp(tip, float(s + 1) / SEGMENTS)
			# Two halves folded along the rib.
			for side in 2:
				var a := near[side]
				var b := near[side + 1]
				var c := far[side]
				var d := far[side + 1]
				for corner: Array in [[a, near_color], [c, far_color], [b, near_color],
						[b, near_color], [c, far_color], [d, far_color]]:
					tool.set_color(corner[1])
					tool.add_vertex(turn * (corner[0] as Vector3))
	tool.generate_normals()
	tool.set_material(_material())
	return tool.commit()


static func _leaf_row(t: float, length: float, width: float, rise: float, droop: float) -> Array[Vector3]:
	var half := width * 0.5 * sin(PI * clampf(t * 0.93 + 0.07, 0.0, 1.0))
	var y := rise * sin(t * PI * 0.6) - droop * t * t
	var z := length * t
	return [Vector3(-half, y - half * 0.35, z), Vector3(0.0, y, z), Vector3(half, y - half * 0.35, z)]


static func _material() -> StandardMaterial3D:
	if not _leaf_material:
		_leaf_material = StandardMaterial3D.new()
		_leaf_material.vertex_color_use_as_albedo = true
		_leaf_material.vertex_color_is_srgb = true
		_leaf_material.cull_mode = BaseMaterial3D.CULL_DISABLED
		_leaf_material.roughness = 0.6
		_leaf_material.backlight_enabled = true
		_leaf_material.backlight = Color(0.12, 0.2, 0.05)
	return _leaf_material
