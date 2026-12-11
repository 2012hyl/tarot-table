# 深夜塔罗 · 桌面（Night Tarot Table）

M0/M1 第一批前端工程地基：可运行的「数字塔罗牌桌面」垂直切片。

## 技术栈

React 18 · TypeScript · Vite · Zustand · PixiJS v8

## 运行

```bash
npm install
npm run dev        # 开发：http://localhost:5173（已开启 host，可手机同网访问）
npm run build      # 类型检查 + 产物构建
npm run preview    # 预览构建产物
npm run typecheck  # 仅类型检查
```

移动端实测：用手机浏览器打开电脑局域网 IP 的 5173 端口（同一 Wi-Fi）。

## 本批已实现

- Vite + React + TS 工程骨架；Zustand 状态桥；PixiJS v8 场景
- TarotTable：丝绒桌面（烛光 / 月银边缘光 / 暗角 / 纸张噪点，全部预烘焙纹理）
- 程序化牌背 + 程序化牌面占位（四花色纹章），无外部素材
- 4 张演示牌堆：按住最上层 → 拖起 → 松手
  - 拖得远/快 → 滑向揭示位 → 自动翻面（揭示）
  - 拖得近/慢 → 弹簧回堆
- TarotCard 物理：跟手 → 惯性 → 弹簧落定；拖拽倾角；悬停抬升；翻牌动画
- 层级管理（sortableChildren + zIndex）
- 移动端响应式（竖屏优先，DPR ≤ 2，safe-area）
- 单向同步：Pixi 只在状态转变时写 store，React 永不进入 60fps 路径
- 帧率埋点（自适应质量系统的数据源，本批仅上报）
- PC/宽屏适配：竖屏（移动端）牌堆在下、揭示在上；宽屏（≥4:3）牌堆与揭示位围绕中心对称展开
  成虚拟「桌面」，超宽屏用 min(宽/2, 高×0.85) 封顶、两侧留丝绒留白；卡片以高度为基准放大；
  悬停牌堆烛光渐亮（光引式回应）；拖拽时抓取光标（grab → grabbing）
- Vite watch 忽略编辑器临时文件（.tmp / .tmpdir），避免 Windows 下 chokidar EBUSY 崩溃

## 架构约定（后续批次必须遵守）

- React 只负责 DOM/UI/状态；Pixi 只负责牌与桌面；Zustand 是唯一桥梁
- 禁止逐帧同步状态到 React；禁止在帧循环内分配对象
- 禁止引入通用物理引擎（Matter/Cannon/Rapier 等）
- 牌是唯一视觉焦点：背景亮度恒低于牌面

## 解读后端（Cloudflare Pages Functions）

`functions/api/reading.ts` → `POST /api/reading`，三张牌揭晓后由前端调用。

- 密钥只存在 Pages 项目的环境变量里（`DEEPSEEK_API_KEY`，secret_text），浏览器拿不到
- 可选变量：`DEEPSEEK_MODEL`（默认 `deepseek-chat`）、`DEEPSEEK_BASE`（默认 `https://api.deepseek.com`）
- 请求体：`{ question, cards: [{ name, orientation: '正位'|'逆位', position }], forWhom: 'self'|'other' }`
- 返回：`{ ok: true, text }` 或 `{ ok: false, error }`
- 本地联调没有 Functions，需要先 `npm run build`，再 `npx wrangler pages dev dist` 并把 key 放进 `.dev.vars`

线上：https://tarot-table-8u5.pages.dev （GitHub Pages 上的 `tarot-table` 站是纯静态镜像，没有后端）
