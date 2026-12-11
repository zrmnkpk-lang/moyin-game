# Mixamo 专业武侠动作包接入清单（即拖即用）

由于 Mixamo（https://www.mixamo.com）需要登录 Adobe 账号下载，我们已经在 Godot 4.7.2 工程中内置了 **Mixamo 全自动扫描 + 52 骨骼重定向系统**（`scripts/player/hero_animator.gd`）。

你只需从 Mixamo 下载动作放入本目录（`D:\AIworkspace\墨刀\godot_moyin\assets\animations\mixamo\`），**无需手动调骨骼、无需改代码**，直接回 Godot 按 `F5` 即可生效（未放入的动作会自动回退使用内置 52 骨骼程序化动作）。

---

## 推荐下载设置（Mixamo 网页端）
- **Format**：`FBX Binary (.fbx)`（Godot 4.7 原生直接支持 `.fbx` 导入）
- **Skin**：`Without Skin`（或 `With Skin` 均可，重定向器会自动提取骨骼与动画）
- **Frames per Second**：`30`
- **In Place**：移动类动作（`run`）建议勾选（就算忘勾，脚本也会自动去除水平位移漂移）

---

## 12 个标准动作文件命名对照表

| 放入本目录的文件名 | 对应游戏动作 | Mixamo 推荐搜索关键词 |
| :--- | :--- | :--- |
| `idle.fbx` | 持剑武侠待机 | `Sword And Shield Idle` / `Great Sword Idle` |
| `run.fbx` | 持剑疾奔 | `Sword And Shield Run` / `Great Sword Run`（勾选 In Place） |
| `atk_1.fbx` | 轻击一段（横斩） | `Sword And Shield Slash` |
| `atk_2.fbx` | 轻击二段（反撩） | `Outward Slash` / `Sword And Shield Slash (2)` |
| `atk_3.fbx` | 轻击三段（旋风重劈） | `Great Sword Slash` / `Spinning Slash` |
| `guard.fbx` | 举剑格挡待机 | `Sword And Shield Block Idle` |
| `parry.fbx` | 瞬举弹反震刀 | `Sword And Shield Block` |
| `dodge.fbx` | 轻功闪避冲刺 | `Sprinting Forward Roll` / `Sword And Shield Slide` |
| `skill_q.fbx` | Q · 墨痕剑气 | `Great Sword High Spin Attack` / `Sword And Shield Attack` |
| `skill_e.fbx` | E · 腾空墨爆 | `Great Sword Jump Attack` / `Sword And Shield Jump Attack` |
| `stagger.fbx` | 受击破防硬直 | `Sword And Shield Impact` |
| `death.fbx` | 倒地死亡 | `Sword And Shield Death` |

> **提示**：也支持 `.glb` / `.gltf` 同名文件（如 `atk_1.glb`）。放完文件后切回 Godot 编辑器等待 2 秒自动导入完成，按 `F5` 即可看到实机 Mixamo 专业武侠动捕效果！
