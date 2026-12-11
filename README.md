# 墨隐 · 寒鸦寨（MoYin: Hanyazhai）

> **中国传统水墨武侠风格「搜打撤 + 弹反破韧」3D 动作游戏**  
> 本仓库收录项目完整工程代码、着色器、Blender 程序化资产脚本、**项目说明书**与**完整场景美术需求管线**。

![《墨隐 · 寒鸦寨》全区场景概念美术](docs/art_pipeline/concepts/hanyazhai_scene_concept.jpg)

---

## 一、项目简介

**《墨隐 · 寒鸦寨》**围绕「**宣纸水墨美学 × 硬核冷兵器精力博弈 × 四区递进搜打撤**」构建：
- **主角潜入**：墨门隐客「墨隐客」孤身夜入西南凶险山寨「寒鸦寨」，自竹林外围涉溪而上，突破两重「墨障封门」，于演武殿前决战二阶段魔道宗师 **「寒鸦寨主 · 厉青崖」**。
- **战斗与爽点**：轻重三连斩、蓄力重击、瞬举右键「弹反」（零伤回精、大幅削减 Boss 架势韧性、**反弹敌方弩箭**）、闪避无敌帧与「墨痕剑气 / 墨爆」双技能。
- **搜刮与撤离**：全图散布青釉陶罐、朱漆木箱、藏书架与殿前「寨主宝匣」；击杀寨主后触发 **90 秒浓墨毒雾倒计时**，需赶赴东侧「八卦撤离阵」稳守 3 秒方能带出全部铜钱与墨宝。

---

## 二、快速上手与仓库结构

| 目录 / 文件 | 说明 |
| :--- | :--- |
| [墨隐.html](墨隐.html) | 单文件离线可玩版（含目标状态面板、`B` 键行囊、蓄力重击与敌招预警） |
| [墨隐3D.html](墨隐3D.html) | 模块化 Web 3D 构建产物（由 `src/pack_html.py` 打包） |
| [src/](src/) | Three.js r187 模块化源码（地形高度场、水墨 PBR GLSL、52 骨骼主角数据、AI 与 WebAudio） |
| [godot_moyin/](godot_moyin/) | **Godot 4.7.2 (Forward+)** 原生 3D 工程（独立物理碰撞、Mixamo 重定向、三套自定义水墨 Shader 与离线合成音效） |
| [blender/scripts/](blender/scripts/) | Blender 5.3 自动化水墨节点、4 区场景与 5 角色生成脚本 |
| [docs/00_项目说明书.md](docs/00_项目说明书.md) | **完整项目说明书**（核心机制、双端数值对照、架构拆解与运行指南） |
| [docs/art_pipeline/](docs/art_pipeline/) | **完整场景美术需求管线（v3）**（世界观与镇音寺设定、三大场景+短竹林小道地图路线、40 项核心构件、游戏 CG 全视角图与古风游戏大地图需求） |

---

## 三、完整文档与美术需求管线导航

### 项目与核心规格
- **[项目说明书（DOC-00）](docs/00_项目说明书.md)** — 项目全景、玩法机制、多端架构与本地构建/运行指南
- **[3D 动作游戏改造计划（DOC-01）](docs/01_3D动作游戏改造计划.md)** — 从俯视角原型升级真 3D 动作游戏的规划基线
- **[3D 动作与音效需求规格书（DOC-02）](docs/02_音效与动作需求规格书.md)** — 5 大角色 60fps 骨骼动作帧窗与 35+ 武侠音效规范
- **[Godot 战斗音效与粒子打击感清单](godot_moyin/docs/战斗音效与粒子打击感优化清单.md)** — Hitstop、震屏、FOV 冲击、墨迹对象池与合成音频清单

### 场景美术需求管线（v3 · 三大主场景 + 过渡竹林小道 → 镇音寺）
- **[美术需求管线总览与标准规范（ART-00）](docs/art_pipeline/00_美术需求管线总览与标准规范.md)** — G0–G6 门禁流程（含古风大地图与游戏 CG 全视角图包）、命名规范与性能预算
- **[世界观背景与美术设定书（ART-01）](docs/art_pipeline/01_世界观背景与美术设定.md)** — 寒鸦岭与百年古刹「镇音寺」背景故事、「五色墨韵」权威色板与光影剧本
- **[场景地图与路线需求规格书（ART-02）](docs/art_pipeline/02_场景地图与路线需求规格.md)** — `196m × 56m` 三大主场景（竹林 / 山寨大营 / 镇音寺）+ 短竹林小道共 10 节点拓扑、主/支路线与相机净空
- **[场景核心物体与构件清单（ART-03）](docs/art_pipeline/03_场景核心物体与构件清单.md)** — 40 项地形植被、小营地、山寨建筑、镇音古刹、机关交互与叙事道具规格
- **[美术需求跟踪表与工单模板（ART-04）](docs/art_pipeline/04_美术需求跟踪表与工单模板.md)** — 当前排期看板、[标准工单模板](docs/art_pipeline/templates/art_requirement_ticket_template.md)及全部 6 份正式需求单：
  - [REQ-SCN-01 地图动线](docs/art_pipeline/requirements/REQ-SCN-01_场景地图与动线关卡需求.md) · [REQ-SCN-02 核心构件](docs/art_pipeline/requirements/REQ-SCN-02_三大场景核心建筑与环境构件需求.md) · [REQ-SCN-03 机关交互](docs/art_pipeline/requirements/REQ-SCN-03_机关交互与搜刮撤离资产需求.md) · [REQ-SCN-04 材质光影](docs/art_pipeline/requirements/REQ-SCN-04_水墨场景材质光影与氛围特效需求.md) · **[REQ-SCN-05 游戏CG全视角图](docs/art_pipeline/requirements/REQ-SCN-05_游戏CG级场景全视角图需求.md)** · **[REQ-SCN-06 古风场景大地图](docs/art_pipeline/requirements/REQ-SCN-06_古风游戏场景大地图绘制需求.md)**

---

## 四、运行与构建

- **浏览器试玩**：直接双击打开 `墨隐.html` 或 `墨隐3D.html`（或在根目录执行 `py -3.13 -m http.server 8080`）。
- **重新打包 `墨隐3D.html`**：
  ```powershell
  py -3.13 src/pack_html.py
  ```
- **Godot 原生工程**：使用 Godot `4.7.2` 打开 `godot_moyin/project.godot`。

> **资产轻量化提示**：遵循仓库管理规范，本地既有大型二进制美术资产（`art/`、`blender/*.blend*` / `*.glb` / `renders/`、`godot_moyin/assets/models/`）已由 `.gitignore` 排除，仅保留代码、脚本、完整需求管线文档及代表性场景概念美术。
