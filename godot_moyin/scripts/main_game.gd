extends Node3D

var world: WorldBuilder = null
var player: PlayerController = null
var hud: HudController = null
var vfx: CombatVFXManager = null
var audio: CombatAudioManager = null
var cam: Camera3D = null

var mode: String = "title" # "title" | "play" | "defeat" | "over"
var cam_mode: String = "tps" # "tps" | "high"
var cam_yaw: float = PI * 0.5
var cam_pitch: float = 0.28
var elapsed: float = 0.0

# Game-feel feedback state (G-01 Hitstop, G-02 Camera Shake, G-03 Dynamic FOV Punch)
var hitstop_t: float = 0.0
var shake_amt: float = 0.0
var fov_boost: float = 0.0

var phase: String = "explore" # "explore" | "fight" | "extract"
var wave_id: int = 0
var wave_idx: int = 0
var cleared: Dictionary = {}
var enemies: Array[EnemyActor] = []
var boss_ref: EnemyActor = null
var projectiles: Array = []
var fx_rings: Array = []

var coins: int = 0
var items: Array = []
var objective: String = "搜刮竹林 · 潜入寒鸦寨"
var fog_t: float = -1.0
var extract_t: float = 0.0

# Optional automated QA screenshot capture via CLI: -- --qa-shot <path>
var qa_shot_path: String = ""
var qa_frames: int = 0

func _ready() -> void:
	world = WorldBuilder.new()
	add_child(world)
	world.build_world()

	vfx = CombatVFXManager.new()
	add_child(vfx)

	audio = CombatAudioManager.new()
	add_child(audio)

	player = PlayerController.new()
	add_child(player)
	player.reset_player()
	player.player_attack_hit.connect(_on_player_attack_hit)
	player.player_swing.connect(_on_player_swing)
	player.player_dodge.connect(_on_player_dodge)
	player.player_perfect_dodge.connect(_on_player_perfect_dodge)
	player.player_block.connect(_on_player_block)
	player.player_hurt.connect(_on_player_hurt)
	player.player_heal.connect(_on_player_heal)
	player.player_footstep.connect(_on_player_footstep)
	player.player_skill_q.connect(_on_player_skill_q)
	player.player_skill_e_cast.connect(_on_player_skill_e_cast)
	player.player_skill_e_boom.connect(_on_player_skill_e_boom)
	player.player_parry_success.connect(_on_player_parry_success)
	player.player_died.connect(_on_player_died)

	cam = Camera3D.new()
	cam.fov = 56.0
	cam.far = 360.0
	add_child(cam)
	cam.make_current()

	hud = HudController.new()
	add_child(hud)
	hud.start_requested.connect(start_game)
	hud.restart_requested.connect(start_game)

	# Parse optional --qa-shot argument
	var args := OS.get_cmdline_user_args()
	for i in range(args.size() - 1):
		if args[i] == "--qa-shot":
			qa_shot_path = args[i + 1]

func start_game() -> void:
	for e in enemies:
		if is_instance_valid(e):
			e.queue_free()
	enemies.clear()
	boss_ref = null
	for pr in projectiles:
		if is_instance_valid(pr.node):
			pr.node.queue_free()
	projectiles.clear()

	cleared.clear()
	if vfx != null:
		vfx.clear_all()
	hitstop_t = 0.0; shake_amt = 0.0; fov_boost = 0.0
	phase = "explore"
	wave_id = 0
	wave_idx = 0
	coins = 0
	items.clear()
	fog_t = -1.0
	extract_t = 0.0
	objective = "搜刮竹林 · 潜入寒鸦寨"
	world.set_gate_open(0, false)
	world.set_gate_open(1, false)
	for i in range(world.container_nodes.size() - 1, -1, -1):
		var c: Dictionary = world.container_nodes[i]
		if c.kind == "vault":
			c.node.queue_free()
			world.container_nodes.remove_at(i)
		else:
			c.searched = false
			c.progress = 0.0

	player.reset_player()
	cam_yaw = PI * 0.5
	cam_pitch = 0.28
	mode = "play"
	hud.show_screen("play")
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _input(event: InputEvent) -> void:
	if mode == "play":
		if event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
			var mm := event as InputEventMouseMotion
			cam_yaw -= mm.relative.x * 0.0028
			cam_pitch = clampf(cam_pitch + mm.relative.y * 0.0022, -0.15, 0.85)
		elif event.is_action_pressed("toggle_cam", false):
			cam_mode = "high" if cam_mode == "tps" else "tps"
		elif event.is_action_pressed("lock_on", false):
			_toggle_lock_on()
		elif event.is_action_pressed("pause", false):
			Input.mouse_mode = Input.MOUSE_MODE_VISIBLE if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED else Input.MOUSE_MODE_CAPTURED
		elif event is InputEventKey and event.pressed and not event.echo and (event as InputEventKey).keycode == KEY_M:
			audio.muted = not audio.muted
			hud.spawn_float_text(player.global_position, "已静音" if audio.muted else "音效开启", Color(0.15, 0.15, 0.18), 18)
		elif event is InputEventKey and event.pressed and not event.echo and event.shift_pressed:
			var kc := (event as InputEventKey).keycode
			if kc == KEY_1:
				_tp_zone(12.0, 2.0, PI * 0.5)
			elif kc == KEY_2:
				_tp_zone(52.0, 0.0, PI * 0.5)
			elif kc == KEY_3:
				cleared[1] = true; world.set_gate_open(0, true); phase = "explore"
				_tp_zone(92.0, 0.0, PI * 0.5)
			elif kc == KEY_4:
				cleared[1] = true; cleared[2] = true; world.set_gate_open(0, true); world.set_gate_open(1, true); phase = "explore"
				_tp_zone(139.0, 11.0, PI)
			elif kc == KEY_5:
				player.hp = 9999.0; player.max_hp = 9999.0
	elif mode == "title" and event is InputEventKey and event.pressed and (event as InputEventKey).keycode == KEY_ENTER:
		start_game()

func _tp_zone(x: float, z: float, yaw: float) -> void:
	player.global_position = Vector3(x, WorldData.terrain_y(x, z) + 0.1, z)
	player.face_yaw = yaw
	cam_yaw = yaw

func _toggle_lock_on() -> void:
	if player.locked_target != null:
		player.locked_target = null
		return
	var best: EnemyActor = null
	var best_d := 26.0
	for e in enemies:
		if not is_instance_valid(e) or e.dead:
			continue
		var d := player.global_position.distance_to(e.global_position)
		if d < best_d:
			best_d = d
			best = e
	player.locked_target = best

func _physics_process(raw_dt: float) -> void:
	# G-01: Crisp Hitstop time-dilation (keeps camera & shake responsive while freezing impact!)
	var dt := raw_dt
	if hitstop_t > 0.0:
		hitstop_t = maxf(0.0, hitstop_t - raw_dt)
		dt = raw_dt * 0.08
	elapsed += dt
	shake_amt = maxf(0.0, shake_amt - raw_dt * 2.4)
	fov_boost = move_toward(fov_boost, 0.0, raw_dt * 24.0)

	if mode == "title":
		var hx := 14.1; var hz := 3.5; var hy := WorldData.terrain_y(hx, hz)
		player.global_position = Vector3(hx, hy, hz)
		player.rotation.y = -0.28
		player.step_player(dt, elapsed, cam_yaw, false)
		var orb := sin(elapsed * 0.25) * 0.30
		cam.global_position = Vector3(11.6 + orb, hy + 1.55, 7.4)
		cam.look_at(Vector3(12.6, hy + 1.08, 2.2), Vector3.UP)
		world.update_world_fx(dt, elapsed, false)
	elif mode == "play":
		player.step_player(dt, elapsed, cam_yaw, true)
		_update_waves_and_enemies(dt)
		_update_projectiles(dt)
		_update_containers_and_extract(dt)
		_update_camera(raw_dt)
		world.update_world_fx(dt, elapsed, phase == "extract")
		var bgm_state := "boss" if (phase == "fight" and wave_id == 3) else ("fight" if (phase == "fight" or phase == "extract") else "calm")
		audio.update_bgm(raw_dt, bgm_state)

		var area := WorldData.area_at(player.global_position.x)
		var prompt := _current_prompt()
		var active_boss: EnemyActor = boss_ref if is_instance_valid(boss_ref) else null
		if active_boss == null:
			boss_ref = null
		hud.sync_hud(player, objective, area.name, coins, items.size(), cam_mode, active_boss, prompt, fog_t)
		hud.update_overlays(raw_dt, elapsed, cam, player)
	elif mode == "defeat":
		player.step_player(dt, elapsed, cam_yaw, true)
		_update_camera(raw_dt)
		hud.update_overlays(raw_dt, elapsed, cam, player)
		if player.dead_t >= 1.05:
			mode = "over"
			hud.show_result(false, _bag_value())

	vfx.update_vfx(raw_dt)
	_update_fx_rings(raw_dt)

	if not qa_shot_path.is_empty():
		qa_frames += 1
		if qa_frames == 12:
			var img := get_viewport().get_texture().get_image()
			img.save_png(qa_shot_path)
			print("QA_SHOT_SAVED:", qa_shot_path)
			get_tree().quit()

func _update_camera(dt: float) -> void:
	var p := player.global_position
	if player.locked_target != null and is_instance_valid(player.locked_target) and not (player.locked_target as EnemyActor).dead:
		var d := player.locked_target.global_position - p
		cam_yaw = lerp_angle(cam_yaw, atan2(d.x, d.z), clampf(6.5 * dt, 0.0, 1.0))

	var target_fov := (56.0 if cam_mode == "tps" else 44.0) + fov_boost
	cam.fov = lerpf(cam.fov, target_fov, clampf(10.0 * dt, 0.0, 1.0))
	var sh := Vector3(randf_range(-1.0, 1.0), randf_range(-1.0, 1.0), 0.0) * shake_amt * 0.45

	if cam_mode == "tps":
		var dist := 7.6 if wave_id == 3 else 5.6
		var cx := clampf(p.x - sin(cam_yaw) * cos(cam_pitch) * dist, 1.2, WorldData.WORLD_W - 1.2)
		var cz := clampf(p.z - cos(cam_yaw) * cos(cam_pitch) * dist, -WorldData.WALL_Z - 1.5, WorldData.WALL_Z + 1.5)
		var cy := maxf(WorldData.terrain_y(cx, cz) + 0.9, p.y + 1.85 + sin(cam_pitch) * dist)
		var pivot := p + Vector3.UP * 1.46
		var desired := Vector3(cx, cy, cz)
		var exclusions: Array[RID] = [player.get_rid()]
		for enemy in enemies:
			if is_instance_valid(enemy):
				exclusions.append(enemy.get_rid())
		var space := get_world_3d().direct_space_state
		var query := PhysicsRayQueryParameters3D.create(pivot, desired, 1, exclusions)
		var hit := space.intersect_ray(query)
		if hit.is_empty():
			query.to = cam.global_position.lerp(desired, 1.0 - exp(-12.0 * dt))
			hit = space.intersect_ray(query)
		cam.global_position = (query.to if hit.is_empty() else hit.position.move_toward(pivot, 0.26)) + sh
		var target_look := Vector3(p.x + sin(cam_yaw) * 2.8, p.y + 1.48, p.z + cos(cam_yaw) * 2.8)
		if player.locked_target != null and is_instance_valid(player.locked_target):
			target_look = p.lerp(player.locked_target.global_position, 0.35) + Vector3(0, 1.45, 0)
		cam.look_at(target_look, Vector3.UP)
	else:
		cam.global_position = cam.global_position.lerp(Vector3(p.x - 10.5, p.y + 16.5, p.z + 15.5), 1.0 - exp(-8.0 * dt)) + sh
		cam.look_at(Vector3(p.x + 2.0, p.y + 0.8, p.z - 0.5), Vector3.UP)

func _update_waves_and_enemies(dt: float) -> void:
	if phase == "explore":
		for wid in [1, 2, 3]:
			var wd: Dictionary = WorldData.WAVES[wid]
			if not cleared.get(wid, false) and player.global_position.x > wd.trigger:
				phase = "fight"
				wave_id = wid
				wave_idx = 0
				if wid == 3:
					world.set_gate_open(1, false)
					objective = "击败寒鸦寨主 · 厉青崖"
				else:
					objective = "击退山道伏兵" if wid == 1 else "击退货栈守卫"
				break

	if phase == "fight":
		var wd: Dictionary = WorldData.WAVES[wave_id]
		if wave_idx == 0:
			_spawn_batch(wave_id, 0)
			wave_idx = 1
		else:
			var alive := 0
			for e in enemies:
				if is_instance_valid(e) and not e.dead:
					alive += 1
			if alive == 0:
				if wave_idx < wd.batches.size():
					_spawn_batch(wave_id, wave_idx)
					wave_idx += 1
				else:
					cleared[wave_id] = true
					phase = "explore"
					if wave_id == 1:
						world.set_gate_open(0, true)
						objective = "墨障已散 · 前往货栈"
						audio.play("gate")
					elif wave_id == 2:
						world.set_gate_open(1, true)
						objective = "墨障已散 · 踏入殿前演武场"
						audio.play("gate")
					elif wave_id == 3:
						world.set_gate_open(1, true)
						phase = "extract"
						fog_t = 90.0
						objective = "搜刮寨主宝匣 · 速入右侧撤离阵"
						world.spawn_container("vault", WorldData.VAULT_POS.x, WorldData.VAULT_POS.z, 2.0)
						audio.play("gate")
					wave_id = 0

	for i in range(enemies.size() - 1, -1, -1):
		var e: EnemyActor = enemies[i]
		if not is_instance_valid(e):
			enemies.remove_at(i)
			continue
		e.step_enemy(dt, elapsed, player)
		if e.dead and e.dead_t > 2.4:
			if player.locked_target == e:
				player.locked_target = null
			if boss_ref == e:
				boss_ref = null
			e.queue_free()
			enemies.remove_at(i)

func _spawn_batch(wid: int, bidx: int) -> void:
	var ar: Dictionary = WorldData.ARENAS[wid]
	for spec in WorldData.WAVES[wid].batches[bidx]:
		var e := EnemyActor.new()
		add_child(e)
		var sy := WorldData.terrain_y(spec[1], spec[2])
		e.setup(spec[0], Vector3(spec[1], sy + 0.1, spec[2]), ar)
		e.enemy_hit_player.connect(_on_enemy_hit_player)
		e.enemy_fire_bolt.connect(_on_enemy_fire_bolt)
		e.enemy_windup.connect(_on_enemy_windup)
		e.enemy_enraged.connect(_on_enemy_enraged)
		e.enemy_died.connect(_on_enemy_died)
		enemies.append(e)
		if spec[0] == "boss":
			boss_ref = e

func _on_player_swing(combo_idx: int) -> void:
	audio.play("swing3" if combo_idx == 2 else "swing")
	if combo_idx == 2:
		fov_boost = maxf(fov_boost, 5.5)

func _on_player_dodge(pos: Vector3) -> void:
	audio.play("dodge")
	vfx.spawn_dodge_dust(pos)
	fov_boost = maxf(fov_boost, 7.5)

func _on_player_perfect_dodge(pos: Vector3) -> void:
	audio.play("perfect")
	hitstop_t = maxf(hitstop_t, 0.05)
	hud.flash_screen(Color(0.20, 0.65, 0.48), 0.22)
	hud.spawn_float_text(pos, "闪", Color(0.16, 0.56, 0.40), 28)

func _on_player_block(pos: Vector3) -> void:
	audio.play("block")
	vfx.spawn_parry_sparks(pos + Vector3(0, 1.15, 0), false)
	shake_amt = maxf(shake_amt, 0.22)

func _on_player_hurt(pos: Vector3, dmg: float) -> void:
	audio.play("hit_heavy" if dmg >= 20.0 else "hit")
	vfx.spawn_ink_splash(pos + Vector3(0, 1.1, 0), 16, true, 9.0)
	shake_amt = maxf(shake_amt, 0.42)
	hitstop_t = maxf(hitstop_t, 0.045)
	hud.flash_screen(Color(0.75, 0.12, 0.08), 0.34)
	hud.spawn_float_text(pos, "-%d" % int(roundf(dmg)), Color(0.78, 0.14, 0.10), 24)

func _on_player_heal(pos: Vector3, amount: float) -> void:
	audio.play("pill")
	vfx.spawn_ring(pos + Vector3(0, 0.15, 0), 0.3, 2.1, Color(0.18, 0.58, 0.40, 0.85), 0.48)
	hud.spawn_float_text(pos, "+%d" % int(roundf(amount)), Color(0.16, 0.56, 0.38), 24)

func _on_player_footstep(pos: Vector3, surf: String) -> void:
	audio.play("step_" + surf, -9.0)
	if surf == "water":
		vfx.spawn_water_ripple(pos)

func _on_player_skill_e_cast(pos: Vector3) -> void:
	audio.play("cast")
	vfx.spawn_dodge_dust(pos)

func _on_player_attack_hit(pos: Vector3, face: float, reach: float, arc: float, dmg: float, p_poise: float, heavy: bool, hit_set: Dictionary) -> void:
	for e in enemies:
		if not is_instance_valid(e) or e.dead or hit_set.has(e):
			continue
		var d := e.global_position - pos
		d.y = 0.0
		if d.length() <= reach + 0.65 and absf(wrapf(atan2(d.x, d.z) - face, -PI, PI)) <= arc * 0.5:
			hit_set[e] = true
			e.take_hit(dmg, p_poise, pos, heavy)
			audio.play("hit_heavy" if heavy else "hit")
			vfx.spawn_ink_splash(e.global_position + Vector3(0, 1.15, 0), 22 if heavy else 14, heavy, 10.5 if heavy else 7.5)
			vfx.spawn_ring(e.global_position + Vector3(0, 0.2, 0), 0.3, 2.2 if heavy else 1.5, Color(0.1, 0.1, 0.14))
			if heavy:
				vfx.spawn_decal(e.global_position, 1.9)
			hitstop_t = maxf(hitstop_t, 0.085 if heavy else 0.045)
			shake_amt = maxf(shake_amt, 0.36 if heavy else 0.16)
			hud.spawn_float_text(e.global_position, "%d" % int(roundf(dmg)), Color(0.78, 0.14, 0.10) if heavy else Color(0.12, 0.12, 0.15), 26 if heavy else 20)

func _on_player_skill_q(pos: Vector3, face: float) -> void:
	audio.play("qi")
	shake_amt = maxf(shake_amt, 0.24)
	hud.spawn_float_text(pos, "墨痕", Color(0.12, 0.12, 0.16), 24)
	var mi := MeshInstance3D.new()
	var tm := TorusMesh.new(); tm.inner_radius = 1.0; tm.outer_radius = 1.55
	mi.mesh = tm
	var sm := StandardMaterial3D.new()
	sm.albedo_color = Color(0.1, 0.1, 0.14)
	sm.emission_enabled = true; sm.emission = Color(0.88, 0.84, 0.76); sm.emission_energy_multiplier = 1.2
	mi.material_override = sm
	mi.scale = Vector3(1.2, 0.25, 0.65)
	mi.position = pos + Vector3(sin(face) * 1.2, 1.05, cos(face) * 1.2)
	mi.rotation.y = face
	add_child(mi)
	projectiles.append({
		"node": mi, "team": 0, "vel": Vector3(sin(face), 0.0, cos(face)) * 26.0,
		"life": 0.75, "dmg": 36.0, "poise": 30.0, "r": 1.75, "pierce": true, "hits": {},
	})

func _on_player_skill_e_boom(pos: Vector3) -> void:
	audio.play("boom")
	vfx.spawn_boom_dome(pos, 6.2)
	shake_amt = maxf(shake_amt, 0.78)
	fov_boost = maxf(fov_boost, 10.0)
	hitstop_t = maxf(hitstop_t, 0.075)
	hud.spawn_float_text(pos, "墨爆", Color(0.76, 0.12, 0.09), 30)
	for e in enemies:
		if not is_instance_valid(e) or e.dead:
			continue
		if e.global_position.distance_to(pos) <= 6.2:
			e.take_hit(48.0, 60.0, pos, true)
			hud.spawn_float_text(e.global_position, "48", Color(0.76, 0.12, 0.09), 26)

func _on_player_parry_success(attacker: Node) -> void:
	audio.play("parry")
	vfx.spawn_parry_sparks(player.global_position + Vector3(0, 1.2, 0), true)
	hitstop_t = maxf(hitstop_t, 0.11)
	shake_amt = maxf(shake_amt, 0.45)
	fov_boost = minf(fov_boost, -5.5)
	hud.flash_screen(Color(0.98, 0.92, 0.72), 0.26)
	hud.spawn_float_text(player.global_position, "弹反", Color(0.86, 0.62, 0.14), 32)
	if attacker is EnemyActor and is_instance_valid(attacker):
		(attacker as EnemyActor).on_parried()

func _on_enemy_windup(pos: Vector3, unblockable: bool) -> void:
	audio.play("ewind", -6.0)
	if unblockable:
		hud.spawn_float_text(pos, "危", Color(0.88, 0.14, 0.10), 28)

func _on_enemy_enraged(pos: Vector3) -> void:
	audio.play("boss_enrage")
	vfx.spawn_boom_dome(pos, 5.2)
	shake_amt = maxf(shake_amt, 0.62)
	hud.spawn_float_text(pos, "狂暴", Color(0.85, 0.12, 0.09), 32)

func _on_enemy_died(pos: Vector3, is_boss: bool) -> void:
	audio.play("boom" if is_boss else "hit_heavy")
	vfx.spawn_ink_splash(pos + Vector3(0, 1.0, 0), 32 if is_boss else 18, true, 12.0)
	vfx.spawn_decal(pos, 2.8 if is_boss else 1.7)
	hitstop_t = maxf(hitstop_t, 0.12 if is_boss else 0.055)
	shake_amt = maxf(shake_amt, 0.65 if is_boss else 0.24)

func _on_enemy_hit_player(dmg: float, src: Vector3, unblockable: bool, kb: float, attacker: EnemyActor) -> void:
	player.take_damage(dmg, src, unblockable, kb, attacker)

func _on_enemy_fire_bolt(pos: Vector3, yaw: float, dmg: float, attacker: EnemyActor) -> void:
	audio.play("shot")
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new(); cm.top_radius = 0.03; cm.bottom_radius = 0.03; cm.height = 0.75
	mi.mesh = cm
	var sm := StandardMaterial3D.new(); sm.albedo_color = Color(0.78, 0.16, 0.12); sm.emission_enabled = true; sm.emission = Color(0.9, 0.2, 0.14)
	mi.material_override = sm
	mi.position = pos
	mi.rotation = Vector3(PI * 0.5, yaw, 0.0)
	add_child(mi)
	projectiles.append({
		"node": mi, "team": 1, "vel": Vector3(sin(yaw), 0.0, cos(yaw)) * 20.0,
		"life": 1.6, "dmg": dmg, "poise": 12.0, "r": 0.55, "pierce": false, "hits": {}, "owner": attacker,
	})

func _update_projectiles(dt: float) -> void:
	for i in range(projectiles.size() - 1, -1, -1):
		var pr: Dictionary = projectiles[i]
		pr.life -= dt
		var p_node: Node3D = pr.node
		var p_vel: Vector3 = pr.vel
		p_node.position += p_vel * dt
		var kill: bool = pr.life <= 0.0
		if not kill:
			if pr.team == 0:
				for e in enemies:
					if not is_instance_valid(e) or e.dead or pr.hits.has(e):
						continue
					var d: Vector3 = e.global_position - p_node.position
					d.y = 0.0
					if d.length() <= float(pr.r) + 0.6:
						pr.hits[e] = true
						e.take_hit(float(pr.dmg), float(pr.poise), p_node.position, true)
						if not bool(pr.pierce):
							kill = true
							break
			else:
				var dp: Vector3 = player.global_position - p_node.position
				dp.y = 0.0
				if dp.length() <= float(pr.r) + 0.55:
					var res := player.take_damage(float(pr.dmg), p_node.position - p_vel, false, 8.0, pr.get("owner"))
					if res == "parry":
						# Reflect crossbow bolt back at enemy!
						pr.team = 0
						pr.vel = -p_vel * 1.3
						pr.dmg = 42.0
						pr.life = 1.2
					elif res != "dodge":
						kill = true
		if kill:
			p_node.queue_free()
			projectiles.remove_at(i)

func _update_containers_and_extract(dt: float) -> void:
	if player.dead:
		return
	player.is_searching = false
	player.extracting = false
	var nearest: Dictionary = {}
	var best := 3.2
	for c in world.container_nodes:
		if c.searched:
			continue
		var distance := player.global_position.distance_to(c.pos)
		if distance < best:
			nearest = c
			best = distance
	for c in world.container_nodes:
		if c.searched:
			continue
		if not nearest.is_empty() and c.node == nearest.node and Input.is_action_pressed("interact") and player.state == "idle":
			player.is_searching = true
			player.search_pos = c.pos
			c.progress += dt / c.time
			if c.progress >= 1.0:
				c.searched = true
				coins += c.loot.coins
				for id in c.loot.items:
					if id == "pill" and player.pills < 3:
						player.pills += 1
					else:
						items.append(id)
				_spawn_ring(c.pos + Vector3(0, 0.2, 0), 0.5, 2.4, Color(0.85, 0.68, 0.28))
				audio.play("loot")
				hud.spawn_float_text(c.pos, "+%d 铜钱" % int(c.loot.coins), Color(0.62, 0.44, 0.10), 22)
		else:
			c.progress = maxf(0.0, c.progress - dt * 1.5)

	if phase == "extract":
		fog_t = maxf(0.0, fog_t - dt)
		if fog_t <= 0.0:
			player.hp -= 7.0 * dt
			if player.hp <= 0.0:
				player._die()
				return
		var d_exit := Vector2(player.global_position.x - WorldData.EXIT_POS.x, player.global_position.z - WorldData.EXIT_POS.z).length()
		if d_exit < WorldData.EXIT_RADIUS:
			player.extracting = true
			extract_t += dt
			if extract_t >= 3.0:
				mode = "over"
				audio.play("win")
				Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
				hud.show_result(true, _bag_value())
		else:
			extract_t = maxf(0.0, extract_t - dt * 2.0)

func _bag_value() -> int:
	var v := coins
	for id in items:
		if WorldData.ITEM_DEFS.has(id):
			v += WorldData.ITEM_DEFS[id].val
	return v

func _current_prompt() -> String:
	for c in world.container_nodes:
		if not c.searched and player.global_position.distance_to(c.pos) < 3.2:
			return "按住 [F] 搜刮 %s (%d%%)" % [WorldData.KIND_NAMES.get(c.kind, "宝箱"), int(c.progress * 100.0)]
	if phase == "extract":
		var d_exit := Vector2(player.global_position.x - WorldData.EXIT_POS.x, player.global_position.z - WorldData.EXIT_POS.z).length()
		if d_exit < WorldData.EXIT_RADIUS:
			return "撤离中 · 稳住身形 %.1f 秒" % maxf(0.0, 3.0 - extract_t)
	return ""

func _on_player_died() -> void:
	mode = "defeat"
	audio.play("die")
	vfx.spawn_ink_splash(player.global_position + Vector3(0, 1.0, 0), 28, true, 10.0)
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _spawn_ring(pos: Vector3, r0: float, r1: float, col: Color) -> void:
	var mi := MeshInstance3D.new()
	var tm := TorusMesh.new(); tm.inner_radius = 0.82; tm.outer_radius = 1.0
	mi.mesh = tm
	var sm := StandardMaterial3D.new()
	sm.albedo_color = col; sm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	sm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mi.material_override = sm
	mi.position = pos
	add_child(mi)
	fx_rings.append({"node": mi, "mat": sm, "r0": r0, "r1": r1, "t": 0.0, "dur": 0.42})

func _update_fx_rings(dt: float) -> void:
	for i in range(fx_rings.size() - 1, -1, -1):
		var rg: Dictionary = fx_rings[i]
		rg.t += dt
		var u := clampf(rg.t / rg.dur, 0.0, 1.0)
		var r := lerpf(rg.r0, rg.r1, 1.0 - pow(1.0 - u, 2.0))
		rg.node.scale = Vector3(r, 1.0, r)
		rg.mat.albedo_color.a = (1.0 - u) * 0.85
		if u >= 1.0:
			rg.node.queue_free()
			fx_rings.remove_at(i)
