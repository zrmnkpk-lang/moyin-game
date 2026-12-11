class_name WorldBuilder
extends Node3D

var ink_shader: Shader = preload("res://shaders/ink_pbr.gdshader")
var water_shader: Shader = preload("res://shaders/ink_water.gdshader")
var seal_shader: Shader = preload("res://shaders/ink_seal.gdshader")

var gate_nodes: Array = []
var container_nodes: Array = []
var exit_ring_mesh: MeshInstance3D = null
var lantern_lights: Array = []
var rock_mesh: ArrayMesh

func _make_ink_mat(col: Color, rough: float = 0.86, metal: float = 0.05, rim: float = 0.45, sway: float = 0.0, tex: Texture2D = null) -> ShaderMaterial:
	var sm := ShaderMaterial.new()
	sm.shader = ink_shader
	sm.set_shader_parameter("albedo_color", col)
	sm.set_shader_parameter("roughness_val", rough)
	sm.set_shader_parameter("metallic_val", metal)
	sm.set_shader_parameter("ink_rim", rim)
	sm.set_shader_parameter("paper_rim", 0.16)
	sm.set_shader_parameter("wind_sway", sway)
	if tex != null:
		sm.set_shader_parameter("albedo_tex", tex)
	return sm

func build_world() -> void:
	_setup_environment()
	_build_terrain()
	_build_zone1_bamboo()
	_build_zone2_pass()
	_build_zone3_warehouse()
	_build_zone4_main_hall()
	_build_gates()
	_build_extraction_array()
	_build_initial_containers()

func _setup_environment() -> void:
	var we := WorldEnvironment.new()
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	var sky := Sky.new()
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.84, 0.85, 0.82)
	sky_mat.sky_horizon_color = Color(0.925, 0.898, 0.825)
	sky_mat.ground_bottom_color = Color(0.76, 0.75, 0.70)
	sky_mat.ground_horizon_color = Color(0.92, 0.89, 0.82)
	sky_mat.sun_angle_max = 28.0
	sky.sky_material = sky_mat
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.79, 0.81, 0.76)
	env.ambient_light_energy = 0.46
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 0.94
	env.fog_enabled = true
	env.fog_light_color = Color(0.86, 0.83, 0.76)
	env.fog_density = 0.009
	env.ssao_enabled = true
	env.ssao_radius = 1.6
	env.ssao_intensity = 1.5
	env.glow_enabled = true
	env.glow_intensity = 0.22
	env.glow_bloom = 0.06
	we.environment = env
	add_child(we)

	# Warm Ink-Scroll Sunlight with 4K Cascaded Soft Shadows
	var sun := DirectionalLight3D.new()
	sun.light_color = Color(1.0, 0.95, 0.86)
	sun.light_energy = 0.86
	sun.shadow_enabled = true
	sun.shadow_bias = 0.04
	sun.shadow_normal_bias = 1.2
	sun.directional_shadow_max_distance = 120.0
	sun.rotation_degrees = Vector3(-48.0, 38.0, 0.0)
	add_child(sun)

	# Cool Indigo Back-Rim Fill Light
	var rim := DirectionalLight3D.new()
	rim.light_color = Color(0.68, 0.76, 0.86)
	rim.light_energy = 0.24
	rim.rotation_degrees = Vector3(-24.0, -140.0, 0.0)
	add_child(rim)

func _generate_terrain_texture() -> ImageTexture:
	var w := 1024
	var h := 384
	var img := Image.create(w, h, false, Image.FORMAT_RGB8)
	var paper := Color(0.76, 0.735, 0.65)
	var road := Color(0.63, 0.59, 0.50)
	var plaza := Color(0.71, 0.69, 0.62)
	var ink := Color(0.11, 0.12, 0.15)

	for py in range(h):
		var v := float(py) / float(h)
		var wz := (v - 0.5) * 52.0
		for px in range(w):
			var u := float(px) / float(w)
			var wx := u * WorldData.WORLD_W
			var edge := smoothstep(4.4, 18.0, absf(wz + sin(wx * 0.25) * 1.4))
			var bank := 1.0 - smoothstep(2.8, 5.4, absf(wx - 25.5)) if wx < 34.0 else 0.0
			var cool := Color(0.46, 0.50, 0.39) if wx < 42.0 else Color(0.50, 0.49, 0.43)
			var c := paper.lerp(cool, edge * 0.76)
			c = c.lerp(Color(0.50, 0.55, 0.49), bank * 0.7)

			# Central winding stone path (x = 0..122)
			if wx < 122.0:
				var trail := absf(wz - sin(wx * 0.11) * 0.9)
				c = c.lerp(road, (1.0 - smoothstep(1.7, 3.7, trail)) * 0.83)

			# Zone 4 Main Hall Stone Courtyard + Inlaid Taiji Bagua Diagram (center 139, 0, R=10.5)
			if wx >= 122.0:
				c = plaza
				# Stone tile grid lines
				if fmod(wx, 2.5) < 0.09 or fmod(absf(wz), 2.5) < 0.09:
					c = c.darkened(0.12)
				var dx := wx - 139.0
				var dz := wz
				var d := sqrt(dx * dx + dz * dz)
				if d < 10.6:
					if absf(d - 10.2) < 0.28 or absf(d - 7.8) < 0.20:
						c = ink
					elif d < 7.8:
						# Classic Taiji Yin-Yang
						var yin := dx < 0.0
						var d_top := sqrt(dx * dx + pow(dz + 3.9, 2.0))
						var d_bot := sqrt(dx * dx + pow(dz - 3.9, 2.0))
						if d_top < 3.9:
							yin = true
						if d_bot < 3.9:
							yin = false
						if d_top < 1.15:
							yin = false
						if d_bot < 1.15:
							yin = true
						c = Color(0.20, 0.21, 0.24) if yin else Color(0.92, 0.89, 0.82)
					elif d > 8.2 and d < 10.0:
						# 8 Bagua trigram dashes around outer ring
						var ang := atan2(dz, dx)
						var seg := fmod(ang + PI, PI / 4.0)
						if seg > 0.14 and seg < (PI / 4.0 - 0.14):
							var band := int((d - 8.2) / 0.6)
							if fmod(d - 8.2, 0.6) < 0.34:
								c = ink
								if band == 1 and absf(seg - PI / 8.0) < 0.09:
									c = plaza
			var wash := sin(wx * 0.21 + wz * 0.08) * cos(wz * 0.28) * 0.037
			var fiber := sin(px * 2.719 + py * 3.831) * 0.013 + sin(wx * 2.2 + wz * 3.6) * 0.012
			img.set_pixel(px, py, c.darkened(clampf(0.042 + wash + fiber, 0.0, 0.11)))
	return ImageTexture.create_from_image(img)

func _build_terrain() -> void:
	var seg_x := 160
	var seg_z := 52
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)

	for iz in range(seg_z):
		for ix in range(seg_x):
			var x0 := float(ix) / float(seg_x) * WorldData.WORLD_W
			var x1 := float(ix + 1) / float(seg_x) * WorldData.WORLD_W
			var z0 := (float(iz) / float(seg_z) - 0.5) * 52.0
			var z1 := (float(iz + 1) / float(seg_z) - 0.5) * 52.0

			var p00 := Vector3(x0, WorldData.terrain_y(x0, z0), z0)
			var p10 := Vector3(x1, WorldData.terrain_y(x1, z0), z0)
			var p01 := Vector3(x0, WorldData.terrain_y(x0, z1), z1)
			var p11 := Vector3(x1, WorldData.terrain_y(x1, z1), z1)

			var uv00 := Vector2(float(ix) / float(seg_x), float(iz) / float(seg_z))
			var uv10 := Vector2(float(ix + 1) / float(seg_x), float(iz) / float(seg_z))
			var uv01 := Vector2(float(ix) / float(seg_x), float(iz + 1) / float(seg_z))
			var uv11 := Vector2(float(ix + 1) / float(seg_x), float(iz + 1) / float(seg_z))

			st.set_uv(uv00); st.add_vertex(p00)
			st.set_uv(uv10); st.add_vertex(p10)
			st.set_uv(uv11); st.add_vertex(p11)

			st.set_uv(uv00); st.add_vertex(p00)
			st.set_uv(uv11); st.add_vertex(p11)
			st.set_uv(uv01); st.add_vertex(p01)

	st.generate_normals()
	var mesh := st.commit()

	var mi := MeshInstance3D.new()
	mi.name = "TerrainMesh"
	mi.mesh = mesh
	mi.material_override = _make_ink_mat(Color(1, 1, 1), 0.94, 0.0, 0.08, 0.0, _generate_terrain_texture())
	add_child(mi)

	# Real 3D Physics Trimesh Collision for Terrain!
	var body := StaticBody3D.new()
	body.name = "TerrainCollision"
	var col := CollisionShape3D.new()
	col.shape = mesh.create_trimesh_shape()
	body.add_child(col)
	add_child(body)

func _add_box(pos: Vector3, sz: Vector3, mat: Material, rot_deg: Vector3 = Vector3.ZERO, with_col: bool = false, parent: Node3D = null) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = sz
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	mi.rotation_degrees = rot_deg
	(self if parent == null else parent).add_child(mi)
	if with_col:
		var sb := StaticBody3D.new()
		sb.position = pos
		sb.rotation_degrees = rot_deg
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = sz
		cs.shape = bs
		sb.add_child(cs)
		add_child(sb)
	return mi

func _add_rock(pos: Vector3, rad: float, mat: Material, with_col: bool = false) -> void:
	var mi := MeshInstance3D.new()
	if rock_mesh == null:
		var source := SphereMesh.new()
		source.radius = 1.0
		source.height = 1.55
		source.radial_segments = 8
		source.rings = 3
		var arrays := source.get_mesh_arrays()
		var vertices: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
		var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		st.set_smooth_group(-1)
		for idx in indices:
			var v := vertices[idx]
			v *= 1.0 + 0.19 * sin(v.dot(Vector3(6.9, 13.4, 9.1)))
			st.add_vertex(v)
		st.generate_normals()
		rock_mesh = st.commit()
	mi.mesh = rock_mesh
	mi.material_override = mat
	mi.position = pos
	mi.scale = Vector3(1.25, 0.85, 1.05) * rad
	mi.rotation_degrees = Vector3(fmod(pos.x * 13.0, 25.0), fmod(pos.z * 29.0, 360.0), 0.0)
	add_child(mi)
	if with_col:
		var sb := StaticBody3D.new()
		sb.position = pos
		var cs := CollisionShape3D.new()
		var sp := SphereShape3D.new()
		sp.radius = rad * 0.95
		cs.shape = sp
		sb.add_child(cs)
		add_child(sb)

func _bamboo_crown() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rng := RandomNumberGenerator.new()
	rng.seed = 1931
	for shoot in range(8):
		var theta := shoot * 2.39
		var direction := Vector3(cos(theta), 0.0, sin(theta))
		var across := Vector3(-direction.z, 0.0, direction.x)
		var start := Vector3(0.0, 0.3 + shoot * 0.51, 0.0)
		var span := rng.randf_range(1.05, 2.2)
		var branch := direction * span + Vector3.UP * rng.randf_range(0.55, 1.10)
		for u in [0.20, 0.38, 0.54, 0.70, 0.84, 0.98]:
			for side in [-1.0, 1.0]:
				var source: Vector3 = start + branch * u
				var tip := source + direction * rng.randf_range(0.37, 0.65) + across * float(side) * rng.randf_range(0.32, 0.55) + Vector3.DOWN * rng.randf_range(0.1, 0.4)
				var mid := source.lerp(tip, 0.43) + Vector3.UP * 0.07
				var width := across * rng.randf_range(0.064, 0.116)
				for point in [source, mid + width, tip, source, tip, mid - width]:
					st.add_vertex(point)
	st.generate_normals()
	return st.commit()

func _hip_roof(center: Vector3, roof_length: float, depth: float, rise: float, mat: Material) -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_smooth_group(-1)
	var rows := [[1.0, 0.0, 1.0], [0.71, 0.23, 0.94], [0.39, 0.63, 0.80], [0.0, 1.0, 0.64]]
	for side in [-1.0, 1.0]:
		for i in range(rows.size() - 1):
			var a: Array = rows[i]
			var b: Array = rows[i + 1]
			var low := Vector3(roof_length * a[2] * 0.5, rise * a[1], float(side) * depth * a[0] * 0.5)
			var high := Vector3(roof_length * b[2] * 0.5, rise * b[1], float(side) * depth * b[0] * 0.5)
			var low_left := Vector3(-low.x, low.y, low.z)
			var high_left := Vector3(-high.x, high.y, high.z)
			var points := [low_left, high_left, high, low_left, high, low] if side > 0 else [low_left, high, high_left, low_left, low, high]
			for point in points:
				st.add_vertex(point)
	for end in [-1.0, 1.0]:
		var toe := Vector3(float(end) * roof_length * 0.5, 0.0, 0.0)
		var ridge := Vector3(float(end) * roof_length * 0.32, rise, 0.0)
		for side in [-1.0, 1.0]:
			var foot := toe + Vector3(0, 0, float(side) * depth * 0.5)
			if end * side > 0:
				st.add_vertex(foot); st.add_vertex(toe); st.add_vertex(ridge)
			else:
				st.add_vertex(foot); st.add_vertex(ridge); st.add_vertex(toe)
	st.generate_normals()
	var roof := MeshInstance3D.new()
	roof.name = "SweptEaves"
	roof.mesh = st.commit()
	roof.material_override = mat
	roof.position = center
	add_child(roof)
	_add_box(center + Vector3(0, rise, 0), Vector3(roof_length * 0.65, 0.16, 0.21), mat)

func _build_zone1_bamboo() -> void:
	# Animated Ink-Wash Bamboo Stream (x = 25.5)
	var water := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(6.8, 52.0)
	water.mesh = pm
	var wmat := ShaderMaterial.new()
	wmat.shader = water_shader
	water.material_override = wmat
	water.position = Vector3(25.5, -0.14, 0.0)
	add_child(water)

	# Stepping Stones across Stream
	var m_stone := _make_ink_mat(Color(0.80, 0.78, 0.73), 0.90, 0.0, 0.32)
	for i in range(14):
		var sx := 14.0 + i * 1.85
		var sz := sin(i * 0.45) * 1.2
		_add_box(Vector3(sx, WorldData.terrain_y(sx, sz) + 0.06, sz), Vector3(1.15, 0.16, 1.25), m_stone)

	# GPU MultiMesh Swaying Bamboo Forest (clear behind spawn camera!)
	var rng := RandomNumberGenerator.new()
	rng.seed = 202612
	var stalks: Array = []
	for i in range(190):
		var bx := rng.randf_range(2.0, 46.0)
		var bz := rng.randf_range(-23.0, 23.0)
		if absf(bz) < 7.2 and bx < 38.0:
			continue
		if absf(bx - 25.5) < 3.6:
			continue
		stalks.append(Vector3(bx, WorldData.terrain_y(bx, bz), bz))

	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.instance_count = stalks.size()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.075
	cyl.bottom_radius = 0.115
	cyl.height = 9.5
	cyl.radial_segments = 7
	mm.mesh = cyl

	var mmi := MultiMeshInstance3D.new()
	mmi.name = "BambooStalks"
	mmi.multimesh = mm
	mmi.material_override = _make_ink_mat(Color(0.20, 0.29, 0.22), 0.78, 0.02, 0.48, 0.16)
	var leaves := MultiMesh.new()
	leaves.transform_format = MultiMesh.TRANSFORM_3D
	leaves.use_colors = true
	leaves.mesh = _bamboo_crown()
	leaves.instance_count = stalks.size()
	var canopy := MultiMeshInstance3D.new()
	canopy.name = "BambooCanopy"
	canopy.multimesh = leaves
	var leaf_mat := _make_ink_mat(Color(0.22, 0.34, 0.22), 0.95, 0.0, 0.49, 0.24)
	leaf_mat.set_shader_parameter("use_instance_tint", true)
	canopy.material_override = leaf_mat
	for idx in range(stalks.size()):
		var p: Vector3 = stalks[idx]
		var h_sc := rng.randf_range(0.75, 1.38)
		var b := Basis().rotated(Vector3.BACK, rng.randf_range(-0.07, 0.07)).scaled(Vector3(1.0, h_sc, 1.0))
		var center := p + Vector3(0, 4.6 * h_sc, 0)
		mm.set_instance_transform(idx, Transform3D(b, center))
		leaves.set_instance_transform(idx, Transform3D(b.rotated(Vector3.UP, rng.randf_range(0.0, TAU)), center))
		leaves.set_instance_color(idx, Color(0.76, 0.87, 0.76).lerp(Color(1.22, 1.18, 0.87), rng.randf()))
	add_child(mmi)
	add_child(canopy)

	var m_pebble := _make_ink_mat(Color(0.35, 0.42, 0.38), 0.96, 0.0, 0.43)
	for side in [-1.0, 1.0]:
		for i in range(14):
			var x: float = 25.5 + float(side) * rng.randf_range(3.25, 4.2)
			var z := 3.7 + i * 1.18
			if i % 2 == 0:
				z = -z
			var r := rng.randf_range(0.11, 0.45)
			_add_rock(Vector3(x, WorldData.terrain_y(x, z) + r * 0.18, z), r, m_pebble)

	# 「寒鸦寨」Stone Stele beside Bamboo Trail
	var sy := WorldData.terrain_y(34.5, -5.5)
	_add_box(Vector3(34.5, sy + 0.25, -5.5), Vector3(1.25, 0.5, 0.85), _make_ink_mat(Color(0.28, 0.30, 0.32)), Vector3.ZERO, true)
	_add_box(Vector3(34.5, sy + 1.85, -5.5), Vector3(0.85, 2.75, 0.32), _make_ink_mat(Color(0.74, 0.72, 0.67)), Vector3.ZERO, true)

	# Scenic Ink Rocks
	var m_rock := _make_ink_mat(Color(0.26, 0.28, 0.31), 0.92, 0.0, 0.58)
	for rp in [Vector3(18, 0, -9), Vector3(31, 0, 7.5), Vector3(37, 0, -9.5), Vector3(39, 0, 8.0)]:
		rp.y = WorldData.terrain_y(rp.x, rp.z) + 0.5
		_add_rock(rp, 1.45, m_rock, true)

func _build_zone2_pass() -> void:
	var m_cliff := _make_ink_mat(Color(0.23, 0.25, 0.29), 0.94, 0.0, 0.62)
	var m_step := _make_ink_mat(Color(0.68, 0.66, 0.61), 0.90, 0.0, 0.35)
	# Flanking Axe-Cut Mountain Cliffs
	for i in range(9):
		var cx := 42.0 + i * 4.4
		for sgn in [-1.0, 1.0]:
			var cz: float = float(sgn) * (17.5 + sin(i * 1.1) * 2.5)
			var cy := WorldData.terrain_y(cx, cz)
			_add_rock(Vector3(cx, cy + 3.2, cz), 4.6, m_cliff, true)
			_add_rock(Vector3(cx - 1.1, cy + 0.85, cz - float(sgn) * 4.0), 1.55 + 0.25 * cos(float(i)), m_cliff)
	# Ascending Mountain Stone Stairs
	for i in range(18):
		var sx := 43.0 + i * 1.65
		var sy := WorldData.terrain_y(sx, 0.0)
		_add_box(Vector3(sx, sy + 0.05, 0.0), Vector3(1.68, 0.14, 6.2), m_step)

func _build_zone3_warehouse() -> void:
	var m_wood := _make_ink_mat(Color(0.36, 0.26, 0.17), 0.88, 0.02, 0.45)
	var m_crate := _make_ink_mat(Color(0.46, 0.33, 0.21), 0.86, 0.02, 0.42)
	var m_roof := _make_ink_mat(Color(0.18, 0.20, 0.24), 0.82, 0.05, 0.52)

	# Perimeter Palisades + Supply Crates + Warm Lanterns
	for i in range(10):
		var px := 83.0 + i * 3.8
		for sgn in [-1.0, 1.0]:
			var pz: float = float(sgn) * 18.8
			var py := WorldData.terrain_y(px, pz)
			_add_box(Vector3(px, py + 1.8, pz), Vector3(3.6, 3.6, 0.45), m_wood, Vector3.ZERO, true)

	for cp in [Vector3(89, 0, -9), Vector3(95, 0, 8), Vector3(103, 0, -7.5), Vector3(109, 0, 7.2), Vector3(114, 0, -9.2)]:
		cp.y = WorldData.terrain_y(cp.x, cp.z) + 0.85
		_add_box(cp, Vector3(2.2, 1.7, 1.8), m_crate, Vector3(0, fmod(cp.x * 17.0, 40.0), 0), true)

	var m_trim := _make_ink_mat(Color(0.24, 0.16, 0.11), 0.90, 0.02, 0.38)
	for x in [89.0, 95.0, 103.0, 109.0, 114.0]:
		var z := -9.0 if x == 89.0 else (8.0 if x == 95.0 else (-7.5 if x == 103.0 else (7.2 if x == 109.0 else -9.2)))
		var y := WorldData.terrain_y(x, z)
		_add_box(Vector3(x + 0.24, y + 2.04, z - 0.19), Vector3(1.36, 0.68, 1.10), m_crate, Vector3(0, 13, 0))
	# Warehouse Timber Watch Pavilion
	var wy := WorldData.terrain_y(102.0, -14.0)
	_add_box(Vector3(102.0, wy + 2.4, -14.0), Vector3(7.5, 4.8, 4.2), m_wood, Vector3.ZERO, true)
	_hip_roof(Vector3(102.0, wy + 4.85, -14.0), 9.25, 5.6, 1.6, m_roof)
	for x in [98.7, 101.0, 103.3, 105.4]:
		_add_box(Vector3(x, wy + 2.35, -11.72), Vector3(0.24, 4.7, 0.25), m_trim)
	_add_box(Vector3(102.0, wy + 4.13, -11.75), Vector3(7.5, 0.28, 0.30), m_trim)

	# Warm Glowing Paper Lanterns
	for lp in [Vector3(86, 0, -7), Vector3(102, 0, 8), Vector3(116, 0, -7)]:
		lp.y = WorldData.terrain_y(lp.x, lp.z) + 3.4
		_add_box(lp - Vector3(0, 1.7, 0), Vector3(0.22, 3.4, 0.22), m_wood)
		_add_lantern(lp, m_trim)
		var light := OmniLight3D.new()
		light.light_color = Color(1.0, 0.62, 0.28)
		light.light_energy = 2.6
		light.omni_range = 13.0
		light.position = lp
		add_child(light)
		lantern_lights.append(light)

func _add_lantern(pos: Vector3, trim: Material) -> void:
	var mesh := MeshInstance3D.new()
	var glass := SphereMesh.new()
	glass.radius = 0.29
	glass.height = 0.61
	glass.radial_segments = 8
	glass.rings = 4
	mesh.mesh = glass
	var paper := StandardMaterial3D.new()
	paper.albedo_color = Color(0.82, 0.32, 0.11)
	paper.emission_enabled = true
	paper.emission = Color(0.96, 0.25, 0.07)
	paper.emission_energy_multiplier = 1.05
	mesh.material_override = paper
	mesh.position = pos
	add_child(mesh)
	for y in [-0.24, 0.24]:
		_add_box(pos + Vector3(0, y, 0), Vector3(0.42, 0.11, 0.42), trim)

func _build_zone4_main_hall() -> void:
	var hy := WorldData.terrain_y(139.0, -16.0)
	var m_plaster := _make_ink_mat(Color(0.88, 0.85, 0.79), 0.90, 0.0, 0.36)
	var m_pillar := _make_ink_mat(Color(0.58, 0.12, 0.09), 0.68, 0.08, 0.42)
	var m_roof := _make_ink_mat(Color(0.14, 0.15, 0.19), 0.76, 0.10, 0.54)
	var m_gold := _make_ink_mat(Color(0.84, 0.68, 0.28), 0.35, 0.75, 0.30)
	var m_stone := _make_ink_mat(Color(0.76, 0.74, 0.69), 0.88, 0.0, 0.32)

	# Raised Main Hall Platform + Triple Stone Staircases (North side, z = -17)
	_add_box(Vector3(139.0, hy + 0.85, -18.5), Vector3(28.0, 1.7, 9.5), m_stone, Vector3.ZERO, true)
	for sx in [131.0, 139.0, 147.0]:
		for riser in range(4):
			var h := 0.36 + riser * 0.34
			_add_box(Vector3(sx, hy + h * 0.5, -11.9 - riser * 0.64), Vector3(3.6, h, 0.67), m_stone)

	# Main Hall Timber Body & Crimson Door
	_add_box(Vector3(139.0, hy + 5.2, -20.2), Vector3(23.0, 7.0, 6.2), _make_ink_mat(Color(0.26, 0.19, 0.14)), Vector3.ZERO, true)
	_add_box(Vector3(139.0, hy + 4.0, -17.0), Vector3(5.6, 4.8, 0.3), m_pillar)

	# 6 Crimson Lacquer Hall Pillars
	for px in [128.5, 132.5, 136.5, 141.5, 145.5, 149.5]:
		var cyl := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.34
		cm.bottom_radius = 0.38
		cm.height = 6.8
		cyl.mesh = cm
		cyl.material_override = m_pillar
		cyl.position = Vector3(px, hy + 5.1, -15.2)
		add_child(cyl)

	# Double-Eave Sweeping Chinese Roof + Golden Plaque
	_hip_roof(Vector3(139.0, hy + 8.55, -18.2), 29.0, 12.0, 3.15, m_roof)
	_hip_roof(Vector3(139.0, hy + 10.69, -18.8), 19.5, 7.8, 3.4, m_roof)
	_add_box(Vector3(139.0, hy + 7.65, -15.0), Vector3(4.9, 1.53, 0.25), m_gold)
	_add_box(Vector3(139.0, hy + 7.65, -14.83), Vector3(4.59, 1.23, 0.13), m_roof)
	var plaque := Label3D.new()
	plaque.text = "寒鸦正殿"
	plaque.font_size = 76
	plaque.pixel_size = 0.0105
	plaque.modulate = Color(0.98, 0.80, 0.40)
	plaque.outline_size = 2
	plaque.position = Vector3(139.0, hy + 7.65, -14.74)
	add_child(plaque)
	for x in [130.5, 147.5]:
		var pos := Vector3(x, hy + 5.2, -14.5)
		_add_lantern(pos, m_roof)

	# Huizhou Courtyard Walls framing East & South edges
	_add_box(Vector3(158.8, hy + 2.2, 0.0), Vector3(0.9, 4.4, 42.0), m_plaster, Vector3.ZERO, true)
	_add_box(Vector3(158.8, hy + 4.5, 0.0), Vector3(1.5, 0.45, 42.6), m_roof)
	_add_box(Vector3(140.0, hy + 1.8, 21.8), Vector3(36.0, 3.6, 0.9), m_plaster, Vector3.ZERO, true)

func _build_gates() -> void:
	var m_pillar := _make_ink_mat(Color(0.28, 0.29, 0.32), 0.88, 0.05, 0.45)
	var m_beam := _make_ink_mat(Color(0.55, 0.14, 0.11), 0.72, 0.08, 0.42)
	gate_nodes.clear()

	for idx in range(WorldData.GATE_XS.size()):
		var gx: float = WorldData.GATE_XS[idx]
		var gy := WorldData.terrain_y(gx, 0.0)
		var grp := Node3D.new()
		grp.name = "InkGate_%d" % idx
		grp.position = Vector3(gx, gy, 0.0)
		add_child(grp)

		# Gate Pillars + Crossbeam
		for sgn in [-1.0, 1.0]:
			var p := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(0.9, 6.2, 0.9)
			p.mesh = bm
			p.material_override = m_pillar
			p.position = Vector3(0, 3.1, sgn * 4.8)
			grp.add_child(p)
		var beam := MeshInstance3D.new()
		var bmesh := BoxMesh.new()
		bmesh.size = Vector3(1.1, 0.9, 11.4)
		beam.mesh = bmesh
		beam.material_override = m_beam
		beam.position = Vector3(0, 5.9, 0)
		grp.add_child(beam)

		# Swirling Ink-Seal Barrier Plane + Physics Blocker
		var barrier := MeshInstance3D.new()
		var qm := QuadMesh.new()
		qm.size = Vector2(36.0, 6.5)
		barrier.mesh = qm
		barrier.rotation_degrees = Vector3(0, 90, 0)
		barrier.position = Vector3(0, 3.2, 0)
		var sm := ShaderMaterial.new()
		sm.shader = seal_shader
		sm.set_shader_parameter("seal_alpha", 0.9)
		barrier.material_override = sm
		grp.add_child(barrier)

		var blocker := StaticBody3D.new()
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(1.2, 8.0, 44.0)
		cs.shape = bs
		blocker.position = Vector3(0, 4.0, 0)
		blocker.add_child(cs)
		grp.add_child(blocker)

		gate_nodes.append({
			"id": idx,
			"x": gx,
			"open": false,
			"anim": 1.0,
			"barrier": barrier,
			"mat": sm,
			"blocker": blocker,
			"col": cs,
		})

func set_gate_open(idx: int, is_open: bool) -> void:
	if idx < 0 or idx >= gate_nodes.size():
		return
	gate_nodes[idx].open = is_open
	gate_nodes[idx].col.set_deferred("disabled", is_open)

func _build_extraction_array() -> void:
	var ey := WorldData.terrain_y(WorldData.EXIT_POS.x, WorldData.EXIT_POS.z)
	exit_ring_mesh = MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = WorldData.EXIT_RADIUS - 0.35
	tm.outer_radius = WorldData.EXIT_RADIUS
	tm.rings = 32
	exit_ring_mesh.mesh = tm
	var sm := StandardMaterial3D.new()
	sm.albedo_color = Color(0.85, 0.22, 0.16)
	sm.emission_enabled = true
	sm.emission = Color(0.95, 0.26, 0.16)
	sm.emission_energy_multiplier = 2.2
	exit_ring_mesh.material_override = sm
	exit_ring_mesh.position = Vector3(WorldData.EXIT_POS.x, ey + 0.14, WorldData.EXIT_POS.z)
	exit_ring_mesh.visible = false
	add_child(exit_ring_mesh)

func _build_initial_containers() -> void:
	container_nodes.clear()
	for def in WorldData.CONTAINERS:
		spawn_container(def.kind, def.x, def.z, def.time)

func spawn_container(kind: String, cx: float, cz: float, search_time: float) -> Dictionary:
	var cy := WorldData.terrain_y(cx, cz)
	var node := Node3D.new()
	node.position = Vector3(cx, cy, cz)
	add_child(node)

	var lid := Node3D.new()
	node.add_child(lid)
	var wood := _make_ink_mat(Color(0.39, 0.25, 0.14), 0.85, 0.02, 0.43)
	var trim := _make_ink_mat(Color(0.15, 0.14, 0.13), 0.88, 0.10, 0.37)
	if kind == "jar":
		var body := MeshInstance3D.new()
		var jug := SphereMesh.new()
		jug.radius = 0.40
		jug.height = 0.87
		jug.radial_segments = 14
		body.mesh = jug
		body.material_override = _make_ink_mat(Color(0.24, 0.39, 0.34), 0.32, 0.03, 0.41)
		body.position.y = 0.43
		node.add_child(body)
		lid.position = Vector3(0.0, 0.83, -0.13)
		var mouth := MeshInstance3D.new()
		var cap := CylinderMesh.new()
		cap.height = 0.12
		cap.top_radius = 0.24
		cap.bottom_radius = 0.22
		mouth.mesh = cap
		mouth.material_override = trim
		mouth.position.z = 0.13
		lid.add_child(mouth)
	elif kind == "shelf":
		for x in [-0.72, 0.72]:
			_add_box(Vector3(x, 0.9, 0.0), Vector3(0.13, 1.8, 0.62), wood, Vector3.ZERO, false, node)
		for y in [0.18, 0.67, 1.16, 1.65]:
			_add_box(Vector3(0, y, 0), Vector3(1.42, 0.10, 0.60), wood, Vector3.ZERO, false, node)
		var paper := _make_ink_mat(Color(0.82, 0.73, 0.52), 0.94, 0.0, 0.24)
		for i in range(8):
			var roll := MeshInstance3D.new()
			var scroll := CylinderMesh.new()
			scroll.height = 0.45
			scroll.top_radius = 0.075
			scroll.bottom_radius = 0.075
			roll.mesh = scroll
			roll.material_override = paper
			roll.rotation.x = PI * 0.5
			roll.position = Vector3(-0.53 + 0.27 * (i % 4), 0.30 + 0.49 * floorf(i / 4.0), 0.05)
			lid.add_child(roll)
	else:
		var is_vault := kind == "vault"
		var w := 1.55 if is_vault else 1.14
		var d := 1.03 if is_vault else 0.83
		var h := 0.83 if is_vault else 0.67
		var face := _make_ink_mat(Color(0.49, 0.086, 0.062), 0.64, 0.1, 0.4) if is_vault else wood
		var brass := _make_ink_mat(Color(0.67, 0.48, 0.23), 0.51, 0.51, 0.34)
		_add_box(Vector3(0, h * 0.5, 0), Vector3(w, h, d), face, Vector3.ZERO, false, node)
		lid.position = Vector3(0.0, h, -d * 0.5)
		_add_box(Vector3(0, 0.075, d * 0.5), Vector3(w + 0.07, 0.15, d + 0.07), face, Vector3.ZERO, false, lid)
		for x in [-0.36, 0.36]:
			_add_box(Vector3(x * w, h * 0.5, d * 0.5 + 0.01), Vector3(0.10, h, 0.035), brass, Vector3.ZERO, false, node)
			_add_box(Vector3(x * w, 0.16, d * 0.5), Vector3(0.10, 0.027, d), brass, Vector3.ZERO, false, lid)
		_add_box(Vector3(0, h * 0.87, d * 0.5 + 0.04), Vector3(0.19, 0.21, 0.08), brass, Vector3.ZERO, false, node)

	# Golden beacon ring around unsearched container
	var ring := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 0.85
	tm.outer_radius = 0.96
	ring.mesh = tm
	var rm := StandardMaterial3D.new()
	rm.albedo_color = Color(0.88, 0.72, 0.30)
	rm.emission_enabled = true
	rm.emission = Color(0.95, 0.76, 0.32)
	rm.emission_energy_multiplier = 1.6
	ring.material_override = rm
	ring.position.y = 0.08
	node.add_child(ring)

	var rec := {
		"kind": kind,
		"pos": Vector3(cx, cy, cz),
		"time": search_time,
		"progress": 0.0,
		"searched": false,
		"loot": WorldData.roll_loot(kind),
		"node": node,
		"ring": ring,
		"lid": lid,
	}
	container_nodes.append(rec)
	return rec

func update_world_fx(dt: float, elapsed: float, exit_active: bool) -> void:
	for g in gate_nodes:
		var target := 0.0 if g.open else 1.0
		g.anim = move_toward(g.anim, target, dt * 1.6)
		g.mat.set_shader_parameter("seal_alpha", g.anim * 0.92)
		g.barrier.visible = g.anim > 0.02

	if exit_ring_mesh != null:
		exit_ring_mesh.visible = exit_active
		if exit_active:
			exit_ring_mesh.rotation.y += dt * 1.4
			var s := 1.0 + sin(elapsed * 4.0) * 0.04
			exit_ring_mesh.scale = Vector3(s, 1.0, s)

	for c in container_nodes:
		c.ring.visible = not c.searched
		var lid: Node3D = c.lid
		if c.kind == "shelf":
			lid.visible = not c.searched
		else:
			var opened := 1.0 if c.searched else float(c.progress) * 0.13
			lid.rotation.x = lerpf(lid.rotation.x, -opened * 1.16, 1.0 - exp(-12.0 * dt))
		if not c.searched:
			var sc := 0.92 + sin(elapsed * 3.2 + c.pos.x) * 0.08
			c.ring.scale = Vector3(sc, 1.0, sc)

	for i in range(lantern_lights.size()):
		lantern_lights[i].light_energy = 2.4 + sin(elapsed * 6.5 + i * 2.1) * 0.35
