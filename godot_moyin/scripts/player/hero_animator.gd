class_name HeroAnimator
extends Node3D

var ink_shader: Shader = preload("res://shaders/ink_pbr.gdshader")
var hero_glb: PackedScene = preload("res://assets/models/player/moyinke.glb")

var model_root: Node3D = null
var skel: Skeleton3D = null
var hero_mat: ShaderMaterial = null
var sword_attach: BoneAttachment3D = null
var sword_base: Marker3D = null
var sword_tip: Marker3D = null
var trail_mesh_inst: MeshInstance3D = null
var trail_mesh: ImmediateMesh = null
var trail_pts: Array = []
var trail_clock: float = 0.0
var foot_bones: PackedInt32Array = []
var ground_offset: float = 0.0

var bone_idx: Dictionary = {}
var rest_local_q: Array[Quaternion] = []
var rest_local_pos: Array[Vector3] = []
var rest_world_q: Array[Quaternion] = []
var rest_world_q_inv: Array[Quaternion] = []
var finger_targets: Array = []
var target_q: Array[Quaternion] = []

# Native Godot Animation resource extracted from moyinke.glb ('human_000089')
var walk_anim: Animation = null
var walk_dur: float = 1.033
var walk_rot_tracks: Dictionary = {} # bone_idx -> track_idx
var walk_hips_pos_track: int = -1
var walk_hips_z0: float = 0.0
var walk_hips_z1: float = 1.67
var walk_hips_x0: float = 0.0
var walk_phase: float = 0.0

# Auto-discovered Mixamo external animation clips (res://assets/animations/mixamo/<state>.fbx|.glb)
const MIXAMO_DIR: String = "res://assets/animations/mixamo"
const MIXAMO_SLOTS := ["idle", "run", "atk_1", "atk_2", "atk_3", "guard", "parry", "dodge", "skill_q", "skill_e", "stagger", "death"]
var mixamo_clips: Dictionary = {} # slot_name -> {anim, dur, tracks: [{bi, ti, src_rl_inv, src_wr, src_wr_inv}], hips_ti, x0, z0, z1}
var clip_time: float = 0.0
var last_slot: String = ""

func setup() -> void:
	model_root = hero_glb.instantiate()
	add_child(model_root)

	skel = _find_node_by_type(model_root, "Skeleton3D") as Skeleton3D
	var anim_player := _find_node_by_type(model_root, "AnimationPlayer") as AnimationPlayer
	var mesh_inst := _find_node_by_type(model_root, "MeshInstance3D") as MeshInstance3D

	if anim_player != null:
		anim_player.stop()
		for aname in anim_player.get_animation_list():
			if aname != "RESET":
				walk_anim = anim_player.get_animation(aname)
				walk_dur = maxf(0.1, walk_anim.length)
				break

	# Upgrade imported PBR StandardMaterial3D to our Chinese Ink-Wash PBR Shader!
	if mesh_inst != null and mesh_inst.mesh != null and mesh_inst.mesh.get_surface_count() > 0:
		var orig := mesh_inst.get_active_material(0)
		hero_mat = ShaderMaterial.new()
		hero_mat.shader = ink_shader
		hero_mat.set_shader_parameter("roughness_val", 0.94)
		hero_mat.set_shader_parameter("metallic_val", 0.28)
		hero_mat.set_shader_parameter("ink_rim", 0.34)
		hero_mat.set_shader_parameter("paper_rim", 0.22)
		if orig is StandardMaterial3D:
			var sm := orig as StandardMaterial3D
			if sm.albedo_texture != null:
				hero_mat.set_shader_parameter("albedo_tex", sm.albedo_texture)
			if sm.normal_texture != null:
				hero_mat.set_shader_parameter("normal_tex", sm.normal_texture)
			if sm.roughness_texture != null:
				hero_mat.set_shader_parameter("orm_tex", sm.roughness_texture)
		mesh_inst.material_override = hero_mat
		mesh_inst.extra_cull_margin = 4.0

	if skel == null:
		push_error("HeroAnimator: Skeleton3D not found in moyinke.glb!")
		return

	# Cache all 52 bone rest quaternions (local & global character-space!)
	var n := skel.get_bone_count()
	rest_local_q.resize(n)
	rest_local_pos.resize(n)
	rest_world_q.resize(n)
	rest_world_q_inv.resize(n)
	finger_targets.resize(n)
	target_q.resize(n)

	for i in range(n):
		var bname := skel.get_bone_name(i)
		bone_idx[bname] = i
		var lr := skel.get_bone_rest(i)
		var gr := skel.get_bone_global_rest(i)
		rest_local_q[i] = lr.basis.get_rotation_quaternion().normalized()
		rest_local_pos[i] = lr.origin
		rest_world_q[i] = gr.basis.get_rotation_quaternion().normalized()
		rest_world_q_inv[i] = rest_world_q[i].inverse()
		finger_targets[i] = null
		target_q[i] = rest_local_q[i]

	for foot in ["LeftToeBase", "RightToeBase"]:
		if bone_idx.has(foot):
			foot_bones.append(bone_idx[foot])

	# Map built-in mocap walk tracks to bone indices
	if walk_anim != null:
		for t in range(walk_anim.get_track_count()):
			var path := String(walk_anim.track_get_path(t))
			var colon := path.find(":")
			if colon < 0:
				continue
			var bname := path.substr(colon + 1)
			if not bone_idx.has(bname):
				continue
			var bi: int = bone_idx[bname]
			var tt := walk_anim.track_get_type(t)
			if tt == Animation.TYPE_ROTATION_3D:
				walk_rot_tracks[bi] = t
			elif tt == Animation.TYPE_POSITION_3D and bname == "Hips":
				walk_hips_pos_track = t
				var p0 := walk_anim.position_track_interpolate(t, 0.0)
				var p1 := walk_anim.position_track_interpolate(t, walk_dur)
				walk_hips_x0 = p0.x
				walk_hips_z0 = p0.z
				walk_hips_z1 = p1.z

	_bake_finger_poses()
	_attach_sword()
	_setup_sword_trail()
	_load_mixamo_pack()

func _normalize_bone_name(raw: String) -> String:
	var s := raw
	var colon := s.rfind(":")
	if colon >= 0:
		s = s.substr(colon + 1)
	if s.begins_with("mixamorig_"):
		s = s.substr(10)
	elif s.begins_with("mixamorig"):
		s = s.substr(9)
		if s.begins_with("_") or s.begins_with(":"):
			s = s.substr(1)
	return s

func _load_mixamo_pack() -> void:
	mixamo_clips.clear()
	if not DirAccess.dir_exists_absolute(ProjectSettings.globalize_path(MIXAMO_DIR)):
		return
	var loaded_names: Array[String] = []
	for slot in MIXAMO_SLOTS:
		var found_path := ""
		for ext in ["fbx", "glb", "gltf"]:
			var cand := "%s/%s.%s" % [MIXAMO_DIR, slot, ext]
			if ResourceLoader.exists(cand):
				found_path = cand
				break
		if found_path.is_empty():
			continue
		var ps := load(found_path) as PackedScene
		if ps == null:
			continue
		var inst := ps.instantiate()
		var ap := _find_node_by_type(inst, "AnimationPlayer") as AnimationPlayer
		var src_skel := _find_node_by_type(inst, "Skeleton3D") as Skeleton3D
		if ap != null:
			var anim: Animation = null
			for aname in ap.get_animation_list():
				if aname != "RESET":
					anim = ap.get_animation(aname)
					break
			if anim != null:
				var rec := _compile_mixamo_clip(anim, src_skel)
				if rec.tracks.size() > 0:
					mixamo_clips[slot] = rec
					loaded_names.append(slot)
		inst.queue_free()
	if loaded_names.size() > 0:
		print("[HeroAnimator] Loaded Mixamo clips: ", ", ".join(loaded_names))

func _compile_mixamo_clip(anim: Animation, src_skel: Skeleton3D) -> Dictionary:
	var src_map: Dictionary = {}
	if src_skel != null:
		for si in range(src_skel.get_bone_count()):
			var nb := _normalize_bone_name(src_skel.get_bone_name(si))
			var sl := src_skel.get_bone_rest(si).basis.get_rotation_quaternion().normalized()
			var sw := src_skel.get_bone_global_rest(si).basis.get_rotation_quaternion().normalized()
			src_map[nb] = {"rl_inv": sl.inverse(), "wr": sw, "wr_inv": sw.inverse()}

	var tracks: Array = []
	var hips_ti: int = -1
	var x0: float = 0.0
	var z0: float = 0.0
	var z1: float = 0.0
	var dur: float = maxf(0.1, anim.length)

	for ti in range(anim.get_track_count()):
		var pstr := String(anim.track_get_path(ti))
		var cpos := pstr.find(":")
		if cpos < 0:
			continue
		var nb := _normalize_bone_name(pstr.substr(cpos + 1))
		if not bone_idx.has(nb):
			continue
		var bi: int = bone_idx[nb]
		var tt := anim.track_get_type(ti)
		if tt == Animation.TYPE_ROTATION_3D:
			var sinfo: Dictionary = src_map.get(nb, {})
			tracks.append({
				"bi": bi,
				"ti": ti,
				"has_src": sinfo.size() > 0,
				"src_rl_inv": sinfo.get("rl_inv", Quaternion.IDENTITY),
				"src_wr": sinfo.get("wr", Quaternion.IDENTITY),
				"src_wr_inv": sinfo.get("wr_inv", Quaternion.IDENTITY),
			})
		elif tt == Animation.TYPE_POSITION_3D and nb == "Hips":
			hips_ti = ti
			var p0 := anim.position_track_interpolate(ti, 0.0)
			var p1 := anim.position_track_interpolate(ti, dur)
			x0 = p0.x; z0 = p0.z; z1 = p1.z

	return {"anim": anim, "dur": dur, "tracks": tracks, "hips_ti": hips_ti, "x0": x0, "z0": z0, "z1": z1}

func _sample_mixamo_clip(slot: String, t_sec: float, loop: bool, base_hip: Vector3) -> Vector3:
	var rec: Dictionary = mixamo_clips[slot]
	var anim: Animation = rec.anim
	var dur: float = rec.dur
	var sample_t := fposmod(t_sec, dur) if loop else clampf(t_sec, 0.0, dur)

	for tr in rec.tracks:
		var bi: int = tr.bi
		if finger_targets[bi] != null:
			continue # preserve sword fist grip & left-hand 剑诀!
		var q_clip := anim.rotation_track_interpolate(tr.ti, sample_t).normalized()
		if tr.has_src:
			# Character-space retargeting: maps source Mixamo delta cleanly onto moyinke.glb Skeleton3D!
			var dq_char: Quaternion = tr.src_wr * (tr.src_rl_inv * q_clip) * tr.src_wr_inv
			target_q[bi] = (rest_local_q[bi] * rest_world_q_inv[bi] * dq_char * rest_world_q[bi]).normalized()
		else:
			target_q[bi] = q_clip

	if rec.hips_ti >= 0:
		var hp := anim.position_track_interpolate(rec.hips_ti, sample_t)
		var u := sample_t / dur
		return Vector3(
			base_hip.x + (hp.x - rec.x0),
			maxf(0.18, hp.y),
			base_hip.z + (hp.z - lerpf(rec.z0, rec.z1, u))
		)
	return base_hip

func _find_node_by_type(node: Node, type_name: String) -> Node:
	if node.get_class() == type_name:
		return node
	for ch in node.get_children():
		var res := _find_node_by_type(ch, type_name)
		if res != null:
			return res
	return null

func _bake_finger_poses() -> void:
	# Right hand: tight sword-grip fist
	for fn in ["Index", "Middle", "Ring", "Pinky"]:
		_set_finger("RightHand%s1" % fn, 1.15)
		_set_finger("RightHand%s2" % fn, 1.38)
		_set_finger("RightHand%s3" % fn, 1.00)
	_set_finger("RightHandThumb1", 0.55, 0.25, -0.35)
	_set_finger("RightHandThumb2", 0.65)
	_set_finger("RightHandThumb3", 0.50)

	# Left hand: Chinese Wuxia 剑诀 (index & middle straight, ring & pinky curled!)
	for fn in ["Index", "Middle"]:
		_set_finger("LeftHand%s1" % fn, 0.04)
		_set_finger("LeftHand%s2" % fn, 0.04)
		_set_finger("LeftHand%s3" % fn, 0.03)
	for fn in ["Ring", "Pinky"]:
		_set_finger("LeftHand%s1" % fn, 1.32)
		_set_finger("LeftHand%s2" % fn, 1.48)
		_set_finger("LeftHand%s3" % fn, 1.05)
	_set_finger("LeftHandThumb1", 0.65, -0.35, 0.45)
	_set_finger("LeftHandThumb2", 0.62)
	_set_finger("LeftHandThumb3", 0.40)

	for i in range(skel.get_bone_count()):
		if finger_targets[i] != null:
			skel.set_bone_pose_rotation(i, finger_targets[i])

func _set_finger(bname: String, rx: float, ry: float = 0.0, rz: float = 0.0) -> void:
	if not bone_idx.has(bname):
		return
	var i: int = bone_idx[bname]
	var dq := Basis.from_euler(Vector3(rx, ry, rz), EULER_ORDER_XYZ).get_rotation_quaternion()
	finger_targets[i] = (rest_local_q[i] * dq).normalized()

func _attach_sword() -> void:
	sword_attach = BoneAttachment3D.new()
	sword_attach.name = "SwordRightHand"
	sword_attach.bone_name = "RightHand"
	skel.add_child(sword_attach)

	var mount := Node3D.new()
	mount.position = Vector3(0.0, 0.068, 0.028)
	mount.rotation = Vector3(0.0, PI * 0.5, PI)
	sword_attach.add_child(mount)

	# Sculpted Tang Sword 「墨痕」
	var m_blade := StandardMaterial3D.new()
	m_blade.albedo_color = Color(0.14, 0.16, 0.20)
	m_blade.metallic = 0.88
	m_blade.roughness = 0.22

	var m_edge := StandardMaterial3D.new()
	m_edge.albedo_color = Color(0.76, 0.80, 0.86)
	m_edge.metallic = 0.92
	m_edge.roughness = 0.18
	m_edge.emission_enabled = true
	m_edge.emission = Color(0.75, 0.82, 0.90)
	m_edge.emission_energy_multiplier = 0.25

	var m_gold := StandardMaterial3D.new()
	m_gold.albedo_color = Color(0.85, 0.68, 0.28)
	m_gold.metallic = 0.80
	m_gold.roughness = 0.30

	var m_red := StandardMaterial3D.new()
	m_red.albedo_color = Color(0.68, 0.12, 0.09)
	m_red.roughness = 0.60

	var blade := MeshInstance3D.new()
	var b_box := BoxMesh.new()
	b_box.size = Vector3(0.014, 0.048, 1.06)
	blade.mesh = b_box
	blade.material_override = m_blade
	blade.position = Vector3(0, 0, 0.62)
	mount.add_child(blade)

	var edge := MeshInstance3D.new()
	var e_box := BoxMesh.new()
	e_box.size = Vector3(0.008, 0.012, 1.02)
	edge.mesh = e_box
	edge.material_override = m_edge
	edge.position = Vector3(0, -0.026, 0.61)
	mount.add_child(edge)

	var guard := MeshInstance3D.new()
	var g_cyl := CylinderMesh.new()
	g_cyl.top_radius = 0.052
	g_cyl.bottom_radius = 0.048
	g_cyl.height = 0.028
	guard.mesh = g_cyl
	guard.rotation.x = PI * 0.5
	guard.scale = Vector3(0.65, 1.0, 1.35)
	guard.material_override = m_gold
	guard.position = Vector3(0, 0, 0.09)
	mount.add_child(guard)

	var grip := MeshInstance3D.new()
	var gr_cyl := CylinderMesh.new()
	gr_cyl.top_radius = 0.017
	gr_cyl.bottom_radius = 0.020
	gr_cyl.height = 0.26
	grip.mesh = gr_cyl
	grip.rotation.x = PI * 0.5
	grip.material_override = m_red
	grip.position = Vector3(0, 0, -0.05)
	mount.add_child(grip)

	var pommel := MeshInstance3D.new()
	var p_tor := TorusMesh.new()
	p_tor.inner_radius = 0.018
	p_tor.outer_radius = 0.030
	pommel.mesh = p_tor
	pommel.material_override = m_gold
	pommel.position = Vector3(0, 0, -0.19)
	mount.add_child(pommel)

	sword_base = Marker3D.new()
	sword_base.position = Vector3(0, 0, 0.14)
	mount.add_child(sword_base)

	sword_tip = Marker3D.new()
	sword_tip.position = Vector3(0, 0, 1.22)
	mount.add_child(sword_tip)

func _setup_sword_trail() -> void:
	trail_mesh = ImmediateMesh.new()
	trail_mesh_inst = MeshInstance3D.new()
	trail_mesh_inst.mesh = trail_mesh
	trail_mesh_inst.top_level = true
	var tm := StandardMaterial3D.new()
	tm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	tm.cull_mode = BaseMaterial3D.CULL_DISABLED
	tm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	tm.vertex_color_use_as_albedo = true
	trail_mesh_inst.material_override = tm
	add_child(trail_mesh_inst)

func set_flash(col: Color, amount: float) -> void:
	if hero_mat != null:
		hero_mat.set_shader_parameter("flash_color", Vector3(col.r, col.g, col.b))
		hero_mat.set_shader_parameter("flash_amount", clampf(amount, 0.0, 0.55))

func reset_motion() -> void:
	walk_phase = 0.0
	clip_time = 0.0
	last_slot = ""
	ground_offset = 0.0
	trail_pts.clear()
	if trail_mesh != null:
		trail_mesh.clear_surfaces()

func _set_delta(bname: String, rx: float, ry: float, rz: float) -> void:
	if not bone_idx.has(bname):
		return
	var i: int = bone_idx[bname]
	var dq := Basis.from_euler(Vector3(rx, ry, rz), EULER_ORDER_YXZ).get_rotation_quaternion()
	target_q[i] = (rest_local_q[i] * rest_world_q_inv[i] * dq * rest_world_q[i]).normalized()

func _blend_delta(bname: String, rx: float, ry: float, rz: float, w: float) -> void:
	if not bone_idx.has(bname):
		return
	var i: int = bone_idx[bname]
	var dq := Basis.from_euler(Vector3(rx, ry, rz), EULER_ORDER_YXZ).get_rotation_quaternion()
	var q_d := (rest_local_q[i] * rest_world_q_inv[i] * dq * rest_world_q[i]).normalized()
	target_q[i] = target_q[i].slerp(q_d, w)

func update_pose(p_state: Dictionary, elapsed: float, dt: float) -> void:
	if skel == null:
		return

	var n := skel.get_bone_count()
	for i in range(n):
		target_q[i] = finger_targets[i] if finger_targets[i] != null else rest_local_q[i]

	var base_hip: Vector3 = rest_local_pos[0]
	var hip_target: Vector3 = base_hip

	var spd: float = p_state.get("spd", 0.0)
	var move_fac := clampf(spd / 9.0, 0.0, 1.0)
	var breath := sin(elapsed * 2.5)
	var state: String = p_state.get("state", "idle")
	var dead: bool = p_state.get("dead", false)
	var guard_on: bool = p_state.get("guard_on", false)
	var searching: bool = p_state.get("searching", false)
	var parry_fx: float = p_state.get("parry_fx", 0.0)
	var q_fx: float = p_state.get("q_fx", 0.0)
	var combo: int = p_state.get("combo", 0)
	var st_t: float = p_state.get("t", 0.0)
	var st_dur: float = maxf(0.01, p_state.get("dur", 0.4))
	var forward: float = p_state.get("forward", 0.0)
	var lateral: float = p_state.get("lateral", 0.0)
	var strafing := absf(lateral) > maxf(0.55, absf(forward) * 0.82)
	var hit_start: float = p_state.get("hit_start", 0.10)
	var hit_end: float = p_state.get("hit_end", 0.30)
	var hurt: float = p_state.get("hurt_fx", 0.0)
	if state == "idle" and spd > 0.12:
		var rate := (0.48 + 1.33 * move_fac) * (-1.0 if forward < -0.4 and not strafing else 1.0)
		walk_phase = fposmod(walk_phase + dt * rate, walk_dur)
	var gait := walk_phase / walk_dur * TAU

	var blend: float = 14.0
	var emit_trail: bool = false
	var trail_col := Color(0.92, 0.89, 0.82, 0.85)
	var spin_y: float = 0.0
	var lift: float = 0.0

	# Check if an external Mixamo professional clip is installed for the current action state!
	var active_slot := "idle"
	var slot_loop := true
	var slot_t := elapsed
	if dead:
		active_slot = "death"; slot_loop = false; slot_t = p_state.get("dead_t", 0.0); blend = 10.0
	elif state == "dodge":
		active_slot = "dodge"; slot_loop = false; slot_t = st_t; blend = 26.0
	elif state == "cast":
		active_slot = "skill_e"; slot_loop = false; slot_t = st_t; blend = 26.0; emit_trail = st_t > 0.18 and st_t < 0.36; trail_col = Color(0.88, 0.16, 0.12, 0.92)
	elif state == "attack":
		active_slot = "atk_%d" % (clampi(combo, 0, 2) + 1); slot_loop = false; slot_t = st_t; blend = 28.0
		emit_trail = st_t >= hit_start - 0.025 and st_t <= hit_end + 0.055
		if combo == 2:
			trail_col = Color(0.89, 0.17, 0.12, 0.92)
	elif parry_fx > 0.0:
		active_slot = "parry"; slot_loop = false; slot_t = 0.34 - parry_fx; blend = 32.0; emit_trail = true; trail_col = Color(1.0, 0.82, 0.40, 0.92)
	elif q_fx > 0.0:
		active_slot = "skill_q"; slot_loop = false; slot_t = 0.36 - q_fx; blend = 30.0; emit_trail = true
	elif state == "stagger":
		active_slot = "stagger"; slot_loop = false; slot_t = 0.8 - st_t; blend = 22.0
	elif hurt > 0.0:
		active_slot = "stagger"; slot_loop = false; slot_t = 0.3 - hurt; blend = 28.0
	elif guard_on:
		active_slot = "guard"; slot_loop = true; slot_t = elapsed; blend = 20.0
	elif searching or strafing:
		active_slot = ""
	elif move_fac > 0.06:
		active_slot = "run"; slot_loop = true; blend = 18.0
		if last_slot != "run":
			clip_time = 0.0
		clip_time += dt * (0.62 + 0.88 * move_fac) * (-1.0 if forward < -0.4 else 1.0)
		slot_t = clip_time
	last_slot = active_slot

	if mixamo_clips.has(active_slot):
		# Stretch one-shot combat clips cleanly to match gameplay swing/skill timing!
		var rec_dur: float = mixamo_clips[active_slot].dur
		var mapped_t := slot_t
		if not slot_loop and state == "attack":
			mapped_t = clampf(st_t / st_dur, 0.0, 1.0) * rec_dur
		elif not slot_loop and state == "cast":
			mapped_t = clampf(st_t / 0.50, 0.0, 1.0) * rec_dur
		elif not slot_loop and state == "dodge":
			mapped_t = clampf(st_t / 0.28, 0.0, 1.0) * rec_dur
		hip_target = _sample_mixamo_clip(active_slot, mapped_t, slot_loop, base_hip)
	elif dead:
		blend = 17.0
		var dead_t: float = p_state.get("dead_t", 0.0)
		var buckle := smoothstep(0.0, 0.29, dead_t)
		var fall := smoothstep(0.25, 0.93, dead_t)
		var d := 0.43 * buckle + 0.57 * fall
		hip_target = base_hip + Vector3(-0.1 * fall, -0.38 * buckle - 0.35 * fall, 0.20 * fall)
		_set_delta("Hips", d * 1.42, 0.18 * d, 0.12 * d)
		_set_delta("Spine", 0.22 * d, 0, 0)
		_set_delta("Head", -0.35 * d, 0.25 * d, 0.2 * d)
		_set_delta("RightArm", -0.25, 0.35, 0.72)
		_set_delta("LeftArm", -0.35, -0.30, -0.65)
		_set_delta("LeftUpLeg", -0.60 * buckle + 0.4 * fall, 0.10, 0.12)
		_set_delta("LeftLeg", 1.34 * buckle - 0.73 * fall, 0, 0)
		_set_delta("RightUpLeg", 0.52 * buckle - 0.32 * fall, -0.07, -0.12)
		_set_delta("RightLeg", 1.28 * buckle - 0.81 * fall, 0, 0)

	elif state == "dodge":
		blend = 32.0
		var f := st_t / st_dur
		var tuck := smoothstep(0.0, 0.21, f) * (1.0 - smoothstep(0.62, 1.0, f))
		var side: float = p_state.get("dodge_lateral", 0.0)
		var travel: float = p_state.get("dodge_forward", 1.0)
		hip_target = Vector3(base_hip.x + side * tuck * 0.12, 0.83 - 0.20 * tuck, base_hip.z)
		_set_delta("Hips", 0.26 * travel, -0.24 + side * 0.21, -side * 0.42 * tuck)
		_set_delta("Spine", 0.24, 0.14, 0)
		_set_delta("Spine1", 0.22, 0.14, 0)
		_set_delta("Spine2", 0.18, 0.12, 0)
		_set_delta("Neck", -0.28, 0, 0)
		_set_delta("Head", -0.30, 0.08, 0)
		_set_delta("RightArm", 0.72, -0.32, 0.92)
		_set_delta("RightForeArm", 0, 0.25, 0)
		_set_delta("RightHand", -0.18, -2.55, 0.12)
		_set_delta("LeftArm", -0.78, -0.22, -0.95)
		_set_delta("LeftForeArm", 0, -0.95, 0)
		_set_delta("LeftUpLeg", -0.38 - travel * tuck * 0.67, 0.06, 0.12 - side * tuck * 0.36)
		_set_delta("LeftLeg", 0.51 + tuck * 0.72, 0, 0)
		_set_delta("RightUpLeg", 0.29 + travel * tuck * 0.49, -0.08, -0.12 - side * tuck * 0.36)
		_set_delta("RightLeg", 0.44 + tuck * 0.36, 0, 0)

	elif state == "cast":
		blend = 26.0
		trail_col = Color(0.88, 0.16, 0.12, 0.92)
		var f := clampf(st_t / 0.50, 0.0, 1.0)
		if f < 0.56:
			var u := f / 0.56
			lift = sin(u * PI) * 0.92
			hip_target = Vector3(base_hip.x, 0.91 - sin(u * PI) * 0.08, base_hip.z)
			_set_delta("Hips", -0.25 + u * 0.75, -0.15, 0)
			_set_delta("RightArm", -0.35, 0.45, -1.15); _set_delta("RightForeArm", 0, 0.65, 0)
			_set_delta("LeftArm", -0.45, -0.55, 0.95); _set_delta("LeftForeArm", 0, -0.85, 0)
			_set_delta("LeftUpLeg", -0.95, 0.06, 0.12); _set_delta("LeftLeg", 1.45, 0, 0)
			_set_delta("RightUpLeg", -0.35, -0.06, -0.12); _set_delta("RightLeg", 1.15, 0, 0)
		else:
			hip_target = Vector3(base_hip.x, lerpf(0.55, 0.86, smoothstep(0.33, 0.50, st_t)), base_hip.z)
			_set_delta("Hips", 0.35, 0.20, 0)
			_set_delta("Spine", 0.25, 0.10, 0); _set_delta("Spine2", 0.15, 0.10, 0)
			_set_delta("Head", -0.42, -0.15, 0)
			_set_delta("RightArm", -0.88, 0.15, 0.96); _set_delta("RightForeArm", 0, 0.25, 0)
			_set_delta("RightHand", 1.18, -0.18, 0)
			_set_delta("LeftArm", 0.35, 0.45, -0.78); _set_delta("LeftForeArm", 0, -0.55, 0)
			_set_delta("LeftUpLeg", -1.15, 0.08, 0.16); _set_delta("LeftLeg", 1.55, 0, 0)
			_set_delta("RightUpLeg", 0.68, -0.08, -0.16); _set_delta("RightLeg", 1.22, 0, 0)

	elif state == "attack":
		blend = 30.0
		var f := clampf(st_t / st_dur, 0.0, 1.0)
		if combo == 0:
			if f < 0.25:
				var a := f / 0.25
				hip_target = Vector3(base_hip.x, 0.86, base_hip.z)
				_set_delta("Hips", 0.08, -0.42 * a, 0)
				_set_delta("Spine", 0.10, -0.25 * a, 0); _set_delta("Spine2", 0.06, -0.22 * a, 0)
				_set_delta("RightArm", -0.15, -0.75 * a, 0.28); _set_delta("RightForeArm", 0, 0.55 * a, 0)
				_set_delta("LeftArm", -0.55, -0.55, -0.72); _set_delta("LeftForeArm", 0, -1.10, 0)
				_set_delta("LeftUpLeg", -0.48, 0.10, 0.12); _set_delta("LeftLeg", 0.58, 0, 0)
				_set_delta("RightUpLeg", 0.44, -0.18, -0.12); _set_delta("RightLeg", 0.32, 0, 0)
			else:
				var s := clampf((f - 0.25) / 0.45, 0.0, 1.0)
				s = 1.0 - pow(1.0 - s, 3.0)
				hip_target = Vector3(base_hip.x, 0.85, base_hip.z)
				_set_delta("Hips", 0.14, lerpf(-0.42, 0.38, s), 0)
				_set_delta("Spine", 0.12, lerpf(-0.25, 0.28, s), 0); _set_delta("Spine2", 0.08, lerpf(-0.22, 0.28, s), 0)
				_set_delta("RightArm", 0.22, lerpf(-0.75, 1.55, s), lerpf(0.28, 0.52, s))
				_set_delta("RightForeArm", 0, lerpf(0.55, 0.25, s), 0)
				_set_delta("LeftArm", 0.38 * s, 0.52 * s, -0.82); _set_delta("LeftForeArm", 0, -0.62, 0)
				_set_delta("LeftUpLeg", -0.58, 0.08, 0.12); _set_delta("LeftLeg", 0.68, 0, 0)
				_set_delta("RightUpLeg", 0.54, -0.15, -0.12); _set_delta("RightLeg", 0.26, 0, 0)
		elif combo == 1:
			trail_col = Color(0.95, 0.91, 0.83, 0.88)
			var s := clampf((f - 0.20) / 0.48, 0.0, 1.0)
			s = 1.0 - pow(1.0 - s, 3.0)
			hip_target = Vector3(base_hip.x, 0.86 + sin(s * PI) * 0.08, base_hip.z)
			_set_delta("Hips", lerpf(0.16, -0.06, s), lerpf(0.42, -0.45, s), 0)
			_set_delta("Spine", lerpf(0.14, -0.06, s), lerpf(0.26, -0.28, s), 0)
			_set_delta("RightArm", lerpf(-0.20, -0.35, s), lerpf(1.35, -0.55, s), lerpf(0.92, -0.72, s))
			_set_delta("RightForeArm", 0, lerpf(0.45, 0.22, s), 0)
			_set_delta("LeftArm", -0.35, 0.25, -0.78); _set_delta("LeftForeArm", 0, -0.82, 0)
			_set_delta("LeftUpLeg", 0.34, 0.08, 0.10); _set_delta("LeftLeg", 0.28, 0, 0)
			_set_delta("RightUpLeg", -0.56, -0.08, -0.10); _set_delta("RightLeg", 0.62, 0, 0)
		else:
			trail_col = Color(0.89, 0.17, 0.12, 0.92)
			var spin := smoothstep(0.07, 0.42, st_t)
			spin_y = spin * TAU
			lift = sin(minf(1.0, f / 0.83) * PI) * 0.42
			hip_target = Vector3(base_hip.x, 0.89, base_hip.z)
			_set_delta("Hips", 0.22, 0.25, 0)
			_set_delta("Spine", 0.14, 0.22, 0); _set_delta("Spine2", 0.08, 0.22, 0)
			_set_delta("RightArm", 0.05, 0.65, 0.18); _set_delta("RightForeArm", 0, 0.18, 0)
			_set_delta("LeftArm", -0.25, -0.25, -0.28); _set_delta("LeftForeArm", 0, -0.55, 0)
			_set_delta("LeftUpLeg", -0.62, 0.06, 0.16); _set_delta("LeftLeg", 0.95, 0, 0)
			_set_delta("RightUpLeg", 0.42, -0.06, -0.16); _set_delta("RightLeg", 0.85, 0, 0)

	elif parry_fx > 0.0:
		blend = 34.0
		var age := 0.34 - parry_fx
		var knock := smoothstep(0.0, 0.095, age)
		var lower := smoothstep(0.17, 0.34, age)
		emit_trail = age > 0.025 and age < 0.17
		trail_col = Color(1.0, 0.82, 0.40, 0.92)
		hip_target = Vector3(base_hip.x, 0.88, base_hip.z)
		_set_delta("Hips", -0.04, 0.36, 0)
		_set_delta("Spine2", -0.05, 0.24, 0)
		_set_delta("RightArm", -0.48, lerpf(0.70, -0.48, knock) + lower * 0.56, lerpf(0.68, -0.70, knock) + lower * 0.6)
		_set_delta("RightForeArm", 0, 1.08 - knock * 0.76, 0)
		_set_delta("LeftArm", -0.55, 0.35, -0.55); _set_delta("LeftForeArm", 0, -0.75, 0)
		_set_delta("LeftUpLeg", -0.45, 0.10, 0.12); _set_delta("LeftLeg", 0.56, 0, 0)
		_set_delta("RightUpLeg", 0.48, -0.16, -0.12); _set_delta("RightLeg", 0.32, 0, 0)

	elif q_fx > 0.0:
		blend = 32.0
		var age := 0.36 - q_fx
		emit_trail = age < 0.19
		var s := smoothstep(0.0, 0.14, age)
		hip_target = Vector3(base_hip.x, 0.83, base_hip.z)
		_set_delta("Hips", 0.18, lerpf(0.55, -0.48, s), 0)
		_set_delta("Spine", 0.14, lerpf(0.32, -0.30, s), 0)
		_set_delta("RightArm", 0.12, lerpf(1.42, -0.72, s), 0.36); _set_delta("RightForeArm", 0, lerpf(0.55, 0.16, s), 0)
		_set_delta("LeftArm", -0.35, -0.45, -0.92); _set_delta("LeftForeArm", 0, -1.15, 0)
		_set_delta("LeftUpLeg", -0.62, 0.08, 0.14); _set_delta("LeftLeg", 0.72, 0, 0)
		_set_delta("RightUpLeg", 0.58, -0.16, -0.14); _set_delta("RightLeg", 0.35, 0, 0)

	elif state == "stagger" or hurt > 0.0:
		blend = 29.0
		var recoil := 1.16 * smoothstep(0.02, 0.72, st_t) if state == "stagger" else smoothstep(0.0, 0.24, hurt)
		var side: float = p_state.get("hit_side", 0.0)
		hip_target = Vector3(base_hip.x - side * recoil * 0.05, 0.91 - 0.09 * recoil, base_hip.z)
		_set_delta("Hips", -0.22 * recoil, 0.15 * side * recoil, side * recoil * 0.16)
		_set_delta("Spine", -0.22 * recoil, side * 0.17, 0); _set_delta("Spine2", -0.14 * recoil, 0, 0)
		_set_delta("RightArm", -0.35, -0.35, 0.52); _set_delta("RightForeArm", 0, 0.75, 0)
		_set_delta("LeftArm", -0.35, 0.35, -0.52); _set_delta("LeftForeArm", 0, -0.75, 0)
		_set_delta("LeftUpLeg", -0.32, 0.08, 0.12); _set_delta("LeftLeg", 0.48, 0, 0)
		_set_delta("RightUpLeg", 0.34, -0.08, -0.12); _set_delta("RightLeg", 0.42, 0, 0)

	elif guard_on:
		blend = 22.0
		var g_sw := sin(gait) * 0.68 * move_fac
		var raise := smoothstep(0.0, 0.12, float(p_state.get("guard_t", 1.0)))
		var block := smoothstep(0.0, 0.14, float(p_state.get("block_fx", 0.0)))
		hip_target = Vector3(base_hip.x, 0.83 - block * 0.055 + absf(cos(gait)) * move_fac * 0.05, base_hip.z)
		_set_delta("Hips", 0.10, -0.28, 0)
		_set_delta("Spine", 0.08, 0.10, 0); _set_delta("Spine2", 0.06, 0.12, 0)
		_set_delta("RightArm", -0.33 - raise * 0.29 + block * 0.19, 0.5 + 0.42 * raise, 0.91 - 0.29 * raise)
		_set_delta("RightForeArm", 0, 0.71 + 0.61 * raise - block * 0.3, 0)
		_set_delta("RightHand", -0.68, 0.25, 0.55)
		_set_delta("LeftArm", -0.58, -0.82, -0.68); _set_delta("LeftForeArm", 0, -1.25, 0)
		_set_delta("LeftUpLeg", -0.52 + g_sw, 0.10, 0.14); _set_delta("LeftLeg", 0.68, 0, 0)
		_set_delta("RightUpLeg", 0.42 - g_sw, -0.18, -0.14); _set_delta("RightLeg", 0.48, 0, 0)

	elif searching:
		blend = 12.0
		hip_target = Vector3(base_hip.x, 0.55, base_hip.z)
		_set_delta("Hips", 0.22, 0.12, 0)
		_set_delta("Spine", 0.20, 0, 0); _set_delta("Spine2", 0.12, 0, 0)
		_set_delta("LeftArm", -0.82 + sin(elapsed * 7.5) * 0.10, -0.25, -0.88); _set_delta("LeftForeArm", 0, -0.65, 0)
		_set_delta("RightArm", 0.35, -0.20, 1.05); _set_delta("RightForeArm", 0, 0.55, 0)
		_set_delta("LeftUpLeg", -1.18, 0.08, 0.14); _set_delta("LeftLeg", 1.58, 0, 0)
		_set_delta("RightUpLeg", 0.62, -0.10, -0.14); _set_delta("RightLeg", 1.38, 0, 0)

	elif move_fac > 0.06 and strafing:
		blend = 22.0
		var side_step := sin(gait) * signf(lateral) * lerpf(0.16, 0.43, move_fac)
		var left_lift := maxf(0.0, cos(gait) * signf(lateral))
		var right_lift := maxf(0.0, -cos(gait) * signf(lateral))
		hip_target.y = 0.87 + absf(cos(gait)) * 0.032
		_set_delta("Hips", 0.09, -0.15, -lateral * 0.012)
		_set_delta("Spine", 0.11, 0.13, lateral * 0.009)
		_set_delta("RightArm", 0.20, -0.28, 1.01); _set_delta("RightForeArm", 0, 0.63, 0)
		_set_delta("LeftArm", -0.4, -0.35, -0.97); _set_delta("LeftForeArm", 0, -1.0, 0)
		_set_delta("LeftUpLeg", -0.17 - left_lift * 0.37, 0.09, 0.16 + side_step)
		_set_delta("RightUpLeg", 0.10 - right_lift * 0.39, -0.08, -0.16 + side_step)
		_set_delta("LeftLeg", 0.24 + left_lift * 0.68, 0, 0)
		_set_delta("RightLeg", 0.23 + right_lift * 0.68, 0, 0)
		_set_delta("LeftFoot", -left_lift * 0.28, 0.05, -side_step * 0.26)
		_set_delta("RightFoot", -right_lift * 0.28, -0.05, -side_step * 0.26)

	elif move_fac > 0.06 and walk_anim != null:
		# Real Built-in Mocap Locomotion ('human_000089') + Upper-Body 「背剑疾奔」 Layer!
		blend = 18.0
		for bi in walk_rot_tracks:
			if finger_targets[bi] != null:
				continue
			target_q[bi] = walk_anim.rotation_track_interpolate(walk_rot_tracks[bi], walk_phase).normalized()
		if walk_hips_pos_track >= 0:
			var hp := walk_anim.position_track_interpolate(walk_hips_pos_track, walk_phase)
			var u := walk_phase / walk_dur
			hip_target = Vector3(
				base_hip.x + (hp.x - walk_hips_x0),
				hp.y - 0.03 * move_fac,
				base_hip.z + (hp.z - lerpf(walk_hips_z0, walk_hips_z1, u))
			)
		var sw_cyc := gait
		_blend_delta("Spine", (-0.11 if forward < 0.0 else 0.18) * move_fac, 0, 0, 0.72)
		_blend_delta("Spine1", 0.16 * move_fac, -cos(sw_cyc) * 0.12 * move_fac, 0, 0.72)
		_blend_delta("Spine2", 0.14 * move_fac, -cos(sw_cyc) * 0.14 * move_fac, 0, 0.75)
		_blend_delta("Neck", -0.22 * move_fac, 0, 0, 0.85)
		_blend_delta("Head", -0.20 * move_fac, 0, 0, 0.85)
		_set_delta("RightShoulder", 0, -0.18, 0.10)
		_set_delta("RightArm", 0.72 * move_fac + sin(sw_cyc) * 0.12, -0.32, 0.92)
		_set_delta("RightForeArm", 0, 0.24, 0)
		_set_delta("RightHand", -0.18, lerpf(-0.60, -1.36, move_fac), 0.12)
		_blend_delta("LeftArm", -sin(sw_cyc) * 0.68 * move_fac - 0.15, -0.12, -1.06, 0.72)
		_blend_delta("LeftForeArm", 0, -0.95 - maxf(0.0, sin(sw_cyc)) * 0.35, 0, 0.80)

	else:
		# Heroic Coiled Wuxia Combat Idle Stance (侧身三七步 · 剑诀低剑待机)
		blend = 10.0
		hip_target = Vector3(base_hip.x, 0.89 + breath * 0.012, base_hip.z)
		_set_delta("Hips", 0.04, -0.28, 0)
		_set_delta("Spine", 0.04, 0.10, 0)
		_set_delta("Spine1", 0.03 + breath * 0.015, 0.10, 0)
		_set_delta("Spine2", 0.03 + breath * 0.018, 0.12, 0)
		_set_delta("Neck", -0.04, -0.04, 0)
		_set_delta("Head", -0.03, -0.04 + sin(elapsed * 0.85) * 0.06, 0)
		_set_delta("RightShoulder", 0, -0.12, 0.10 + breath * 0.02)
		_set_delta("RightArm", 0.26 + breath * 0.025, -0.44, 1.02)
		_set_delta("RightForeArm", 0, 0.32, 0)
		_set_delta("RightHand", 0.42, -0.58, 0.08)
		_set_delta("LeftShoulder", 0, -0.08, -0.10 - breath * 0.02)
		_set_delta("LeftArm", -0.44 + breath * 0.025, -0.42, -1.04)
		_set_delta("LeftForeArm", 0, -1.28, 0)
		_set_delta("LeftHand", -0.18, 0.12, 0.22)
		_set_delta("LeftUpLeg", -0.28, 0.12, 0.10); _set_delta("LeftLeg", 0.36, 0, 0); _set_delta("LeftFoot", -0.08, 0, 0)
		_set_delta("RightUpLeg", 0.24, -0.22, -0.12); _set_delta("RightLeg", 0.30, 0, 0); _set_delta("RightFoot", -0.06, 0, 0)

	if not dead and state == "idle" and not guard_on and not searching and hurt <= 0.0 and parry_fx <= 0.0 and q_fx <= 0.0:
		var drink: float = p_state.get("drink_fx", 0.0)
		if drink > 0.0:
			var age := 0.40 - drink
			var w := smoothstep(0.0, 0.13, age) * (1.0 - smoothstep(0.24, 0.40, age))
			_blend_delta("LeftArm", -1.28, -0.74, -0.69, w)
			_blend_delta("LeftForeArm", -0.47, -1.42, 0.13, w)
			_blend_delta("LeftHand", 0.42, 0.28, -0.2, w)
			_blend_delta("Head", -0.16, 0.14, 0.0, w)
		elif p_state.get("extracting", false):
			_blend_delta("RightArm", -0.60, 0.40, 0.95, 0.8)
			_blend_delta("RightForeArm", 0, 1.08, 0, 0.8)
			_blend_delta("RightHand", -0.77, -0.41, 0.11, 0.8)
			_blend_delta("Head", 0.09, 0, 0, 0.7)

	var k := 1.0 - exp(-blend * dt)
	for i in range(n):
		var cur_q := skel.get_bone_pose_rotation(i)
		skel.set_bone_pose_rotation(i, cur_q.slerp(target_q[i], k))
	var cur_hp := skel.get_bone_pose_position(0)
	skel.set_bone_pose_position(0, cur_hp.lerp(hip_target, k))
	model_root.rotation.y = spin_y
	skel.force_update_all_bone_transforms()
	var min_clearance := INF
	for foot in foot_bones:
		var sole := skel.to_global(skel.get_bone_global_pose(foot).origin)
		var floor_y := WorldData.terrain_y(sole.x, sole.z)
		min_clearance = minf(min_clearance, sole.y - model_root.position.y - floor_y)
	var correction := clampf(0.035 - min_clearance, -0.25, 0.30) if not foot_bones.is_empty() else 0.0
	if dead:
		correction *= 1.0 - smoothstep(0.28, 0.87, float(p_state.get("dead_t", 0.0)))
	ground_offset = lerpf(ground_offset, correction, 1.0 - exp(-24.0 * dt))
	model_root.position.y = ground_offset + lift

	trail_clock += dt
	var had_trail := not trail_pts.is_empty()
	if emit_trail and not dead and sword_base != null and sword_tip != null:
		if had_trail and sword_base.global_position.distance_squared_to(trail_pts.front().b) > 9.0:
			trail_pts.clear()
		trail_pts.push_front({"b": sword_base.global_position, "t": sword_tip.global_position, "c": trail_col, "time": trail_clock})
	while not trail_pts.is_empty() and (trail_pts.size() > 18 or trail_clock - trail_pts.back().time > 0.19):
		trail_pts.pop_back()
	if had_trail or not trail_pts.is_empty():
		_rebuild_trail()

func _rebuild_trail() -> void:
	if trail_mesh == null:
		return
	trail_mesh.clear_surfaces()
	var n := trail_pts.size()
	if n < 2:
		return
	trail_mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLE_STRIP)
	for i in range(n):
		var pt: Dictionary = trail_pts[i]
		var fade := pow(maxf(0.0, 1.0 - (trail_clock - float(pt.time)) / 0.19), 1.45)
		var c_out: Color = pt.c
		c_out.a = fade * 0.90
		var c_in := Color(0.07, 0.07, 0.09, fade * 0.32)
		trail_mesh.surface_set_color(c_in)
		trail_mesh.surface_add_vertex(pt.b)
		trail_mesh.surface_set_color(c_out)
		trail_mesh.surface_add_vertex(pt.t)
	trail_mesh.surface_end()
