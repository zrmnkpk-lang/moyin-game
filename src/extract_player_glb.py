# -*- coding: utf-8 -*-
"""
Extract & optimize D:\AIworkspace\墨刀\art\characters\player_model\base_basic_pbr.glb
into a compact, self-contained JS module (src/04b_player_model_data.js) for offline 墨隐3D.html:
- Full 2,687-vert / 3,740-tri SkinnedMesh geometry + normalized top-4 skin weights
- Full 52-bone Mixamo humanoid skeleton + exact inverseBindMatrices
- Built-in 32-frame mocap locomotion clip ('human_000089') converted to in-place walk/run
- High-res 1024x1024 WebP PBR textures (baseColor, normalMap, metallicRoughnessMap)
"""
import struct, json, pathlib, io, base64, array
from PIL import Image

GLB_PATH = pathlib.Path(r"D:\AIworkspace\墨刀\art\characters\player_model\base_basic_pbr.glb")
OUT_PATH = pathlib.Path(r"D:\AIworkspace\墨刀\src\04b_player_model_data.js")

def b64_pack(fmt, flat_vals):
    raw = struct.pack("<" + fmt * len(flat_vals), *flat_vals)
    return base64.b64encode(raw).decode("ascii")

def main():
    data = GLB_PATH.read_bytes()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2
    c0_len, c0_type = struct.unpack_from("<I4s", data, 12)
    gltf = json.loads(data[20:20 + c0_len].decode("utf-8"))
    bin_off = 20 + c0_len
    c1_len, c1_type = struct.unpack_from("<I4s", data, bin_off)
    bin_data = data[bin_off + 8:bin_off + 8 + c1_len]

    def read_acc(idx):
        acc = gltf["accessors"][idx]
        bv = gltf["bufferViews"][acc["bufferView"]]
        off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        ctype = {5120: "b", 5121: "B", 5122: "h", 5123: "H", 5125: "I", 5126: "f"}[acc["componentType"]]
        num = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
        stride = bv.get("byteStride", struct.calcsize("<" + ctype * num))
        out = []
        for i in range(acc["count"]):
            vals = struct.unpack_from("<" + ctype * num, bin_data, off + i * stride)
            out.append(vals[0] if num == 1 else vals)
        return out

    # 1. Mesh geometry + top-4 normalized skin weights (from 8-influence JOINTS_0/1 + WEIGHTS_0/1)
    prim = gltf["meshes"][0]["primitives"][0]
    pos = read_acc(prim["attributes"]["POSITION"])
    nrm = read_acc(prim["attributes"]["NORMAL"])
    uv  = read_acc(prim["attributes"]["TEXCOORD_0"])
    j0  = read_acc(prim["attributes"]["JOINTS_0"])
    w0  = read_acc(prim["attributes"]["WEIGHTS_0"])
    j1  = read_acc(prim["attributes"]["JOINTS_1"]) if "JOINTS_1" in prim["attributes"] else [(0,0,0,0)] * len(pos)
    w1  = read_acc(prim["attributes"]["WEIGHTS_1"]) if "WEIGHTS_1" in prim["attributes"] else [(0,0,0,0)] * len(pos)
    indices = read_acc(prim["indices"])

    flat_pos = [c for v in pos for c in v]
    flat_nrm = [c for v in nrm for c in v]
    flat_uv  = [c for v in uv  for c in v]
    flat_si  = []
    flat_sw  = []
    for i in range(len(pos)):
        pairs = list(zip(j0[i], w0[i])) + list(zip(j1[i], w1[i]))
        # Merge duplicate joint indices if any
        merged = {}
        for ji, wi in pairs:
            if wi > 1e-6:
                merged[ji] = merged.get(ji, 0.0) + wi
        top4 = sorted(merged.items(), key=lambda kv: -kv[1])[:4]
        while len(top4) < 4:
            top4.append((0, 0.0))
        s = sum(w for _, w in top4)
        if s <= 1e-6:
            top4 = [(0, 1.0), (0, 0.0), (0, 0.0), (0, 0.0)]
            s = 1.0
        for ji, wi in top4:
            flat_si.append(int(ji))
            flat_sw.append(float(wi / s))

    # 2. Skeleton hierarchy & inverseBindMatrices
    nodes = gltf["nodes"]
    skin = gltf["skins"][0]
    joint_nodes = skin["joints"]
    node_to_joint = {ni: ji for ji, ni in enumerate(joint_nodes)}
    parent_node = {}
    for ni, n in enumerate(nodes):
        for ch in n.get("children", []):
            parent_node[ch] = ni

    joints = []
    for ji, ni in enumerate(joint_nodes):
        n = nodes[ni]
        p_ni = parent_node.get(ni, -1)
        p_ji = node_to_joint.get(p_ni, -1)
        joints.append({
            "name": n["name"],
            "p": p_ji,
            "t": [round(x, 6) for x in n.get("translation", [0.0, 0.0, 0.0])],
            "r": [round(x, 6) for x in n.get("rotation", [0.0, 0.0, 0.0, 1.0])],
            "s": [round(x, 6) for x in n.get("scale", [1.0, 1.0, 1.0])],
        })

    ibms = read_acc(skin["inverseBindMatrices"])
    flat_ibm = [c for m in ibms for c in m]

    # 3. Extract built-in mocap walk clip ('human_000089') -> in-place!
    anim = gltf["animations"][0]
    times = read_acc(anim["samplers"][0]["input"])
    n_frames = len(times)
    dur = float(times[-1])
    n_joints = len(joints)

    # Default to rest rotations
    rot_frames = [[list(j["r"]) for j in joints] for _ in range(n_frames)]
    hips_pos = [list(joints[0]["t"]) for _ in range(n_frames)]

    for ch in anim["channels"]:
        ni = ch["target"]["node"]
        if ni not in node_to_joint:
            continue
        ji = node_to_joint[ni]
        path = ch["target"]["path"]
        vals = read_acc(anim["samplers"][ch["sampler"]]["output"])
        if path == "rotation":
            for f in range(n_frames):
                rot_frames[f][ji] = list(vals[min(f, len(vals) - 1)])
        elif path == "translation" and ji == 0:
            z0, z1 = vals[0][2], vals[-1][2]
            x0 = vals[0][0]
            for f in range(n_frames):
                v = vals[min(f, len(vals) - 1)]
                u = (times[f] / dur) if dur > 0 else 0.0
                # Remove linear forward drift so walk cycle plays cleanly in-place!
                hips_pos[f] = [
                    float(v[0] - x0),
                    float(v[1]),
                    float(v[2] - (z0 + (z1 - z0) * u)),
                ]

    flat_hips_pos = [c for p in hips_pos for c in p]
    flat_anim_rot_i16 = []
    for f in range(n_frames):
        for ji in range(n_joints):
            for c in rot_frames[f][ji]:
                flat_anim_rot_i16.append(max(-32767, min(32767, int(round(c * 32767.0)))))

    # 4. Compress PBR textures into high-quality WebP data URIs
    # Inspect material indices: mat[0] normal=0, baseColor=1, metalRough=2
    mat = gltf["materials"][0]
    def img_to_webp_uri(tex_idx, size, quality):
        img_idx = gltf["textures"][tex_idx]["source"]
        bv = gltf["bufferViews"][gltf["images"][img_idx]["bufferView"]]
        raw = bin_data[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
        im = Image.open(io.BytesIO(raw)).convert("RGB").resize((size, size), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="WEBP", quality=quality)
        return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

    tex_base = img_to_webp_uri(mat["pbrMetallicRoughness"]["baseColorTexture"]["index"], 1024, 90)
    tex_norm = img_to_webp_uri(mat["normalTexture"]["index"], 1024, 92)
    tex_mr   = img_to_webp_uri(mat["pbrMetallicRoughness"]["metallicRoughnessTexture"]["index"], 512, 85)

    payload = {
        "vCount": len(pos),
        "iCount": len(indices),
        "pos": b64_pack("f", flat_pos),
        "nrm": b64_pack("f", flat_nrm),
        "uv":  b64_pack("f", flat_uv),
        "idx": b64_pack("H", indices),
        "si":  b64_pack("H", flat_si),
        "sw":  b64_pack("f", flat_sw),
        "joints": joints,
        "ibm": b64_pack("f", flat_ibm),
        "walk": {
            "n": n_frames,
            "dur": round(dur, 6),
            "hipsPos": b64_pack("f", flat_hips_pos),
            "rots": b64_pack("h", flat_anim_rot_i16),
        },
        "tex": {
            "base": tex_base,
            "norm": tex_norm,
            "mr":   tex_mr,
        },
    }

    js = (
        "/* Auto-generated from art/characters/player_model/base_basic_pbr.glb */\n"
        "(function () {\n"
        "  const M = (globalThis.MOYIN = globalThis.MOYIN || {});\n"
        "  M.PLAYER_GLB_DATA = " + json.dumps(payload, separators=(",", ":")) + ";\n"
        "})();\n"
    )
    OUT_PATH.write_text(js, encoding="utf-8")
    print(f"Wrote {OUT_PATH} ({len(js):,} chars, {len(js)/1024:.1f} KB)")
    print(f"  verts={len(pos)}, tris={len(indices)//3}, joints={len(joints)}, walkFrames={n_frames} ({dur:.3f}s)")
    print(f"  tex base={len(tex_base)//1024}KB, norm={len(tex_norm)//1024}KB, mr={len(tex_mr)//1024}KB")

if __name__ == "__main__":
    main()
