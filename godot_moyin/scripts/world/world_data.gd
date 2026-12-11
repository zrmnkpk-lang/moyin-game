class_name WorldData
extends RefCounted

const WORLD_W: float = 160.0
const WALL_Z: float = 22.0
const START_POS := Vector3(12.0, 0.0, 2.0)
const EXIT_POS := Vector3(152.0, 0.0, 0.0)
const EXIT_RADIUS: float = 4.2
const VAULT_POS := Vector3(139.0, 0.0, -7.2)

const AREAS := [
	{"id": 0, "name": "竹林", "sub": "晨雾 · 寒鸦寨外", "x0": 0.0, "x1": 42.0},
	{"id": 1, "name": "山道", "sub": "石阶 · 墨障伏兵", "x0": 42.0, "x1": 80.0},
	{"id": 2, "name": "货栈", "sub": "哨卡 · 贼寇辎重", "x0": 80.0, "x1": 122.0},
	{"id": 3, "name": "殿前", "sub": "演武场 · 寒鸦正殿", "x0": 122.0, "x1": 160.0},
]

const GATE_XS := [76.0, 122.0]

const ARENAS := {
	1: {"x0": 44.0, "x1": 74.0, "z0": -17.0, "z1": 17.0},
	2: {"x0": 82.0, "x1": 120.0, "z0": -18.0, "z1": 18.0},
	3: {"x0": 124.0, "x1": 157.0, "z0": -19.0, "z1": 19.0},
}

const WAVES := {
	1: {
		"name": "山道伏兵",
		"trigger": 49.0,
		"batches": [
			[["bandit", 62.0, -4.5], ["bandit", 64.0, 4.5], ["archer", 70.0, 0.0]],
			[["bandit", 61.0, 0.0], ["brute", 67.0, -3.0], ["archer", 71.0, 5.5]],
		],
	},
	2: {
		"name": "货栈守卫",
		"trigger": 88.0,
		"batches": [
			[["bandit", 100.0, -6.0], ["brute", 104.0, 2.0], ["archer", 112.0, -5.0], ["archer", 112.0, 5.5]],
			[["brute", 102.0, -4.0], ["brute", 106.0, 4.5], ["bandit", 110.0, 0.0]],
		],
	},
	3: {
		"name": "寒鸦寨主",
		"trigger": 126.0,
		"batches": [
			[["boss", 139.0, -2.5]],
		],
	},
}

const CONTAINERS := [
	{"kind": "jar", "x": 20.0, "z": 8.2, "time": 1.0},
	{"kind": "chest", "x": 35.0, "z": -7.8, "time": 1.5},
	{"kind": "jar", "x": 58.0, "z": 10.5, "time": 1.0},
	{"kind": "chest", "x": 69.0, "z": -10.0, "time": 1.5},
	{"kind": "shelf", "x": 92.0, "z": -10.5, "time": 1.8},
	{"kind": "chest", "x": 105.0, "z": 9.8, "time": 1.5},
	{"kind": "jar", "x": 115.0, "z": -8.2, "time": 1.0},
	{"kind": "shelf", "x": 146.0, "z": 13.0, "time": 1.8},
]

const KIND_NAMES := {
	"jar": "青釉陶罐",
	"chest": "朱漆木箱",
	"shelf": "秘卷书架",
	"vault": "寨主宝匣",
}

const ITEM_DEFS := {
	"pill": {"name": "回气丹", "ch": "丹", "val": 60},
	"jade": {"name": "墨玉佩", "ch": "玉", "val": 180},
	"scroll": {"name": "残卷剑谱", "ch": "卷", "val": 260},
	"seal": {"name": "寒鸦令印", "ch": "印", "val": 420},
	"gold": {"name": "赤金锭", "ch": "金", "val": 320},
}

static func smoothstep_val(edge0: float, edge1: float, x: float) -> float:
	var t := clampf((x - edge0) / maxf(0.0001, edge1 - edge0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)

static func terrain_y(x: float, z: float) -> float:
	var y: float = 0.0
	# Shallow creek bed in Bamboo Forest (x = 22..29)
	var creek := exp(-pow((x - 25.5) / 3.4, 2.0))
	y -= 0.42 * creek
	# Ascend Mountain Pass (x = 40..76): 0m -> +3.6m
	y += 3.6 * smoothstep_val(40.0, 75.0, x)
	# Ascend Warehouse to Main Hall Plaza (x = 114..126): +3.6m -> +7.2m
	y += 3.6 * smoothstep_val(114.0, 125.0, x)
	# Gentle natural outer bank rise near Z borders (flat on road/plaza)
	var edge_z := smoothstep_val(15.5, 25.5, absf(z))
	if x < 120.0:
		y += edge_z * 1.65
	return y

static func area_at(x: float) -> Dictionary:
	for a in AREAS:
		if x >= a.x0 and x < a.x1:
			return a
	return AREAS[AREAS.size() - 1]

static func surface_at(x: float, z: float) -> String:
	if absf(x - 25.5) < 3.0 and absf(z) > 1.8:
		return "water"
	if x >= 122.0:
		return "stone"
	if x >= 42.0 and x < 80.0 and absf(z) < 5.5:
		return "stone"
	if x >= 80.0 and x < 122.0:
		return "wood"
	return "grass"

static func roll_loot(kind: String) -> Dictionary:
	match kind:
		"jar":
			var items: Array = ["pill"] if randf() < 0.55 else []
			return {"coins": randi_range(35, 75), "items": items}
		"chest":
			var items: Array = ["jade"] if randf() < 0.65 else ["pill"]
			return {"coins": randi_range(90, 160), "items": items}
		"shelf":
			return {"coins": randi_range(110, 190), "items": ["scroll"]}
		"vault":
			return {"coins": randi_range(360, 520), "items": ["seal", "gold"]}
	return {"coins": 50, "items": []}
