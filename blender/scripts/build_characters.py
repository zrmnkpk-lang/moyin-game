import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import ink_kit as ik
P = ik.PALETTE


def _parent_all(objs, parent_obj):
    for o in objs:
        if o and o != parent_obj and o.parent is None:
            o.parent = parent_obj


def build_humanoid_rig(name, root_loc, h, shoulder_half, arm_len, hip_half, col, extra_bones=None):
    """创建统一规范的严格 90° T-Pose 人形骨架（Humanoid Rig + 武器挂点 + 辅助物理骨骼）"""
    arm_data = bpy.data.armatures.new(name + "_ArmData")
    arm_data.display_type = "STICK"
    arm_obj = bpy.data.objects.new(name, arm_data)
    ik.link_obj(arm_obj, col)
    arm_obj.location = Vector(root_loc)
    arm_obj.show_in_front = False

    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    with bpy.context.temp_override(active_object=arm_obj, object=arm_obj, selected_objects=[arm_obj]):
        bpy.ops.object.mode_set(mode="EDIT")
        eb = arm_data.edit_bones

        def add_bone(bname, head, tail, parent=None, connected=False):
            b = eb.new(bname)
            b.head = Vector(head)
            b.tail = Vector(tail)
            if parent:
                b.parent = eb[parent]
                b.use_connect = connected
            return b

        pelvis_z = h * 0.52
        waist_z = h * 0.61
        chest_z = h * 0.72
        sh_z = h * 0.815
        neck_z = h * 0.845
        head_z = h * 0.885
        top_z = h * 1.0

        add_bone("Root", (0, 0, 0), (0, -0.25, 0))
        add_bone("Pelvis", (0, 0, pelvis_z), (0, 0, waist_z), "Root")
        add_bone("Spine_01", (0, 0, waist_z), (0, 0, chest_z), "Pelvis", True)
        add_bone("Spine_02", (0, 0, chest_z), (0, 0, neck_z), "Spine_01", True)
        add_bone("Neck", (0, 0, neck_z), (0, 0, head_z), "Spine_02", True)
        add_bone("Head", (0, 0, head_z), (0, 0, top_z), "Neck", True)

        for side, sgn in (("L", 1.0), ("R", -1.0)):
            # Arms along +-X strictly horizontal (90 deg T-Pose)
            clav_end = sgn * shoulder_half
            elbow_x = sgn * (shoulder_half + arm_len * 0.44)
            wrist_x = sgn * (shoulder_half + arm_len * 0.84)
            hand_x = sgn * (shoulder_half + arm_len)
            add_bone(f"Clavicle.{side}", (sgn * 0.04, 0, sh_z), (clav_end, 0, sh_z), "Spine_02")
            add_bone(f"UpperArm.{side}", (clav_end, 0, sh_z), (elbow_x, 0, sh_z), f"Clavicle.{side}", True)
            add_bone(f"LowerArm.{side}", (elbow_x, 0, sh_z), (wrist_x, 0, sh_z), f"UpperArm.{side}", True)
            add_bone(f"Hand.{side}", (wrist_x, 0, sh_z), (hand_x, 0, sh_z), f"LowerArm.{side}", True)

            # Legs
            hx = sgn * hip_half
            knee_z = h * 0.285
            ankle_z = h * 0.055
            add_bone(f"Thigh.{side}", (hx, 0, pelvis_z), (hx * 1.02, -0.01, knee_z), "Pelvis")
            add_bone(f"Calf.{side}", (hx * 1.02, -0.01, knee_z), (hx * 1.05, 0.01, ankle_z), f"Thigh.{side}", True)
            add_bone(f"Foot.{side}", (hx * 1.05, 0.01, ankle_z), (hx * 1.05, -0.14, 0.02), f"Calf.{side}", True)
            add_bone(f"Toe.{side}", (hx * 1.05, -0.14, 0.02), (hx * 1.05, -0.21, 0.02), f"Foot.{side}", True)

        # Weapon Sockets on both hands
        rx_hand = -(shoulder_half + arm_len * 0.92)
        lx_hand = +(shoulder_half + arm_len * 0.92)
        add_bone("Socket_Weapon.R", (rx_hand, 0, sh_z - 0.02), (rx_hand, -0.22, sh_z - 0.02), "Hand.R")
        add_bone("Socket_Weapon.L", (lx_hand, 0, sh_z - 0.02), (lx_hand, -0.22, sh_z - 0.02), "Hand.L")

        if extra_bones:
            for bname, head, tail, parent in extra_bones:
                add_bone(bname, head, tail, parent)

        bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def build_humanoid_body(
    prefix,
    col,
    h=1.78,
    bulk=1.0,
    sh_half=0.22,
    arm_len=0.56,
    hip_half=0.115,
    m_skin=None,
    m_torso=None,
    m_sleeve=None,
    m_forearm=None,
    m_pants=None,
    m_shin=None,
    m_boot=None,
    m_hair=None,
    m_eye=None,
    m_brow=None,
    bare_upper_arm=False,
    bare_forearm=False,
    fingerless_glove_mat=None,
    beard_mat=None,
    outline_scale=1.0,
):
    """
    雕刻高精度风格化武侠人形基础躯体（严格 T-Pose，面向 -Y，脚底 Z=0）。
    返回所有子物体列表与关键尺寸字典，便于在其上精准叠加服装、盔甲、飘带、羽饰。
    """
    objs = []
    ol = 0.0085 * outline_scale
    s = h / 1.78  # vertical height ratio

    sh_z = h * 0.815
    neck_z = h * 0.848
    head_base_z = h * 0.865
    head_mid_z = h * 0.930
    head_top_z = h * 1.000
    pelvis_z = h * 0.515
    waist_z = h * 0.625
    chest_z = h * 0.745

    # 1. Sculpted Anatomical Torso (pelvis -> waist -> ribcage -> broad chest -> shoulders)
    torso_rings = [
        ((0, 0.005, pelvis_z - 0.05 * s), 0.145 * bulk, 0.105 * bulk),
        ((0, 0.005, pelvis_z + 0.02 * s), 0.155 * bulk, 0.112 * bulk),
        ((0, 0.000, waist_z),             0.132 * bulk, 0.098 * bulk),
        ((0, -0.008, h * 0.695),          0.168 * bulk, 0.116 * bulk),
        ((0, -0.012, chest_z),            0.195 * bulk, 0.128 * bulk, 0.0, 1.08, 0.96),
        ((0, -0.004, sh_z),               sh_half * 0.94, 0.105 * bulk),
        ((0, 0.002, neck_z),              0.068 * bulk, 0.065 * bulk),
    ]
    torso = ik.loft_mesh(f"{prefix}_Torso", torso_rings, m_torso, col, segs=18, subsurf=1, outline=ol)
    objs.append(torso)

    # 2. Neck
    neck_rings = [
        ((0, 0.004, neck_z - 0.02 * s), 0.062 * bulk, 0.058 * bulk),
        ((0, 0.002, head_base_z + 0.01 * s), 0.052 * bulk, 0.052 * bulk),
        ((0, 0.000, head_base_z + 0.03 * s), 0.054 * bulk, 0.054 * bulk),
    ]
    objs.append(ik.loft_mesh(f"{prefix}_Neck", neck_rings, m_skin, col, segs=14, subsurf=1, outline=ol * 0.8))

    # 3. Sculpted Stylized Head (chin -> jaw -> cheeks -> brow -> cranium)
    hr = 0.092 * (0.92 + 0.08 * bulk) * (s ** 0.72)
    head_rings = [
        ((0, -0.028 * s, head_base_z),                 hr * 0.36, hr * 0.42),
        ((0, -0.020 * s, head_base_z + 0.022 * s),     hr * 0.66, hr * 0.78),
        ((0, -0.010 * s, head_base_z + 0.048 * s),     hr * 0.84, hr * 0.98),
        ((0, -0.004 * s, head_mid_z),                  hr * 0.92, hr * 1.06),
        ((0,  0.004 * s, head_mid_z + 0.032 * s),      hr * 0.95, hr * 1.08),
        ((0,  0.008 * s, head_top_z - 0.018 * s),      hr * 0.76, hr * 0.88),
        ((0,  0.006 * s, head_top_z),                  hr * 0.25, hr * 0.28),
    ]
    objs.append(ik.loft_mesh(f"{prefix}_Head", head_rings, m_skin, col, segs=18, subsurf=1, outline=ol * 0.85))

    # Nose bridge + ears + eyes + brows (facing -Y)
    nose_z = head_base_z + 0.054 * s
    eye_z = head_base_z + 0.068 * s
    face_y = -(hr * 1.02)
    objs.append(ik.make_box(f"{prefix}_Nose", (0.016 * s, 0.024 * s, 0.032 * s), (0, face_y - 0.002 * s, nose_z), m_skin, col, rot=(math.radians(14), 0, 0), bevel=0.005 * s, outline=ol * 0.4))
    for sgn, sd in ((1, "L"), (-1, "R")):
        objs.append(ik.make_sphere(f"{prefix}_Ear_{sd}", 0.018 * s, (sgn * hr * 0.93, 0.002, nose_z + 0.006 * s), m_skin, col, scale=(0.45, 0.72, 1.35), outline=ol * 0.5))
        if m_eye:
            objs.append(ik.make_sphere(f"{prefix}_Eye_{sd}", 0.011 * s, (sgn * hr * 0.36, face_y + 0.008 * s, eye_z), m_eye, col, scale=(1.25, 0.55, 0.65), outline=0.0))
        if m_brow:
            objs.append(ik.make_box(f"{prefix}_Brow_{sd}", (0.030 * s, 0.010 * s, 0.008 * s), (sgn * hr * 0.37, face_y + 0.002 * s, eye_z + 0.016 * s), m_brow, col, rot=(0, sgn * math.radians(-10), sgn * math.radians(12)), bevel=0.002 * s, outline=0.0))

    if beard_mat:
        beard_rings = [
            ((0, -0.028 * s, head_base_z - 0.016 * s), hr * 0.45, hr * 0.45),
            ((0, -0.026 * s, head_base_z + 0.008 * s), hr * 0.78, hr * 0.80),
            ((0, -0.014 * s, head_base_z + 0.038 * s), hr * 0.88, hr * 0.88),
        ]
        objs.append(ik.loft_mesh(f"{prefix}_Beard", beard_rings, beard_mat, col, segs=14, subsurf=1, outline=ol * 0.6))

    # 4. Strict 90-degree Horizontal T-Pose Arms (along +-X, palms facing down!)
    arm_r = 0.056 * (0.78 + 0.22 * bulk) * (s ** 0.75)
    for sgn, sd in ((1.0, "L"), (-1.0, "R")):
        x_sh = sgn * (sh_half * 0.68)
        x_dl = sgn * (sh_half * 0.96)
        x_bi = sgn * (sh_half + arm_len * 0.22)
        x_el = sgn * (sh_half + arm_len * 0.45)
        x_fa = sgn * (sh_half + arm_len * 0.66)
        x_wr = sgn * (sh_half + arm_len * 0.84)
        x_pm = sgn * (sh_half + arm_len * 0.93)
        x_fg = sgn * (sh_half + arm_len * 1.03)

        mat_up = m_skin if bare_upper_arm else m_sleeve
        mat_lo = m_skin if bare_forearm else m_forearm

        up_rings = [
            ((x_sh, 0.000, sh_z - 0.004),    arm_r * 1.15, arm_r * 1.10),
            ((x_dl, 0.000, sh_z),            arm_r * 1.24, arm_r * 1.18),
            ((x_bi, 0.002, sh_z - 0.004),    arm_r * 1.04, arm_r * 0.98),
            ((x_el, 0.006, sh_z - 0.006),    arm_r * 0.88, arm_r * 0.84),
        ]
        objs.append(ik.loft_mesh(f"{prefix}_UpperArm_{sd}", up_rings, mat_up, col, segs=14, subsurf=1, outline=ol, axis="X"))

        lo_rings = [
            ((x_el - sgn * 0.01, 0.006, sh_z - 0.006), arm_r * 0.92, arm_r * 0.88),
            ((x_fa, 0.002, sh_z - 0.008),              arm_r * 0.84, arm_r * 0.78),
            ((x_wr, -0.002, sh_z - 0.008),             arm_r * 0.64, arm_r * 0.56),
        ]
        objs.append(ik.loft_mesh(f"{prefix}_Forearm_{sd}", lo_rings, mat_lo, col, segs=14, subsurf=1, outline=ol, axis="X"))

        # Flat T-pose palm facing downward + thumb pointing forward (-Y)
        hand_mat = fingerless_glove_mat if fingerless_glove_mat else m_skin
        palm_rings = [
            ((x_wr, -0.002, sh_z - 0.008),             arm_r * 0.64, arm_r * 0.42),
            ((x_pm, -0.005, sh_z - 0.010),             arm_r * 0.74, arm_r * 0.34),
            ((x_fg, -0.004, sh_z - 0.012),             arm_r * 0.55, arm_r * 0.22),
        ]
        objs.append(ik.loft_mesh(f"{prefix}_Hand_{sd}", palm_rings, hand_mat, col, segs=12, subsurf=1, outline=ol * 0.65, axis="X"))
        # Thumb pointing slightly forward (-Y)
        objs.append(ik.make_capsule_stub(f"{prefix}_Thumb_{sd}", (x_wr + sgn * 0.04 * s, -0.036 * s, sh_z - 0.012), (x_pm, -0.062 * s, sh_z - 0.016), arm_r * 0.26, m_skin, col, outline=ol * 0.45) if hasattr(ik, "make_capsule_stub") else ik.make_cylinder(f"{prefix}_Thumb_{sd}", arm_r * 0.24, arm_r * 0.18, 0.065 * s, (x_wr + sgn * 0.045 * s, -0.042 * s, sh_z - 0.014), m_skin, col, segs=8, rot=(math.radians(82), 0, sgn * math.radians(-35)), outline=ol * 0.45))

    # 5. Sculpted Legs (Thigh -> Knee -> Calf/Shin -> Martial Boot)
    leg_r = 0.082 * (0.78 + 0.22 * bulk) * (s ** 0.75)
    for sgn, sd in ((1.0, "L"), (-1.0, "R")):
        hx = sgn * hip_half
        thigh_rings = [
            ((hx * 0.95,  0.005, pelvis_z + 0.01 * s), leg_r * 1.18, leg_r * 1.14),
            ((hx * 1.02, -0.004, h * 0.39),            leg_r * 1.02, leg_r * 1.00),
            ((hx * 1.04, -0.006, h * 0.285),           leg_r * 0.80, leg_r * 0.80),
        ]
        objs.append(ik.loft_mesh(f"{prefix}_Thigh_{sd}", thigh_rings, m_pants, col, segs=14, subsurf=1, outline=ol))

        calf_rings = [
            ((hx * 1.04, -0.006, h * 0.295),           leg_r * 0.82, leg_r * 0.82),
            ((hx * 1.05,  0.012, h * 0.205),           leg_r * 0.78, leg_r * 0.84),
            ((hx * 1.06,  0.006, h * 0.085),           leg_r * 0.56, leg_r * 0.62),
        ]
        objs.append(ik.loft_mesh(f"{prefix}_Shin_{sd}", calf_rings, m_shin, col, segs=14, subsurf=1, outline=ol))

        # Sculpted Martial Boot resting flush on Z = 0
        boot_rings = [
            ((hx * 1.06, -0.045 * s, 0.006),           leg_r * 0.66, 0.125 * s),
            ((hx * 1.06, -0.042 * s, 0.032 * s),       leg_r * 0.64, 0.118 * s),
            ((hx * 1.06, -0.015 * s, 0.068 * s),       leg_r * 0.60, 0.078 * s),
            ((hx * 1.06,  0.004 * s, 0.105 * s),       leg_r * 0.60, 0.064 * s),
        ]
        objs.append(ik.loft_mesh(f"{prefix}_Boot_{sd}", boot_rings, m_boot, col, segs=14, subsurf=1, outline=ol * 0.9))

    dims = {
        "h": h, "s": s, "sh_z": sh_z, "neck_z": neck_z, "head_base_z": head_base_z,
        "head_mid_z": head_mid_z, "head_top_z": head_top_z, "pelvis_z": pelvis_z,
        "waist_z": waist_z, "chest_z": chest_z, "hr": hr, "arm_r": arm_r, "leg_r": leg_r,
        "sh_half": sh_half, "arm_len": arm_len, "hip_half": hip_half,
    }
    return objs, dims


def make_feather_blade(name, base_pos, tip_vec, width, mat, col, roll=0.0, outline=0.006):
    """雕刻带弧度的寒鸦黑羽（用于刀客肩甲、弩手斗笠、寨主背后羽扇）"""
    p0 = Vector(base_pos)
    d = Vector(tip_vec)
    pts = []
    ws = []
    steps = 7
    for i in range(steps):
        t = i / (steps - 1)
        # Gentle organic arch
        arch = Vector((0, 0.03 * math.sin(t * math.pi), 0.02 * math.sin(t * math.pi)))
        pts.append(p0 + d * t + arch)
        w = width * math.sin(t * math.pi * 0.88 + 0.12) * (1.0 - 0.35 * (t ** 2))
        ws.append(max(0.005, w))
    obj = ik.make_ribbon_strip(name, pts, ws, mat, col, thickness=0.008, outline=outline)
    if abs(roll) > 1e-4:
        obj.rotation_euler.y += roll
    return obj


# ==============================================================================
# 5 大全新形象角色独立构建函数（100% 严格 T-Pose + 专属兵器 + 人形骨架）
# ==============================================================================

def build_char_01_moyinke(loc=(-5.6, 0, 0), parent_col=None):
    """CHAR-01 主角 · 墨隐客（1.78m | 宣纸白转浓墨短打劲装 + 鸦青云纹肩披 + 朱砂飘带 + 墨痕直剑）"""
    col = ik.get_or_create_collection("CHAR_01_Moyinke", parent_col)
    h = 1.78
    m_skin = ik.make_ink_mat("M_P1_Skin", P["SKIN_LIGHT"], "#B89378")
    m_tunic = ik.make_ink_mat("M_P1_TunicGrad", P["IVORY"], "#B7AE9B", gradient_z=(0.48, 1.02, P["INK"], P["IVORY"]), dry_brush=0.16)
    m_shawl = ik.make_ink_mat("M_P1_Shawl", P["SLATE"], "#262C32", dry_brush=0.25)
    m_red = ik.make_ink_mat("M_P1_Red", P["RED"], P["RED_DARK"], dry_brush=0.15)
    m_pants = ik.make_ink_mat("M_P1_Pants", P["INK_SOFT"], P["INK_DEEP"], dry_brush=0.18)
    m_wrap = ik.make_ink_mat("M_P1_Wrap", "#2E3036", P["INK_DEEP"], dry_brush=0.2)
    m_hair = ik.make_ink_mat("M_P1_Hair", P["HAIR_BLACK"], "#0A0A0D", dry_brush=0.1)
    m_bronze = ik.make_ink_mat("M_P1_Bronze", P["BRONZE"], "#5D461D", dry_brush=0.18)
    m_silver = ik.make_ink_mat("M_P1_Silver", "#D6D3CB", "#8A8882", dry_brush=0.1)
    m_eye = ik.make_ink_mat("M_P1_Eye", "#1B1B20", "#0A0A0D", dry_brush=0.0)
    m_blade = ik.make_ink_mat("M_P1_Blade", "#2C3038", "#101216", "#6D7480", dry_brush=0.14)

    rig = build_humanoid_rig(
        "Rig_CHAR01_Moyinke", loc, h, 0.215, 0.56, 0.112, col,
        extra_bones=[
            ("Ponytail_01", (0, 0.10, h * 0.96), (0, 0.19, h * 0.82), "Head"),
            ("Ponytail_02", (0, 0.19, h * 0.82), (0, 0.21, h * 0.62), "Ponytail_01"),
            ("Ribbon_L_01", (0.11, 0.08, h * 0.61), (0.20, 0.14, h * 0.36), "Pelvis"),
            ("Ribbon_R_01", (-0.11, 0.08, h * 0.61), (-0.20, 0.14, h * 0.36), "Pelvis"),
        ],
    )

    objs, d = build_humanoid_body(
        "P1", col, h=h, bulk=0.96, sh_half=0.215, arm_len=0.56, hip_half=0.112,
        m_skin=m_skin, m_torso=m_tunic, m_sleeve=m_tunic, m_forearm=m_wrap,
        m_pants=m_pants, m_shin=m_wrap, m_boot=m_hair, m_hair=m_hair,
        m_eye=m_eye, m_brow=m_hair, outline_scale=0.95,
    )

    # Flared white-to-ink-black wuxia coat skirt (wide enough at hips so thighs stay cleanly inside)
    skirt_rings = [
        ((0, 0.002, 0.44), 0.268, 0.195),
        ((0, 0.002, 0.66), 0.242, 0.176),
        ((0, 0.000, 0.88), 0.215, 0.155),
        ((0, 0.000, 1.08), 0.148, 0.112),
    ]
    objs.append(ik.loft_mesh("P1_TunicSkirt", skirt_rings, m_tunic, col, segs=20, cap_bottom=False, cap_top=False, subsurf=1, outline=0.009))

    # Cross-collar lapel V-band (交领右衽) pushed cleanly in front of chest
    objs.append(ik.make_ribbon_strip("P1_Collar_L", [(0.052, -0.068, 1.50), (0.022, -0.128, 1.36), (-0.068, -0.130, 1.15)], [0.032, 0.034, 0.030], m_tunic, col, thickness=0.014, outline=0.005))
    objs.append(ik.make_ribbon_strip("P1_Collar_R", [(-0.052, -0.068, 1.50), (-0.022, -0.126, 1.36), (0.042, -0.128, 1.23)], [0.030, 0.032, 0.028], m_tunic, col, thickness=0.012, outline=0.005))

    # Asymmetric Misty Slate-Gray Half-Shoulder Shawl (左肩云纹半披肩, +X is character's left!)
    shawl_rings = [
        ((0.12,  0.008, 1.20), 0.145, 0.130, 0.12, 1.0, 1.1),
        ((0.13,  0.004, 1.34), 0.165, 0.138, 0.06, 1.0, 1.05),
        ((0.14,  0.000, 1.47), 0.150, 0.122, 0.0, 1.0, 1.0),
        ((0.06,  0.002, 1.51), 0.090, 0.095, 0.0, 1.0, 1.0),
    ]
    objs.append(ik.loft_mesh("P1_LeftShawl", shawl_rings, m_shawl, col, segs=16, cap_bottom=False, cap_top=True, subsurf=1, outline=0.009))

    # Prominent Vermilion Waist Sash + Bronze Square Ink Seal + Twin Fluttering Ribbons
    sash_rings = [
        ((0, 0.002, 1.02), 0.156, 0.122),
        ((0, 0.000, 1.09), 0.148, 0.114),
        ((0, 0.000, 1.15), 0.150, 0.116),
    ]
    objs.append(ik.loft_mesh("P1_RedSash", sash_rings, m_red, col, segs=18, subsurf=1, outline=0.008))
    # Bronze square ink seal at left-front hip
    objs.append(ik.make_box("P1_InkSeal", (0.046, 0.018, 0.052), (0.115, -0.125, 0.985), m_bronze, col, rot=(0.08, 0, -0.25), bevel=0.004, outline=0.005))
    objs.append(ik.make_ribbon_strip("P1_FrontTassel", [(0.115, -0.128, 0.96), (0.122, -0.145, 0.78), (0.132, -0.152, 0.56)], [0.024, 0.032, 0.012], m_red, col, thickness=0.008, outline=0.005))
    # Twin long fluttering crimson back ribbons
    objs.append(ik.make_ribbon_strip("P1_BackRibbon_L", [(0.055, 0.118, 1.08), (0.105, 0.165, 0.84), (0.195, 0.195, 0.54), (0.275, 0.180, 0.34)], [0.034, 0.042, 0.048, 0.014], m_red, col, thickness=0.009, outline=0.005))
    objs.append(ik.make_ribbon_strip("P1_BackRibbon_R", [(-0.055, 0.118, 1.08), (-0.095, 0.175, 0.82), (-0.165, 0.215, 0.52), (-0.235, 0.200, 0.36)], [0.034, 0.042, 0.048, 0.014], m_red, col, thickness=0.009, outline=0.005))

    # Forearm bracer wrap rings & Shin wrap rings
    for sgn, sd in ((1.0, "L"), (-1.0, "R")):
        for idx, frac in enumerate((0.52, 0.62, 0.72, 0.80)):
            x_r = sgn * (0.215 + 0.56 * frac)
            objs.append(ik.make_cylinder(f"P1_BracerRing_{sd}_{idx}", 0.050, 0.050, 0.014, (x_r, 0.002, d["sh_z"] - 0.007), m_hair, col, segs=12, rot=(0, math.pi / 2, 0), outline=0.004))
        for idx, z_r in enumerate((0.15, 0.22, 0.29, 0.36)):
            objs.append(ik.make_cylinder(f"P1_ShinRing_{sd}_{idx}", 0.062, 0.062, 0.014, (sgn * 0.118, 0.008, z_r), m_hair, col, segs=12, outline=0.004))

    # Sculpted Hair + High Sweeping Ponytail + Silver Hairpin + Red Hair Tie (full crown + bangs!)
    objs.append(ik.make_sphere("P1_HairCap", d["hr"] * 1.12, (0, 0.002, d["head_mid_z"] + 0.032), m_hair, col, scale=(1.04, 1.14, 1.08), outline=0.007))
    # Front forehead bangs & framing side locks
    objs.append(ik.make_ribbon_strip("P1_FrontBang_C", [(0.0, -0.068, 1.75), (-0.015, -0.104, 1.69), (-0.005, -0.102, 1.65)], [0.065, 0.048, 0.016], m_hair, col, thickness=0.018, outline=0.004))
    for sgn, sd in ((1, "L"), (-1, "R")):
        objs.append(ik.make_ribbon_strip(f"P1_HairBang_{sd}", [(sgn * 0.062, -0.058, 1.73), (sgn * 0.088, -0.062, 1.62), (sgn * 0.082, -0.042, 1.50)], [0.036, 0.032, 0.012], m_hair, col, thickness=0.016, outline=0.005))
    # Topknot bun + Silver Hairpin + High Ponytail
    objs.append(ik.make_sphere("P1_Topknot", 0.042, (0, 0.065, 1.78), m_hair, col, scale=(0.95, 1.05, 1.15), outline=0.006))
    objs.append(ik.make_cylinder("P1_Hairpin", 0.005, 0.003, 0.18, (0, 0.065, 1.785), m_silver, col, segs=8, rot=(0, math.pi / 2, 0), outline=0.003))
    objs.append(ik.make_cylinder("P1_HairTie", 0.046, 0.046, 0.022, (0, 0.072, 1.755), m_red, col, segs=12, rot=(math.radians(25), 0, 0), outline=0.004))
    pt_rings = [
        ((0, 0.085, 1.75), 0.036, 0.036),
        ((0, 0.155, 1.64), 0.056, 0.048),
        ((0, 0.175, 1.46), 0.062, 0.042),
        ((0, 0.165, 1.24), 0.042, 0.026),
        ((0, 0.150, 1.06), 0.014, 0.010),
    ]
    objs.append(ik.loft_mesh("P1_Ponytail", pt_rings, m_hair, col, segs=12, subsurf=1, outline=0.007))
    objs.append(ik.make_ribbon_strip("P1_HairRibbon", [(0.025, 0.088, 1.74), (0.065, 0.135, 1.56), (0.082, 0.150, 1.38)], [0.020, 0.022, 0.008], m_red, col, thickness=0.007, outline=0.004))

    # Weapon: 「墨痕」直剑 displayed upright beside the character (at local X = -0.95)
    wx = -0.95
    w_objs = []
    # Tang straight blade (diamond cross-section)
    blade_rings = [
        ((wx, 0, 0.34), 0.024, 0.007),
        ((wx, 0, 0.96), 0.021, 0.006),
        ((wx, 0, 1.18), 0.016, 0.005),
        ((wx, 0, 1.28), 0.003, 0.002),
    ]
    w_objs.append(ik.loft_mesh("W_MoyinSword_Blade", blade_rings, m_blade, col, segs=4, subsurf=0, outline=0.006))
    w_objs.append(ik.make_box("W_MoyinSword_Guard", (0.115, 0.026, 0.020), (wx, 0, 0.335), m_hair, col, bevel=0.004, outline=0.005))
    w_objs.append(ik.make_cylinder("W_MoyinSword_Grip", 0.015, 0.016, 0.22, (wx, 0, 0.215), m_red, col, segs=12, outline=0.005))
    # Bronze ring pommel
    w_objs.append(ik.make_torus("W_MoyinSword_Pommel", 0.024, 0.007, (wx, 0, 0.085), m_bronze, col, rot=(math.pi / 2, 0, 0), outline=0.004))
    objs.extend(w_objs)

    _parent_all(objs, rig)
    return rig, col


def build_char_02_bandit(loc=(-2.8, 0, 0), parent_col=None):
    """CHAR-02 山贼刀客 · 寒鸦卒（1.75m | 粗麻棉坎肩 + 鸦羽左肩甲 + 暗红抹额 + 缺口雁翎刀）"""
    col = ik.get_or_create_collection("CHAR_02_Bandit", parent_col)
    h = 1.75
    m_skin = ik.make_ink_mat("M_BD_Skin", P["SKIN_MID"], "#8F6A4F")
    m_vest = ik.make_ink_mat("M_BD_Vest", "#42454A", "#202226", dry_brush=0.28)
    m_sleeve = ik.make_ink_mat("M_BD_Sleeve", "#68645C", "#3A3833", dry_brush=0.25)
    m_wrap = ik.make_ink_mat("M_BD_Wrap", "#9C9282", "#5D564B", dry_brush=0.25)
    m_leather = ik.make_ink_mat("M_BD_Leather", "#332B24", "#181411", dry_brush=0.22)
    m_ochre = ik.make_ink_mat("M_BD_Ochre", P["OCHRE"], "#523D1C", dry_brush=0.22)
    m_red = ik.make_ink_mat("M_BD_Headband", "#75251E", "#3D110D", dry_brush=0.2)
    m_pants = ik.make_ink_mat("M_BD_Pants", "#3D4148", "#1E2025", dry_brush=0.22)
    m_hair = ik.make_ink_mat("M_BD_Hair", P["HAIR_BLACK"], "#0B0B0E", dry_brush=0.14)
    m_steel = ik.make_ink_mat("M_BD_Steel", "#686E76", "#31353B", "#A6ACB4", dry_brush=0.24)
    m_eye = ik.make_ink_mat("M_BD_Eye", "#1B1B20", "#0A0A0D", dry_brush=0.0)

    rig = build_humanoid_rig("Rig_CHAR02_Bandit", loc, h, 0.22, 0.54, 0.115, col)

    objs, d = build_humanoid_body(
        "BD", col, h=h, bulk=1.02, sh_half=0.22, arm_len=0.54, hip_half=0.115,
        m_skin=m_skin, m_torso=m_vest, m_sleeve=m_skin, m_forearm=m_wrap,
        m_pants=m_pants, m_shin=m_leather, m_boot=m_ochre, m_hair=m_hair,
        m_eye=m_eye, m_brow=m_hair, bare_upper_arm=True, outline_scale=0.95,
    )

    # Tattered short sleeves at upper shoulders + Vest skirt flap
    for sgn, sd in ((1.0, "L"), (-1.0, "R")):
        sl_rings = [
            ((sgn * 0.19, 0.0, d["sh_z"]), 0.075, 0.075),
            ((sgn * 0.30, 0.0, d["sh_z"] - 0.005), 0.072, 0.068),
        ]
        objs.append(ik.loft_mesh(f"BD_ShortSleeve_{sd}", sl_rings, m_sleeve, col, segs=12, cap_bottom=False, cap_top=False, subsurf=1, outline=0.008, axis="X"))

    # Vest lower hem
    vskirt = [
        ((0, 0.002, 0.68), 0.205, 0.150),
        ((0, 0.002, 0.88), 0.175, 0.132),
        ((0, 0.000, 1.05), 0.152, 0.115),
    ]
    objs.append(ik.loft_mesh("BD_VestSkirt", vskirt, m_vest, col, segs=16, cap_bottom=False, cap_top=False, subsurf=1, outline=0.008))

    # Diagonal leather chest strap
    objs.append(ik.make_ribbon_strip("BD_ChestStrap", [(0.16, -0.08, 1.44), (0.02, -0.135, 1.24), (-0.14, -0.118, 1.05)], [0.036, 0.038, 0.036], m_leather, col, thickness=0.015, outline=0.005))
    objs.append(ik.make_ribbon_strip("BD_BackStrap", [(0.16, 0.08, 1.44), (0.02, 0.132, 1.24), (-0.14, 0.115, 1.05)], [0.036, 0.038, 0.036], m_leather, col, thickness=0.015, outline=0.005))

    # Asymmetric Left Shoulder Boiled-Leather + Crow-Feather Pauldron (+X = left)
    pau_rings = [
        ((0.23, 0.0, d["sh_z"] + 0.02),  0.115, 0.108),
        ((0.25, 0.0, d["sh_z"] + 0.065), 0.095, 0.092),
        ((0.18, 0.0, d["sh_z"] + 0.088), 0.055, 0.055),
    ]
    objs.append(ik.loft_mesh("BD_LeftPauldron", pau_rings, m_leather, col, segs=14, subsurf=1, outline=0.008))
    for i in range(5):
        ang = -0.7 + i * 0.35
        objs.append(make_feather_blade(f"BD_PauFeather_{i}", (0.28, math.sin(ang) * 0.07, d["sh_z"] + 0.01), (0.14, math.sin(ang) * 0.08, -0.06), 0.042, m_hair, col, outline=0.005))

    # Chunky folded neck scarf
    scarf_rings = [
        ((0, -0.004, 1.41), 0.125, 0.115),
        ((0, -0.002, 1.47), 0.112, 0.104),
        ((0,  0.000, 1.51), 0.092, 0.086),
    ]
    objs.append(ik.loft_mesh("BD_NeckScarf", scarf_rings, m_hair, col, segs=16, subsurf=1, outline=0.008))

    # Ochre Cloth Belt + hanging flap
    belt_rings = [
        ((0, 0.002, 0.99), 0.168, 0.128),
        ((0, 0.000, 1.07), 0.158, 0.120),
        ((0, 0.000, 1.13), 0.160, 0.122),
    ]
    objs.append(ik.loft_mesh("BD_OchreBelt", belt_rings, m_ochre, col, segs=16, subsurf=1, outline=0.008))
    objs.append(ik.make_ribbon_strip("BD_BeltFlap", [(-0.08, -0.125, 1.04), (-0.09, -0.148, 0.86), (-0.10, -0.152, 0.68)], [0.042, 0.048, 0.025], m_ochre, col, thickness=0.010, outline=0.005))

    # Spiky Messy Hair + Frayed Red Headband + Trailing Ends
    objs.append(ik.make_sphere("BD_HairBase", d["hr"] * 1.06, (0, 0.012, d["head_mid_z"] + 0.028), m_hair, col, scale=(1.04, 1.08, 1.02), outline=0.008))
    for i, (dx, dy, dz, rx, ry) in enumerate([
        (0.0, 0.04, 0.09, -0.4, 0.0), (0.04, 0.06, 0.08, -0.5, 0.4), (-0.04, 0.06, 0.08, -0.5, -0.4),
        (0.02, 0.10, 0.05, -0.9, 0.2), (-0.03, 0.10, 0.04, -0.9, -0.2), (0.0, 0.11, 0.01, -1.1, 0.0),
    ]):
        objs.append(ik.make_cylinder(f"BD_HairSpike_{i}", 0.028, 0.004, 0.13, (dx, dy, d["head_top_z"] - 0.03 + dz * 0.5), m_hair, col, segs=8, rot=(rx, ry, 0), outline=0.005))
    # Headband
    hb_rings = [
        ((0, 0.002, d["head_mid_z"] + 0.012), d["hr"] * 1.06, d["hr"] * 1.14),
        ((0, 0.002, d["head_mid_z"] + 0.042), d["hr"] * 1.05, d["hr"] * 1.12),
    ]
    objs.append(ik.loft_mesh("BD_Headband", hb_rings, m_red, col, segs=18, cap_bottom=False, cap_top=False, subsurf=1, outline=0.006))
    objs.append(ik.make_ribbon_strip("BD_BandTail1", [(0.02, 0.105, 1.66), (0.10, 0.165, 1.62), (0.18, 0.190, 1.56)], [0.024, 0.026, 0.008], m_red, col, thickness=0.007, outline=0.004))
    objs.append(ik.make_ribbon_strip("BD_BandTail2", [(-0.02, 0.105, 1.65), (-0.09, 0.175, 1.58), (-0.15, 0.210, 1.48)], [0.022, 0.024, 0.008], m_red, col, thickness=0.007, outline=0.004))

    # Rope calf wraps
    for sgn, sd in ((1.0, "L"), (-1.0, "R")):
        for idx, z_r in enumerate((0.14, 0.21, 0.28, 0.35, 0.42)):
            objs.append(ik.make_cylinder(f"BD_Rope_{sd}_{idx}", 0.068, 0.068, 0.015, (sgn * 0.120, 0.008, z_r), m_wrap, col, segs=12, rot=(0.08 * (idx % 2 * 2 - 1), 0, 0), outline=0.004))

    # Weapon: 缺口厚背雁翎刀 (Curved Notched Bandit Saber at local X = -0.95)
    wx = -0.95
    saber_rings = [
        ((wx, 0.000, 0.34), 0.032, 0.010),
        ((wx + 0.005, 0.000, 0.56), 0.036, 0.010),
        ((wx + 0.014, 0.000, 0.78), 0.044, 0.010),
        ((wx + 0.028, 0.000, 0.98), 0.052, 0.009),
        ((wx + 0.010, 0.000, 1.12), 0.026, 0.006),
        ((wx - 0.018, 0.000, 1.20), 0.004, 0.002),
    ]
    objs.append(ik.loft_mesh("W_BanditSaber_Blade", saber_rings, m_steel, col, segs=6, subsurf=0, outline=0.006))
    objs.append(ik.make_box("W_BanditSaber_Guard", (0.11, 0.032, 0.022), (wx, 0, 0.33), m_hair, col, bevel=0.004, outline=0.005))
    objs.append(ik.make_cylinder("W_BanditSaber_Grip", 0.018, 0.019, 0.24, (wx, 0, 0.20), m_red, col, segs=10, outline=0.005))
    objs.append(ik.make_ribbon_strip("W_BanditSaber_Cloth", [(wx - 0.01, 0.0, 0.26), (wx - 0.05, 0.01, 0.16), (wx - 0.07, 0.02, 0.06)], [0.022, 0.026, 0.008], m_red, col, thickness=0.007, outline=0.004))

    _parent_all(objs, rig)
    return rig, col


def build_char_03_archer(loc=(0.0, 0, 0), parent_col=None):
    """CHAR-03 寨中弩手 · 寒鸦翎卫（1.72m | 鸦羽竹斗笠 + 遮面巾 + 竹片轻甲 + 皮箭囊 + 机括连弩）"""
    col = ik.get_or_create_collection("CHAR_03_Archer", parent_col)
    h = 1.72
    m_skin = ik.make_ink_mat("M_AR_Skin", P["SKIN_LIGHT"], "#B69177")
    m_indigo = ik.make_ink_mat("M_AR_Indigo", P["INDIGO"], P["INDIGO_DARK"], dry_brush=0.22)
    m_cape = ik.make_ink_mat("M_AR_Cape", "#2C3036", "#14161A", dry_brush=0.22)
    m_bamboo_arm = ik.make_ink_mat("M_AR_Lamellar", "#7A654A", "#483A28", dry_brush=0.24)
    m_hat = ik.make_ink_mat("M_AR_Hat", "#6C5E49", "#3B3226", dry_brush=0.28)
    m_leather = ik.make_ink_mat("M_AR_Leather", "#423326", "#211912", dry_brush=0.22)
    m_wrap = ik.make_ink_mat("M_AR_Wrap", "#CBC2AE", "#8B8373", dry_brush=0.2)
    m_hair = ik.make_ink_mat("M_AR_Hair", P["HAIR_BLACK"], "#0B0B0E", dry_brush=0.1)
    m_red = ik.make_ink_mat("M_AR_Red", P["RED"], P["RED_DARK"], dry_brush=0.14)
    m_bronze = ik.make_ink_mat("M_AR_Bronze", P["BRONZE"], "#5E461D", dry_brush=0.18)
    m_eye = ik.make_ink_mat("M_AR_Eye", "#18181D", "#08080A", dry_brush=0.0)

    rig = build_humanoid_rig("Rig_CHAR03_Archer", loc, h, 0.20, 0.53, 0.105, col)

    objs, d = build_humanoid_body(
        "AR", col, h=h, bulk=0.90, sh_half=0.20, arm_len=0.53, hip_half=0.105,
        m_skin=m_skin, m_torso=m_indigo, m_sleeve=m_indigo, m_forearm=m_leather,
        m_pants=m_indigo, m_shin=m_wrap, m_boot=m_hair, m_hair=m_hair,
        m_eye=m_eye, m_brow=m_hair, fingerless_glove_mat=m_hair, outline_scale=0.9,
    )

    # Tunic skirt hem
    tsk = [
        ((0, 0.002, 0.68), 0.195, 0.145),
        ((0, 0.002, 0.88), 0.165, 0.125),
        ((0, 0.000, 1.05), 0.140, 0.108),
    ]
    objs.append(ik.loft_mesh("AR_TunicSkirt", tsk, m_indigo, col, segs=18, cap_bottom=False, cap_top=False, subsurf=1, outline=0.008))

    # Laced Bamboo Lamellar Chest Armor (5 horizontal tiered plates)
    for row in range(5):
        zr = 1.08 + row * 0.052
        rx = 0.146 + row * 0.007
        ry = 0.114 + row * 0.004
        pr = [
            ((0, -0.008, zr),        rx, ry),
            ((0, -0.008, zr + 0.042), rx * 0.98, ry * 0.98),
        ]
        objs.append(ik.loft_mesh(f"AR_LamellarRow_{row}", pr, m_bamboo_arm, col, segs=16, subsurf=0, outline=0.006))

    # Short weatherproof dark shoulder capelet
    cape_rings = [
        ((0, 0.025, 1.15), 0.245, 0.165, 0, 0.75, 1.35),
        ((0, 0.015, 1.32), 0.265, 0.155, 0, 0.80, 1.25),
        ((0, 0.004, 1.44), 0.145, 0.125),
    ]
    objs.append(ik.loft_mesh("AR_Capelet", cape_rings, m_cape, col, segs=18, cap_bottom=False, cap_top=False, subsurf=1, outline=0.009))

    # Cloth face half-mask (covering lower face, leaving fierce eyes visible)
    mask_rings = [
        ((0, -0.022, d["head_base_z"] - 0.015), d["hr"] * 0.65, d["hr"] * 0.72),
        ((0, -0.018, d["head_base_z"] + 0.022), d["hr"] * 0.92, d["hr"] * 1.04),
        ((0, -0.012, d["head_base_z"] + 0.056), d["hr"] * 0.94, d["hr"] * 1.12),
    ]
    objs.append(ik.loft_mesh("AR_FaceMask", mask_rings, m_indigo, col, segs=16, subsurf=1, outline=0.007))

    # Haircap under hat + Iconic Narrow-Brimmed Dark Woven Bamboo Hat + 3 Black Crow Feathers
    objs.append(ik.make_sphere("AR_HairCap", d["hr"] * 1.06, (0, 0.006, d["head_mid_z"] + 0.022), m_hair, col, scale=(1.02, 1.08, 1.02), outline=0.006))
    hat_z = d["head_top_z"] - 0.072
    hat_rings = [
        ((0, 0.004, hat_z),        0.33, 0.33),
        ((0, 0.004, hat_z + 0.045), 0.25, 0.25),
        ((0, 0.004, hat_z + 0.105), 0.13, 0.13),
        ((0, 0.004, hat_z + 0.155), 0.022, 0.022),
    ]
    objs.append(ik.loft_mesh("AR_BambooHat", hat_rings, m_hat, col, segs=24, cap_bottom=True, cap_top=True, subsurf=0, outline=0.009))
    objs.append(ik.make_sphere("AR_HatTip", 0.022, (0, 0.005, hat_z + 0.155), m_hair, col, outline=0.004))
    for i, (vx, vy, vz) in enumerate([(-0.11, 0.02, 0.16), (-0.06, 0.03, 0.20), (-0.15, 0.01, 0.11)]):
        objs.append(make_feather_blade(f"AR_HatFeather_{i}", (-0.02, 0.005, hat_z + 0.13), (vx, vy, vz), 0.038, m_hair, col, outline=0.005))

    # Waist belt + Diagonal strap + Cylindrical Quiver with 7 Red-Fletched Bolts
    objs.append(ik.loft_mesh("AR_WaistBelt", [((0, 0, 0.99), 0.152, 0.118), ((0, 0, 1.07), 0.148, 0.114)], m_cape, col, segs=16, subsurf=1, outline=0.007))
    objs.append(ik.make_ribbon_strip("AR_QuiverStrap", [(0.11, -0.10, 1.44), (-0.02, -0.135, 1.22), (-0.15, -0.09, 0.98)], [0.030, 0.030, 0.030], m_leather, col, thickness=0.012, outline=0.004))
    # Quiver angled across back/hip
    q_loc = (0.04, 0.165, 0.89)
    q_rot = (math.radians(10), math.radians(-52), 0)
    objs.append(ik.make_cylinder("AR_Quiver", 0.056, 0.064, 0.44, q_loc, m_leather, col, segs=14, rot=q_rot, outline=0.007))
    # 7 crimson-fletched bolts protruding from top-right of quiver
    q_mat = Euler(q_rot, "XYZ").to_matrix()
    for bi in range(7):
        ang = bi * (2 * math.pi / 6) if bi > 0 else 0
        rad = 0.030 if bi > 0 else 0.0
        local_off = Vector((math.cos(ang) * rad, math.sin(ang) * rad, 0.27))
        bpos = Vector(q_loc) + q_mat @ local_off
        objs.append(ik.make_cylinder(f"AR_QuiverBolt_{bi}", 0.006, 0.006, 0.14, bpos, m_hair, col, segs=6, rot=q_rot, outline=0.002))
        fpos = Vector(q_loc) + q_mat @ (local_off + Vector((0, 0, 0.055)))
        objs.append(ik.make_box(f"AR_QuiverFletch_{bi}", (0.026, 0.005, 0.065), fpos, m_red, col, rot=q_rot, outline=0.002))

    # Front dark curved shin guards
    for sgn, sd in ((1.0, "L"), (-1.0, "R")):
        objs.append(ik.make_box(f"AR_ShinPlate_{sd}", (0.072, 0.024, 0.28), (sgn * 0.112, -0.056, 0.23), m_cape, col, bevel=0.008, outline=0.006))

    # Weapon: 黑木机括连弩 (Repeating Crossbow at local X = -0.95)
    wx = -0.95
    objs.append(ik.make_box("W_Crossbow_Stock", (0.042, 0.052, 0.68), (wx, 0, 0.62), m_leather, col, bevel=0.006, outline=0.006))
    objs.append(ik.make_box("W_Crossbow_TriggerBox", (0.058, 0.068, 0.14), (wx, -0.01, 0.50), m_bronze, col, bevel=0.005, outline=0.005))
    # Curved steel bow prod (left/right limbs)
    bow_pts = [(wx - 0.34, 0, 0.72), (wx - 0.18, 0, 0.86), (wx, 0, 0.90), (wx + 0.18, 0, 0.86), (wx + 0.34, 0, 0.72)]
    objs.append(ik.make_ribbon_strip("W_Crossbow_Prod", bow_pts, [0.022, 0.032, 0.040, 0.032, 0.022], m_cape, col, thickness=0.020, outline=0.005))
    # Bowstring
    objs.append(ik.make_cylinder("W_Crossbow_StringL", 0.004, 0.004, 0.37, (wx - 0.17, 0, 0.64), m_hair, col, segs=6, rot=(0, math.radians(-62), 0), outline=0.0))
    objs.append(ik.make_cylinder("W_Crossbow_StringR", 0.004, 0.004, 0.37, (wx + 0.17, 0, 0.64), m_hair, col, segs=6, rot=(0, math.radians(62), 0), outline=0.0))
    # Stirrup loop at front
    objs.append(ik.make_box("W_Crossbow_Stirrup", (0.11, 0.015, 0.085), (wx, 0, 0.99), m_cape, col, bevel=0.004, outline=0.004))
    # Loaded bolt
    objs.append(ik.make_cylinder("W_Crossbow_Bolt", 0.007, 0.005, 0.42, (wx, -0.035, 0.72), m_hair, col, segs=6, outline=0.003))
    objs.append(ik.make_box("W_Crossbow_BoltFletch", (0.032, 0.005, 0.075), (wx, -0.035, 0.56), m_red, col, outline=0.002))

    _parent_all(objs, rig)
    return rig, col


def build_char_04_brute(loc=(3.1, 0, 0), parent_col=None):
    """CHAR-04 重甲斧卫 · 寒鸦铁卫（2.05m | 玄铁叠片肩甲 + 古铜饕餮护腹 + 麻绳铁链 + 宣花重斧）"""
    col = ik.get_or_create_collection("CHAR_04_Brute", parent_col)
    h = 2.05
    m_skin = ik.make_ink_mat("M_BR_Skin", P["SKIN_TAN"], "#7B563B")
    m_iron = ik.make_ink_mat("M_BR_Iron", "#2E3138", "#14161B", "#626872", dry_brush=0.25)
    m_bronze = ik.make_ink_mat("M_BR_Bronze", P["BRONZE"], "#58411B", "#D6B05A", dry_brush=0.22)
    m_leather = ik.make_ink_mat("M_BR_Leather", "#59534A", "#2C2924", dry_brush=0.26)
    m_red = ik.make_ink_mat("M_BR_Red", "#6E1A15", "#380B08", dry_brush=0.2)
    m_rope = ik.make_ink_mat("M_BR_Rope", "#9F937C", "#5E5647", dry_brush=0.28)
    m_hair = ik.make_ink_mat("M_BR_Hair", P["HAIR_BLACK"], "#0A0A0D", dry_brush=0.14)
    m_axe = ik.make_ink_mat("M_BR_AxeSteel", "#3B4048", "#181A1F", "#959CA6", dry_brush=0.22)
    m_wood = ik.make_ink_mat("M_BR_Wood", P["WOOD_DARK"], "#21170E", dry_brush=0.24)
    m_eye = ik.make_ink_mat("M_BR_Eye", "#18181D", "#08080A", dry_brush=0.0)

    rig = build_humanoid_rig("Rig_CHAR04_Brute", loc, h, 0.30, 0.64, 0.148, col)

    objs, d = build_humanoid_body(
        "BR", col, h=h, bulk=1.42, sh_half=0.30, arm_len=0.64, hip_half=0.148,
        m_skin=m_skin, m_torso=m_iron, m_sleeve=m_skin, m_forearm=m_iron,
        m_pants=m_leather, m_shin=m_iron, m_boot=m_hair, m_hair=m_hair,
        m_eye=m_eye, m_brow=m_hair, bare_upper_arm=True, beard_mat=m_hair, outline_scale=1.15,
    )

    # Thick Iron Breastplate Rim + Crimson Inner Collar
    objs.append(ik.loft_mesh("BR_RedCollar", [((0, -0.01, 1.63), 0.155, 0.140), ((0, -0.01, 1.71), 0.125, 0.115)], m_red, col, segs=16, subsurf=1, outline=0.008))

    # Heavy 3-Tier Lamellar Wrought-Iron Pauldrons (both shoulders)
    for sgn, sd in ((1.0, "L"), (-1.0, "R")):
        for tier in range(3):
            tx = sgn * (0.31 + tier * 0.055)
            tz = d["sh_z"] + 0.075 - tier * 0.055
            objs.append(ik.make_sphere(f"BR_Pauldron_{sd}_{tier}", 0.135 - tier * 0.012, (tx, 0.0, tz), m_iron, col, scale=(0.95, 1.15, 0.65), rot=(0, sgn * math.radians(24 + tier * 12), 0), outline=0.010))
        # Riveted Gauntlet cuff
        objs.append(ik.make_cylinder(f"BR_GauntletCuff_{sd}", 0.092, 0.084, 0.045, (sgn * (0.30 + 0.64 * 0.48), 0.004, d["sh_z"] - 0.006), m_bronze, col, segs=14, rot=(0, math.pi / 2, 0), outline=0.006))

    # Embossed Fierce Antique-Bronze Taotie Beast-Face Belly Plate (饕餮纹护腹)
    belly_z = 1.24
    belly_y = -0.185
    objs.append(ik.make_cylinder("BR_TaotieShield", 0.155, 0.146, 0.048, (0, belly_y, belly_z), m_bronze, col, segs=20, rot=(math.pi / 2, 0, 0), outline=0.008))
    objs.append(ik.make_torus("BR_TaotieRim", 0.142, 0.016, (0, belly_y - 0.018, belly_z), m_bronze, col, segs_maj=20, segs_min=6, rot=(math.pi / 2, 0, 0), outline=0.005))
    # Fierce furrowed brows, recessed slit eyes, angular beast snout & fangs
    objs.append(ik.make_box("BR_TaotieSnout", (0.072, 0.048, 0.056), (0, belly_y - 0.028, belly_z - 0.008), m_bronze, col, bevel=0.008, outline=0.005))
    objs.append(ik.make_box("BR_TaotieJaw", (0.115, 0.036, 0.026), (0, belly_y - 0.024, belly_z - 0.068), m_iron, col, bevel=0.004, outline=0.004))
    for sgn, sd in ((1, "L"), (-1, "R")):
        objs.append(ik.make_box(f"BR_TaotieEye_{sd}", (0.042, 0.026, 0.018), (sgn * 0.056, belly_y - 0.028, belly_z + 0.024), m_iron, col, rot=(0, sgn * 0.30, 0), bevel=0.003, outline=0.003))
        objs.append(ik.make_box(f"BR_TaotieBrow_{sd}", (0.078, 0.032, 0.024), (sgn * 0.064, belly_y - 0.030, belly_z + 0.064), m_bronze, col, rot=(0, sgn * 0.38, 0), bevel=0.005, outline=0.004))
        objs.append(ik.make_cylinder(f"BR_TaotieFang_{sd}", 0.014, 0.004, 0.042, (sgn * 0.042, belly_y - 0.030, belly_z - 0.064), m_bronze, col, segs=6, outline=0.003))

    # Thick Twisted Hemp Rope Waist Sash + Hanging Iron Chains
    for rz in (1.16, 1.22):
        objs.append(ik.make_torus(f"BR_RopeBelt_{int(rz*100)}", 0.225, 0.032, (0, 0.005, rz), m_rope, col, scale=(1.06, 0.84, 1.0), outline=0.007))
    # Hanging iron chain arcs on both hips
    for sgn, sd in ((1, "L"), (-1, "R")):
        for ci in range(6):
            t = ci / 5.0
            cx = sgn * (0.14 + t * 0.14)
            cy = -0.17 + t * 0.34
            cz = 1.13 - math.sin(t * math.pi) * 0.18
            objs.append(ik.make_sphere(f"BR_Chain_{sd}_{ci}", 0.022, (cx, cy, cz), m_iron, col, scale=(0.6, 1.2, 1.2), outline=0.004))

    # Layered Armored Skirt Tassets + Crimson Center Loincloth
    objs.append(ik.make_box("BR_FrontTasset", (0.20, 0.028, 0.42), (0, -0.185, 0.90), m_leather, col, rot=(math.radians(-10), 0, 0), bevel=0.008, outline=0.008))
    objs.append(ik.make_box("BR_RedLoincloth", (0.14, 0.022, 0.48), (0, -0.160, 0.84), m_red, col, rot=(math.radians(-6), 0, 0), bevel=0.005, outline=0.006))
    objs.append(ik.make_box("BR_BackLoincloth", (0.22, 0.028, 0.46), (0, 0.175, 0.88), m_red, col, rot=(math.radians(8), 0, 0), bevel=0.006, outline=0.007))
    for sgn, sd in ((1, "L"), (-1, "R")):
        objs.append(ik.make_box(f"BR_SideTasset_{sd}", (0.036, 0.25, 0.44), (sgn * 0.235, 0.0, 0.91), m_leather, col, rot=(0, sgn * math.radians(-14), 0), bevel=0.010, outline=0.008))

    # Wild Mane + Braided Back Hair + Hammered Bronze Forehead Circlet
    objs.append(ik.make_sphere("BR_HairCap", d["hr"] * 1.12, (0, 0.016, d["head_mid_z"] + 0.024), m_hair, col, scale=(1.08, 1.12, 1.05), outline=0.008))
    mane_rings = [
        ((0, 0.125, 1.94), 0.105, 0.065),
        ((0, 0.155, 1.76), 0.125, 0.060),
        ((0, 0.165, 1.56), 0.075, 0.042),
        ((0, 0.155, 1.40), 0.025, 0.020),
    ]
    objs.append(ik.loft_mesh("BR_HairMane", mane_rings, m_hair, col, segs=12, subsurf=1, outline=0.008))
    circ_rings = [
        ((0, 0.002, d["head_mid_z"] + 0.015), d["hr"] * 1.08, d["hr"] * 1.16),
        ((0, 0.002, d["head_mid_z"] + 0.048), d["hr"] * 1.06, d["hr"] * 1.14),
    ]
    objs.append(ik.loft_mesh("BR_BronzeBand", circ_rings, m_bronze, col, segs=18, cap_bottom=False, cap_top=False, subsurf=0, outline=0.006))

    # Weapon: 宣花玄铁重斧 (True Massive Crescent Broad Battle Axe at local X = -1.25)
    wx = -1.25
    objs.append(ik.make_cylinder("W_BattleAxe_Shaft", 0.024, 0.026, 1.62, (wx, 0, 0.84), m_wood, col, segs=12, outline=0.007))
    for rz in (0.14, 0.56, 1.02, 1.44):
        objs.append(ik.make_cylinder(f"W_BattleAxe_Ring_{int(rz*100)}", 0.030, 0.030, 0.035, (wx, 0, rz), m_bronze, col, segs=12, outline=0.005))
    objs.append(ik.make_box("W_BattleAxe_Collar", (0.10, 0.075, 0.22), (wx, 0, 1.44), m_bronze, col, bevel=0.012, outline=0.007))
    # Broad sculpted crescent axe head extending in -X (cutting edge) + spiked rear counterweight (+X)
    axe_rings = [
        ((wx - 0.04, 0, 1.44), 0.038, 0.11),
        ((wx - 0.16, 0, 1.45), 0.032, 0.18),
        ((wx - 0.30, 0, 1.46), 0.018, 0.27),
        ((wx - 0.38, 0, 1.46), 0.005, 0.32),
    ]
    objs.append(ik.loft_mesh("W_BattleAxe_Blade", axe_rings, m_axe, col, segs=8, subsurf=0, outline=0.008, axis="X"))
    # Rear armor-piercing spike
    objs.append(ik.make_cylinder("W_BattleAxe_BackSpike", 0.038, 0.004, 0.20, (wx + 0.12, 0, 1.44), m_iron, col, segs=6, rot=(0, math.pi / 2, 0), outline=0.006))
    objs.append(ik.make_cylinder("W_BattleAxe_TopSpike", 0.026, 0.004, 0.18, (wx, 0, 1.72), m_iron, col, segs=6, outline=0.005))

    _parent_all(objs, rig)
    return rig, col


def build_char_05_boss_liqingya(loc=(6.8, 0, 0), parent_col=None):
    """CHAR-05 最终 Boss · 寒鸦寨主 厉青崖（2.25m | 白骨鸦喙面具+赤瞳 + 龙鳞金肩甲 + 寒鸦羽扇 + 玄黑破浪氅 + 墨煞重刀）"""
    col = ik.get_or_create_collection("CHAR_05_Boss_LiQingya", parent_col)
    h = 2.25
    m_skin = ik.make_ink_mat("M_BS_Skin", "#D5C6B5", "#9B8A79")
    m_robe = ik.make_ink_mat("M_BS_Robe", "#1B1C22", "#0B0B0F", "#383B45", dry_brush=0.22)
    m_ivory = ik.make_ink_mat("M_BS_Ivory", P["IVORY"], "#B5AC98", dry_brush=0.14)
    m_mask = ik.make_ink_mat("M_BS_BoneMask", P["BONE_MASK"], "#9D9586", "#F0ECE2", dry_brush=0.16)
    m_red = ik.make_ink_mat("M_BS_Red", P["RED"], P["RED_DARK"], dry_brush=0.15)
    m_red_glow = ik.make_ink_mat("M_BS_RedGlow", P["RED_GLOW"], emission_hex=P["RED_GLOW"], emission_strength=3.6)
    m_gold = ik.make_ink_mat("M_BS_Gold", P["BRONZE"], "#5D451B", P["GOLD_LIGHT"], dry_brush=0.20)
    m_iron = ik.make_ink_mat("M_BS_Iron", "#363A42", "#16181D", "#6F7682", dry_brush=0.22)
    m_hair = ik.make_ink_mat("M_BS_Hair", "#141418", "#07070A", dry_brush=0.12)
    m_silver = ik.make_ink_mat("M_BS_SilverHair", P["HAIR_SILVER"], "#7B7A76", dry_brush=0.12)
    m_feather = ik.make_ink_mat("M_BS_Feather", "#16171C", "#08080B", "#31343E", dry_brush=0.18)

    rig = build_humanoid_rig(
        "Rig_CHAR05_Boss_LiQingya", loc, h, 0.285, 0.69, 0.135, col,
        extra_bones=[
            ("Cape_C_01", (0, 0.16, h * 0.78), (0, 0.24, h * 0.42), "Spine_02"),
            ("Cape_C_02", (0, 0.24, h * 0.42), (0, 0.30, h * 0.12), "Cape_C_01"),
            ("Feather_L1", (0.18, 0.14, h * 0.80), (0.58, 0.24, h * 0.96), "Spine_02"),
            ("Feather_R1", (-0.18, 0.14, h * 0.80), (-0.58, 0.24, h * 0.96), "Spine_02"),
        ],
    )

    objs, d = build_humanoid_body(
        "BS", col, h=h, bulk=1.18, sh_half=0.285, arm_len=0.69, hip_half=0.135,
        m_skin=m_skin, m_torso=m_robe, m_sleeve=m_robe, m_forearm=m_iron,
        m_pants=m_robe, m_shin=m_iron, m_boot=m_hair, m_hair=m_hair,
        m_eye=None, m_brow=None, outline_scale=1.15,
    )

    # Ivory Inner Cross-Collar pushed cleanly in front of chest + Obsidian Robe Split Lower Panels
    objs.append(ik.make_ribbon_strip("BS_IvoryCollarL", [(0.075, -0.095, 1.88), (0.024, -0.168, 1.72), (-0.055, -0.172, 1.56)], [0.036, 0.038, 0.030], m_ivory, col, thickness=0.014, outline=0.005))
    objs.append(ik.make_ribbon_strip("BS_IvoryCollarR", [(-0.075, -0.095, 1.88), (-0.024, -0.165, 1.72), (0.035, -0.168, 1.62)], [0.034, 0.036, 0.028], m_ivory, col, thickness=0.014, outline=0.005))
    # Sweeping obsidian robe skirt (split front so greaves show!)
    rskirt = [
        ((0, 0.025, 0.38), 0.35, 0.24, 0, 0.78, 1.25),
        ((0, 0.015, 0.78), 0.28, 0.20, 0, 0.86, 1.15),
        ((0, 0.005, 1.18), 0.22, 0.16),
        ((0, 0.000, 1.40), 0.18, 0.135),
    ]
    objs.append(ik.loft_mesh("BS_RobeSkirt", rskirt, m_robe, col, segs=22, cap_bottom=False, cap_top=False, subsurf=1, outline=0.011))

    # Dramatic Tapered Tattered Obsidian Back Cape (graceful flare, no boxy side planks)
    cape_pts_L = [(-0.24, 0.15, 1.84), (-0.34, 0.24, 1.32), (-0.42, 0.31, 0.72), (-0.46, 0.34, 0.24)]
    cape_pts_C = [(0.00,  0.17, 1.86), (0.00,  0.27, 1.30), (0.00,  0.34, 0.70), (0.00,  0.37, 0.20)]
    cape_pts_R = [(0.24,  0.15, 1.84), (0.34,  0.24, 1.32), (0.42,  0.31, 0.72), (0.46,  0.34, 0.24)]
    objs.append(ik.make_ribbon_strip("BS_Cape_Center", cape_pts_C, [0.34, 0.44, 0.52, 0.38], m_robe, col, thickness=0.016, outline=0.009))
    objs.append(ik.make_ribbon_strip("BS_Cape_SideL", cape_pts_L, [0.14, 0.20, 0.24, 0.06], m_robe, col, thickness=0.014, outline=0.008))
    objs.append(ik.make_ribbon_strip("BS_Cape_SideR", cape_pts_R, [0.14, 0.20, 0.24, 0.06], m_robe, col, thickness=0.014, outline=0.008))

    # Ornate Gold-Trimmed Dragon-Scale Shoulder Pauldrons
    for sgn, sd in ((1.0, "L"), (-1.0, "R")):
        objs.append(ik.make_sphere(f"BS_DragonHeadPau_{sd}", 0.135, (sgn * 0.28, -0.01, d["sh_z"] + 0.06), m_gold, col, scale=(1.05, 1.15, 0.78), rot=(0, sgn * 0.32, 0), outline=0.009))
        objs.append(ik.make_sphere(f"BS_ScalePlate_{sd}", 0.145, (sgn * 0.36, 0.0, d["sh_z"] + 0.01), m_iron, col, scale=(0.95, 1.10, 0.60), rot=(0, sgn * 0.55, 0), outline=0.009))
        # Armored greave knee-guard peak
        objs.append(ik.make_box(f"BS_KneePeak_{sd}", (0.088, 0.045, 0.12), (sgn * 0.140, -0.088, 0.66), m_iron, col, rot=(0.2, 0, 0), bevel=0.012, outline=0.007))

    # Dramatic Sculpted Crow-Feather Mantle & 8 Radial Ink-Plumes behind shoulders!
    feather_specs = [
        # (start_x, dir_x, dir_y, dir_z, width)
        (0.14,  0.22, 0.18, 0.52, 0.085),
        (0.18,  0.38, 0.16, 0.42, 0.090),
        (0.22,  0.48, 0.14, 0.24, 0.085),
        (0.24,  0.46, 0.12, 0.06, 0.075),
        (-0.14, -0.22, 0.18, 0.52, 0.085),
        (-0.18, -0.38, 0.16, 0.42, 0.090),
        (-0.22, -0.48, 0.14, 0.24, 0.085),
        (-0.24, -0.46, 0.12, 0.06, 0.075),
    ]
    for fi, (sx, dx, dy, dz, fw) in enumerate(feather_specs):
        objs.append(make_feather_blade(f"BS_CrowPlume_{fi}", (sx, 0.14, 1.82), (dx, dy, dz), fw, m_feather, col, outline=0.007))

    # Wide Vermilion Lacquer Waist Sash + Antique Gold Buckle & Talisman Strip
    sash_r = [
        ((0, 0.002, 1.29), 0.205, 0.155),
        ((0, 0.000, 1.38), 0.192, 0.145),
        ((0, 0.000, 1.46), 0.195, 0.148),
    ]
    objs.append(ik.loft_mesh("BS_RedSash", sash_r, m_red, col, segs=20, subsurf=1, outline=0.009))
    objs.append(ik.make_box("BS_GoldBuckle", (0.105, 0.032, 0.082), (0, -0.158, 1.38), m_gold, col, bevel=0.006, outline=0.006))
    objs.append(ik.make_box("BS_GoldTalisman", (0.044, 0.018, 0.28), (-0.095, -0.165, 1.18), m_gold, col, rot=(0.06, 0, -0.05), bevel=0.004, outline=0.005))

    # Iconic Pale Bone Crow-Beak Half-Mask + Dark Recessed Sockets + Glowing Vermilion Crimson Eyes!
    mz = d["head_mid_z"]
    my = -(d["hr"] * 0.90)
    mask_face = [
        ((0, my + 0.025, mz - 0.055), d["hr"] * 0.68, 0.050),
        ((0, my + 0.002, mz - 0.005), d["hr"] * 0.96, 0.068),
        ((0, my + 0.002, mz + 0.048), d["hr"] * 0.92, 0.066),
        ((0, my + 0.025, mz + 0.086), d["hr"] * 0.60, 0.044),
    ]
    objs.append(ik.loft_mesh("BS_BoneMask_Face", mask_face, m_mask, col, segs=16, subsurf=1, outline=0.007))
    # Prominent curved crow-beak extending clearly forward (-Y) and hooking downward!
    beak_rings = [
        ((0, my - 0.042, mz + 0.014), 0.048, 0.054),
        ((0, my - 0.095, mz + 0.002), 0.034, 0.040),
        ((0, my - 0.148, mz - 0.032), 0.019, 0.024),
        ((0, my - 0.178, mz - 0.082), 0.005, 0.007),
    ]
    objs.append(ik.loft_mesh("BS_BoneMask_Beak", beak_rings, m_mask, col, segs=10, subsurf=1, outline=0.006, axis="Y"))
    # Recessed dark eye sockets + piercing glowing crimson eyes clearly in front of the bone mask!
    for sgn, sd in ((1, "L"), (-1, "R")):
        objs.append(ik.make_sphere(f"BS_EyeSocket_{sd}", 0.026, (sgn * 0.050, my - 0.062, mz + 0.026), m_hair, col, scale=(1.35, 0.48, 0.72), rot=(0, sgn * 0.25, sgn * 0.22), outline=0.0))
        objs.append(ik.make_sphere(f"BS_GlowEye_{sd}", 0.018, (sgn * 0.050, my - 0.074, mz + 0.026), m_red_glow, col, scale=(1.35, 0.50, 0.55), rot=(0, sgn * 0.28, sgn * 0.22), outline=0.0))

    # Silver-Streaked Black Hair + Iron Topknot Crown
    objs.append(ik.make_sphere("BS_HairCap", d["hr"] * 1.08, (0, 0.016, d["head_mid_z"] + 0.032), m_hair, col, scale=(1.04, 1.12, 1.04), outline=0.008))
    objs.append(ik.make_cylinder("BS_IronCrown", 0.048, 0.056, 0.088, (0, 0.035, d["head_top_z"] + 0.035), m_iron, col, segs=12, outline=0.006))
    objs.append(ik.make_cylinder("BS_CrownPin", 0.006, 0.004, 0.22, (0, 0.035, d["head_top_z"] + 0.045), m_gold, col, segs=8, rot=(0, math.pi / 2, 0), outline=0.004))
    # Flowing back hair + silver streaks
    hair_back = [
        ((0, 0.11, 2.15), 0.115, 0.055),
        ((0, 0.15, 1.92), 0.145, 0.052),
        ((0, 0.19, 1.62), 0.135, 0.042),
        ((0, 0.21, 1.38), 0.055, 0.025),
    ]
    objs.append(ik.loft_mesh("BS_BackHair", hair_back, m_hair, col, segs=12, subsurf=1, outline=0.008))
    for sgn, sd in ((1, "L"), (-1, "R")):
        objs.append(ik.make_ribbon_strip(f"BS_SilverStreak_{sd}", [(sgn * 0.045, 0.145, 2.10), (sgn * 0.068, 0.185, 1.84), (sgn * 0.082, 0.215, 1.54)], [0.024, 0.028, 0.010], m_silver, col, thickness=0.010, outline=0.004))

    # Weapon: 「墨煞」巨型斩马重刀 (Enormous 2.05m Obsidian Greatsword with Glowing Vermilion Crack at local X = -1.35)
    wx = -1.35
    gs_rings = [
        ((wx, 0.000, 0.56), 0.065, 0.016),
        ((wx + 0.008, 0.000, 0.96), 0.072, 0.015),
        ((wx + 0.022, 0.000, 1.42), 0.086, 0.014),
        ((wx + 0.048, 0.000, 1.82), 0.082, 0.012),
        ((wx + 0.018, 0.000, 2.02), 0.042, 0.008),
        ((wx - 0.032, 0.000, 2.14), 0.006, 0.003),
    ]
    objs.append(ik.loft_mesh("W_MoshaSword_Blade", gs_rings, m_robe, col, segs=6, subsurf=0, outline=0.009))
    # Glowing cracked crimson fuller vein embedded along both faces of the blade!
    vein_pts = [(wx + 0.002, 0, 0.64), (wx + 0.012, 0, 0.98), (wx + 0.004, 0, 1.28), (wx + 0.026, 0, 1.56), (wx + 0.038, 0, 1.84)]
    objs.append(ik.make_ribbon_strip("W_MoshaSword_RedVein", vein_pts, [0.014, 0.016, 0.012, 0.014, 0.006], m_red_glow, col, thickness=0.036, outline=0.0))
    # Ornate bronze beast-head guard + two-handed grip + crimson silk tassel
    objs.append(ik.make_box("W_MoshaSword_Guard", (0.24, 0.065, 0.075), (wx, 0, 0.54), m_gold, col, bevel=0.014, outline=0.007))
    objs.append(ik.make_cylinder("W_MoshaSword_Grip", 0.022, 0.024, 0.36, (wx, 0, 0.34), m_hair, col, segs=12, outline=0.006))
    objs.append(ik.make_sphere("W_MoshaSword_Pommel", 0.032, (wx, 0, 0.145), m_gold, col, outline=0.005))
    objs.append(ik.make_cylinder("W_MoshaSword_Tassel", 0.008, 0.032, 0.18, (wx, 0, 0.04), m_red, col, segs=10, outline=0.005))

    _parent_all(objs, rig)
    return rig, col


def build_all_characters_lineup(export_dir=None, save_blend_path=None):
    ik.clear_scene()
    col_cam = ik.get_or_create_collection("Lighting_And_Cameras")
    ik.setup_ink_world_and_lights(col_cam, sky_hex=P["PAPER"])

    # Clean xuan-paper studio floor plinth for lineup showcase
    col_stage = ik.get_or_create_collection("Showcase_Stage")
    m_floor = ik.make_ink_mat("M_ShowcaseFloor", P["PAPER_WARM"], "#C8BC9F", dry_brush=0.14, noise_scale=3.0)
    ik.make_box("Showcase_Floor", (22.0, 10.0, 0.2), (0.6, 0.0, -0.1), m_floor, col_stage, outline=0.0)

    col_chars = ik.get_or_create_collection("Characters_All_TPose")
    builders = [
        ("char_01_moyinke",       build_char_01_moyinke,       (-5.6, 0.0, 0.0)),
        ("char_02_bandit",        build_char_02_bandit,        (-2.8, 0.0, 0.0)),
        ("char_03_archer",        build_char_03_archer,        ( 0.0, 0.0, 0.0)),
        ("char_04_brute",         build_char_04_brute,         ( 3.1, 0.0, 0.0)),
        ("char_05_boss_liqingya", build_char_05_boss_liqingya, ( 6.8, 0.0, 0.0)),
    ]

    results = {}
    for slug, fn, loc in builders:
        rig, subcol = fn(loc=loc, parent_col=col_chars)
        results[slug] = {"rig": rig.name, "objects": len(subcol.objects)}

        # Export each character centered cleanly at world origin (0,0,0) as standalone .glb!
        if export_dir:
            orig_loc = rig.location.copy()
            rig.location = Vector((0, 0, 0))
            bpy.context.view_layer.update()
            glb_path = os.path.join(export_dir, f"{slug}.glb")
            ik.export_objects_as_pbr_glb(list(subcol.objects), glb_path)
            rig.location = orig_loc
            bpy.context.view_layer.update()
            results[slug]["glb"] = glb_path

    # Cameras for front, back, and close-up verification
    cam_front = ik.create_camera("Cam_Lineup_Front", (0.6, -15.5, 1.35), (0.6, 0.0, 1.12), col_cam, lens=38.0)
    cam_back = ik.create_camera("Cam_Lineup_Back", (0.6, 15.5, 1.35), (0.6, 0.0, 1.12), col_cam, lens=38.0)
    cam_hero_boss = ik.create_camera("Cam_Hero_Closeup", (-5.6, -3.6, 1.15), (-5.6, 0.0, 1.05), col_cam, lens=46.0)
    cam_boss_close = ik.create_camera("Cam_Boss_Closeup", (6.8, -4.4, 1.35), (6.8, 0.0, 1.25), col_cam, lens=46.0)
    bpy.context.scene.camera = cam_front

    if save_blend_path:
        os.makedirs(os.path.dirname(save_blend_path), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=save_blend_path)

    return results


if __name__ == "__main__":
    out = build_all_characters_lineup(
        export_dir=r"D:\AIworkspace\墨刀\blender\characters",
        save_blend_path=r"D:\AIworkspace\墨刀\blender\moyin_characters_lineup.blend",
    )
    __result__ = out
