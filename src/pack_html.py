import os

ROOT = r"D:\AIworkspace\墨刀"
SRC = os.path.join(ROOT, "src")
OUT = os.path.join(ROOT, "墨隐3D.html")

JS_FILES = [
    "three_r187.min.js",
    "01_config_world_math.js",
    "02_textures_shaders.js",
    "03_world_builder.js",
    "04b_player_model_data.js",
    "04_characters_vfx.js",
    "05_audio.js",
    "06_game_engine.js",
]

HTML_HEAD = r"""<!DOCTYPE html>
<!-- 《墨隐 · 寒鸦寨 3D》纯代码 Three.js 水墨 3D 动作游戏（内含 three.js r187 MIT License） -->
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>墨隐 · 寒鸦寨 3D</title>
<style>
:root{
  --ink:#16161a;
  --paper:#ece4d0;
  --red:#9c1e16;
  --ochre:#967232;
  --font:"STXingkai","STKaiti","KaiTi","Kaiti SC","楷体","FangSong","Noto Serif CJK SC","SimSun",serif;
}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:100%;height:100%;overflow:hidden;background:#ece4d0;font-family:var(--font);color:var(--ink);user-select:none;-webkit-user-select:none}
#cv{position:fixed;inset:0;display:block;cursor:crosshair}
#fx{position:fixed;inset:0;pointer-events:none}
.hidden{display:none!important}
kbd{font-family:var(--font);border:1.5px solid var(--ink);border-radius:3px;padding:0 5px;background:rgba(236,228,208,.82);font-size:.88em}

#hud{position:fixed;inset:0;pointer-events:none}
#tl{position:absolute;left:0;top:0;width:clamp(240px,25vw,330px);padding:16px 18px 28px;background:radial-gradient(ellipse at 32% 40%,rgba(236,228,208,.86) 0%,rgba(236,228,208,.58) 46%,rgba(236,228,208,0) 76%)}
.bar{display:flex;align-items:center;gap:7px;margin-bottom:7px}
.bar .lab{font-size:16px;width:36px;letter-spacing:1px;text-shadow:0 0 2px var(--paper),0 0 6px var(--paper)}
.bar .track{flex:1;height:14px;background:rgba(22,22,26,.18);clip-path:polygon(0 25%,1.5% 0,98.5% 12%,100% 55%,98% 100%,2% 88%)}
.bar .track i{display:block;height:100%;width:100%;transition:width .1s linear}
.bar.hp i{background:linear-gradient(90deg,#6c130d,#bf281e)}
.bar.hp i.low{animation:blink .48s infinite alternate}
.bar.st i{background:linear-gradient(90deg,#202127,#5b5e66)}
.bar.st i.low{background:linear-gradient(90deg,#8e1b14,#c9544a)}
.bar b{font-size:14px;min-width:36px;text-align:right;font-weight:normal}
#skills{display:flex;gap:12px;margin:10px 0 16px}
.sk{--cd:0;position:relative;width:50px;height:50px;border-radius:50%;border:2.5px solid var(--ink);background:rgba(236,228,208,.86);display:flex;align-items:center;justify-content:center;box-shadow:2px 3px 0 rgba(22,22,26,.28)}
.sk span{font-size:24px}
.sk em{position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);font-style:normal;font-size:11px;background:var(--ink);color:var(--paper);border-radius:3px;padding:0 5px;z-index:2}
.sk small{position:absolute;top:56px;left:50%;transform:translateX(-50%);font-size:11.5px;white-space:nowrap;opacity:.85;text-shadow:0 0 4px var(--paper)}
.sk::after{content:"";position:absolute;inset:0;border-radius:50%;background:conic-gradient(rgba(22,22,26,.72) calc(var(--cd)*1turn),transparent 0)}
.sk.ready{box-shadow:2px 3px 0 rgba(156,30,22,.65)}
.sk.empty{opacity:.45}
.sk b{position:absolute;right:-6px;top:-6px;background:var(--red);color:var(--paper);border-radius:50%;width:20px;height:20px;font-size:13px;display:flex;align-items:center;justify-content:center;font-weight:normal;z-index:2}

#tc{position:absolute;left:50%;top:0;transform:translateX(-50%);text-align:center;width:clamp(280px,36vw,440px);padding:12px 16px 12px;background:radial-gradient(ellipse at 50% 40%,rgba(236,228,208,.82) 0%,rgba(236,228,208,.52) 45%,rgba(236,228,208,0) 74%)}
#obj{font-size:20px;letter-spacing:2px;text-shadow:0 0 5px var(--paper),0 0 2px var(--paper)}
#strip{position:relative;display:flex;margin:7px auto 0;width:min(340px,32vw);height:22px;border-bottom:2px solid rgba(22,22,26,.6)}
#strip .seg{flex:1;font-style:normal;font-size:13px;opacity:.5;border-left:1px solid rgba(22,22,26,.5);padding-left:4px;text-align:left}
#strip .seg.on{opacity:1;font-weight:bold}
#mark{position:absolute;bottom:-3px;width:0;height:0;border:6px solid transparent;border-bottom-color:var(--red);transform:translateX(-6px)}
#fog{margin-top:6px;font-size:16px;color:#3a3a40;text-shadow:0 0 3px var(--paper)}
#fog.warn{color:var(--red);animation:blink .4s infinite alternate}
#lockBadge{display:inline-block;margin-top:6px;font-size:14px;color:var(--paper);background:rgba(156,30,22,.88);padding:2px 10px;letter-spacing:2px}

#tr{position:absolute;right:20px;top:16px;text-align:right}
#bag{background:rgba(236,228,208,.68);border:1.5px solid rgba(22,22,26,.55);padding:7px 12px 9px;min-width:162px;box-shadow:3px 4px 0 rgba(22,22,26,.18)}
#bag .t{font-size:15px;opacity:.75;letter-spacing:3px}
#coins{font-size:20px;margin:2px 0 4px}
#items{display:flex;flex-direction:column;gap:3px;align-items:flex-end}
.it{font-size:14px;display:flex;align-items:center;gap:5px}
.it b{display:inline-flex;width:20px;height:20px;border:1.5px solid var(--ink);align-items:center;justify-content:center;font-size:12px;font-weight:normal;background:rgba(236,228,208,.92)}
#camTag{margin-top:8px;font-size:13px;background:rgba(22,22,26,.76);color:var(--paper);padding:3px 9px;display:inline-block;letter-spacing:1px}

#boss{position:absolute;left:50%;bottom:38px;transform:translateX(-50%);width:min(640px,58vw);text-align:center}
#bossName{font-size:23px;letter-spacing:4px;text-shadow:0 0 6px var(--paper),0 0 2px var(--paper)}
#boss .track{height:14px;background:rgba(22,22,26,.22);margin-top:4px;clip-path:polygon(0 25%,1% 0,99% 10%,100% 60%,99% 100%,1% 90%)}
#bossFill{display:block;height:100%;background:linear-gradient(90deg,#5a100c,#b8241c);transition:width .14s linear}
#boss.p2 #bossFill{background:linear-gradient(90deg,#2a090f,#9e1b14)}
#boss .poise{height:6px;margin-top:3px;background:rgba(22,22,26,.18)}
#poiseFill{display:block;height:100%;background:var(--ochre)}
#boss.broken #bossName::after{content:" · 破绽";color:var(--red)}

#prompt{position:absolute;left:50%;bottom:118px;transform:translateX(-50%);font-size:20px;background:rgba(236,228,208,.9);border:1.5px solid var(--ink);padding:4px 18px;letter-spacing:1px;white-space:nowrap;box-shadow:3px 4px 0 rgba(22,22,26,.25)}
#banner{position:absolute;left:50%;top:22%;transform:translateX(-50%);text-align:center;opacity:0;white-space:nowrap}
#banner.go{animation:bn 2.1s forwards}
#bnMain{font-size:68px;letter-spacing:14px;padding-left:14px;text-shadow:0 0 14px var(--paper),0 0 4px var(--paper)}
#bnSub{font-size:22px;letter-spacing:6px;margin-top:2px;opacity:.88;text-shadow:0 0 5px var(--paper)}
#banner.boss #bnMain{color:var(--red)}
#hint{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);font-size:13.5px;opacity:.85;white-space:nowrap;background:rgba(236,228,208,.72);padding:3px 14px;border-radius:3px}

@keyframes bn{0%{opacity:0;transform:translateX(-50%) scale(1.18)}14%{opacity:1;transform:translateX(-50%) scale(1)}76%{opacity:1}100%{opacity:0}}
@keyframes blink{from{opacity:1}to{opacity:.42}}

.screen{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}
#title{justify-content:flex-start;padding-left:7vw;background:linear-gradient(90deg,rgba(236,228,208,.82) 0%,rgba(236,228,208,.48) 38%,rgba(236,228,208,0) 68%)}
.tbox{max-width:540px}
.tt{display:flex;align-items:flex-start;gap:14px}
h1{font-size:136px;line-height:1;font-weight:normal;letter-spacing:10px;text-shadow:0 0 8px rgba(236,228,208,.96),0 0 20px rgba(236,228,208,.95)}
.seal{background:var(--red);color:var(--paper);font-size:22px;padding:9px 7px;letter-spacing:4px;writing-mode:vertical-rl;margin-top:12px;box-shadow:3px 4px 0 rgba(22,22,26,.35)}
.sub{font-size:21px;letter-spacing:4px;margin:10px 0 18px;display:inline-block;background:rgba(236,228,208,.82);padding:5px 14px 5px 10px;border-left:4px solid var(--ink)}
.keys{display:grid;grid-template-columns:1fr 1fr;gap:6px 20px;font-size:16px;background:rgba(236,228,208,.74);border:1.5px solid rgba(22,22,26,.55);padding:12px 16px}
.rule{font-size:15.5px;margin:14px 0 18px;line-height:1.62;background:rgba(236,228,208,.72);border-left:3.5px solid var(--red);padding:8px 12px}
button{font-family:var(--font);font-size:25px;letter-spacing:8px;padding:9px 32px 9px 40px;background:var(--red);color:var(--paper);border:none;cursor:pointer;box-shadow:3px 4px 0 rgba(22,22,26,.52);transition:transform .08s}
button:hover{filter:brightness(1.14);transform:translateY(-1px)}
button.ghost{background:rgba(236,228,208,.88);color:var(--ink);border:2px solid var(--ink)}
#record{margin-top:14px;font-size:14px;display:block;width:fit-content;background:rgba(236,228,208,.84);padding:3px 10px}
#record:empty{display:none}
#pause,#result{background:rgba(236,228,208,.56);backdrop-filter:blur(3px)}
.card{background:rgba(236,228,208,.96);border:2.5px solid var(--ink);padding:26px 40px 30px;min-width:480px;max-width:660px;box-shadow:6px 8px 0 rgba(22,22,26,.35);text-align:center}
.card h2{font-size:60px;font-weight:normal;letter-spacing:12px;padding-left:12px}
.card h2.dead{color:var(--red)}
.card .rs{font-size:21px;margin:4px 0 16px;letter-spacing:2px}
#resStats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px 18px;margin-bottom:14px;text-align:left}
#resStats div{border-bottom:1px dashed rgba(22,22,26,.4);display:flex;justify-content:space-between;font-size:17px;padding-bottom:2px}
#resStats span{opacity:.72}
#resStats b{font-weight:normal}
#resLoot{max-height:170px;overflow:auto;text-align:left;font-size:15px;margin-bottom:18px;border-top:1.5px solid rgba(22,22,26,.5);padding-top:8px}
.lg{display:flex;gap:10px;padding:2px 0}
.lg span{flex:0 0 46px;opacity:.68}
.lg em{font-style:normal}
.btns{display:flex;gap:16px;justify-content:center}
</style>
</head>
<body>
<canvas id="cv"></canvas>
<canvas id="fx"></canvas>

<div id="hud" class="hidden">
  <div id="tl">
    <div class="bar hp"><span class="lab">气血</span><div class="track"><i id="hpFill"></i></div><b id="hpTxt">100</b></div>
    <div class="bar st"><span class="lab">精力</span><div class="track"><i id="stFill"></i></div><b id="stTxt">100</b></div>
    <div id="skills">
      <div class="sk ready" id="skQ"><span>痕</span><em>Q</em><small>墨痕剑气</small></div>
      <div class="sk ready" id="skE"><span>爆</span><em>E</em><small>墨爆</small></div>
      <div class="sk" id="skR"><span>丹</span><em>R</em><small>回气丹</small><b id="pillN">1</b></div>
    </div>
  </div>
  <div id="tc">
    <div id="obj"></div>
    <div id="strip"><i class="seg">竹林</i><i class="seg">山道</i><i class="seg">货栈</i><i class="seg">殿前</i><b id="mark"></b></div>
    <div id="fog" class="hidden"></div>
    <div id="lockBadge" class="hidden"></div>
  </div>
  <div id="tr">
    <div id="bag"><div class="t">行囊</div><div id="coins">铜钱 0</div><div id="items"></div></div>
    <div id="camTag">越肩3D视角 (C切换)</div>
  </div>
  <div id="boss" class="hidden">
    <div id="bossName"></div>
    <div class="track"><i id="bossFill"></i></div>
    <div class="poise"><i id="poiseFill"></i></div>
  </div>
  <div id="prompt" class="hidden"></div>
  <div id="banner"><div id="bnMain"></div><div id="bnSub"></div></div>
  <div id="hint">WASD 移动 · 鼠标旋转视角 · 左键三连 · 右键防御/瞬举弹反 · 空格闪避 · Tab/中键 锁敌 · C 切视角 · Q 剑气 · E 墨爆 · F 搜刮 · R 服丹</div>
</div>

<div id="title" class="screen">
  <div class="tbox">
    <div class="tt"><h1>墨隐</h1><div class="seal">寒鸦寨 3D</div></div>
    <p class="sub">水墨 3D 动作撤离 · 夜入寒鸦寨 · 夺墨宝 · 全身而退</p>
    <div class="keys">
      <div><kbd>W A S D</kbd> 相对视角移动</div>
      <div><kbd>鼠标</kbd> 自由 3D 环绕视角</div>
      <div><kbd>左键</kbd> 墨剑三连斩</div>
      <div><kbd>右键</kbd> 防御 · 瞬举弹反</div>
      <div><kbd>空格</kbd> 墨影闪避（无敌帧）</div>
      <div><kbd>Tab</kbd>/<kbd>中键</kbd> 战斗锁敌</div>
      <div><kbd>Q</kbd> 墨痕剑气 · <kbd>E</kbd> 墨爆</div>
      <div><kbd>F</kbd> 按住搜刮 · <kbd>R</kbd> 回气丹</div>
      <div><kbd>C</kbd> 越肩 / 高空视角切换</div>
      <div><kbd>Esc</kbd> 暂停 · <kbd>M</kbd> 静音</div>
    </div>
    <p class="rule">攻击、闪避、防御皆耗精力，精力耗尽则破防；瞬举右键可弹反兵刃与反弹弩箭。<br>身死则行囊尽失；清剿两重墨障伏兵、诛灭寨主厉青崖，踏入八卦撤离阵方为所得。</p>
    <button id="btnStart">入寨</button>
    <div id="record"></div>
  </div>
</div>

<div id="pause" class="screen hidden">
  <div class="card">
    <h2>暂歇</h2>
    <p class="rs">调息片刻，再战寒鸦寨</p>
    <div class="btns"><button id="btnResume">继续</button><button id="btnRestart" class="ghost">重来</button></div>
  </div>
</div>

<div id="result" class="screen hidden">
  <div class="card">
    <h2 id="resTitle"></h2>
    <p class="rs" id="resSub"></p>
    <div id="resStats"></div>
    <div id="resLoot"></div>
    <div class="btns"><button id="btnAgain">再入寒鸦寨</button></div>
  </div>
</div>

<script>
"""

HTML_TAIL = "\n</script>\n</body>\n</html>\n"

chunks = [HTML_HEAD]
for fname in JS_FILES:
    fp = os.path.join(SRC, fname)
    with open(fp, "r", encoding="utf-8") as f:
        chunks.append(f"\n/* === {fname} === */\n")
        chunks.append(f.read())
chunks.append(HTML_TAIL)

final_html = "".join(chunks)
with open(OUT, "w", encoding="utf-8") as f:
    f.write(final_html)

print(f"PACKED OK -> {OUT} ({len(final_html):,} chars, {len(final_html)/1024:.1f} KB)")
