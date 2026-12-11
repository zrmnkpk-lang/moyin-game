import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix, Euler

# ==============================================================================
# 《墨隐 · 寒鸦寨》Blender 5.3 水墨风 NPR 材质、轮廓描边与程序化雕刻工具库
# ==============================================================================

PALETTE = {
    "PAPER":       "#ECE4D0",
    "PAPER_WARM":  "#E3D8BE",
    "IVORY":       "#E8DFCA",
    "INK":         "#16161A",
    "INK_DEEP":    "#0E0E12",
    "INK_SOFT":    "#282A30",
    "CHARCOAL":    "#34363C",
    "SLATE":       "#4B545C",
    "INDIGO":      "#465664",
    "INDIGO_DARK": "#2D3842",
    "BAMBOO_STEM": "#3F5E4A",
    "BAMBOO_LEAF": "#274032",
    "PINE_LEAF":   "#1C2924",
    "STONE_LIGHT": "#B2ACA0",
    "STONE_MID":   "#74777B",
    "STONE_DARK":  "#42464C",
    "WOOD_LIGHT":  "#9C7A4E",
    "WOOD_MID":    "#765836",
    "WOOD_DARK":   "#463322",
    "OCHRE":       "#8E6D35",
    "BRONZE":      "#A6823B",
    "GOLD_LIGHT":  "#C8A452",
    "RED":         "#8E1B14",
    "RED_DARK":    "#5C110C",
    "RED_GLOW":    "#E02B1E",
    "JADE_GLOW":   "#2EA87A",
    "LANTERN":     "#F6B84C",
    "SKIN_LIGHT":  "#E0C4A8",
    "SKIN_MID":    "#C89F7D",
    "SKIN_TAN":    "#B58663",
    "BONE_MASK":   "#DDD6C8",
    "HAIR_BLACK":  "#18181D",
    "HAIR_SILVER": "#C4C2BC",
    "IRON_DARK":   "#2A2D33",
    "STEEL":       "#5C626B",
    "ROOF_TILE":   "#252A32",
    "WALL_WHITE":  "#D4CCB8",
    "STREAM":      "#547B84",
    "RIPPLE":      "#E9E3D4",
}

FONT_DIR = r"C:\Windows\Fonts"


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    # sRGB to Linear for Blender shader nodes
    def lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), alpha)


def scale_hex(hex_str, factor):
    h = hex_str.lstrip("#")
    r = max(0, min(255, int(int(h[0:2], 16) * factor)))
    g = max(0, min(255, int(int(h[2:4], 16) * factor)))
    b = max(0, min(255, int(int(h[4:6], 16) * factor)))
    return f"#{r:02x}{g:02x}{b:02x}"


def clear_scene():
    """安全清空当前场景物体、集合与孤立数据块（不重置用户偏好与插件状态）"""
    if bpy.context.active_object and bpy.context.active_object.mode != "OBJECT":
        try:
            bpy.ops.object.mode_set(mode="OBJECT")
        except Exception:
            pass
    scene = bpy.context.scene
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for col in list(scene.collection.children):
        scene.collection.children.unlink(col)
    for col in list(bpy.data.collections):
        if col.users == 0:
            bpy.data.collections.remove(col)
    for store in (bpy.data.meshes, bpy.data.armatures, bpy.data.curves, bpy.data.lights, bpy.data.cameras, bpy.data.materials):
        for item in list(store):
            if item.users == 0:
                store.remove(item)


def make_torus(name, major_r, minor_r, loc, mat, col, segs_maj=24, segs_min=10, rot=(0, 0, 0), scale=(1, 1, 1), outline=0.006):
    """纯 bmesh 圆环生成器（无上下文依赖）"""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    bm = bmesh.new()
    rings = []
    for i in range(segs_maj):
        theta = 2.0 * math.pi * i / segs_maj
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(segs_min):
            phi = 2.0 * math.pi * j / segs_min
            r = major_r + minor_r * math.cos(phi)
            x = r * ct * scale[0]
            y = r * st * scale[1]
            z = minor_r * math.sin(phi) * scale[2]
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for i in range(segs_maj):
        ni = (i + 1) % segs_maj
        for j in range(segs_min):
            nj = (j + 1) % segs_min
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot, "XYZ")
    assign_mat(obj, mat)
    set_smooth(obj)
    if outline > 0:
        add_ink_outline(obj, outline)
    return obj


def get_or_create_collection(name, parent=None):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def link_obj(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def get_outline_mat(name="M_Ink_Outline", color_hex="#121216"):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    if hasattr(mat, "use_backface_culling_shadow"):
        mat.use_backface_culling_shadow = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emi = nt.nodes.new("ShaderNodeEmission")
    emi.inputs["Color"].default_value = hex_to_rgba(color_hex)
    emi.inputs["Strength"].default_value = 1.0
    nt.links.new(emi.outputs["Emission"], out.inputs["Surface"])
    mat["ink_base_hex"] = color_hex
    return mat


def make_ink_mat(
    name,
    base_hex,
    shadow_hex=None,
    highlight_hex=None,
    dry_brush=0.22,
    noise_scale=9.0,
    emission_hex=None,
    emission_strength=0.0,
    alpha=1.0,
    gradient_z=None,
    double_sided=False,
):
    """
    创建中式水墨四阶 cel-shaded NPR 材质（Blender 5.3 EEVEE 优化）。
    gradient_z: 可选元组 (z_low, z_high, low_hex, high_hex) 用于物体局部Z轴水墨晕染渐变（如墨隐客白转黑衣摆）。
    """
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not double_sided
    if alpha < 0.999 and hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    mat["ink_base_hex"] = base_hex
    mat["ink_emission_hex"] = emission_hex or ""
    mat["ink_emission_strength"] = float(emission_strength)
    mat["ink_alpha"] = float(alpha)

    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (720, 0)

    if emission_strength > 0.0 and emission_hex and alpha >= 0.999:
        emi = nt.nodes.new("ShaderNodeEmission")
        emi.inputs["Color"].default_value = hex_to_rgba(emission_hex)
        emi.inputs["Strength"].default_value = emission_strength
        nt.links.new(emi.outputs["Emission"], out.inputs["Surface"])
        return mat

    # Base color source (solid or Z-gradient wash)
    if gradient_z is not None:
        z_low, z_high, low_hex, high_hex = gradient_z
        tc = nt.nodes.new("ShaderNodeTexCoord")
        tc.location = (-780, 260)
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        sep.location = (-600, 260)
        nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])

        # Add dry-brush noise perturbation to gradient edge
        n_grad = nt.nodes.new("ShaderNodeTexNoise")
        n_grad.location = (-600, 80)
        n_grad.inputs["Scale"].default_value = 6.5
        n_grad.inputs["Detail"].default_value = 6.0
        n_grad.inputs["Roughness"].default_value = 0.65
        nt.links.new(tc.outputs["Object"], n_grad.inputs["Vector"])

        m_pert = nt.nodes.new("ShaderNodeMath")
        m_pert.operation = "MULTIPLY_ADD"
        m_pert.location = (-420, 140)
        m_pert.inputs[1].default_value = (z_high - z_low) * 0.28
        m_pert.inputs[2].default_value = -(z_high - z_low) * 0.14
        nt.links.new(n_grad.outputs["Fac"], m_pert.inputs[0])

        m_add = nt.nodes.new("ShaderNodeMath")
        m_add.operation = "ADD"
        m_add.location = (-260, 240)
        nt.links.new(sep.outputs["Z"], m_add.inputs[0])
        nt.links.new(m_pert.outputs["Value"], m_add.inputs[1])

        mr = nt.nodes.new("ShaderNodeMapRange")
        mr.location = (-100, 240)
        mr.inputs["From Min"].default_value = z_low
        mr.inputs["From Max"].default_value = z_high
        mr.clamp = True
        nt.links.new(m_add.outputs["Value"], mr.inputs["Value"])

        ramp_col = nt.nodes.new("ShaderNodeValToRGB")
        ramp_col.location = (80, 260)
        ramp_col.color_ramp.elements[0].position = 0.08
        ramp_col.color_ramp.elements[0].color = hex_to_rgba(low_hex)
        e_mid = ramp_col.color_ramp.elements.new(0.45)
        e_mid.color = hex_to_rgba(scale_hex(high_hex, 0.52))
        ramp_col.color_ramp.elements[2].position = 0.78
        ramp_col.color_ramp.elements[2].color = hex_to_rgba(high_hex)
        nt.links.new(mr.outputs["Result"], ramp_col.inputs["Fac"])
        base_col_socket = ramp_col.outputs["Color"]
    else:
        base_col_socket = None

    # 1. White Diffuse -> ShaderToRGB captures clean lighting factor
    diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
    diff.location = (-480, -140)
    diff.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    diff.inputs["Roughness"].default_value = 0.85

    s2rgb = nt.nodes.new("ShaderNodeShaderToRGB")
    s2rgb.location = (-300, -140)
    nt.links.new(diff.outputs["BSDF"], s2rgb.inputs["Shader"])

    rgb2bw = nt.nodes.new("ShaderNodeRGBToBW")
    rgb2bw.location = (-120, -140)
    nt.links.new(s2rgb.outputs["Color"], rgb2bw.inputs["Color"])

    # 2. Procedural dry-brush texture perturbation (飞白笔触)
    if dry_brush > 0.001:
        tc2 = nt.nodes.new("ShaderNodeTexCoord")
        tc2.location = (-480, -340)
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.location = (-300, -340)
        noise.inputs["Scale"].default_value = noise_scale
        noise.inputs["Detail"].default_value = 7.0
        noise.inputs["Roughness"].default_value = 0.68
        nt.links.new(tc2.outputs["Object"], noise.inputs["Vector"])

        m_nb = nt.nodes.new("ShaderNodeMath")
        m_nb.operation = "MULTIPLY_ADD"
        m_nb.location = (-120, -340)
        m_nb.inputs[1].default_value = dry_brush
        m_nb.inputs[2].default_value = -dry_brush * 0.5
        nt.links.new(noise.outputs["Fac"], m_nb.inputs[0])

        m_lum = nt.nodes.new("ShaderNodeMath")
        m_lum.operation = "ADD"
        m_lum.use_clamp = True
        m_lum.location = (50, -180)
        nt.links.new(rgb2bw.outputs["Val"], m_lum.inputs[0])
        nt.links.new(m_nb.outputs["Value"], m_lum.inputs[1])
        lum_socket = m_lum.outputs["Value"]
    else:
        lum_socket = rgb2bw.outputs["Val"]

    # 3. 4-step ink-wash cel ramp (四阶水墨色阶)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.location = (220, -140)
    ramp.color_ramp.interpolation = "EASE"
    c_shd = hex_to_rgba(shadow_hex if shadow_hex else scale_hex(base_hex, 0.42))
    c_mid_dark = hex_to_rgba(scale_hex(base_hex, 0.72))
    c_base = hex_to_rgba(base_hex)
    c_hi = hex_to_rgba(highlight_hex if highlight_hex else scale_hex(base_hex, 1.12))

    if base_col_socket is not None:
        # Multiply grayscale toon ramp against Z-gradient base color
        ramp.color_ramp.elements[0].position = 0.14
        ramp.color_ramp.elements[0].color = (0.44, 0.44, 0.48, 1.0)
        e1 = ramp.color_ramp.elements.new(0.38)
        e1.color = (0.76, 0.76, 0.78, 1.0)
        ramp.color_ramp.elements[2].position = 0.68
        ramp.color_ramp.elements[2].color = (1.02, 1.02, 1.0, 1.0)
        nt.links.new(lum_socket, ramp.inputs["Fac"])

        mix_mul = nt.nodes.new("ShaderNodeMix")
        mix_mul.data_type = "RGBA"
        mix_mul.blend_type = "MULTIPLY"
        mix_mul.location = (440, 80)
        mix_mul.inputs["Factor"].default_value = 1.0
        nt.links.new(base_col_socket, mix_mul.inputs[6])
        nt.links.new(ramp.outputs["Color"], mix_mul.inputs[7])
        final_col_socket = mix_mul.outputs[2]
    else:
        ramp.color_ramp.elements[0].position = 0.12
        ramp.color_ramp.elements[0].color = c_shd
        e1 = ramp.color_ramp.elements.new(0.32)
        e1.color = c_mid_dark
        e2 = ramp.color_ramp.elements.new(0.58)
        e2.color = c_base
        ramp.color_ramp.elements[3].position = 0.86
        ramp.color_ramp.elements[3].color = c_hi
        nt.links.new(lum_socket, ramp.inputs["Fac"])
        final_col_socket = ramp.outputs["Color"]

    # 4. Output shader (Emission gives pure faithful ink-wash tone; mix with Transparent if alpha < 1)
    if alpha < 0.999:
        emi = nt.nodes.new("ShaderNodeEmission")
        emi.location = (460, -80)
        emi.inputs["Strength"].default_value = emission_strength if emission_strength > 0 else 1.0
        if emission_hex and emission_strength > 0:
            emi.inputs["Color"].default_value = hex_to_rgba(emission_hex)
        else:
            nt.links.new(final_col_socket, emi.inputs["Color"])

        transp = nt.nodes.new("ShaderNodeBsdfTransparent")
        transp.location = (460, -240)
        mix_sh = nt.nodes.new("ShaderNodeMixShader")
        mix_sh.location = (600, -100)
        mix_sh.inputs["Fac"].default_value = alpha
        nt.links.new(transp.outputs["BSDF"], mix_sh.inputs[1])
        nt.links.new(emi.outputs["Emission"], mix_sh.inputs[2])
        nt.links.new(mix_sh.outputs["Shader"], out.inputs["Surface"])
    else:
        emi = nt.nodes.new("ShaderNodeEmission")
        emi.location = (540, 0)
        emi.inputs["Strength"].default_value = 1.0
        nt.links.new(final_col_socket, emi.inputs["Color"])
        nt.links.new(emi.outputs["Emission"], out.inputs["Surface"])

    return mat


def add_ink_outline(obj, thickness=0.012, mat_name="M_Ink_Outline"):
    if obj.type != "MESH" or thickness <= 0:
        return
    ol_mat = get_outline_mat(mat_name)
    if len(obj.data.materials) == 0:
        obj.data.materials.append(make_ink_mat("M_Default_Paper", PALETTE["PAPER"]))
    if ol_mat.name not in [m.name for m in obj.data.materials if m]:
        obj.data.materials.append(ol_mat)
    ol_idx = [m.name for m in obj.data.materials].index(ol_mat.name)
    mod = obj.modifiers.new("InkOutline", "SOLIDIFY")
    mod.thickness = thickness
    mod.offset = 1.0
    mod.use_flip_normals = True
    mod.use_even_offset = True
    mod.material_offset = ol_idx
    mod.use_rim = False


def set_smooth(obj):
    if obj.type == "MESH" and obj.data:
        for p in obj.data.polygons:
            p.use_smooth = True


def assign_mat(obj, mat):
    if len(obj.data.materials) == 0:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat


def loft_mesh(
    name,
    rings,
    mat,
    col,
    segs=16,
    cap_bottom=True,
    cap_top=True,
    subsurf=1,
    outline=0.010,
    axis="Z",
):
    """
    沿指定轴向放样构建平滑有机体/盔甲/服装/四肢网格。
    rings: 列表，每项为 (center_tuple(x,y,z), rx, ry) 或 (center_tuple, rx, ry, rot_angle, y_pinch_front, y_pinch_back)
    axis: 'Z' 表示截面向 XY 展开（躯干/腿/头），'X' 表示截面向 YZ 展开（T-Pose 水平手臂！），'Y' 表示截面向 XZ 展开。
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)

    bm = bmesh.new()
    ring_verts = []
    for rinfo in rings:
        c = Vector(rinfo[0])
        rx = rinfo[1]
        ry = rinfo[2]
        rot = rinfo[3] if len(rinfo) > 3 else 0.0
        pf = rinfo[4] if len(rinfo) > 4 else 1.0
        pb = rinfo[5] if len(rinfo) > 5 else 1.0
        cr = math.cos(rot)
        sr = math.sin(rot)
        verts = []
        for i in range(segs):
            ang = 2.0 * math.pi * i / segs
            u = math.cos(ang) * rx
            v_raw = math.sin(ang) * ry
            v = v_raw * (pf if v_raw < 0 else pb)
            u2 = u * cr - v * sr
            v2 = u * sr + v * cr
            if axis == "Z":
                pt = Vector((c.x + u2, c.y + v2, c.z))
            elif axis == "X":
                pt = Vector((c.x, c.y + u2, c.z + v2))
            else:
                pt = Vector((c.x + u2, c.y, c.z + v2))
            verts.append(bm.verts.new(pt))
        ring_verts.append(verts)

    for ri in range(len(ring_verts) - 1):
        r0 = ring_verts[ri]
        r1 = ring_verts[ri + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            try:
                bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            except ValueError:
                pass

    if cap_bottom and len(ring_verts) > 0:
        c0 = Vector(rings[0][0])
        v_bot = bm.verts.new(c0)
        r0 = ring_verts[0]
        for i in range(segs):
            ni = (i + 1) % segs
            try:
                bm.faces.new((r0[ni], r0[i], v_bot))
            except ValueError:
                pass

    if cap_top and len(ring_verts) > 0:
        c1 = Vector(rings[-1][0])
        v_top = bm.verts.new(c1)
        r1 = ring_verts[-1]
        for i in range(segs):
            ni = (i + 1) % segs
            try:
                bm.faces.new((r1[i], r1[ni], v_top))
            except ValueError:
                pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    assign_mat(obj, mat)
    set_smooth(obj)
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
    if outline > 0:
        add_ink_outline(obj, outline)
    return obj


def make_box(name, size, loc, mat, col, rot=(0, 0, 0), bevel=0.0, outline=0.012):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot, "XYZ")
    assign_mat(obj, mat)
    if bevel > 0:
        set_smooth(obj)
    if outline > 0:
        add_ink_outline(obj, outline)
    return obj


def make_cylinder(name, r1, r2, depth, loc, mat, col, segs=16, rot=(0, 0, 0), outline=0.012, smooth=True):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r1,
        radius2=r2,
        depth=depth,
    )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot, "XYZ")
    assign_mat(obj, mat)
    if smooth:
        set_smooth(obj)
    if outline > 0:
        add_ink_outline(obj, outline)
    return obj


def make_sphere(name, radius, loc, mat, col, scale=(1, 1, 1), segs=16, rings=12, rot=(0, 0, 0), outline=0.010):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot, "XYZ")
    assign_mat(obj, mat)
    set_smooth(obj)
    if outline > 0:
        add_ink_outline(obj, outline)
    return obj


def make_ribbon_strip(name, points, widths, mat, col, thickness=0.012, outline=0.006):
    """沿3D路径点生成流畅飘带/披肩带/羽毛片"""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    link_obj(obj, col)
    bm = bmesh.new()
    rows = []
    for idx, pt in enumerate(points):
        p = Vector(pt)
        w = widths[idx] * 0.5
        if idx < len(points) - 1:
            t = (Vector(points[idx + 1]) - p).normalized()
        else:
            t = (p - Vector(points[idx - 1])).normalized()
        # Find stable side axis
        up = Vector((0, 1, 0)) if abs(t.y) < 0.85 else Vector((1, 0, 0))
        side = t.cross(up).normalized()
        vL = bm.verts.new(p - side * w)
        vR = bm.verts.new(p + side * w)
        rows.append((vL, vR))
    for i in range(len(rows) - 1):
        bm.faces.new((rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    assign_mat(obj, mat)
    set_smooth(obj)
    if thickness > 0:
        mod = obj.modifiers.new("Thick", "SOLIDIFY")
        mod.thickness = thickness
        mod.offset = 0.0
    if outline > 0:
        add_ink_outline(obj, outline)
    return obj


def make_calligraphy_mesh(name, text, loc, size, mat, col, rot=(0, 0, 0), extrude=0.025, font_file="STXINGKA.TTF", vertical=False):
    """使用系统楷书/行楷字体生成真实 3D 汉字书法牌匾/石碑/符箓"""
    if vertical:
        text = "\n".join(list(text))
    curve = bpy.data.curves.new(name=name + "_Curve", type="FONT")
    curve.body = text
    curve.size = size
    curve.extrude = extrude
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.space_line = 0.92
    fpath = os.path.join(FONT_DIR, font_file)
    if os.path.exists(fpath):
        try:
            curve.font = bpy.data.fonts.load(fpath, check_existing=True)
        except Exception:
            pass
    obj = bpy.data.objects.new(name, curve)
    link_obj(obj, col)
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot, "XYZ")
    assign_mat(obj, mat)
    return obj


def setup_ink_world_and_lights(col_lights=None, sky_hex="#ECE4D0"):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 32
    if hasattr(scene.eevee, "use_shadows"):
        scene.eevee.use_shadows = True

    # Xuan-paper sky world
    world = scene.world
    if world is None:
        world = bpy.data.worlds.new("InkWorld")
        scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = hex_to_rgba(sky_hex)
    bg.inputs["Strength"].default_value = 0.85
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    if col_lights is None:
        col_lights = get_or_create_collection("Lighting_And_Cameras")

    # Key Sun (dramatic diagonal ink-wash lighting)
    sun_data = bpy.data.lights.new("Key_Sun", type="SUN")
    sun_data.energy = 3.2
    sun_data.color = (1.0, 0.97, 0.91)
    sun_obj = bpy.data.objects.new("Key_Sun", sun_data)
    link_obj(sun_obj, col_lights)
    sun_obj.rotation_euler = Euler((math.radians(48), math.radians(-18), math.radians(-35)), "XYZ")

    # Soft cool fill sun from opposite direction
    fill_data = bpy.data.lights.new("Fill_Sun", type="SUN")
    fill_data.energy = 0.85
    fill_data.color = (0.85, 0.91, 0.96)
    fill_obj = bpy.data.objects.new("Fill_Sun", fill_data)
    link_obj(fill_obj, col_lights)
    fill_obj.rotation_euler = Euler((math.radians(62), math.radians(24), math.radians(145)), "XYZ")
    return sun_obj, fill_obj


def create_camera(name, loc, target, col, lens=42.0, clip_end=600.0):
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens = lens
    cam_data.clip_start = 0.1
    cam_data.clip_end = clip_end
    cam_obj = bpy.data.objects.new(name, cam_data)
    link_obj(cam_obj, col)
    cam_obj.location = Vector(loc)
    direction = Vector(target) - Vector(loc)
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return cam_obj


def export_objects_as_pbr_glb(objects, filepath):
    """
    将指定对象列表以标准 Principled BSDF 材质导出为通用 .glb（兼容 Three.js/Unity/Godot），
    同时保持 Blender 当前场景中的水墨 NPR 材质完好无损。
    """
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    # Temporarily swap NPR materials on selected meshes to clean Principled copies for glTF export
    mat_backups = {}
    temp_mats = []
    for obj in objects:
        if obj.type == "MESH" and obj.data:
            mat_backups[obj.name] = list(obj.data.materials)
            new_slots = []
            for m in obj.data.materials:
                if m is None:
                    new_slots.append(None)
                    continue
                if m.name == "M_Ink_Outline":
                    # Keep dark ink outline material for glTF too
                    pm = bpy.data.materials.new(m.name + "_GLB")
                    pm.use_nodes = True
                    pm.use_backface_culling = True
                    bsdf = pm.node_tree.nodes.get("Principled BSDF")
                    if bsdf:
                        bsdf.inputs["Base Color"].default_value = hex_to_rgba("#121216")
                        bsdf.inputs["Roughness"].default_value = 1.0
                    temp_mats.append(pm)
                    new_slots.append(pm)
                else:
                    pm = bpy.data.materials.new(m.name + "_GLB")
                    pm.use_nodes = True
                    bsdf = pm.node_tree.nodes.get("Principled BSDF")
                    bhex = m.get("ink_base_hex", "#CFC6B2")
                    ehex = m.get("ink_emission_hex", "")
                    estr = float(m.get("ink_emission_strength", 0.0))
                    alp = float(m.get("ink_alpha", 1.0))
                    if bsdf:
                        bsdf.inputs["Base Color"].default_value = hex_to_rgba(bhex)
                        bsdf.inputs["Roughness"].default_value = 0.78
                        if "Alpha" in bsdf.inputs:
                            bsdf.inputs["Alpha"].default_value = alp
                        if estr > 0 and ehex and "Emission Color" in bsdf.inputs:
                            bsdf.inputs["Emission Color"].default_value = hex_to_rgba(ehex)
                            bsdf.inputs["Emission Strength"].default_value = estr
                    temp_mats.append(pm)
                    new_slots.append(pm)
            obj.data.materials.clear()
            for nm in new_slots:
                obj.data.materials.append(nm)

    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for obj in objects:
        if obj.name in bpy.context.view_layer.objects:
            obj.select_set(True)
    if objects:
        bpy.context.view_layer.objects.active = objects[0]

    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
    )

    # Restore original Ink NPR materials
    for obj in objects:
        if obj.name in mat_backups:
            obj.data.materials.clear()
            for orig_m in mat_backups[obj.name]:
                obj.data.materials.append(orig_m)
    for pm in temp_mats:
        if pm.users == 0:
            bpy.data.materials.remove(pm)
