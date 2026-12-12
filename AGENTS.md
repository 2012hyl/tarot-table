# AGENTS.md

本文件是给 AI 协作者的项目规则。开工前先读，和代码冲突时以本文件为准。

## 一、动手的边界（最重要）

| 用户的话 | 你要做什么 |
|---|---|
| 「你觉得呢」「你想想」「感觉…」「要不要」「这样好吗」 | **只回答、只给方案，不动手**。不新建文件、不改提示词、不推送。 |
| 「改」「做」「上」「就按这个来」「定了」「可以」 | 才动手改文件、改提示词、提交推送。 |
| 明确的 bug（报错、坏掉、点了没反应、白屏） | 不用等令，直接修，修完用一句话汇报。 |

判断标准：**改动的是「东西坏了」还是「东西还能用但想更好」**。
前者是 bug，直接修；后者是新功能/调性调整，先说方案、等明确指令。

非代码的调整（提示词、文案、配色、交互手感）一律按「新功能」处理，**没有明确指令不改**。

## 二、改含中文的源码，只用 write / edit 工具

不要用 PowerShell 的 `Get-Content | Set-Content` 往返改文件——本机默认编码会把 UTF-8 中文写成 GBK 乱码，2026-12-11 因此让 Cloudflare Pages 构建失败过一次（commit `301b8c1`）。

## 三、上线链路

- 仓库 `2012hyl/tarot-table` → Cloudflare Pages 项目 `tarot-table`，push 到 `main` 自动构建。
- 线上地址：https://tarot-table-8u5.pages.dev （`tarot-table.pages.dev` 已被他人占用）。
- 本机 `github.com` / `pages.dev` / `api.cloudflare.com` 都要走代理 `http://127.0.0.1:7897`。
- 构建状态：`npx wrangler@3 pages deployment list --project-name tarot-table`。
- 本地自检顺序：`npx tsc --noEmit` → `npm run build` → `npx wrangler@3 pages functions build --outfile <tmp>`。

## 四、结构约定

- `src/` 前端（React + Zustand + PixiJS），`functions/api/` 是 Pages Functions 后端。
- 解读走服务端：`DEEPSEEK_API_KEY` 只在 Pages 环境变量里，前端拿不到。
- 防刷：同源白名单 + HMAC 令牌（20 分钟）+ D1 计数（同 IP 10 分钟 6 次 / 每天 30 次 / 全站每天 600 次），见 `functions/api/_lib.ts`。
- 牌面与流程的「仪式感」是产品核心：点烛 → 所问（含替谁）→ 洗牌 → 切牌 → 转向 → 抽三张 → 解读。
