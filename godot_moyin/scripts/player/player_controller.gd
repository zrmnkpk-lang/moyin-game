class_name PlayerController
extends CharacterBody3D

signal player_attack_hit(pos: Vector3, face: float, reach: float, arc: float, dmg: float, poise: float, heavy: bool, hit_set: Dictionary)
signal player_swing(combo_idx: int)
signal player_dodge(pos: Vector3)
signal player_perfect_dodge(pos: Vector3)
signal player_block(pos: Vector3)
signal player_hurt(pos: Vector3, dmg: float)
signal player_heal(pos: Vector3, amount: float)
signal player_footstep(pos: Vector3, surface: String)
signal player_skill_q(pos: Vector3, face: float)
signal player_skill_e_cast(pos: Vector3)
signal player_skill_e_boom(pos: Vector3)
signal player_parry_success(attacker: Node)
signal player_died()

const MAX_HP: float = 100.0
const MAX_ST: float = 100.0
const MOVE_SPEED: float = 9.0
const DODGE_SPEED: float = 18.5
const DODGE_DUR: float = 0.28
const IFRAME_DUR: float = 0.24
const PARRY_WIN: float = 0.20

const SWINGS := [
	{"dur": 0.38, "a0": 0.10, "a1": 0.24, "dmg": 18.0, "poise": 16.0, "reach": 3.1, "arc": 2.2, "lunge": 5.5, "heavy": false},
	{"dur": 0.40, "a0": 0.10, "a1": 0.25, "dmg": 22.0, "poise": 20.0, "reach": 3.2, "arc": 2.3, "lunge": 6.2, "heavy": false},
	{"dur": 0.56, "a0": 0.14, "a1": 0.36, "dmg": 34.0, "poise": 38.0, "reach": 3.8, "arc": 4.2, "lunge": 8.0, "heavy": true},
]

var hp: float = MAX_HP
var max_hp: float = MAX_HP
var st: float = MAX_ST
var max_st: float = MAX_ST
var st_delay: float = 0.0
var pills: int = 1

var state: String = "idle"
var state_t: float = 0.0
var combo: int = -1
var combo_t: float = 0.0
var hit_set: Dictionary = {}
var cast_done: bool = false

var face_yaw: float = PI * 0.5
var dodge_dir := Vector3(1, 0, 0)
var knock_vel := Vector3.ZERO
var iframe: float = 0.0
var invuln: float = 0.0
var guard_on: bool = false
var guard_t: float = 9.0
var parry_lock: float = 0.0
var parry_fx: float = 0.0
var q_fx: float = 0.0
var block_fx: float = 0.0
var hurt_fx: float = 0.0
var drink_fx: float = 0.0
var hit_side: float = 0.0
var cd_q: float = 0.0
var cd_e: float = 0.0
var cd_pill: float = 0.0
var lock_t: float = 0.0
var flash_t: float = 0.0
var dead: bool = false
var dead_t: float = 0.0
var is_searching: bool = false
var step_t: float = 0.0
var search_pos := Vector3.ZERO
var extracting: bool = false

var hero_anim: HeroAnimator = null
var locked_target: Node3D = null

func _ready() -> void:
	floor_snap_length = 0.27
	var cs := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.48
	cap.height = 1.75
	cs.shape = cap
	cs.position.y = 0.88
	add_child(cs)

	hero_anim = HeroAnimator.new()
	add_child(hero_anim)
	hero_anim.setup()

func reset_player() -> void:
	hp = MAX_HP; max_hp = MAX_HP
	st = MAX_ST; max_st = MAX_ST
	st_delay = 0.0; pills = 1
	state = "idle"; state_t = 0.0; combo = -1; combo_t = 0.0
	face_yaw = PI * 0.5
	knock_vel = Vector3.ZERO
	iframe = 0.0; invuln = 0.0; guard_on = false; guard_t = 9.0
	parry_lock = 0.0; parry_fx = 0.0; q_fx = 0.0
	block_fx = 0.0; hurt_fx = 0.0; drink_fx = 0.0
	hit_side = 0.0; extracting = false
	cd_q = 0.0; cd_e = 0.0; cd_pill = 0.0; lock_t = 0.0
	flash_t = 0.0; dead = false; dead_t = 0.0; is_searching = false
	locked_target = null
	velocity = Vector3.ZERO
	if hero_anim != null:
		hero_anim.reset_motion()
	var sy := WorldData.terrain_y(WorldData.START_POS.x, WorldData.START_POS.z)
	global_position = Vector3(WorldData.START_POS.x, sy + 0.05, WorldData.START_POS.z)
	rotation.y = face_yaw

func _spend_st(cost: float) -> void:
	st = maxf(0.0, st - cost)
	st_delay = 0.65

func step_player(dt: float, elapsed: float, cam_yaw: float, play_active: bool) -> void:
	flash_t = maxf(0.0, flash_t - dt)
	iframe = maxf(0.0, iframe - dt)
	invuln = maxf(0.0, invuln - dt)
	cd_q = maxf(0.0, cd_q - dt)
	cd_e = maxf(0.0, cd_e - dt)
	cd_pill = maxf(0.0, cd_pill - dt)
	lock_t = maxf(0.0, lock_t - dt)
	parry_lock = maxf(0.0, parry_lock - dt)
	parry_fx = maxf(0.0, parry_fx - dt)
	q_fx = maxf(0.0, q_fx - dt)
	block_fx = maxf(0.0, block_fx - dt)
	hurt_fx = maxf(0.0, hurt_fx - dt)
	drink_fx = maxf(0.0, drink_fx - dt)
	combo_t = maxf(0.0, combo_t - dt)

	if not play_active:
		hero_anim.set_flash(Color(0.75, 0.12, 0.08), 0.0)
		hero_anim.update_pose({"state": "idle", "spd": 0.0, "dead": false}, elapsed, dt)
		return

	if dead:
		dead_t += dt
		hero_anim.update_pose({"state": "dead", "dead": true, "dead_t": dead_t}, elapsed, dt)
		return

	# Camera-relative movement input
	var fwd_in := Input.get_axis("move_back", "move_forward")
	var right_in := Input.get_axis("move_left", "move_right")
	var fwd := Vector3(sin(cam_yaw), 0.0, cos(cam_yaw))
	var right := Vector3(-cos(cam_yaw), 0.0, sin(cam_yaw))
	var move_vec := fwd * fwd_in + right * right_in
	if move_vec.length() > 1.0:
		move_vec = move_vec.normalized()

	var want_atk := Input.is_action_pressed("attack")
	var want_guard := Input.is_action_pressed("guard")
	var want_dodge := Input.is_action_just_pressed("dodge")
	var want_q := Input.is_action_just_pressed("skill_q")
	var want_e := Input.is_action_just_pressed("skill_e")
	var want_heal := Input.is_action_just_pressed("heal")

	# Facing direction
	if is_instance_valid(locked_target) and locked_target is EnemyActor and (locked_target.dead or locked_target.global_position.distance_to(global_position) > 33.0):
		locked_target = null
	if is_instance_valid(locked_target):
		var d := locked_target.global_position - global_position
		face_yaw = lerp_angle(face_yaw, atan2(d.x, d.z), clampf(16.0 * dt, 0.0, 1.0))
	elif state == "attack" or guard_on or want_atk or want_guard:
		face_yaw = lerp_angle(face_yaw, cam_yaw, clampf(16.0 * dt, 0.0, 1.0))
	elif move_vec.length() > 0.15 and state == "idle":
		face_yaw = lerp_angle(face_yaw, atan2(move_vec.x, move_vec.z), clampf(14.0 * dt, 0.0, 1.0))
	elif is_searching and state == "idle":
		var to_prop := search_pos - global_position
		face_yaw = lerp_angle(face_yaw, atan2(to_prop.x, to_prop.z), 1.0 - exp(-10.0 * dt))

	# State transitions
	if state == "stagger":
		state_t -= dt
		if state_t <= 0.0:
			state = "idle"
	elif state == "dodge":
		state_t += dt
		if state_t >= DODGE_DUR:
			state = "idle"
			lock_t = 0.06
	elif state == "attack":
		var sw: Dictionary = SWINGS[clampi(combo, 0, 2)]
		state_t += dt
		if state_t >= sw.a0 and state_t <= sw.a1:
			player_attack_hit.emit(global_position, face_yaw, sw.reach, sw.arc, sw.dmg, sw.poise, sw.heavy, hit_set)
		if state_t >= sw.a1:
			if want_dodge and st > 0.0:
				_start_dodge(move_vec)
			elif want_e and cd_e <= 0.0 and st > 0.0:
				_start_skill_e()
			elif want_q and cd_q <= 0.0 and st > 0.0:
				_start_skill_q()
				state = "idle"
			elif want_guard and st > 0.0:
				state = "idle"
				combo_t = 0.4
			elif want_atk and st > 0.0 and state_t >= sw.a1 + 0.04:
				_start_attack(true)
			elif state_t >= sw.dur:
				state = "idle"
				combo_t = 0.55
	elif state == "cast":
		state_t += dt
		if state_t >= 0.28 and not cast_done:
			cast_done = true
			player_skill_e_boom.emit(global_position)
		if state_t >= 0.50:
			state = "idle"

	if state == "idle" and lock_t <= 0.0:
		if want_dodge and st > 0.0:
			_start_dodge(move_vec)
		elif want_e and cd_e <= 0.0 and st > 0.0:
			_start_skill_e()
		elif want_q and cd_q <= 0.0 and st > 0.0:
			_start_skill_q()
		elif want_atk and st > 0.0:
			_start_attack()

	if state == "idle":
		var g_now := want_guard and st > 0.0 and lock_t <= 0.0
		if g_now and not guard_on:
			guard_t = 0.0
		guard_on = g_now
		if guard_on:
			guard_t += dt
	elif state != "dodge":
		guard_on = false

	if want_heal and pills > 0 and cd_pill <= 0.0 and state == "idle" and hp < max_hp:
		pills -= 1
		cd_pill = 1.2
		var healed := minf(45.0, max_hp - hp)
		hp += healed
		drink_fx = 0.4
		player_heal.emit(global_position, healed)

	# Velocity + Real 3D Godot CharacterBody3D Physics!
	var horiz := Vector3.ZERO
	if state == "dodge":
		horiz = dodge_dir * DODGE_SPEED
	elif state == "attack":
		var sw: Dictionary = SWINGS[clampi(combo, 0, 2)]
		if state_t < sw.a1:
			horiz = Vector3(sin(face_yaw), 0.0, cos(face_yaw)) * sw.lunge + move_vec * MOVE_SPEED * 0.25
		else:
			horiz = move_vec * MOVE_SPEED * 0.30
	elif state == "idle":
		horiz = move_vec * MOVE_SPEED * (0.42 if guard_on else 1.0)

	knock_vel = knock_vel.lerp(Vector3.ZERO, clampf(10.0 * dt, 0.0, 1.0))
	velocity.x = horiz.x + knock_vel.x
	velocity.z = horiz.z + knock_vel.z
	if not is_on_floor():
		velocity.y -= 28.0 * dt
	else:
		velocity.y = -0.5

	move_and_slide()
	# Keep inside world boundaries
	global_position.x = clampf(global_position.x, 1.5, WorldData.WORLD_W - 1.5)
	global_position.z = clampf(global_position.z, -WorldData.WALL_Z, WorldData.WALL_Z)
	var min_y := WorldData.terrain_y(global_position.x, global_position.z)
	if global_position.y < min_y:
		global_position.y = min_y

	rotation.y = face_yaw

	if st_delay > 0.0:
		st_delay -= dt
	else:
		st = minf(max_st, st + 26.0 * (0.3 if guard_on else 1.0) * dt)

	var real := get_real_velocity()
	var actual := Vector3(real.x, 0.0, real.z)
	var stride := Vector3.ZERO
	if horiz.length_squared() > 0.001:
		stride = horiz * clampf(actual.dot(horiz) / horiz.length_squared(), 0.0, 1.0)
	var forward := Vector3(sin(face_yaw), 0.0, cos(face_yaw))
	var left := Vector3(cos(face_yaw), 0.0, -sin(face_yaw))
	var swing: Dictionary = SWINGS[clampi(combo, 0, 2)]
	step_t -= dt
	if step_t <= 0.0 and (stride.length() > 2.2 or state == "dodge"):
		var surf := WorldData.surface_at(global_position.x, global_position.z)
		step_t = 0.18 if surf == "water" else 0.30
		player_footstep.emit(global_position, surf)
	hero_anim.set_flash(Color(0.75, 0.12, 0.08), minf(0.42, flash_t * 2.0) if flash_t > 0.0 else 0.0)
	hero_anim.update_pose({
		"state": state,
		"spd": stride.length(),
		"forward": stride.dot(forward),
		"lateral": stride.dot(left),
		"dodge_forward": dodge_dir.dot(forward),
		"dodge_lateral": dodge_dir.dot(left),
		"dead": dead,
		"dead_t": dead_t,
		"guard_on": guard_on,
		"guard_t": guard_t,
		"block_fx": block_fx,
		"hurt_fx": hurt_fx,
		"hit_side": hit_side,
		"drink_fx": drink_fx,
		"searching": is_searching and stride.length_squared() < 0.32,
		"extracting": extracting and stride.length_squared() < 0.32,
		"parry_fx": parry_fx,
		"q_fx": q_fx,
		"combo": max(0, combo),
		"t": state_t,
		"dur": swing.dur if state == "attack" else DODGE_DUR if state == "dodge" else 0.5,
		"hit_start": swing.a0,
		"hit_end": swing.a1,
	}, elapsed, dt)

func _start_attack(chain: bool = false) -> void:
	combo = (combo + 1) % 3 if chain or combo_t > 0.0 else 0
	state = "attack"
	state_t = 0.0
	hit_set.clear()
	combo_t = 0.0
	guard_on = false
	_spend_st(12.0)
	player_swing.emit(combo)

func _start_dodge(move_vec: Vector3) -> void:
	if move_vec.length() > 0.2:
		dodge_dir = move_vec.normalized()
		if not is_instance_valid(locked_target):
			face_yaw = atan2(dodge_dir.x, dodge_dir.z)
	else:
		dodge_dir = Vector3(sin(face_yaw), 0.0, cos(face_yaw))
	state = "dodge"
	state_t = 0.0
	iframe = IFRAME_DUR
	guard_on = false
	_spend_st(18.0)
	player_dodge.emit(global_position)

func _start_skill_q() -> void:
	cd_q = 4.2
	q_fx = 0.36
	lock_t = 0.20
	guard_on = false
	_spend_st(18.0)
	player_skill_q.emit(global_position, face_yaw)

func _start_skill_e() -> void:
	state = "cast"
	state_t = 0.0
	cast_done = false
	cd_e = 9.0
	invuln = 0.42
	guard_on = false
	_spend_st(26.0)
	player_skill_e_cast.emit(global_position)

func take_damage(dmg: float, src_pos: Vector3, unblockable: bool = false, kb: float = 10.0, attacker: Node = null) -> String:
	if dead:
		return "none"
	if iframe > 0.0:
		st = minf(max_st, st + 14.0)
		player_perfect_dodge.emit(global_position)
		return "dodge"
	if invuln > 0.0:
		return "none"

	var to_src := src_pos - global_position
	var atk_ang := atan2(to_src.x, to_src.z)
	var ang_diff := absf(wrapf(atk_ang - face_yaw, -PI, PI))

	if guard_on and not unblockable and ang_diff < 1.95:
		if guard_t <= PARRY_WIN and parry_lock <= 0.0:
			parry_lock = 0.55
			parry_fx = 0.34
			guard_t = 0.22
			st = minf(max_st, st + 18.0)
			player_parry_success.emit(attacker)
			return "parry"
		_spend_st(dmg * 0.8)
		hp -= dmg * 0.2
		block_fx = 0.16
		if st <= 0.0:
			state = "stagger"
			state_t = 0.75
			guard_on = false
		if hp <= 0.0:
			_die()
		player_block.emit(global_position)
		return "block"

	hp -= dmg
	flash_t = 0.22
	hurt_fx = 0.30 if dmg >= 22.0 else 0.22
	hit_side = sin(atk_ang - face_yaw)
	invuln = 0.20
	player_hurt.emit(global_position, dmg)
	var push := (global_position - src_pos)
	push.y = 0.0
	if push.length() > 0.01:
		knock_vel = push.normalized() * kb
	if hp <= 0.0:
		_die()
	return "hit"

func _die() -> void:
	if dead:
		return
	hp = 0.0
	dead = true
	dead_t = 0.0
	guard_on = false
	player_died.emit()
