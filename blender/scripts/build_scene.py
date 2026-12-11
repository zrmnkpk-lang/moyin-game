import bpy
import bmesh
import math
import random
import os
import sys
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import ink_kit as ik
P = ik.PALETTE


# ==============================================================================
# 地形高度函数与溪流路径（对应原版 4000×1300 -> 真3D 160m × 52m，海拔 0m -> +6.5m）
# ==============================================================================

def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def stream_x_at(y):
    """Zone 1 蜿蜒溪流中心 X 坐标（原版 streamX = 470 + sin(y*0.0055)*46 换算为米）"""
    return 18.8 + math.sin((y + 26.0) * 0.1375) * 1.95


def terrain_z(x, y):
    """连续立体山势高度：竹林(0m, 溪床-0.55m) -> 乱石山道(0~4.5m) -> 货栈(4.5~6.2m) -> 演武场(6.5m)"""
    z = 0.0
    # Zone 2 climb (x: 40 -> 78)
    z += 4.5 * smoothstep(40.0, 77.0, x)
    # Zone 3 gentle terrace rise (x: 82 -> 114)
    z += 1.7 * smoothstep(82.0, 114.0, x)
    # Zone 4 plaza step (x: 116 -> 121)
    z += 0.3 * smoothstep(116.0, 121.0, x)

    # Sunken stream channel in Zone 1
    if x < 34.0:
        sx = stream_x_at(y)
        dist_s = abs(x - sx)
        if dist_s < 3.4:
            dip = 0.58 * (1.0 - smoothstep(0.9, 3.4, dist_s))
            z -= dip

    # Subtle natural undulations outside flat paved plaza
    if x < 116.0:
        z += 0.14 * math.sin(x * 0.17 + y * 0.12) * math.cos(y * 0.19)
        # Raised canyon borders along north/south walls
        edge = max(0.0, abs(y) - 18.0)
        z += (edge ** 1.35) * 0.18
    return z


# ==============================================================================
# 环境模块化建筑、植被、岩石与机关道具工厂
# ==============================================================================

def build_terrain_mesh(col, mats):
    """生成 160m × 52m 连续 3D 地形网格，并按 4 大区域与溪床分配水墨地表材质"""
    nx, ny = 140, 52
    x0, x1 = 0.0, 160.0
    y0, y1 = -26.0, 26.0

    mesh = bpy.data.meshes.new("Terrain_Hanyazhai")
    obj = bpy.data.objects.new("Terrain_Hanyazhai", mesh)
    ik.link_obj(obj, col)

    mat_list = [mats["bamboo_earth"], mats["stream_bed"], mats["mountain_rock"], mats["warehouse_dirt"], mats["plaza_stone"]]
    for m in mat_list:
        obj.data.materials.append(m)

    bm = bmesh.new()
    grid = []
    for ix in range(nx + 1):
        row = []
        x = x0 + (x1 - x0) * (ix / nx)
        for iy in range(ny + 1):
            y = y0 + (y1 - y0) * (iy / ny)
            z = terrain_z(x, y)
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    for ix in range(nx):
        for iy in range(ny):
            v00 = grid[ix][iy]
            v10 = grid[ix + 1][iy]
            v11 = grid[ix + 1][iy + 1]
            v01 = grid[ix][iy + 1]
            f = bm.faces.new((v00, v10, v11, v01))
            cx = (v00.co.x + v11.co.x) * 0.5
            cy = (v00.co.y + v11.co.y) * 0.5
            if cx < 40.0:
                if abs(cx - stream_x_at(cy)) < 2.4:
                    f.material_index = 1
                else:
                    f.material_index = 0
            elif cx < 80.0:
                f.material_index = 2
            elif cx < 118.0:
                f.material_index = 3
            else:
                f.material_index = 4
            f.smooth = True

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return obj


def make_ink_rock(name, loc, radius, height_scale, seed, mat, col, outline=0.045):
    """斧劈皴风格多面水墨怪石/岩壁（非球形，具锐利国画石块切面）"""
    rng = random.Random(seed)
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    ik.link_obj(obj, col)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=radius)
    for v in bm.verts:
        n = math.sin(v.co.x * 2.1 + seed) * math.cos(v.co.y * 1.9 - seed * 0.7) + 0.5 * math.sin(v.co.z * 3.1 + seed * 1.3)
        fac = 0.80 + 0.28 * abs(n) + rng.uniform(-0.08, 0.08)
        v.co.x *= fac * rng.uniform(0.92, 1.08)
        v.co.y *= fac * rng.uniform(0.90, 1.10)
        v.co.z *= fac * height_scale
        if v.co.z < -radius * 0.25:
            v.co.z = -radius * 0.25
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = Vector(loc)
    obj.rotation_euler = Euler((0, 0, rng.uniform(0, math.tau)), "XYZ")
    ik.assign_mat(obj, mat)
    ik.add_ink_outline(obj, outline)
    return obj


def make_bamboo_clump(name, loc, count, height, seed, m_stem, m_leaf, col):
    """带竹节与水墨竹叶簇的写意竹丛（合并单网格，高效渲染）"""
    rng = random.Random(seed)
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    ik.link_obj(obj, col)
    obj.data.materials.append(m_stem)
    obj.data.materials.append(m_leaf)

    bm = bmesh.new()
    for i in range(count):
        ang = rng.uniform(0, math.tau)
        rad = rng.uniform(0.12, 1.05)
        bx, by = math.cos(ang) * rad, math.sin(ang) * rad
        h = height * rng.uniform(0.72, 1.18)
        lean_x = rng.uniform(-0.09, 0.09)
        lean_y = rng.uniform(-0.09, 0.09)
        r_base = rng.uniform(0.065, 0.095)
        nodes = 6
        prev_ring = None
        for ni in range(nodes + 1):
            t = ni / nodes
            cx = bx + lean_x * h * (t ** 1.4)
            cy = by + lean_y * h * (t ** 1.4)
            cz = h * t
            r = r_base * (1.0 - 0.38 * t) * (1.14 if 0 < ni < nodes else 1.0)
            ring = []
            for s in range(6):
                a = s * math.tau / 6.0
                ring.append(bm.verts.new((cx + math.cos(a) * r, cy + math.sin(a) * r, cz)))
            if prev_ring is not None:
                for s in range(6):
                    ns = (s + 1) % 6
                    f = bm.faces.new((prev_ring[s], prev_ring[ns], ring[ns], ring[s]))
                    f.material_index = 0
                    f.smooth = True
            prev_ring = ring

            # Add delicate ink bamboo leaves on upper half
            if t >= 0.45:
                for _ in range(4):
                    la = rng.uniform(0, math.tau)
                    llen = rng.uniform(0.65, 1.25)
                    lw = rng.uniform(0.11, 0.17)
                    droop = rng.uniform(-0.35, -0.05)
                    dx, dy = math.cos(la), math.sin(la)
                    sx, sy = -dy * lw, dx * lw
                    p0 = Vector((cx, cy, cz))
                    p1 = p0 + Vector((dx * llen * 0.45 + sx, dy * llen * 0.45 + sy, droop * 0.35))
                    p2 = p0 + Vector((dx * llen, dy * llen, droop))
                    p3 = p0 + Vector((dx * llen * 0.45 - sx, dy * llen * 0.45 - sy, droop * 0.35))
                    f = bm.faces.new((bm.verts.new(p0), bm.verts.new(p1), bm.verts.new(p2), bm.verts.new(p3)))
                    f.material_index = 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = Vector(loc)
    ik.add_ink_outline(obj, 0.018)
    return obj


def make_cliff_pine(name, loc, scale, seed, m_trunk, m_needles, col):
    """峭壁苍松（虬曲水墨枝干 + 层叠扁平松针华盖）"""
    rng = random.Random(seed)
    root = bpy.data.objects.new(name, None)
    ik.link_obj(root, col)
    root.location = Vector(loc)
    root.rotation_euler = Euler((0, 0, rng.uniform(0, math.tau)), "XYZ")

    trunk_rings = [
        ((0.0, 0.0, 0.0),           0.26 * scale, 0.24 * scale),
        ((0.3 * scale, 0.1 * scale, 1.3 * scale), 0.20 * scale, 0.19 * scale),
        ((0.8 * scale, -0.1 * scale, 2.5 * scale), 0.15 * scale, 0.14 * scale),
        ((1.5 * scale, 0.0, 3.3 * scale), 0.09 * scale, 0.09 * scale),
    ]
    tr = ik.loft_mesh(name + "_Trunk", trunk_rings, m_trunk, col, segs=10, subsurf=1, outline=0.025)
    tr.parent = root

    canopies = [
        ((1.65 * scale,  0.1 * scale, 3.55 * scale), 1.45 * scale, 0.42 * scale),
        ((0.95 * scale, -0.5 * scale, 2.95 * scale), 1.15 * scale, 0.36 * scale),
        ((2.25 * scale, -0.3 * scale, 3.10 * scale), 0.95 * scale, 0.32 * scale),
    ]
    for ci, (cp, cr, ch) in enumerate(canopies):
        can = ik.make_sphere(f"{name}_Canopy_{ci}", cr, cp, m_needles, col, scale=(1.15, 0.92, ch / cr), segs=12, rings=8, outline=0.030)
        can.parent = root
    return root


def make_loot_container(kind, name, loc, mats, col, rot_z=0.0):
    """4类可交互搜刮容器：陶罐(jar) / 木箱(chest) / 书架(shelf) / 黑金宝匣(vault)"""
    root = bpy.data.objects.new(name, None)
    ik.link_obj(root, col)
    root.location = Vector(loc)
    root.rotation_euler = Euler((0, 0, rot_z), "XYZ")

    if kind == "jar":
        jar_rings = [
            ((0, 0, 0.00), 0.26, 0.26),
            ((0, 0, 0.18), 0.38, 0.38),
            ((0, 0, 0.46), 0.42, 0.42),
            ((0, 0, 0.72), 0.30, 0.30),
            ((0, 0, 0.84), 0.22, 0.22),
            ((0, 0, 0.94), 0.26, 0.26),
        ]
        j = ik.loft_mesh(name + "_Body", jar_rings, mats["jar"], col, segs=16, subsurf=1, outline=0.015)
        lid = ik.make_cylinder(name + "_Lid", 0.24, 0.22, 0.09, (0, 0, 0.98), mats["wood_dark"], col, segs=14, outline=0.012)
        j.parent = root
        lid.parent = root

    elif kind == "chest":
        b = ik.make_box(name + "_Base", (1.28, 0.82, 0.62), (0, 0, 0.31), mats["wood_mid"], col, bevel=0.025, outline=0.018)
        lid = ik.make_cylinder(name + "_ArchLid", 0.41, 0.41, 1.28, (0, 0, 0.62), mats["wood_mid"], col, segs=14, rot=(0, math.pi / 2, 0), outline=0.018)
        lid.scale = (0.55, 1.0, 1.0)
        band1 = ik.make_box(name + "_BandL", (0.09, 0.86, 0.80), (-0.42, 0, 0.42), mats["iron_dark"], col, outline=0.008)
        band2 = ik.make_box(name + "_BandR", (0.09, 0.86, 0.80), ( 0.42, 0, 0.42), mats["iron_dark"], col, outline=0.008)
        clasp = ik.make_box(name + "_Lock", (0.16, 0.08, 0.20), (0, -0.43, 0.56), mats["bronze"], col, bevel=0.012, outline=0.008)
        for o in (b, lid, band1, band2, clasp):
            o.parent = root

    elif kind == "shelf":
        # Covered scroll & martial manual shelf rack (带黑瓦小顶棚藏书架)
        for sx in (-1.35, 0.0, 1.35):
            for sy in (-0.42, 0.42):
                p = ik.make_box(f"{name}_Post_{sx}_{sy}", (0.12, 0.12, 2.35), (sx, sy, 1.18), mats["wood_dark"], col, outline=0.014)
                p.parent = root
        for sz in (0.35, 1.00, 1.65):
            sh = ik.make_box(f"{name}_Board_{sz}", (2.82, 0.88, 0.08), (0, 0, sz), mats["wood_mid"], col, outline=0.012)
            sh.parent = root
            # Rolled calligraphy scrolls & stacked manuals
            for bi in range(8):
                bx = -1.10 + bi * 0.31
                if (bi + int(sz * 10)) % 2 == 0:
                    sc = ik.make_cylinder(f"{name}_Scroll_{sz}_{bi}", 0.075, 0.075, 0.58, (bx, 0.0, sz + 0.14), mats["paper_warm"], col, segs=10, rot=(math.pi / 2, 0, 0.08), outline=0.008)
                    sc.parent = root
                else:
                    bk = ik.make_box(f"{name}_Book_{sz}_{bi}", (0.20, 0.46, 0.36), (bx, 0.0, sz + 0.22), mats["indigo"] if bi % 3 else mats["red"], col, bevel=0.01, outline=0.008)
                    bk.parent = root
        # Small pitched black tiled roof canopy
        rf = ik.make_box(name + "_Roof", (3.25, 1.45, 0.16), (0, 0, 2.48), mats["roof_tile"], col, rot=(math.radians(16), 0, 0), bevel=0.02, outline=0.020)
        rf.parent = root

    elif kind == "vault":
        # Ornate Black-and-Gold Treasure Vault Chest with Vermilion "宝" Seal!
        b = ik.make_box(name + "_Base", (1.65, 1.08, 0.86), (0, 0, 0.43), mats["ink_soft"], col, bevel=0.03, outline=0.022)
        lid = ik.make_cylinder(name + "_Lid", 0.54, 0.54, 1.65, (0, 0, 0.86), mats["ink_soft"], col, segs=16, rot=(0, math.pi / 2, 0), outline=0.022)
        lid.scale = (0.52, 1.0, 1.0)
        trim1 = ik.make_box(name + "_GoldRimBot", (1.72, 1.14, 0.09), (0, 0, 0.08), mats["gold"], col, outline=0.008)
        trim2 = ik.make_box(name + "_GoldRimTop", (1.72, 1.14, 0.09), (0, 0, 0.85), mats["gold"], col, outline=0.008)
        seal_strip = ik.make_box(name + "_RedSeal", (0.34, 0.08, 0.72), (0, -0.56, 0.64), mats["red_glow"], col, bevel=0.01, outline=0.008)
        glyph = ik.make_calligraphy_mesh(name + "_GlyphBao", "宝", (0, -0.62, 0.60), 0.26, mats["gold"], col, rot=(math.pi / 2, 0, 0), extrude=0.015, font_file="STXINGKA.TTF")
        for o in (b, lid, trim1, trim2, seal_strip, glyph):
            o.parent = root
    return root


def make_ink_gate(name, x_pos, z_base, style, mats, col):
    """墨障封门（style='pillars' 用于山道第1重，style='archway' 用于货栈第2重）"""
    root = bpy.data.objects.new(name, None)
    ik.link_obj(root, col)
    root.location = Vector((x_pos, 0.0, z_base))

    span = 6.2
    for sgn, sd in ((1, "N"), (-1, "S")):
        py = sgn * span * 0.5
        if style == "pillars":
            base = ik.make_box(f"{name}_Base_{sd}", (1.55, 1.55, 0.85), (0, py, 0.42), mats["stone_dark"], col, bevel=0.04, outline=0.025)
            shaft = ik.make_box(f"{name}_Pillar_{sd}", (1.15, 1.15, 6.2), (0, py, 3.6), mats["stone_dark"], col, bevel=0.03, outline=0.025)
            cap = ik.make_box(f"{name}_Cap_{sd}", (1.65, 1.65, 0.65), (0, py, 6.85), mats["stone_dark"], col, bevel=0.05, outline=0.025)
            rb1 = ik.make_box(f"{name}_RedBand1_{sd}", (1.22, 1.22, 0.45), (0, py, 1.85), mats["red"], col, outline=0.010)
            rb2 = ik.make_box(f"{name}_RedBand2_{sd}", (1.22, 1.22, 0.45), (0, py, 5.45), mats["red"], col, outline=0.010)
            for o in (base, shaft, cap, rb1, rb2):
                o.parent = root
        else:
            # Stronghold Timber Archway (山寨牌坊)
            pl = ik.make_cylinder(f"{name}_StoneBase_{sd}", 0.65, 0.55, 0.75, (0, py, 0.37), mats["stone_light"], col, segs=12, outline=0.02)
            col_p = ik.make_cylinder(f"{name}_WoodCol_{sd}", 0.42, 0.38, 6.8, (0, py, 3.8), mats["wood_mid"], col, segs=12, outline=0.025)
            for o in (pl, col_p):
                o.parent = root

    if style == "archway":
        beam1 = ik.make_box(f"{name}_BeamLow", (0.52, span + 2.4, 0.52), (0, 0, 5.75), mats["wood_dark"], col, bevel=0.03, outline=0.022)
        beam2 = ik.make_box(f"{name}_BeamTop", (0.85, span + 4.0, 0.72), (0, 0, 7.25), mats["wood_dark"], col, bevel=0.04, outline=0.025)
        eave = ik.make_box(f"{name}_ArchRoof", (1.65, span + 4.8, 0.32), (0, 0, 7.65), mats["roof_tile"], col, bevel=0.04, outline=0.025)
        for o in (beam1, beam2, eave):
            o.parent = root

    # Churning translucent black ink-smoke barrier plumes (layered organic ink mist, keeping center seal bright!)
    for si in range(7):
        off_x = (si % 3 - 1) * 0.22
        off_y = -2.4 + si * 0.80
        h_curt = 5.6 + (si % 3) * 1.15
        curt = ik.make_sphere(f"{name}_InkSmoke_{si}", 1.45, (off_x, off_y, h_curt * 0.48), mats["ink_smoke"], col, scale=(0.35, 1.05, h_curt / 2.6), segs=14, rings=10, outline=0.0)
        curt.parent = root

    # Glowing Floating Vermilion Calligraphy Talisman Seals "封" placed clearly in front & back of the smoke!
    for side_x, tag, rot_z in ((-0.82, "W", -math.pi / 2), (0.82, "E", math.pi / 2)):
        tal_bg = ik.make_box(f"{name}_SealCard_{tag}", (0.10, 1.55, 1.95), (side_x, 0, 4.15), mats["red_glow"], col, bevel=0.02, outline=0.020)
        tal_rim = ik.make_box(f"{name}_SealRim_{tag}", (0.06, 1.72, 2.12), (side_x, 0, 4.15), mats["gold"], col, bevel=0.02, outline=0.012)
        char_x = side_x + (-0.09 if side_x < 0 else 0.09)
        tal_char = ik.make_calligraphy_mesh(f"{name}_SealChar_{tag}", "封", (char_x, 0, 4.08), 1.25, mats["paper"], col, rot=(math.pi / 2, 0, rot_z), extrude=0.025, font_file="STXINGKA.TTF")
        for o in (tal_bg, tal_rim, tal_char):
            o.parent = root
    return root


def make_supply_cart(name, loc, mats, col, rot_z=0.35):
    """货栈双轮载货木车（含12辐条车轮、护栏、拉杆与麻袋货物）"""
    root = bpy.data.objects.new(name, None)
    ik.link_obj(root, col)
    root.location = Vector(loc)
    root.rotation_euler = Euler((0, 0, rot_z), "XYZ")

    bed = ik.make_box(name + "_Bed", (3.2, 1.75, 0.16), (0, 0, 0.92), mats["wood_mid"], col, bevel=0.02, outline=0.018)
    bed.parent = root
    for sy in (-0.82, 0.82):
        rail = ik.make_box(f"{name}_Rail_{sy}", (3.2, 0.10, 0.55), (0, sy, 1.24), mats["wood_mid"], col, outline=0.014)
        shaft = ik.make_box(f"{name}_Shaft_{sy}", (1.85, 0.09, 0.09), (-2.35, sy * 0.72, 0.72), mats["wood_dark"], col, rot=(0, math.radians(-12), 0), outline=0.012)
        rail.parent = root
        shaft.parent = root
        # Spoked wooden wheel
        wy = sy * 1.18
        rim = ik.make_torus(f"{name}_WheelRim_{sy}", 0.86, 0.075, (0.2, wy, 0.88), mats["wood_dark"], col, segs_maj=20, segs_min=8, rot=(math.pi / 2, 0, 0), outline=0.014)
        hub = ik.make_cylinder(f"{name}_WheelHub_{sy}", 0.14, 0.14, 0.24, (0.2, wy, 0.88), mats["iron_dark"], col, segs=12, rot=(math.pi / 2, 0, 0), outline=0.010)
        rim.parent = root
        hub.parent = root
        for sp in range(6):
            ang = sp * math.pi / 6.0
            spoke = ik.make_box(f"{name}_Spoke_{sy}_{sp}", (1.66, 0.05, 0.06), (0.2, wy, 0.88), mats["wood_mid"], col, rot=(0, ang, 0), outline=0.008)
            spoke.parent = root

    # Piled burlap cargo sacks inside cart
    for idx, (sx, sy, sz) in enumerate([(-0.8, -0.3, 1.28), (0.0, 0.28, 1.28), (0.85, -0.25, 1.28), (-0.35, 0.0, 1.65), (0.55, 0.15, 1.62)]):
        sack = ik.make_sphere(f"{name}_Sack_{idx}", 0.44, (sx, sy, sz), mats["paper_warm"], col, scale=(1.25, 0.88, 0.72), segs=12, rings=8, rot=(0, 0, idx * 0.5), outline=0.014)
        sack.parent = root
    return root


def make_lantern_post(name, loc, mats, col, kind="wood"):
    """灯笼（货栈木架悬灯 / 演武场雕刻石灯笼）"""
    root = bpy.data.objects.new(name, None)
    ik.link_obj(root, col)
    root.location = Vector(loc)

    if kind == "stone":
        base = ik.make_box(name + "_Base", (0.92, 0.92, 0.34), (0, 0, 0.17), mats["stone_light"], col, bevel=0.03, outline=0.018)
        col_s = ik.make_cylinder(name + "_Stem", 0.22, 0.18, 0.95, (0, 0, 0.80), mats["stone_light"], col, segs=8, outline=0.016)
        tray = ik.make_box(name + "_Tray", (0.78, 0.78, 0.14), (0, 0, 1.32), mats["stone_light"], col, bevel=0.02, outline=0.016)
        glow = ik.make_box(name + "_Glow", (0.54, 0.54, 0.62), (0, 0, 1.68), mats["lantern_glow"], col, outline=0.012)
        roof = ik.make_cylinder(name + "_Roof", 0.68, 0.08, 0.46, (0, 0, 2.22), mats["stone_dark"], col, segs=4, rot=(0, 0, math.pi / 4), outline=0.018)
        for o in (base, col_s, tray, glow, roof):
            o.parent = root
        light_z = 1.72
    else:
        base = ik.make_box(name + "_Base", (0.55, 0.55, 0.16), (0, 0, 0.08), mats["wood_dark"], col, outline=0.014)
        post = ik.make_cylinder(name + "_Post", 0.08, 0.07, 2.8, (0, 0, 1.4), mats["wood_dark"], col, segs=8, outline=0.014)
        arm = ik.make_box(name + "_Arm", (0.75, 0.09, 0.09), (0.32, 0, 2.72), mats["wood_dark"], col, outline=0.012)
        glow = ik.make_sphere(name + "_Lantern", 0.26, (0.62, 0, 2.38), mats["lantern_glow"], col, scale=(0.85, 0.85, 1.25), outline=0.012)
        for o in (base, post, arm, glow):
            o.parent = root
        light_z = 2.38

    lt = bpy.data.lights.new(name + "_Light", type="POINT")
    lt.energy = 120.0
    lt.color = (1.0, 0.72, 0.34)
    lt.shadow_soft_size = 0.35
    lo = bpy.data.objects.new(name + "_Light", lt)
    ik.link_obj(lo, col)
    lo.location = Vector((0.62 if kind == "wood" else 0.0, 0.0, light_z))
    lo.parent = root
    return root


def make_curved_chinese_roof(name, width, depth, eave_z, ridge_h, mat_tile, mat_ridge, col):
    """雕刻带翘角飞檐与瓦垄的中式重檐歇山屋顶（寒鸦正殿核心视觉标志！）"""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    ik.link_obj(obj, col)

    bm = bmesh.new()
    nx, ny = 24, 14
    hw, hd = width * 0.5, depth * 0.5
    ridge_half = max(1.0, hw - hd * 0.55)

    grid = []
    for ix in range(nx + 1):
        u = (ix / nx) * 2.0 - 1.0  # -1..1
        x = u * hw
        row = []
        for iy in range(ny + 1):
            v = (iy / ny) * 2.0 - 1.0  # -1..1
            y = v * hd
            # Hip-and-gable slope height
            dx_hip = max(0.0, abs(x) - ridge_half) / max(0.5, hw - ridge_half)
            dy_slope = abs(y) / hd
            s = max(dx_hip, dy_slope)
            # Authentic concave Chinese roof curve (反宇举折)
            curve_h = ridge_h * ((1.0 - s) ** 1.48)
            # Dramatic upturned flying corner eaves (飞檐翘角)
            corner_lift = 1.45 * ((abs(u) ** 3.2) * (abs(v) ** 2.6))
            # Corrugated roof tile ribs along X
            rib = 0.08 * abs(math.sin(x * 3.8)) * (1.0 - 0.5 * (1.0 - s))
            z = eave_z + curve_h + corner_lift + rib
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)

    for ix in range(nx):
        for iy in range(ny):
            f = bm.faces.new((grid[ix][iy], grid[ix + 1][iy], grid[ix + 1][iy + 1], grid[ix][iy + 1]))
            f.smooth = True

    # Extrude downward slightly for crisp thick tiled eave fascia
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    ik.assign_mat(obj, mat_tile)
    mod_th = obj.modifiers.new("RoofThickness", "SOLIDIFY")
    mod_th.thickness = 0.32
    mod_th.offset = -1.0
    ik.add_ink_outline(obj, 0.040)

    # Main roof ridge + twin golden Chiwen dragon-tail ridge ornaments (正脊 + 吻兽)
    ridge = ik.make_box(name + "_MainRidge", (ridge_half * 2.0 + 0.8, 0.58, 0.65), (0, 0, eave_z + ridge_h + 0.28), mat_ridge, col, bevel=0.05, outline=0.025)
    ridge.parent = obj
    for sgn, sd in ((1, "R"), (-1, "L")):
        chiwen = ik.make_box(f"{name}_Chiwen_{sd}", (0.72, 0.55, 1.35), (sgn * (ridge_half + 0.3), 0, eave_z + ridge_h + 0.85), mat_ridge, col, rot=(0, sgn * -0.18, 0), bevel=0.08, outline=0.025)
        chiwen.parent = obj
    return obj


def build_main_hall(center_x, north_y, plaza_z, mats, col):
    """寒鸦正殿（高台 + 三重石阶 + 栏杆 + 六朱柱回廊 + 双层黑瓦飞檐歇山顶 + 牌匾）"""
    root = bpy.data.objects.new("MainHall_HanyaZhengdian", None)
    ik.link_obj(root, col)
    root.location = Vector((center_x, north_y, plaza_z))

    # 1. Elevated Stone Terrace Platform (34m wide x 10.5m deep x 2.0m high)
    plat = ik.make_box("Hall_StoneTerrace", (34.0, 10.5, 2.0), (0, 0, 1.0), mats["stone_light"], col, bevel=0.05, outline=0.035)
    plat.parent = root

    # Three grand central stone staircases facing south (-Y into courtyard)
    for sx in (-6.6, 0.0, 6.6):
        st_w = 4.6 if sx == 0.0 else 3.6
        for step in range(7):
            frac = step / 7.0
            st_d = 3.2 - frac * 2.6
            st_h = 0.29
            st = ik.make_box(f"Hall_Step_{int(sx)}_{step}", (st_w, st_d, st_h), (sx, -5.25 - st_d * 0.5, step * st_h + st_h * 0.5), mats["stone_light"], col, outline=0.016)
            st.parent = root
        # Flanking stair cheek walls sloping cleanly down with the steps (+31 deg)
        for sgn in (-1, 1):
            cw = ik.make_box(f"Hall_StairWall_{int(sx)}_{sgn}", (0.36, 3.6, 0.72), (sx + sgn * (st_w * 0.5 + 0.18), -6.85, 1.05), mats["stone_light"], col, rot=(math.radians(31), 0, 0), bevel=0.02, outline=0.018)
            cw.parent = root

    # Carved Stone Balustrades along terrace edge
    for bx_range in ((-16.2, -9.2), (-4.2, -2.8), (2.8, 4.2), (9.2, 16.2)):
        mid = (bx_range[0] + bx_range[1]) * 0.5
        length = bx_range[1] - bx_range[0]
        rail = ik.make_box(f"Hall_Rail_{int(mid)}", (length, 0.24, 0.92), (mid, -5.05, 2.46), mats["stone_light"], col, bevel=0.02, outline=0.018)
        rail.parent = root

    # 2. Hall Main Timber Body & Carved Doors
    body = ik.make_box("Hall_MainWall", (24.5, 6.8, 6.2), (0, 1.2, 5.1), mats["wood_dark"], col, outline=0.035)
    door = ik.make_box("Hall_MainDoor", (5.6, 0.25, 4.4), (0, -2.25, 4.2), mats["red"], col, bevel=0.03, outline=0.022)
    door_frame = ik.make_box("Hall_DoorGoldTrim", (6.1, 0.20, 4.7), (0, -2.22, 4.3), mats["gold"], col, outline=0.016)
    for o in (body, door, door_frame):
        o.parent = root

    # 6 Grand Vermilion Front Colonnade Pillars
    for pi in range(6):
        px = -11.5 + pi * 4.6
        pb = ik.make_box(f"Hall_ColBase_{pi}", (1.05, 1.05, 0.42), (px, -3.45, 2.21), mats["stone_light"], col, bevel=0.03, outline=0.018)
        pc = ik.make_cylinder(f"Hall_Col_{pi}", 0.38, 0.34, 5.8, (px, -3.45, 5.15), mats["red"], col, segs=14, outline=0.024)
        pb.parent = root
        pc.parent = root

    # Upper wooden beam & gold-framed Signboard Plaque "寒鸦殿"
    beam = ik.make_box("Hall_EaveBeam", (26.5, 0.72, 0.68), (0, -3.45, 8.15), mats["wood_dark"], col, outline=0.022)
    plaque_bg = ik.make_box("Hall_PlaqueBg", (4.6, 0.26, 1.45), (0, -4.15, 9.65), mats["ink_soft"], col, bevel=0.03, outline=0.018)
    plaque_rim = ik.make_box("Hall_PlaqueGold", (4.9, 0.18, 1.72), (0, -4.08, 9.65), mats["gold"], col, bevel=0.03, outline=0.015)
    plaque_txt = ik.make_calligraphy_mesh("Hall_PlaqueText", "寒鸦殿", (0, -4.34, 9.60), 0.92, mats["gold"], col, rot=(math.pi / 2, 0, 0), extrude=0.025, font_file="STXINGKA.TTF")
    for o in (beam, plaque_bg, plaque_rim, plaque_txt):
        o.parent = root

    # 3. Double-Eave Upturned Black-Tile Chinese Roof (重檐歇山飞檐黑瓦)
    roof_low = make_curved_chinese_roof("Hall_Roof_Lower", 31.5, 12.2, 7.65, 2.65, mats["roof_tile"], mats["gold"], col)
    roof_low.location = Vector((0, 0.2, 0))
    roof_low.parent = root

    upper_story = ik.make_box("Hall_UpperStory", (20.5, 5.4, 2.2), (0, 0.8, 10.2), mats["wood_dark"], col, outline=0.028)
    upper_story.parent = root

    roof_top = make_curved_chinese_roof("Hall_Roof_Upper", 25.5, 9.8, 10.65, 4.25, mats["roof_tile"], mats["gold"], col)
    roof_top.location = Vector((0, 0.6, 0))
    roof_top.parent = root
    return root


def build_bagua_arena_diagram(center_x, center_y, z_top, mats, col):
    """演武场中央巨幅水墨太极八卦演武阵（真 3D 浮雕石刻 + 浓墨线条）"""
    root = bpy.data.objects.new("Plaza_BaguaDiagram", None)
    ik.link_obj(root, col)
    root.location = Vector((center_x, center_y, z_top))

    # Outer square stone border & concentric ink rings
    outer_r = 7.4
    ring_out = ik.make_torus("Bagua_OuterRing", outer_r, 0.16, (0, 0, 0.03), mats["ink_soft"], col, segs_maj=48, segs_min=6, scale=(1, 1, 0.22), outline=0.0)
    ring_mid = ik.make_torus("Bagua_MidRing", 4.6, 0.12, (0, 0, 0.03), mats["ink_soft"], col, segs_maj=40, segs_min=6, scale=(1, 1, 0.22), outline=0.0)
    ring_out.parent = root
    ring_mid.parent = root

    # Taiji Yin-Yang disc centerpiece
    base_disc = ik.make_cylinder("Bagua_WhiteDisc", 4.5, 4.5, 0.04, (0, 0, 0.015), mats["paper"], col, segs=36, outline=0.0)
    base_disc.parent = root
    # Yin half (dark crescent formed by semicircle + two offset circles)
    yin_half = ik.make_cylinder("Bagua_YinBig", 4.42, 4.42, 0.05, (0, 0, 0.022), mats["ink_soft"], col, segs=32, outline=0.0)
    # Cut to half-circle via scale/offset trick: use two sculpted halves
    bpy.data.objects.remove(yin_half, do_unlink=True)
    # Build precise Taiji Yin mesh cleanly with bmesh
    t_mesh = bpy.data.meshes.new("Bagua_TaijiYin")
    t_obj = bpy.data.objects.new("Bagua_TaijiYin", t_mesh)
    ik.link_obj(t_obj, col)
    bm = bmesh.new()
    pts = []
    R = 4.45
    # Right outer semicircle (-pi/2 to +pi/2)
    for i in range(25):
        a = -math.pi * 0.5 + math.pi * (i / 24.0)
        pts.append((math.cos(a) * R, math.sin(a) * R))
    # Upper inner arc curving left around (0, +R/2)
    for i in range(1, 17):
        a = math.pi * 0.5 + math.pi * (i / 16.0)
        pts.append((math.cos(a) * (R * 0.5), R * 0.5 + math.sin(a) * (R * 0.5)))
    # Lower inner arc curving right around (0, -R/2)
    for i in range(1, 16):
        a = math.pi * 0.5 - math.pi * (i / 16.0)
        pts.append((math.cos(a) * (R * 0.5), -R * 0.5 + math.sin(a) * (R * 0.5)))
    top_vs = [bm.verts.new((px, py, 0.045)) for px, py in pts]
    bm.faces.new(top_vs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(t_mesh)
    bm.free()
    ik.assign_mat(t_obj, mats["ink_soft"])
    t_obj.parent = root

    # Contrasting Yin/Yang eyes
    dot_w = ik.make_cylinder("Bagua_DotWhite", 0.62, 0.62, 0.06, (0,  R * 0.5, 0.032), mats["paper"], col, segs=18, outline=0.0)
    dot_b = ik.make_cylinder("Bagua_DotBlack", 0.62, 0.62, 0.06, (0, -R * 0.5, 0.032), mats["ink_soft"], col, segs=18, outline=0.0)
    dot_w.parent = root
    dot_b.parent = root

    # 8 Trigrams (八卦三爻) around perimeter
    trigrams = [
        (1, 1, 1), (0, 1, 1), (1, 0, 1), (0, 0, 1),
        (1, 1, 0), (0, 1, 0), (1, 0, 0), (0, 0, 0),
    ]
    for ti, bars in enumerate(trigrams):
        ang = ti * (math.tau / 8.0)
        ca, sa = math.cos(ang), math.sin(ang)
        for bi, solid in enumerate(bars):
            dist = 5.35 + bi * 0.55
            cx, cy = ca * dist, sa * dist
            if solid:
                b = ik.make_box(f"Bagua_T{ti}_B{bi}", (0.28, 2.05, 0.06), (cx, cy, 0.03), mats["ink_soft"], col, rot=(0, 0, ang), outline=0.0)
                b.parent = root
            else:
                for sgn in (-1, 1):
                    px = cx - sa * (0.58 * sgn)
                    py = cy + ca * (0.58 * sgn)
                    b = ik.make_box(f"Bagua_T{ti}_B{bi}_{sgn}", (0.28, 0.85, 0.06), (px, py, 0.03), mats["ink_soft"], col, rot=(0, 0, ang), outline=0.0)
                    b.parent = root
    return root


def build_extraction_array(loc, mats, col):
    """右侧翡翠朱印八卦撤离阵（发光翡翠环 + 浓墨阵纹 + 中央发光朱红“撤”字）"""
    root = bpy.data.objects.new("Plaza_ExtractionArray", None)
    ik.link_obj(root, col)
    root.location = Vector(loc)

    glow_disc = ik.make_cylinder("Extract_GlowDisc", 3.6, 3.6, 0.04, (0, 0, 0.02), mats["jade_aura"], col, segs=36, outline=0.0)
    ring1 = ik.make_torus("Extract_RingOut", 3.55, 0.14, (0, 0, 0.06), mats["jade_glow"], col, segs_maj=40, segs_min=6, scale=(1, 1, 0.35), outline=0.0)
    ring2 = ik.make_torus("Extract_RingIn", 2.35, 0.10, (0, 0, 0.06), mats["ink_soft"], col, segs_maj=36, segs_min=6, scale=(1, 1, 0.35), outline=0.0)
    glyph = ik.make_calligraphy_mesh("Extract_GlyphChe", "撤", (0, 0, 0.08), 2.55, mats["red_glow"], col, rot=(0, 0, 0), extrude=0.03, font_file="STXINGKA.TTF")
    for o in (glow_disc, ring1, ring2, glyph):
        o.parent = root

    for i in range(8):
        ang = i * (math.tau / 8.0)
        for bi in range(2):
            dist = 2.65 + bi * 0.34
            bar = ik.make_box(f"Extract_Bar_{i}_{bi}", (0.14, 0.95, 0.05), (math.cos(ang) * dist, math.sin(ang) * dist, 0.05), mats["jade_glow"], col, rot=(0, 0, ang), outline=0.0)
            bar.parent = root

    # Soft jade uplight
    lt = bpy.data.lights.new("Extract_Light", type="POINT")
    lt.energy = 160.0
    lt.color = (0.20, 0.88, 0.62)
    lo = bpy.data.objects.new("Extract_Light", lt)
    ik.link_obj(lo, col)
    lo.location = Vector((0, 0, 1.4))
    lo.parent = root
    return root


# ==============================================================================
# 主场景装配入口：《寒鸦寨》全 4 区域 3D 水墨场景构建
# ==============================================================================

def build_full_scene(include_characters=True, save_blend_path=None, export_glb_path=None):
    ik.clear_scene()
    col_cam = ik.get_or_create_collection("Lighting_And_Cameras")
    ik.setup_ink_world_and_lights(col_cam, sky_hex=P["PAPER"])

    # Shared Ink-Wash Scene Materials
    mats = {
        "paper":          ik.make_ink_mat("M_Scn_Paper",        P["PAPER"],       "#CFC5AE", dry_brush=0.14, noise_scale=3.0),
        "paper_warm":     ik.make_ink_mat("M_Scn_PaperWarm",    "#DDD2B8",        "#AFA288", dry_brush=0.22, noise_scale=5.0),
        "bamboo_earth":   ik.make_ink_mat("M_Scn_BambooEarth",  "#D2C6AA",        "#8A8772", dry_brush=0.28, noise_scale=4.5),
        "stream_bed":     ik.make_ink_mat("M_Scn_StreamBed",    "#637A7F",        "#324246", dry_brush=0.22, noise_scale=6.0),
        "stream_water":   ik.make_ink_mat("M_Scn_StreamWater",  P["STREAM"],      "#35525A", dry_brush=0.16, alpha=0.78),
        "ripple":         ik.make_ink_mat("M_Scn_Ripple",       P["RIPPLE"],      emission_hex=P["RIPPLE"], emission_strength=1.0),
        "mountain_rock":  ik.make_ink_mat("M_Scn_MountainRock", "#96989A",        "#4A4E54", dry_brush=0.35, noise_scale=4.0),
        "cliff_rock":     ik.make_ink_mat("M_Scn_CliffRock",    "#75797F",        "#2C2F35", dry_brush=0.38, noise_scale=3.0),
        "warehouse_dirt": ik.make_ink_mat("M_Scn_WareDirt",     "#C9B796",        "#8A7656", dry_brush=0.26, noise_scale=4.0),
        "plaza_stone":    ik.make_ink_mat("M_Scn_PlazaStone",   "#CEC7B4",        "#8E897A", dry_brush=0.20, noise_scale=3.5),
        "stone_light":    ik.make_ink_mat("M_Scn_StoneLight",   P["STONE_LIGHT"], "#65635D", dry_brush=0.25, noise_scale=5.5),
        "stone_dark":     ik.make_ink_mat("M_Scn_StoneDark",    P["STONE_DARK"],  "#1C1E22", dry_brush=0.30, noise_scale=5.0),
        "bamboo_stem":    ik.make_ink_mat("M_Scn_BambooStem",   P["BAMBOO_STEM"], "#1E3024", dry_brush=0.20, noise_scale=8.0),
        "bamboo_leaf":    ik.make_ink_mat("M_Scn_BambooLeaf",   P["BAMBOO_LEAF"], "#14221B", dry_brush=0.18, double_sided=True),
        "pine_leaf":      ik.make_ink_mat("M_Scn_PineLeaf",     P["PINE_LEAF"],   "#0C1210", dry_brush=0.22),
        "wood_mid":       ik.make_ink_mat("M_Scn_WoodMid",      P["WOOD_MID"],    "#3E2C1A", dry_brush=0.28, noise_scale=6.5),
        "wood_dark":      ik.make_ink_mat("M_Scn_WoodDark",     P["WOOD_DARK"],   "#1E140C", dry_brush=0.26, noise_scale=6.0),
        "jar":            ik.make_ink_mat("M_Scn_Jar",          "#6B5642",        "#362A1F", dry_brush=0.25),
        "iron_dark":      ik.make_ink_mat("M_Scn_IronDark",     P["IRON_DARK"],   "#111216", dry_brush=0.20),
        "bronze":         ik.make_ink_mat("M_Scn_Bronze",       P["BRONZE"],      "#59431C", dry_brush=0.20),
        "gold":           ik.make_ink_mat("M_Scn_Gold",         P["GOLD_LIGHT"],  "#745922", dry_brush=0.16),
        "red":            ik.make_ink_mat("M_Scn_Red",          P["RED"],         P["RED_DARK"], dry_brush=0.18),
        "red_glow":       ik.make_ink_mat("M_Scn_RedGlow",      P["RED_GLOW"],    emission_hex=P["RED_GLOW"], emission_strength=4.2),
        "jade_glow":      ik.make_ink_mat("M_Scn_JadeGlow",     P["JADE_GLOW"],   emission_hex=P["JADE_GLOW"], emission_strength=2.6),
        "jade_aura":      ik.make_ink_mat("M_Scn_JadeAura",     P["JADE_GLOW"],   emission_hex=P["JADE_GLOW"], emission_strength=1.4, alpha=0.42),
        "lantern_glow":   ik.make_ink_mat("M_Scn_LanternGlow",  P["LANTERN"],     emission_hex=P["LANTERN"], emission_strength=2.8),
        "ink_soft":       ik.make_ink_mat("M_Scn_InkSoft",      P["INK_SOFT"],    "#0B0B0F", dry_brush=0.22),
        "ink_smoke":      ik.make_ink_mat("M_Scn_InkSmoke",     "#121218",        "#07070B", alpha=0.52, double_sided=True),
        "ink_mist_soft":  ik.make_ink_mat("M_Scn_InkMistSoft",  "#2A2D33",        "#14161A", alpha=0.26, double_sided=True),
        "roof_tile":      ik.make_ink_mat("M_Scn_RoofTile",     P["ROOF_TILE"],   "#101216", dry_brush=0.24, noise_scale=7.0),
        "wall_white":     ik.make_ink_mat("M_Scn_WallWhite",    P["WALL_WHITE"],  "#8E8778", dry_brush=0.20, noise_scale=4.0),
        "indigo":         ik.make_ink_mat("M_Scn_Indigo",       P["INDIGO"],      P["INDIGO_DARK"], dry_brush=0.20),
        "far_mtn_near":   ik.make_ink_mat("M_Scn_FarMtnNear",   "#A9AAA2",        "#7C817E", dry_brush=0.26, noise_scale=2.5),
        "far_mtn_far":    ik.make_ink_mat("M_Scn_FarMtnFar",    "#DCD6C6",        "#C2BCAC", dry_brush=0.14, noise_scale=1.8),
    }

    col_terrain = ik.get_or_create_collection("00_Terrain_And_Backdrop")
    col_z1 = ik.get_or_create_collection("01_Zone1_BambooForest")
    col_z2 = ik.get_or_create_collection("02_Zone2_MountainPass")
    col_z3 = ik.get_or_create_collection("03_Zone3_Warehouse")
    col_z4 = ik.get_or_create_collection("04_Zone4_MainHallArena")

    # --------------------------------------------------------------------------
    # 0. Continuous 3D Terrain & Distant Ink-Wash Mountain Peaks (远山留白背景)
    # --------------------------------------------------------------------------
    build_terrain_mesh(col_terrain, mats)

    # Distant receding ink-wash mountain peaks encircling the valley
    peak_specs = [
        # (x, y, radius, h_scale, far?)
        (-24,  18, 22, 1.9, False), (-28, -16, 20, 1.7, False),
        ( 22,  52, 26, 2.1, False), ( 60,  56, 28, 2.3, False),
        (100,  54, 24, 2.1, False), (144,  58, 30, 2.2, False),
        (194,  12, 26, 2.0, False), (192, -24, 24, 1.8, False),
        ( 45,  88, 38, 2.4, True),  (118,  94, 42, 2.6, True),
        (180,  76, 36, 2.3, True),  (-45,  55, 34, 2.2, True),
    ]
    for pi, (px, py, pr, ph, is_far) in enumerate(peak_specs):
        make_ink_rock(f"Backdrop_Peak_{pi}", (px, py, -4.0), pr, ph, 900 + pi, mats["far_mtn_far"] if is_far else mats["far_mtn_near"], col_terrain, outline=0.0)

    # --------------------------------------------------------------------------
    # 1. ZONE 1: 竹林 · 寒鸦寨外围 (X: 0 ~ 40m)
    # --------------------------------------------------------------------------
    # Translucent winding ink-blue stream ribbon (smooth wide banks covering terrain edges cleanly)
    s_mesh = bpy.data.meshes.new("Z1_StreamWater")
    s_obj = bpy.data.objects.new("Z1_StreamWater", s_mesh)
    ik.link_obj(s_obj, col_z1)
    bm = bmesh.new()
    s_rows = []
    for i in range(60):
        y = -25.5 + 51.0 * (i / 59.0)
        sx = stream_x_at(y)
        vL = bm.verts.new((sx - 2.95, y, -0.15))
        vR = bm.verts.new((sx + 2.95, y, -0.15))
        s_rows.append((vL, vR))
    for i in range(len(s_rows) - 1):
        bm.faces.new((s_rows[i][0], s_rows[i][1], s_rows[i + 1][1], s_rows[i + 1][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(s_mesh)
    bm.free()
    ik.assign_mat(s_obj, mats["stream_water"])

    # Crisp white ink ripples along stream + stepping stones across trail
    for ri in range(14):
        ry = -20.0 + ri * 3.1
        rx = stream_x_at(ry) + math.sin(ri * 2.3) * 0.65
        ik.make_torus(f"Z1_Ripple_{ri}", 0.45 + (ri % 3) * 0.16, 0.032, (rx, ry, -0.12), mats["ripple"], col_z1, segs_maj=20, segs_min=5, scale=(1.0, 1.35, 0.2), outline=0.0)

    # Flagstones along Zone 1 winding forest path
    for fi in range(24):
        fx = 3.0 + fi * 1.55
        fy = math.sin(fx * 0.14) * 1.4
        fz = terrain_z(fx, fy)
        if abs(fx - stream_x_at(fy)) < 2.2:
            fz = -0.18
        ik.make_box(f"Z1_PathStone_{fi}", (1.15, 0.85, 0.14), (fx, fy, fz + 0.03), mats["stone_light"], col_z1, rot=(0, 0, math.sin(fi) * 0.2), bevel=0.03, outline=0.014)

    # Dense Bamboo Perimeter Borders (North & South) + Tactical Bamboo Cover Clumps
    rng_z1 = random.Random(20240607)
    for bi in range(28):
        bx = 2.0 + bi * 1.38 + rng_z1.uniform(-0.4, 0.4)
        for side_y in (18.5, -18.5):
            by = side_y + rng_z1.uniform(-2.8, 2.8)
            make_bamboo_clump(f"Z1_BorderBamboo_{bi}_{int(side_y)}", (bx, by, terrain_z(bx, by)), 5, 9.2 if side_y > 0 else 6.8, 100 + bi * 7 + int(side_y), mats["bamboo_stem"], mats["bamboo_leaf"], col_z1)
    # Scattered inner bamboo groves (matching original obstacle clusters)
    for idx, (bx, by) in enumerate([(8, 11), (14, -10), (25, 10), (28, -9), (34, 12), (35, -11), (11, -13), (22, 13)]):
        make_bamboo_clump(f"Z1_CoverBamboo_{idx}", (bx, by, terrain_z(bx, by)), 6, 8.2, 200 + idx, mats["bamboo_stem"], mats["bamboo_leaf"], col_z1)

    # Mossy boulders in Zone 1
    for idx, (rx, ry, rr) in enumerate([(25.6, 9.6, 1.75), (35.2, -5.2, 1.45), (13.2, -11.2, 1.3), (22.4, -2.8, 1.0), (16.5, 4.2, 0.95), (21.2, -5.5, 0.85)]):
        make_ink_rock(f"Z1_Rock_{idx}", (rx, ry, terrain_z(rx, ry) + rr * 0.25), rr, 0.72, 300 + idx, mats["cliff_rock"], col_z1, outline=0.030)

    # Landmark: Weathered "寒鸦寨" Stone Stele beside upper Bamboo trail!
    st_x, st_y = 37.8, 7.6
    st_z = terrain_z(st_x, st_y)
    stele_root = bpy.data.objects.new("Z1_Stele_Hanyazhai", None)
    ik.link_obj(stele_root, col_z1)
    stele_root.location = Vector((st_x, st_y, st_z))
    stele_root.rotation_euler = Euler((0, 0, math.radians(-22)), "XYZ")
    st_base = ik.make_box("Stele_Plinth", (1.65, 1.15, 0.45), (0, 0, 0.22), mats["stone_dark"], col_z1, bevel=0.05, outline=0.025)
    st_slab = ik.make_box("Stele_Slab", (1.25, 0.56, 3.65), (0, 0, 2.15), mats["stone_light"], col_z1, bevel=0.08, outline=0.032)
    st_txt = ik.make_calligraphy_mesh("Stele_Calligraphy", "寒鸦寨", (0, -0.32, 2.25), 0.76, mats["ink_soft"], col_z1, rot=(math.pi / 2, 0, 0), extrude=0.025, font_file="STXINGKA.TTF", vertical=True)
    for o in (st_base, st_slab, st_txt):
        o.parent = stele_root
    make_ink_rock("Stele_FlankRock_L", (st_x - 1.4, st_y + 0.5, st_z + 0.4), 1.35, 0.75, 351, mats["cliff_rock"], col_z1, outline=0.030)
    make_ink_rock("Stele_FlankRock_R", (st_x + 1.5, st_y + 0.3, st_z + 0.35), 1.25, 0.68, 352, mats["cliff_rock"], col_z1, outline=0.030)

    # Zone 1 Loot Containers (Jars + Wooden Chest)
    make_loot_container("jar",   "Z1_Loot_Jar1",   (9.2, 13.5, terrain_z(9.2, 13.5)),   mats, col_z1)
    make_loot_container("jar",   "Z1_Loot_Jar2",   (12.2, 4.4, terrain_z(12.2, 4.4)),   mats, col_z1, rot_z=0.6)
    make_loot_container("chest", "Z1_Loot_Chest1", (31.2, -12.4, terrain_z(31.2, -12.4)), mats, col_z1, rot_z=0.3)

    # --------------------------------------------------------------------------
    # 2. ZONE 2: 山道 · 第一重乱石坡 (X: 40 ~ 80m)
    # --------------------------------------------------------------------------
    # Towering Jagged Ink Cliffs firmly grounded along North & South canyon walls
    for ci in range(14):
        cx = 41.5 + ci * 2.85
        make_ink_rock(f"Z2_CliffN_{ci}", (cx,  20.5, terrain_z(cx,  20.5) + 2.2), 4.8, 2.2, 400 + ci, mats["cliff_rock"], col_z2, outline=0.060)
        make_ink_rock(f"Z2_CliffS_{ci}", (cx, -20.5, terrain_z(cx, -20.5) + 1.2), 4.5, 1.6, 430 + ci, mats["cliff_rock"], col_z2, outline=0.055)

    # Ascending worn mountain stone steps along the pass
    for si in range(28):
        sx = 42.0 + si * 1.28
        sy = math.sin(sx * 0.11) * 1.2
        sz = terrain_z(sx, sy)
        ik.make_box(f"Z2_Step_{si}", (1.15, 5.4, 0.26), (sx, sy, sz + 0.04), mats["stone_light"], col_z2, bevel=0.03, outline=0.016)

    # 6 Tactical Cover Boulders flanking the Mountain Pass Arena (clear central stone stairs!)
    z2_rocks = [
        (51.6,  11.8, 2.35), (57.2, -11.5, 2.55), (68.4, 10.2, 2.05),
        (73.2,  -9.2, 1.75), (62.8,  -5.4, 1.45), (47.2, -5.0, 1.25),
    ]
    for idx, (rx, ry, rr) in enumerate(z2_rocks):
        make_ink_rock(f"Z2_CoverRock_{idx}", (rx, ry, terrain_z(rx, ry) + rr * 0.35), rr, 0.82, 460 + idx, mats["cliff_rock"], col_z2, outline=0.038)

    # Gnarled Ink Cliff Pines & Sparse Mountain Bamboo
    make_cliff_pine("Z2_Pine_N1", (52.0,  16.5, terrain_z(52.0,  16.5) + 4.5), 1.4, 501, mats["wood_dark"], mats["pine_leaf"], col_z2)
    make_cliff_pine("Z2_Pine_N2", (70.0,  17.0, terrain_z(70.0,  17.0) + 5.2), 1.6, 502, mats["wood_dark"], mats["pine_leaf"], col_z2)
    make_cliff_pine("Z2_Pine_S1", (61.0, -16.8, terrain_z(61.0, -16.8) + 3.2), 1.3, 503, mats["wood_dark"], mats["pine_leaf"], col_z2)
    make_bamboo_clump("Z2_Bamboo_1", (54.4, 15.8, terrain_z(54.4, 15.8)), 5, 6.2, 511, mats["bamboo_stem"], mats["bamboo_leaf"], col_z2)
    make_bamboo_clump("Z2_Bamboo_2", (76.0, -15.5, terrain_z(76.0, -15.5)), 5, 5.8, 512, mats["bamboo_stem"], mats["bamboo_leaf"], col_z2)

    make_loot_container("jar", "Z2_Loot_Jar", (45.2, -14.8, terrain_z(45.2, -14.8)), mats, col_z2)

    # Gate 1: 第一重「墨障封门」 (X = 80m)
    make_ink_gate("Z2_InkGate_1", 80.0, terrain_z(80.0, 0.0), "pillars", mats, col_z2)

    # --------------------------------------------------------------------------
    # 3. ZONE 3: 货栈 · 第二重囤货处 (X: 80 ~ 118m)
    # --------------------------------------------------------------------------
    # Sharpened Log Palisade Walls enclosing North & South perimeters (merge into 2 clean meshes)
    for side_y, sname in ((19.2, "N"), (-19.2, "S")):
        p_mesh = bpy.data.meshes.new(f"Z3_Palisade_{sname}")
        p_obj = bpy.data.objects.new(f"Z3_Palisade_{sname}", p_mesh)
        ik.link_obj(p_obj, col_z3)
        bm = bmesh.new()
        rng_p = random.Random(600 if side_y > 0 else 601)
        for pi in range(52):
            px = 81.0 + pi * 0.71
            pz = terrain_z(px, side_y)
            ph = (4.6 if side_y > 0 else 3.4) + rng_p.uniform(-0.35, 0.45)
            r_log = 0.34
            m_cyl = Matrix.Translation((px, side_y, pz + ph * 0.5))
            bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=r_log, radius2=r_log * 0.92, depth=ph, matrix=m_cyl)
            m_tip = Matrix.Translation((px, side_y, pz + ph + 0.35))
            bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=r_log * 0.92, radius2=0.02, depth=0.70, matrix=m_tip)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(p_mesh)
        bm.free()
        ik.assign_mat(p_obj, mats["wood_mid"])
        ik.add_ink_outline(p_obj, 0.028)

    # Tactical Stacked Wooden Crates (matching original crate cover layout)
    crate_clusters = [
        (93.8,  12.0, 2.2, 1.8), (107.0, -10.5, 2.4, 2.0),
        (98.5,   1.2, 1.9, 1.9), ( 88.2,  -6.8, 1.8, 1.8),
    ]
    for ci, (cx, cy, cw, cd) in enumerate(crate_clusters):
        cz = terrain_z(cx, cy)
        ik.make_box(f"Z3_CrateMain_{ci}", (cw, cd, cw * 0.72), (cx, cy, cz + cw * 0.36), mats["wood_mid"], col_z3, bevel=0.04, outline=0.022)
        ik.make_box(f"Z3_CrateStrap_{ci}", (cw * 1.03, cd * 1.03, 0.16), (cx, cy, cz + cw * 0.36), mats["wood_dark"], col_z3, outline=0.010)
        ik.make_box(f"Z3_CrateTop_{ci}", (cw * 0.56, cd * 0.56, cw * 0.48), (cx - 0.2, cy + 0.15, cz + cw * 0.72 + cw * 0.24), mats["wood_mid"], col_z3, rot=(0, 0, 0.28 + ci * 0.3), bevel=0.03, outline=0.018)

    # Iron-Hooped Wooden Barrels
    for bi, (bx, by) in enumerate([(111.6, 8.2), (114.0, 6.2), (99.2, 12.6), (112.4, -7.8)]):
        bz = terrain_z(bx, by)
        ik.make_cylinder(f"Z3_Barrel_{bi}", 0.52, 0.56, 1.42, (bx, by, bz + 0.71), mats["wood_mid"], col_z3, segs=14, outline=0.018)
        for hz in (0.35, 1.05):
            ik.make_cylinder(f"Z3_BarrelHoop_{bi}_{int(hz*10)}", 0.57, 0.57, 0.11, (bx, by, bz + hz), mats["iron_dark"], col_z3, segs=14, outline=0.008)

    # Loaded Two-Wheeled Supply Cart
    make_supply_cart("Z3_SupplyCart", (109.5, -13.5, terrain_z(109.5, -13.5)), mats, col_z3, rot_z=0.32)

    # Covered Scroll/Book Shelf Rack + Loot Chests + Glowing Lantern Posts
    make_loot_container("shelf", "Z3_Loot_Shelf",  (102.4, 16.4, terrain_z(102.4, 16.4)), mats, col_z3, rot_z=0.0)
    make_loot_container("chest", "Z3_Loot_Chest1", ( 89.6, -14.8, terrain_z(89.6, -14.8)), mats, col_z3, rot_z=0.15)
    make_loot_container("chest", "Z3_Loot_Chest2", (113.6, -16.2, terrain_z(113.6, -16.2)), mats, col_z3, rot_z=-0.2)

    make_lantern_post("Z3_Lantern_1", ( 97.2, 16.5, terrain_z(97.2, 16.5)), mats, col_z3, kind="wood")
    make_lantern_post("Z3_Lantern_2", (107.6, 16.5, terrain_z(107.6, 16.5)), mats, col_z3, kind="wood")
    make_lantern_post("Z3_Lantern_3", (115.8,  5.6, terrain_z(115.8,  5.6)), mats, col_z3, kind="wood")
    make_lantern_post("Z3_Lantern_4", (115.8, -5.6, terrain_z(115.8, -5.6)), mats, col_z3, kind="wood")

    # Gate 2: 第二重「墨障封门」山寨牌坊 (X = 118m)
    make_ink_gate("Z3_InkGate_2", 118.0, terrain_z(118.0, 0.0), "archway", mats, col_z3)

    # --------------------------------------------------------------------------
    # 4. ZONE 4: 殿前 · 演武场与寒鸦正殿 (X: 118 ~ 160m)
    # --------------------------------------------------------------------------
    plaza_z = 6.5
    # Crisp raised flagstone courtyard floor slab
    ik.make_box("Z4_PlazaFloor", (42.0, 48.0, 0.45), (139.0, 0.0, plaza_z - 0.22), mats["plaza_stone"], col_z4, outline=0.025)

    # White-plaster & Black-tile Courtyard Perimeter Walls (South, East, West-wings)
    for wname, wsize, wloc in [
        ("Z4_Wall_South", (42.5, 1.0, 3.2), (139.0, -23.5, plaza_z + 1.6)),
        ("Z4_Wall_East",  (1.0, 48.0, 3.6), (159.8,   0.0, plaza_z + 1.8)),
        ("Z4_Wall_WestN", (1.0, 18.0, 3.6), (118.2,  14.5, plaza_z + 1.8)),
        ("Z4_Wall_WestS", (1.0, 18.0, 3.6), (118.2, -14.5, plaza_z + 1.8)),
    ]:
        ik.make_box(wname, wsize, wloc, mats["wall_white"], col_z4, outline=0.030)
        coping_size = (wsize[0] + 0.45, wsize[1] + 0.45, 0.42)
        ik.make_box(wname + "_TileCap", coping_size, (wloc[0], wloc[1], wloc[2] + wsize[2] * 0.5 + 0.2), mats["roof_tile"], col_z4, outline=0.024)

    # Centerpiece: Cold-Crow Main Hall (寒鸦正殿) on elevated North terrace
    build_main_hall(139.0, 19.5, plaza_z, mats, col_z4)

    # Giant Inlaid Ink Taiji Bagua Martial Arena Diagram at Plaza Center
    build_bagua_arena_diagram(139.0, -1.5, plaza_z + 0.01, mats, col_z4)

    # 4 Tall Vermilion Courtyard Pillars framing the Boss Arena
    for pi, (px, py) in enumerate([(129.0, 7.2), (149.0, 7.2), (129.0, -10.5), (149.0, -10.5)]):
        ik.make_box(f"Z4_PillarBase_{pi}", (1.55, 1.55, 0.55), (px, py, plaza_z + 0.27), mats["stone_light"], col_z4, bevel=0.04, outline=0.022)
        ik.make_cylinder(f"Z4_Pillar_{pi}", 0.52, 0.48, 7.2, (px, py, plaza_z + 4.10), mats["red"], col_z4, segs=16, outline=0.028)
        ik.make_box(f"Z4_PillarCap_{pi}", (1.35, 1.35, 0.36), (px, py, plaza_z + 7.85), mats["wood_dark"], col_z4, bevel=0.03, outline=0.022)

    # Pair of Glowing Carved Stone Lanterns flanking Plaza Entrance
    make_lantern_post("Z4_StoneLantern_N", (121.6,  8.5, plaza_z), mats, col_z4, kind="stone")
    make_lantern_post("Z4_StoneLantern_S", (121.6, -8.5, plaza_z), mats, col_z4, kind="stone")

    # Boss-Loot Treasure Vault Chest (宝匣) at the foot of central Main Hall staircase
    make_loot_container("vault", "Z4_Boss_VaultChest", (139.0, 9.6, plaza_z), mats, col_z4, rot_z=0.0)
    make_loot_container("shelf", "Z4_Loot_Shelf",      (123.0, -19.5, plaza_z), mats, col_z4, rot_z=math.pi)
    make_loot_container("jar",   "Z4_Loot_Jar",        (155.5, 12.2, plaza_z), mats, col_z4)

    # Mystical Glowing Extraction Array (八卦撤离阵) on Right Plaza
    build_extraction_array((152.2, -3.5, plaza_z + 0.01), mats, col_z4)

    # Soft wispy ink-mist clouds drifting beyond the courtyard walls
    for mi, (mx, my, mz, mr) in enumerate([(116, 30, 11.5, 5.5), (165, 26, 12.5, 6.0), (168, -10, 10.5, 5.2), (138, 36, 14.5, 7.2)]):
        ik.make_sphere(f"Z4_InkMistCloud_{mi}", mr, (mx, my, mz), mats["ink_mist_soft"], col_z4, scale=(2.4, 1.1, 0.45), segs=20, rings=12, outline=0.0)

    # --------------------------------------------------------------------------
    # 5. Optional: Populate all 5 redesigned T-pose characters in a clean collection
    #    staged across the 4 zones for scale & gameplay sightline verification!
    # --------------------------------------------------------------------------
    if include_characters:
        import build_characters as bc
        col_chars = ik.get_or_create_collection("05_Characters_InScene")
        # Player entering Bamboo path, Bandit & Archer on Mountain Pass, Brute in Warehouse, Boss in Main Hall Plaza!
        c1, _ = bc.build_char_01_moyinke(loc=(12.0, 0.0, terrain_z(12.0, 0.0)), parent_col=col_chars)
        c1.rotation_euler = Euler((0, 0, math.radians(90)), "XYZ")  # Facing +X toward stronghold
        c2, _ = bc.build_char_02_bandit(loc=(62.0, 2.5, terrain_z(62.0, 2.5)), parent_col=col_chars)
        c2.rotation_euler = Euler((0, 0, math.radians(-90)), "XYZ")
        c3, _ = bc.build_char_03_archer(loc=(72.0, -2.0, terrain_z(72.0, -2.0)), parent_col=col_chars)
        c3.rotation_euler = Euler((0, 0, math.radians(-90)), "XYZ")
        c4, _ = bc.build_char_04_brute(loc=(103.0, -2.0, terrain_z(103.0, -2.0)), parent_col=col_chars)
        c4.rotation_euler = Euler((0, 0, math.radians(-90)), "XYZ")
        c5, _ = bc.build_char_05_boss_liqingya(loc=(139.0, 3.2, plaza_z), parent_col=col_chars)
        c5.rotation_euler = Euler((0, 0, 0), "XYZ")  # Facing -Y toward plaza center

    # --------------------------------------------------------------------------
    # 6. Multi-Angle Cinematic Verification Cameras (4 Zones + Aerial Overview)
    # --------------------------------------------------------------------------
    cam_z1 = ik.create_camera("Cam_Zone1_Bamboo",    ( 6.5, -9.5,  3.2), (28.0,  2.5, 1.5), col_cam, lens=30.0)
    cam_z2 = ik.create_camera("Cam_Zone2_Pass",      (46.0, -6.5,  5.2), (79.5,  0.0, 7.6), col_cam, lens=30.0)
    cam_z3 = ik.create_camera("Cam_Zone3_Warehouse", (85.5, -13.5, 12.8), (108.5, 2.5, 6.2), col_cam, lens=28.0)
    cam_z4 = ik.create_camera("Cam_Zone4_MainHall",  (133.0, -21.5, 14.2), (141.0, 5.5, 9.5), col_cam, lens=25.0)
    cam_ov = ik.create_camera("Cam_Full_Overview",   (78.0, -82.0, 54.0), (84.0,  4.0, 5.5), col_cam, lens=26.0)
    bpy.context.scene.camera = cam_z4

    if save_blend_path:
        os.makedirs(os.path.dirname(save_blend_path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=save_blend_path)

    if export_glb_path:
        # Export scene environment collections (excluding cameras/lights) as clean GLB
        env_objs = [o for o in bpy.data.objects if o.type in ("MESH", "FONT") and o.name not in ("Cam_Zone1_Bamboo",)]
        ik.export_objects_as_pbr_glb(env_objs, export_glb_path)

    return {
        "total_objects": len(bpy.data.objects),
        "collections": [c.name for c in bpy.data.collections],
        "blend": save_blend_path,
        "glb": export_glb_path,
    }


if __name__ == "__main__":
    out = build_full_scene(
        include_characters=True,
        save_blend_path=r"D:\AIworkspace\墨刀\blender\moyin_scene_hanyazhai.blend",
        export_glb_path=r"D:\AIworkspace\墨刀\blender\moyin_scene_hanyazhai.glb",
    )
    print("SCENE_BUILD_RESULT:", out)
