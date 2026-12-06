# Surge Pipe — 三通双支供流交班台（gsb_solo_483_2）

同一根已按原台封存的合格出管，接一只同时向短支（一程 1 钟）、长支（一程 2 钟）
供流的三通。干管导纳 1，两支导纳各从 {1/4, 1/2, 3/4, 1} 中锁定一套；两支末帽
压力反射系数均为 +1/2。

## 启动

```bash
# 项目根（本目录）
python3 -m http.server 8000
```

- 原普通页（原页、原实钟、前四钟送 1、等至 13、Seal/Save/Reopen、单支回管）：
  <http://localhost:8000/index.html>
  （页顶有 “Three-way tee bench 三通 →” 入口；可直接 Open `records/original-sealed-run.json`）
- 三通工作台（结论横幅、16 组合 Pareto 表、21 钟实波程与图、检查点证据、
  留单渲染、两只夹台收件）：<http://localhost:8000/tee.html>
- 交班留单（人读）：`records/tee-order-sheet.md`
- 机器数据包：`records/handover.json`、`records/combo-enumeration.json`、
  `records/tee-run-final.json`、`records/tee-checkpoint.json`

## 本次采用

- 锁定组合：**短支 Y = 1，长支 Y = 1**（Pareto 非支配；干管返回峰 |bM| = 0.6343
  为 16 组合最小；较弱的短支吸收能量 2.7426 ≥ 2.5，长支 4.5038）。
- 21 钟两支末实压均在 [3, 6.35]：短支 [3.640, 5.500]，长支 [3.389, 6.000]。
- 收紧重验（短 ≤ 5.90、长 ≤ 6.10）通过；这是三套基础合规组合中唯一满足
  长支 6.10 的组合。被 (1,0.75) 支配的 (0.75,0.75) 已按规弃用；
  (1,0.75) 作为“较弱支能量更大但长峰 6.231 > 6.10”的折中代价留单。
- 钟 6 短支首次满两程回到三通（aS=+0.5）后保存 `records/tee-checkpoint.json`，
  由新进程 `tools/tee-shift.mjs continue` 重开校验源指纹与导纳锁后续走钟 7–21。
- 两只夹台对同一次发件 `SEND-LB-483-L-21CLK` 独立核收：
  JC-483-A 实读启动标第 8 钟，窗口 (8,9)=(6.000,6.000) → accepted；
  JC-483-B 启动标第 9 钟，窗口 (9,10)=(6.000,4.167) → pending-supplement（待补）；
  首个不够 5.8 的实际钟均为第 10 钟。

## 复跑（Node ≥ 22，无第三方依赖）

```bash
node tools/tee-shift.mjs source       # 原空管+硬帽：step 1×4、step 0×9、seal
node tools/tee-shift.mjs enumerate    # 16 组合指标 + Pareto
node tools/tee-shift.mjs checkpoint   # 实走到钟 6 首次回波并存检查点
node tools/tee-shift.mjs continue    # 新进程重开，走完 21 钟
node tools/tee-shift.mjs clamps       # 两只夹台独立收件
node tools/tee-shift.mjs sheet        # handover.json + tee-order-sheet.md
# 或一条命令（continue 以子进程执行，保留真实保存/重开边界）：
node tools/tee-shift.mjs all

node --test test/surge.test.mjs test/tee.test.mjs   # 40 tests
```

## 代码地图

- `src/stock.mjs` / `src/wave.mjs` / `src/bench.mjs` / `src/archive.mjs` /
  `src/return.mjs` / `src/record.mjs` / `src/app.mjs`：原有 Surge Pipe 实验台，
  行为与 30 个原测试保持不变。
- `src/tee.mjs`：三通散射方程、21 钟走钟、能量/合规指标、16 组合与 Pareto、
  检查点编解码与续走。
- `src/clamp.mjs`：两只独立夹台的启动标实读与 5.8 双钟核收规则。
- `src/tee-app.mjs` + `tee.html` + `tee.css`：三通工作台页面
  （浏览器内组合试走明确标注为预演，不计实钟）。
- `tools/tee-shift.mjs`：上述全部产物的编排器。
- `test/tee.test.mjs`：三通不变量、延时回程、能量/Pareto、检查点位级等价、
  夹台结论与落盘产物一致性。
