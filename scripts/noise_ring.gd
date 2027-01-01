class_name NoiseRing
extends MeshInstance3D
## A ring that spreads over the ground to show how far a sound carries.

const LIFETIME := 0.6

var radius := 4.0


func _ready() -> void:
	var torus := TorusMesh.new()
	torus.inner_radius = 0.97
	torus.outer_radius = 1.0
	torus.rings = 48
	torus.ring_segments = 4
	mesh = torus
	cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var material := StandardMaterial3D.new()
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	material.albedo_color = Color(0.75, 0.9, 1.0, 0.3)
	material_override = material
	scale = Vector3(0.1, 0.1, 0.1)
	var tween := create_tween().set_parallel()
	tween.tween_property(self, "scale", Vector3(radius, 1.0, radius), LIFETIME)
	tween.tween_property(material, "albedo_color:a", 0.0, LIFETIME)
	tween.chain().tween_callback(queue_free)
