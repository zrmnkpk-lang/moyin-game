class_name HudController
extends CanvasLayer

signal start_requested()
signal restart_requested()

var title_panel: Control = null
var hud_root: Control = null
var result_panel: Control = null

var hp_bar: ProgressBar = null
var hp_lbl: Label = null
var st_bar: ProgressBar = null
var st_lbl: Label = null
var obj_lbl: Label = null
var area_lbl: Label = null
var bag_lbl: Label = null
var cam_lbl: Label = null
var lock_lbl: Label = null
var prompt_lbl: Label = null
var fog_lbl: Label = null
var skill_lbl: Label = null

var boss_box: VBoxContainer = null
var boss_name_lbl: Label = null
var boss_hp_bar: ProgressBar = null
var boss_poise_bar: ProgressBar = null

var res_title: Label = null
var res_sub: Label = null

var screen_flash_rect: ColorRect = null
var screen_flash_a: float = 0.0
var screen_flash_col := Color(0.75, 0.12, 0.08)
var lock_reticle: ColorRect = null
var float_texts: Array = [] # {lbl, world_pos, life, max_life}

func _ready() -> void:
	_build_hud()
	_build_title()
	_build_result()
	show_screen("title")

func _make_style(bg: Color, border: Color = Color(0.1, 0.1, 0.12, 0.7), bw: int = 2) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(bw)
	sb.set_content_margin_all(10)
	sb.set_corner_radius_all(3)
	return sb

func _build_hud() -> void:
	hud_root = Control.new()
	hud_root.set_anchors_preset(Control.PRESET_FULL_RECT)
	hud_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(hud_root)

	# Top-Left: HP / Stamina / Skills
	var tl := PanelContainer.new()
	tl.position = Vector2(18, 16)
	tl.custom_minimum_size = Vector2(280, 128)
	tl.add_theme_stylebox_override("panel", _make_style(Color(0.93, 0.90, 0.82, 0.82)))
	hud_root.add_child(tl)

	var tl_vb := VBoxContainer.new()
	tl.add_child(tl_vb)

	var hp_row := HBoxContainer.new()
	tl_vb.add_child(hp_row)
	var hp_t := Label.new(); hp_t.text = "气血 "; hp_t.add_theme_color_override("font_color", Color(0.1, 0.1, 0.12)); hp_row.add_child(hp_t)
	hp_bar = ProgressBar.new(); hp_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL; hp_bar.show_percentage = false; hp_bar.custom_minimum_size = Vector2(150, 18)
	hp_bar.add_theme_stylebox_override("fill", _make_style(Color(0.72, 0.14, 0.10), Color.TRANSPARENT, 0))
	hp_row.add_child(hp_bar)
	hp_lbl = Label.new(); hp_lbl.text = "100"; hp_lbl.add_theme_color_override("font_color", Color(0.1, 0.1, 0.12)); hp_row.add_child(hp_lbl)

	var st_row := HBoxContainer.new()
	tl_vb.add_child(st_row)
	var st_t := Label.new(); st_t.text = "精力 "; st_t.add_theme_color_override("font_color", Color(0.1, 0.1, 0.12)); st_row.add_child(st_t)
	st_bar = ProgressBar.new(); st_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL; st_bar.show_percentage = false; st_bar.custom_minimum_size = Vector2(150, 16)
	st_bar.add_theme_stylebox_override("fill", _make_style(Color(0.22, 0.24, 0.28), Color.TRANSPARENT, 0))
	st_row.add_child(st_bar)
	st_lbl = Label.new(); st_lbl.text = "100"; st_lbl.add_theme_color_override("font_color", Color(0.1, 0.1, 0.12)); st_row.add_child(st_lbl)

	skill_lbl = Label.new()
	skill_lbl.text = "[Q] 墨痕剑气 · [E] 墨爆 · [R] 回气丹×1"
	skill_lbl.add_theme_color_override("font_color", Color(0.12, 0.12, 0.14))
	skill_lbl.add_theme_font_size_override("font_size", 13)
	tl_vb.add_child(skill_lbl)

	# Top-Center: Objective, Area & Lock-on
	var tc := VBoxContainer.new()
	tc.set_anchors_preset(Control.PRESET_TOP_WIDE)
	tc.offset_top = 14
	tc.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(tc)

	obj_lbl = Label.new()
	obj_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	obj_lbl.add_theme_font_size_override("font_size", 21)
	obj_lbl.add_theme_color_override("font_color", Color(0.09, 0.09, 0.11))
	obj_lbl.add_theme_color_override("font_outline_color", Color(0.93, 0.90, 0.82))
	obj_lbl.add_theme_constant_override("outline_size", 5)
	tc.add_child(obj_lbl)

	area_lbl = Label.new()
	area_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	area_lbl.add_theme_font_size_override("font_size", 14)
	area_lbl.add_theme_color_override("font_color", Color(0.16, 0.16, 0.18))
	tc.add_child(area_lbl)

	lock_lbl = Label.new()
	lock_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lock_lbl.add_theme_font_size_override("font_size", 15)
	lock_lbl.add_theme_color_override("font_color", Color(0.82, 0.14, 0.10))
	lock_lbl.visible = false
	tc.add_child(lock_lbl)

	fog_lbl = Label.new()
	fog_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	fog_lbl.add_theme_font_size_override("font_size", 16)
	fog_lbl.add_theme_color_override("font_color", Color(0.75, 0.12, 0.10))
	fog_lbl.visible = false
	tc.add_child(fog_lbl)

	# Top-Right: Loot Bag & Camera Mode
	var tr := PanelContainer.new()
	tr.set_anchors_preset(Control.PRESET_TOP_RIGHT)
	tr.offset_left = -210; tr.offset_right = -18; tr.offset_top = 16; tr.offset_bottom = 104
	tr.add_theme_stylebox_override("panel", _make_style(Color(0.93, 0.90, 0.82, 0.82)))
	hud_root.add_child(tr)

	var tr_vb := VBoxContainer.new()
	tr.add_child(tr_vb)
	bag_lbl = Label.new(); bag_lbl.text = "行囊 · 铜钱 0"; bag_lbl.add_theme_color_override("font_color", Color(0.1, 0.1, 0.12)); tr_vb.add_child(bag_lbl)
	cam_lbl = Label.new(); cam_lbl.text = "越肩3D视角 (C切换)"; cam_lbl.add_theme_font_size_override("font_size", 12); cam_lbl.add_theme_color_override("font_color", Color(0.3, 0.28, 0.25)); tr_vb.add_child(cam_lbl)

	# Bottom-Center: Boss Bar & Prompt & Hint
	boss_box = VBoxContainer.new()
	boss_box.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	boss_box.offset_left = 300; boss_box.offset_right = -300; boss_box.offset_top = -112; boss_box.offset_bottom = -48
	boss_box.visible = false
	hud_root.add_child(boss_box)

	boss_name_lbl = Label.new()
	boss_name_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	boss_name_lbl.add_theme_font_size_override("font_size", 22)
	boss_name_lbl.add_theme_color_override("font_color", Color(0.1, 0.1, 0.12))
	boss_box.add_child(boss_name_lbl)

	boss_hp_bar = ProgressBar.new(); boss_hp_bar.show_percentage = false; boss_hp_bar.custom_minimum_size = Vector2(0, 16)
	boss_hp_bar.add_theme_stylebox_override("fill", _make_style(Color(0.68, 0.12, 0.09), Color.TRANSPARENT, 0))
	boss_box.add_child(boss_hp_bar)

	boss_poise_bar = ProgressBar.new(); boss_poise_bar.show_percentage = false; boss_poise_bar.custom_minimum_size = Vector2(0, 8)
	boss_poise_bar.add_theme_stylebox_override("fill", _make_style(Color(0.76, 0.58, 0.22), Color.TRANSPARENT, 0))
	boss_box.add_child(boss_poise_bar)

	prompt_lbl = Label.new()
	prompt_lbl.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	prompt_lbl.offset_top = -152; prompt_lbl.offset_bottom = -120
	prompt_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	prompt_lbl.add_theme_font_size_override("font_size", 19)
	prompt_lbl.add_theme_color_override("font_color", Color(0.72, 0.13, 0.10))
	prompt_lbl.visible = false
	hud_root.add_child(prompt_lbl)

	var hint := Label.new()
	hint.set_anchors_preset(Control.PRESET_BOTTOM_WIDE)
	hint.offset_top = -30; hint.offset_bottom = -8
	hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint.text = "WASD 移动 · 鼠标视角 · 左键三连斩 · 右键防御/弹反 · 空格闪避 · Q剑气 · E墨爆 · F搜刮 · R服丹 · Tab锁敌 · C切视角 · M静音"
	hint.add_theme_font_size_override("font_size", 13)
	hint.add_theme_color_override("font_color", Color(0.12, 0.12, 0.14))
	hud_root.add_child(hint)

	# Fullscreen hit/parry flash overlay (G-04)
	screen_flash_rect = ColorRect.new()
	screen_flash_rect.set_anchors_preset(Control.PRESET_FULL_RECT)
	screen_flash_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	screen_flash_rect.color = Color(0.75, 0.12, 0.08, 0.0)
	hud_root.add_child(screen_flash_rect)

	# Crimson Target Lock-On Diamond Reticle
	lock_reticle = ColorRect.new()
	lock_reticle.size = Vector2(18, 18)
	lock_reticle.pivot_offset = Vector2(9, 9)
	lock_reticle.rotation = PI * 0.25
	lock_reticle.color = Color(0.88, 0.16, 0.12, 0.92)
	lock_reticle.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lock_reticle.visible = false
	hud_root.add_child(lock_reticle)

func _build_title() -> void:
	title_panel = Control.new()
	title_panel.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(title_panel)

	var card := PanelContainer.new()
	card.position = Vector2(68, 108)
	card.custom_minimum_size = Vector2(460, 440)
	card.add_theme_stylebox_override("panel", _make_style(Color(0.93, 0.90, 0.82, 0.86), Color(0.12, 0.12, 0.15, 0.75), 2))
	title_panel.add_child(card)

	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 14)
	card.add_child(vb)

	var h1 := Label.new()
	h1.text = "墨 隐 · 寒鸦寨 3D"
	h1.add_theme_font_size_override("font_size", 42)
	h1.add_theme_color_override("font_color", Color(0.09, 0.09, 0.11))
	vb.add_child(h1)

	var sub := Label.new()
	sub.text = "Godot 4.7 原生水墨 3D 动作撤离版 · 52 骨骼精雕主角"
	sub.add_theme_font_size_override("font_size", 16)
	sub.add_theme_color_override("font_color", Color(0.58, 0.12, 0.09))
	vb.add_child(sub)

	var desc := Label.new()
	desc.text = "WASD 移动  |  鼠标 3D 视角  |  左键 墨剑三连斩\n右键 防御/瞬举弹反  |  空格 轻功闪避  |  Tab 锁敌\nQ 墨痕剑气  |  E 腾空墨爆  |  F 搜刮  |  R 回气丹\n\n破两重墨障、斩寒鸦寨主厉青崖，踏入右侧撤离阵全身而退。"
	desc.add_theme_font_size_override("font_size", 15)
	desc.add_theme_color_override("font_color", Color(0.15, 0.15, 0.18))
	vb.add_child(desc)

	var btn := Button.new()
	btn.text = "入  寨"
	btn.custom_minimum_size = Vector2(200, 52)
	btn.add_theme_font_size_override("font_size", 24)
	btn.add_theme_stylebox_override("normal", _make_style(Color(0.66, 0.12, 0.09), Color(0.1, 0.1, 0.12), 2))
	btn.add_theme_color_override("font_color", Color(0.95, 0.92, 0.85))
	btn.pressed.connect(func(): start_requested.emit())
	vb.add_child(btn)

func _build_result() -> void:
	result_panel = Control.new()
	result_panel.set_anchors_preset(Control.PRESET_FULL_RECT)
	result_panel.visible = false
	add_child(result_panel)

	var card := PanelContainer.new()
	card.set_anchors_preset(Control.PRESET_CENTER)
	card.offset_left = -220; card.offset_right = 220; card.offset_top = -140; card.offset_bottom = 140
	card.add_theme_stylebox_override("panel", _make_style(Color(0.94, 0.91, 0.84, 0.96), Color(0.1, 0.1, 0.12), 3))
	result_panel.add_child(card)

	var vb := VBoxContainer.new()
	vb.alignment = BoxContainer.ALIGNMENT_CENTER
	vb.add_theme_constant_override("separation", 16)
	card.add_child(vb)

	res_title = Label.new()
	res_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	res_title.add_theme_font_size_override("font_size", 42)
	res_title.add_theme_color_override("font_color", Color(0.09, 0.09, 0.11))
	vb.add_child(res_title)

	res_sub = Label.new()
	res_sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	res_sub.add_theme_font_size_override("font_size", 20)
	res_sub.add_theme_color_override("font_color", Color(0.22, 0.22, 0.25))
	vb.add_child(res_sub)

	var btn := Button.new()
	btn.text = "再 入 寒 鸦 寨"
	btn.custom_minimum_size = Vector2(220, 48)
	btn.add_theme_font_size_override("font_size", 20)
	btn.add_theme_stylebox_override("normal", _make_style(Color(0.66, 0.12, 0.09), Color(0.1, 0.1, 0.12), 2))
	btn.add_theme_color_override("font_color", Color(0.95, 0.92, 0.85))
	btn.pressed.connect(func(): restart_requested.emit())
	vb.add_child(btn)

func show_screen(mode: String) -> void:
	title_panel.visible = (mode == "title")
	hud_root.visible = (mode == "play")
	result_panel.visible = (mode == "result")

func show_result(win: bool, total_val: int) -> void:
	res_title.text = "全 身 而 退" if win else "身 死 道 消"
	res_title.add_theme_color_override("font_color", Color(0.12, 0.42, 0.28) if win else Color(0.72, 0.12, 0.09))
	res_sub.text = ("带出战利品价值 %d 铜钱" % total_val) if win else ("行囊尽失（价值 %d 铜钱）" % total_val)
	show_screen("result")

func sync_hud(p: PlayerController, obj: String, area_name: String, coins: int, item_cnt: int, cam_mode: String, boss: EnemyActor, prompt: String, fog_t: float) -> void:
	hp_bar.max_value = p.max_hp
	hp_bar.value = p.hp
	hp_lbl.text = "%d" % int(ceilf(p.hp))
	st_bar.max_value = p.max_st
	st_bar.value = p.st
	st_lbl.text = "%d" % int(roundf(p.st))
	var q_txt := "就绪" if p.cd_q <= 0.0 else ("%.1fs" % p.cd_q)
	var e_txt := "就绪" if p.cd_e <= 0.0 else ("%.1fs" % p.cd_e)
	skill_lbl.text = "[Q] 墨痕(%s) · [E] 墨爆(%s) · [R] 丹×%d" % [q_txt, e_txt, p.pills]

	obj_lbl.text = obj
	area_lbl.text = "当前区域：%s" % area_name
	bag_lbl.text = "行囊 · 铜钱 %d · 珍宝 %d" % [coins, item_cnt]
	cam_lbl.text = "越肩3D视角 (C切换)" if cam_mode == "tps" else "高空水墨视角 (C切换)"

	if p.locked_target != null and is_instance_valid(p.locked_target) and p.locked_target is EnemyActor:
		lock_lbl.visible = true
		lock_lbl.text = "锁定：%s" % (p.locked_target as EnemyActor).display_name
	else:
		lock_lbl.visible = false

	prompt_lbl.visible = not prompt.is_empty()
	prompt_lbl.text = prompt

	fog_lbl.visible = fog_t >= 0.0
	if fog_t >= 0.0:
		fog_lbl.text = "墨雾将至 · 剩余 %d 秒" % int(ceilf(fog_t))

	var show_boss := boss != null and is_instance_valid(boss) and not boss.dead
	boss_box.visible = show_boss
	if show_boss:
		boss_name_lbl.text = boss.display_name + (" · 二阶段狂暴" if boss.phase == 2 else "")
		boss_hp_bar.max_value = boss.max_hp
		boss_hp_bar.value = boss.hp
		boss_poise_bar.max_value = boss.max_poise
		boss_poise_bar.value = boss.poise

func flash_screen(col: Color, alpha: float) -> void:
	screen_flash_col = col
	screen_flash_a = maxf(screen_flash_a, alpha)

func spawn_float_text(world_pos: Vector3, text: String, col: Color, fsize: int = 24) -> void:
	var lbl := Label.new()
	lbl.text = text
	lbl.add_theme_font_size_override("font_size", fsize)
	lbl.add_theme_color_override("font_color", col)
	lbl.add_theme_color_override("font_outline_color", Color(0.95, 0.92, 0.84))
	lbl.add_theme_constant_override("outline_size", 5)
	lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hud_root.add_child(lbl)
	float_texts.append({
		"lbl": lbl,
		"pos": world_pos + Vector3(randf_range(-0.3, 0.3), 1.6, randf_range(-0.3, 0.3)),
		"life": 0.82,
		"max_life": 0.82,
	})

func update_overlays(dt: float, elapsed: float, cam: Camera3D, p: PlayerController) -> void:
	# Update screen hit/parry flash & low-HP pulse
	screen_flash_a = maxf(0.0, screen_flash_a - dt * 1.8)
	var low_a := 0.0
	if p != null and not p.dead and p.hp < p.max_hp * 0.30:
		low_a = 0.08 + 0.06 * sin(elapsed * 5.2)
	if screen_flash_rect != null:
		var c := screen_flash_col
		c.a = maxf(screen_flash_a, low_a)
		screen_flash_rect.color = c

	# Project 3D floating combat texts
	for i in range(float_texts.size() - 1, -1, -1):
		var ft: Dictionary = float_texts[i]
		ft.life -= dt
		ft.pos.y += 1.35 * dt
		var lbl: Label = ft.lbl
		if ft.life <= 0.0 or not is_instance_valid(lbl):
			if is_instance_valid(lbl):
				lbl.queue_free()
			float_texts.remove_at(i)
			continue
		if cam != null and not cam.is_position_behind(ft.pos):
			lbl.visible = true
			var sp := cam.unproject_position(ft.pos)
			lbl.position = sp - lbl.size * 0.5
			lbl.modulate.a = clampf((ft.life / ft.max_life) * 2.0, 0.0, 1.0)
		else:
			lbl.visible = false

	# Project Lock-On Diamond Reticle
	if lock_reticle != null:
		if p != null and p.locked_target != null and is_instance_valid(p.locked_target) and cam != null:
			var tp := p.locked_target.global_position + Vector3(0, 1.45, 0)
			if not cam.is_position_behind(tp):
				lock_reticle.visible = true
				lock_reticle.position = cam.unproject_position(tp) - Vector2(9, 9)
				lock_reticle.rotation = PI * 0.25 + sin(elapsed * 4.5) * 0.10
			else:
				lock_reticle.visible = false
		else:
			lock_reticle.visible = false
