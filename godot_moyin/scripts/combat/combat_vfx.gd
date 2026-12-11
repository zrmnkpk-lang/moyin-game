class_name CombatVFXManager
extends Node3D

var rings: Array = []
var domes: Array = []
var decals: Array[MeshInstance3D] = []
var decal_idx: int = 0
var splat_tex: ImageTexture = null

func _ready() -> void:
	_build_splat_texture()
	_init_decal_pool()

func _build_splat_texture() -> void:
	var sz := 64
	var img := Image.create(sz, sz, false, Image.FORMAT_RGBA8)
	var c := Vector2(sz * 0.5, sz * 0.5)
	for y in range(sz):
		for x in range(sz):
			var d := Vector2(x, y).distance_to(c) / (sz * 0.5)
			var ang := atan2(y - c.y, x - c.x)
			var edge := 0.72 + 0.18 * sin(ang * 5.0) + 0.10 * cos(ang * 9.0)
			var a := clampf(1.0 - smoothstep_f(edge * 0.55, edge, d), 0.0, 1.0)
			img.set_pixel(x, y, Color(0.08, 0.08, 0.10, a * 0.78))
	splat_tex = ImageTexture.create_from_image(img)

func smoothstep_f(e0: float, e1: float, x: float) -> float:
	var t := clampf((x - e0) / maxf(0.0001, e1 - e0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)

func _init_decal_pool() -> void:
	var pm := PlaneMesh.new()
	pm.size = Vector2(1.0, 1.0)
	for i in range(48):
		var mi := MeshInstance3D.new()
		mi.mesh = pm
		var sm := StandardMaterial3D.new()
		sm.albedo_texture = splat_tex
		sm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		sm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		sm.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
		mi.material_override = sm
		mi.visible = false
		add_child(mi)
		decals.append(mi)

func clear_all() -> void:
	for d in decals:
		d.visible = false
	decal_idx = 0

func spawn_decal(pos: Vector3, scale_r: float = 1.6, tint: Color = Color(0.08, 0.08, 0.11, 0.72)) -> void:
	if decals.is_empty():
		return
	var d: MeshInstance3D = decals[decal_idx]
	decal_idx = (decal_idx + 1) % decals.size()
	var ty := WorldData.terrain_y(pos.x, pos.z)
	d.position = Vector3(pos.x, ty + 0.04, pos.z)
	d.rotation.y = randf() * TAU
	d.scale = Vector3(scale_r, 1.0, scale_r)
	var sm := d.material_override as StandardMaterial3D
	sm.albedo_color = tint
	d.visible = true

func spawn_ring(pos: Vector3, r0: float, r1: float, col: Color, dur: float = 0.40) -> void:
	var mi := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 0.84
	tm.outer_radius = 1.0
	tm.rings = 28
	mi.mesh = tm
	var sm := StandardMaterial3D.new()
	sm.albedo_color = col
	sm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	sm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mi.material_override = sm
	mi.position = pos
	add_child(mi)
	rings.append({"node": mi, "mat": sm, "r0": r0, "r1": r1, "t": 0.0, "dur": dur})

func spawn_ink_splash(pos: Vector3, count: int = 16, crimson: bool = false, speed: float = 8.5) -> void:
	var p := CPUParticles3D.new()
	p.one_shot = true
	p.explosiveness = 0.92
	p.amount = count
	p.lifetime = 0.48
	p.direction = Vector3(0, 0.7, 0)
	p.spread = 115.0
	p.initial_velocity_min = speed * 0.55
	p.initial_velocity_max = speed
	p.gravity = Vector3(0, -18.0, 0)
	p.scale_amount_min = 0.07
	p.scale_amount_max = 0.19

	var sm := SphereMesh.new()
	sm.radius = 0.5
	sm.height = 1.0
	sm.radial_segments = 6
	sm.rings = 4
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.68, 0.12, 0.09) if crimson else Color(0.08, 0.08, 0.11)
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	sm.material = mat
	p.mesh = sm
	p.position = pos
	add_child(p)
	p.emitting = true
	get_tree().create_timer(0.65).timeout.connect(func(): if is_instance_valid(p): p.queue_free())

func spawn_parry_sparks(pos: Vector3, gold: bool = true) -> void:
	var p := CPUParticles3D.new()
	p.one_shot = true
	p.explosiveness = 0.96
	p.amount = 24 if gold else 12
	p.lifetime = 0.38
	p.direction = Vector3(0, 0.4, 0)
	p.spread = 160.0
	p.initial_velocity_min = 7.0
	p.initial_velocity_max = 15.5
	p.gravity = Vector3(0, -22.0, 0)
	p.scale_amount_min = 0.04
	p.scale_amount_max = 0.10

	var bm := BoxMesh.new()
	bm.size = Vector3(0.35, 0.35, 1.8)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(1.0, 0.86, 0.42) if gold else Color(0.95, 0.92, 0.82)
	mat.emission_enabled = true
	mat.emission = Color(1.0, 0.82, 0.35) if gold else Color(0.95, 0.90, 0.78)
	mat.emission_energy_multiplier = 3.2
	bm.material = mat
	p.mesh = bm
	p.position = pos
	add_child(p)
	p.emitting = true
	get_tree().create_timer(0.55).timeout.connect(func(): if is_instance_valid(p): p.queue_free())

	if gold:
		spawn_ring(pos, 0.25, 2.8, Color(1.0, 0.84, 0.38, 0.95), 0.32)

func spawn_dodge_dust(pos: Vector3) -> void:
	spawn_ring(pos + Vector3(0, 0.12, 0), 0.35, 1.75, Color(0.18, 0.20, 0.24, 0.65), 0.30)
	spawn_ink_splash(pos + Vector3(0, 0.45, 0), 10, false, 4.8)

func spawn_water_ripple(pos: Vector3) -> void:
	spawn_ring(Vector3(pos.x, -0.09, pos.z), 0.22, 1.45, Color(0.94, 0.92, 0.86, 0.75), 0.52)

func spawn_boom_dome(pos: Vector3, max_r: float = 6.2) -> void:
	var ty := WorldData.terrain_y(pos.x, pos.z)
	var mi := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 1.0
	sm.height = 1.15
	sm.is_hemisphere = true
	mi.mesh = sm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.10, 0.10, 0.13, 0.52)
	mat.emission_enabled = true
	mat.emission = Color(0.76, 0.14, 0.10)
	mat.emission_energy_multiplier = 0.85
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	mi.material_override = mat
	mi.position = Vector3(pos.x, ty + 0.05, pos.z)
	add_child(mi)
	domes.append({"node": mi, "mat": mat, "max_r": max_r, "t": 0.0, "dur": 0.44})

	spawn_ring(Vector3(pos.x, ty + 0.14, pos.z), 0.8, max_r, Color(0.10, 0.10, 0.14, 0.92), 0.46)
	spawn_ring(Vector3(pos.x, ty + 0.18, pos.z), 0.4, max_r * 0.78, Color(0.78, 0.14, 0.10, 0.92), 0.36)
	spawn_ink_splash(Vector3(pos.x, ty + 0.8, pos.z), 32, false, 13.5)
	spawn_ink_splash(Vector3(pos.x, ty + 0.7, pos.z), 16, true, 11.0)
	spawn_decal(pos, max_r * 0.75)

func update_vfx(dt: float) -> void:
	for i in range(rings.size() - 1, -1, -1):
		var rg: Dictionary = rings[i]
		rg.t += dt
		var u := clampf(rg.t / rg.dur, 0.0, 1.0)
		var r := lerpf(rg.r0, rg.r1, 1.0 - pow(1.0 - u, 2.0))
		rg.node.scale = Vector3(r, 1.0, r)
		rg.mat.albedo_color.a = (1.0 - u) * 0.88
		if u >= 1.0:
			rg.node.queue_free()
			rings.remove_at(i)

	for i in range(domes.size() - 1, -1, -1):
		var dm: Dictionary = domes[i]
		dm.t += dt
		var u := clampf(dm.t / dm.dur, 0.0, 1.0)
		var r := lerpf(0.6, dm.max_r, 1.0 - pow(1.0 - u, 3.0))
		dm.node.scale = Vector3(r, r * 0.58, r)
		dm.mat.albedo_color.a = (1.0 - u) * 0.52
		if u >= 1.0:
			dm.node.queue_free()
			domes.remove_at(i)
