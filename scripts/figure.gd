@tool
class_name Figure
extends Node3D
## Placeholder person made of simple shapes, with a walk cycle and a crouch.

@export var coat := Color(0.55, 0.42, 0.2)
@export var trousers := Color(0.2, 0.2, 0.18)
@export var hat := Color(0.3, 0.25, 0.15)
## Wears a poncho instead of a straight jacket.
@export var poncho := false
## Carries a small placeholder pistol in the right hand.
@export var armed := false
## Shown through walls, so nobody gets lost behind one.
@export var outline := Color(0.4, 0.8, 1.0, 0.5)

var crouched := false

var _phase := 0.0
var _body := Node3D.new()
var _legs: Array[Node3D] = []
var _arms: Array[Node3D] = []


func _ready() -> void:
	add_child(_body, false, Node.INTERNAL_MODE_FRONT)
	var torso := CylinderMesh.new()
	torso.top_radius = 0.17 if poncho else 0.24
	torso.bottom_radius = 0.42 if poncho else 0.22
	torso.height = 0.68
	_part(_body, torso, Vector3(0.0, 1.05, 0.0), coat)
	var head := SphereMesh.new()
	head.radius = 0.15
	head.height = 0.32
	_part(_body, head, Vector3(0.0, 1.52, 0.0), Color(0.55, 0.38, 0.27))
	var brim := CylinderMesh.new()
	brim.top_radius = 0.16 if poncho else 0.2
	brim.bottom_radius = 0.3 if poncho else 0.2
	brim.height = 0.06 if poncho else 0.14
	_part(_body, brim, Vector3(0.0, 1.62, 0.0), hat)
	for side: float in [-1.0, 1.0]:
		_legs.append(_limb(self, Vector3(side * 0.12, 0.78, 0.0), 0.09, 0.78, trousers))
		_arms.append(_limb(_body, Vector3(side * 0.29, 1.33, 0.0), 0.065, 0.6, coat.darkened(0.2)))
	if armed:
		var pistol := BoxMesh.new()
		pistol.size = Vector3(0.06, 0.1, 0.3)
		_part(_arms[1], pistol, Vector3(0.0, -0.6, -0.1), Color(0.35, 0.37, 0.38))


func animate(speed: float, delta: float) -> void:
	_phase += speed * 2.6 * delta
	var swing := sin(_phase) * clampf(speed / 3.0, 0.0, 1.0) * 0.6
	var blend := 1.0 - exp(-12.0 * delta)
	_body.position.y = lerpf(_body.position.y, -0.6 if crouched else 0.0, blend)
	_body.rotation.x = lerpf(_body.rotation.x, -0.3 if crouched else 0.0, blend)
	for i in 2:
		var side := 1.0 if i == 0 else -1.0
		_legs[i].scale.y = lerpf(_legs[i].scale.y, 0.4 if crouched else 1.0, blend)
		_legs[i].position.y = 0.78 * _legs[i].scale.y
		_legs[i].rotation.x = swing * side
		_arms[i].rotation.x = -swing * side


func _limb(parent: Node3D, at: Vector3, radius: float, length: float, color: Color) -> Node3D:
	var pivot := Node3D.new()
	pivot.position = at
	parent.add_child(pivot)
	var mesh := CapsuleMesh.new()
	mesh.radius = radius
	mesh.height = length
	_part(pivot, mesh, Vector3(0.0, -length * 0.5, 0.0), color)
	return pivot


func _part(parent: Node3D, mesh: PrimitiveMesh, at: Vector3, color: Color) -> void:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = 0.8
	material.stencil_mode = BaseMaterial3D.STENCIL_MODE_XRAY
	material.stencil_color = outline
	mesh.material = material
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.position = at
	parent.add_child(instance)
