class_name EnemyActor
extends CharacterBody3D

signal enemy_hit_player(dmg: float, src: Vector3, unblockable: bool, kb: float, attacker: EnemyActor)
signal enemy_fire_bolt(pos: Vector3, yaw: float, dmg: float, attacker: EnemyActor)
signal enemy_windup(pos: Vector3, unblockable: bool)
signal enemy_enraged(pos: Vector3)
signal enemy_died(pos: Vector3, is_boss: bool)

var ink_shader: Shader = preload("res://shaders/ink_pbr.gdshader")

var enemy_type: String = "bandit"
var display_name: String = "刀匪"
var hp: float = 65.0
var max_hp: float = 65.0
var poise: float = 50.0
var max_poise: float = 50.0
var move_spd: float = 4.6
var atk_range: float = 2.6
var atk_dmg: float = 16.0
var phase: int = 1
var arena: Dictionary = {}

var state: String = "chase"
var state_t: float = 0.0
var atk_cd: float = 0.8
var did_hit: bool = false
var flash_t: float = 0.0
var dead: bool = false
var dead_t: float = 0.0
var face_yaw: float = -PI * 0.5
var knock_vel := Vector3.ZERO

var rig_root: Node3D = null
var arm_r: Node3D = null
var telegraph_ring: MeshInstance3D = null
var telegraph_mat: StandardMaterial3D = null
var flash_mats: Array = []

func setup(tp: String, spawn_pos: Vector3, p_arena: Dictionary) -> void:
	enemy_type = tp
	arena = p_arena
	match tp:
		"bandit":
			display_name = "刀匪"; max_hp = 68.0; max_poise = 40.0; move_spd = 4.8; atk_range = 2.6; atk_dmg = 15.0
		"archer":
			display_name = "弩手"; max_hp = 52.0; max_poise = 30.0; move_spd = 4.0; atk_range = 15.0; atk_dmg = 14.0
		"brute":
			display_name = "重甲斧卫"; max_hp = 130.0; max_poise = 90.0; move_spd = 3.6; atk_range = 3.2; atk_dmg = 24.0
		"boss":
			display_name = "寒鸦寨主 · 厉青崖"; max_hp = 420.0; max_poise = 160.0; move_spd = 5.2; atk_range = 4.0; atk_dmg = 24.0
	hp = max_hp
	poise = max_poise
	global_position = spawn_pos

	var cs := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.65 if tp == "boss" else (0.60 if tp == "brute" else 0.45)
	cap.height = 2.2 if tp == "boss" else 1.8
	cs.shape = cap
	cs.position.y = cap.height * 0.5
	add_child(cs)

	_build_visual(tp)

func _ink_mat(col: Color, rough: float = 0.78, metal: float = 0.12) -> ShaderMaterial:
	var sm := ShaderMaterial.new()
	sm.shader = ink_shader
	sm.set_shader_parameter("albedo_color", col)
	sm.set_shader_parameter("roughness_val", rough)
	sm.set_shader_parameter("metallic_val", metal)
	sm.set_shader_parameter("ink_rim", 0.50)
	sm.set_shader_parameter("paper_rim", 0.18)
	flash_mats.append(sm)
	return sm

func _part(parent: Node3D, mesh: Mesh, mat: Material, pos: Vector3, rot_deg: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = pos
	mi.rotation_degrees = rot_deg
	parent.add_child(mi)
	return mi

func _build_visual(tp: String) -> void:
	rig_root = Node3D.new()
	var sc := 1.32 if tp == "boss" else (1.18 if tp == "brute" else 1.0)
	rig_root.scale = Vector3.ONE * sc
	add_child(rig_root)

	var m_dark := _ink_mat(Color(0.14, 0.15, 0.18), 0.72, 0.20)
	var m_red := _ink_mat(Color(0.68, 0.13, 0.10), 0.60, 0.08)
	var m_gold := _ink_mat(Color(0.84, 0.68, 0.28), 0.32, 0.78)
	var m_body := m_dark
	if tp == "bandit":
		m_body = _ink_mat(Color(0.32, 0.27, 0.22), 0.84, 0.05)
	elif tp == "archer":
		m_body = _ink_mat(Color(0.28, 0.34, 0.38), 0.80, 0.08)
	elif tp == "brute":
		m_body = _ink_mat(Color(0.22, 0.24, 0.28), 0.48, 0.62)

	# Torso, Waist Sash, Legs, Head
	var torso := CapsuleMesh.new(); torso.radius = 0.22; torso.height = 0.72
	_part(rig_root, torso, m_body, Vector3(0, 1.15, 0))
	var sash := CylinderMesh.new(); sash.top_radius = 0.22; sash.bottom_radius = 0.24; sash.height = 0.18
	_part(rig_root, sash, m_red, Vector3(0, 0.88, 0))
	for sgn in [-1.0, 1.0]:
		var leg := CapsuleMesh.new(); leg.radius = 0.095; leg.height = 0.80
		_part(rig_root, leg, m_dark, Vector3(sgn * 0.13, 0.44, 0))
	var head := SphereMesh.new(); head.radius = 0.15
	_part(rig_root, head, _ink_mat(Color(0.86, 0.78, 0.68), 0.74, 0.0) if tp != "boss" else _ink_mat(Color(0.88, 0.86, 0.82), 0.45, 0.05), Vector3(0, 1.66, 0))

	# Boss Exclusive: Crow-Feather Fan + Golden Pauldrons + Glowing Crimson Eyes!
	if tp == "boss":
		for sgn in [-1.0, 1.0]:
			var pld := SphereMesh.new(); pld.radius = 0.17
			_part(rig_root, pld, m_gold, Vector3(sgn * 0.30, 1.44, 0))
			var eye := SphereMesh.new(); eye.radius = 0.024
			var m_eye := StandardMaterial3D.new()
			m_eye.albedo_color = Color(1.0, 0.18, 0.12)
			m_eye.emission_enabled = true
			m_eye.emission = Color(1.0, 0.2, 0.12)
			m_eye.emission_energy_multiplier = 3.0
			_part(rig_root, eye, m_eye, Vector3(sgn * 0.05, 1.68, 0.13))
		for i in range(8):
			var sgn := 1.0 if i < 4 else -1.0
			var k := i % 4
			var f_box := BoxMesh.new(); f_box.size = Vector3(0.09, 0.62 + (3 - k) * 0.08, 0.02)
			_part(rig_root, f_box, m_dark, Vector3(sgn * (0.14 + k * 0.11), 1.65 - k * 0.05, -0.18), Vector3(-16.0, 0.0, sgn * -(18.0 + k * 18.0)))

	# Weapon Arm
	arm_r = Node3D.new()
	arm_r.position = Vector3(-0.28, 1.38, 0.0)
	rig_root.add_child(arm_r)
	var a_mesh := CapsuleMesh.new(); a_mesh.radius = 0.075; a_mesh.height = 0.56
	_part(arm_r, a_mesh, m_body, Vector3(0, -0.25, 0))

	var w_box := BoxMesh.new()
	w_box.size = Vector3(0.05, 0.10, 1.75) if tp == "boss" else (Vector3(0.18, 0.34, 1.25) if tp == "brute" else Vector3(0.04, 0.08, 1.0))
	var m_weap := m_red if tp == "boss" else _ink_mat(Color(0.55, 0.58, 0.64), 0.26, 0.85)
	_part(arm_r, w_box, m_weap, Vector3(0, -0.45, 0.62))

	# V-06: Attack Telegraph Warning Ring beneath enemy!
	telegraph_ring = MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 1.05
	tm.outer_radius = 1.28
	telegraph_ring.mesh = tm
	telegraph_mat = StandardMaterial3D.new()
	telegraph_mat.albedo_color = Color(0.95, 0.22, 0.14, 0.72)
	telegraph_mat.emission_enabled = true
	telegraph_mat.emission = Color(0.98, 0.20, 0.12)
	telegraph_mat.emission_energy_multiplier = 2.4
	telegraph_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	telegraph_ring.material_override = telegraph_mat
	telegraph_ring.position.y = 0.09
	telegraph_ring.visible = false
	add_child(telegraph_ring)

func take_hit(dmg: float, p_poise: float, src_pos: Vector3, heavy: bool = false) -> void:
	if dead:
		return
	hp -= dmg
	poise -= p_poise
	flash_t = 0.16
	var push := global_position - src_pos
	push.y = 0.0
	if push.length() > 0.01:
		knock_vel = push.normalized() * (11.0 if heavy else 6.0)
	if enemy_type == "boss" and phase == 1 and hp <= max_hp * 0.52:
		phase = 2
		atk_dmg = 30.0
		move_spd = 6.2
		enemy_enraged.emit(global_position)
	if poise <= 0.0 and state != "stagger":
		poise = max_poise
		state = "stagger"
		state_t = 1.6 if enemy_type == "boss" else 1.1
	if hp <= 0.0:
		hp = 0.0
		dead = true
		dead_t = 0.0
		if telegraph_ring != null:
			telegraph_ring.visible = false
		enemy_died.emit(global_position, enemy_type == "boss")

func on_parried() -> void:
	state = "stagger"
	state_t = 1.5
	poise = maxf(0.0, poise - 45.0)

func step_enemy(dt: float, elapsed: float, player: PlayerController) -> void:
	flash_t = maxf(0.0, flash_t - dt)
	for m in flash_mats:
		if flash_t > 0.0:
			m.set_shader_parameter("flash_color", Vector3(1.0, 0.96, 0.90))
			m.set_shader_parameter("flash_amount", minf(0.65, flash_t * 4.0))
		elif enemy_type == "boss" and phase == 2:
			m.set_shader_parameter("flash_color", Vector3(0.76, 0.12, 0.08))
			m.set_shader_parameter("flash_amount", 0.20 + 0.10 * sin(elapsed * 7.0))
		else:
			m.set_shader_parameter("flash_amount", 0.0)

	if dead:
		dead_t += dt
		rig_root.rotation.x = lerpf(rig_root.rotation.x, -1.45, clampf(6.0 * dt, 0.0, 1.0))
		rig_root.position.y = lerpf(rig_root.position.y, -0.45, clampf(5.0 * dt, 0.0, 1.0))
		return

	atk_cd = maxf(0.0, atk_cd - dt)
	knock_vel = knock_vel.lerp(Vector3.ZERO, clampf(9.0 * dt, 0.0, 1.0))

	var to_p := player.global_position - global_position
	to_p.y = 0.0
	var dist := to_p.length()
	var ang_to_p := atan2(to_p.x, to_p.z)
	var horiz := Vector3.ZERO

	if state == "stagger":
		state_t -= dt
		rig_root.rotation.x = lerpf(rig_root.rotation.x, -0.30, 10.0 * dt)
		if state_t <= 0.0:
			state = "chase"
	elif state == "chase":
		rig_root.rotation.x = lerpf(rig_root.rotation.x, 0.08, 10.0 * dt)
		face_yaw = lerp_angle(face_yaw, ang_to_p, clampf(7.0 * dt, 0.0, 1.0))
		if not player.dead:
			if dist <= atk_range and atk_cd <= 0.0:
				state = "windup"
				state_t = 0.55 if enemy_type == "boss" else (0.70 if enemy_type == "brute" else 0.48)
				did_hit = false
				enemy_windup.emit(global_position, enemy_type == "brute" or (enemy_type == "boss" and phase == 2))
			else:
				var desired := to_p.normalized() if dist > atk_range * 0.85 else Vector3.ZERO
				if enemy_type == "archer" and dist < 9.5:
					desired = -to_p.normalized()
				horiz = desired * move_spd
	elif state == "windup":
		face_yaw = lerp_angle(face_yaw, ang_to_p, clampf(4.0 * dt, 0.0, 1.0))
		arm_r.rotation.x = lerpf(arm_r.rotation.x, -2.1, clampf(10.0 * dt, 0.0, 1.0))
		state_t -= dt
		if state_t <= 0.0:
			if enemy_type == "archer":
				enemy_fire_bolt.emit(global_position + Vector3(sin(face_yaw), 1.25, cos(face_yaw)), face_yaw, atk_dmg, self)
				state = "recover"
				state_t = 0.65
				atk_cd = 1.6
			else:
				state = "active"
				state_t = 0.24
				did_hit = false
	elif state == "active":
		arm_r.rotation.x = lerpf(arm_r.rotation.x, 0.65, clampf(22.0 * dt, 0.0, 1.0))
		horiz = Vector3(sin(face_yaw), 0.0, cos(face_yaw)) * (move_spd * 1.1)
		if not did_hit and dist <= atk_range + 0.85 and absf(wrapf(ang_to_p - face_yaw, -PI, PI)) < 1.35:
			did_hit = true
			var unblk := enemy_type == "brute" or (enemy_type == "boss" and phase == 2 and randf() < 0.35)
			enemy_hit_player.emit(atk_dmg, global_position, unblk, 12.0, self)
		state_t -= dt
		if state_t <= 0.0:
			state = "recover"
			state_t = 0.55
			atk_cd = 0.65 if (enemy_type == "boss" and phase == 2) else 1.05
	elif state == "recover":
		arm_r.rotation.x = lerpf(arm_r.rotation.x, 0.0, clampf(8.0 * dt, 0.0, 1.0))
		state_t -= dt
		if state_t <= 0.0:
			state = "chase"

	velocity.x = horiz.x + knock_vel.x
	velocity.z = horiz.z + knock_vel.z
	if not is_on_floor():
		velocity.y -= 28.0 * dt
	else:
		velocity.y = -0.5
	move_and_slide()

	if arena.size() > 0:
		global_position.x = clampf(global_position.x, arena.x0, arena.x1)
		global_position.z = clampf(global_position.z, arena.z0, arena.z1)
	var ty := WorldData.terrain_y(global_position.x, global_position.z)
	if global_position.y < ty:
		global_position.y = ty
	if telegraph_ring != null:
		telegraph_ring.visible = (state == "windup")
		if state == "windup":
			var pulse := 1.0 + sin(elapsed * 22.0) * 0.14
			telegraph_ring.scale = Vector3(pulse, 1.0, pulse)
	rotation.y = face_yaw
