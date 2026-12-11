import bpy
import os

OUT_DIR = r"D:\AIworkspace\墨刀\blender\renders"
os.makedirs(OUT_DIR, exist_ok=True)


def render_blend_cams(blend_path, cam_outputs, res_x=1280, res_y=720):
    bpy.ops.wm.open_mainfile(filepath=blend_path)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 24

    for cam_name, fname in cam_outputs:
        cam = bpy.data.objects.get(cam_name)
        if not cam:
            print(f"WARN: camera not found: {cam_name}")
            continue
        scene.camera = cam
        out_path = os.path.join(OUT_DIR, fname)
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        print(f"RENDERED: {out_path}")


if __name__ == "__main__":
    render_blend_cams(
        r"D:\AIworkspace\墨刀\blender\moyin_characters_lineup.blend",
        [
            ("Cam_Lineup_Front", "01_chars_front.png"),
            ("Cam_Lineup_Back",  "02_chars_back.png"),
            ("Cam_Hero_Closeup", "03_char_moyinke_closeup.png"),
            ("Cam_Boss_Closeup", "04_char_boss_closeup.png"),
        ],
    )
    render_blend_cams(
        r"D:\AIworkspace\墨刀\blender\moyin_scene_hanyazhai.blend",
        [
            ("Cam_Zone1_Bamboo",    "05_scene_z1_bamboo.png"),
            ("Cam_Zone2_Pass",      "06_scene_z2_pass.png"),
            ("Cam_Zone3_Warehouse", "07_scene_z3_warehouse.png"),
            ("Cam_Zone4_MainHall",  "08_scene_z4_mainhall.png"),
            ("Cam_Full_Overview",   "09_scene_full_overview.png"),
        ],
    )
