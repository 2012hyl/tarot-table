# 牌面资源目录（真实卡图投放处）

程序启动时会自动加载本目录下、与牌 id 同名的图片作为牌面；
文件缺失或加载失败时，自动回退到程序化占位（不影响运行）。

## 本批演示 4 张牌（文件名 = 牌 id）

| 牌 id | 文件名 | 对应牌 |
|---|---|---|
| `card-fool` | `card-fool.jpg` | The Fool（大阿卡纳 0） |
| `card-moon` | `card-moon.jpg` | The Moon（大阿卡纳 18） |
| `card-ace-cups` | `card-ace-cups.jpg` | Ace of Cups（圣杯 A） |
| `card-knight-wands` | `card-knight-wands.jpg` | Knight of Wands（权杖骑士） |

## 怎么投放（把真实图放进来）

1. 从公版来源下载上述 4 张牌的图（竖版、约 7:12 比例最佳），
   重命名为上表文件名，放入本目录。
2. 保存后刷新页面即可生效（无需改代码）。

> 注意：id 来自 `src/tarot/demoDeck.ts`，若你改牌组，需同步改这里。

## 推荐来源与许可（来源台账）

- **Wikimedia Commons**（首选，法律最干净）：
  - 在 Commons 搜索 `RWS Tarot 0 Fool` / `RWS Tarot 18 Moon` /
    `RWS Tarot Ace of Cups` / `RWS Tarot Knight of Wands`，
    或浏览分类 `Category:Rider-Waite tarot deck`。
  - 许可：Public Domain（Pamela Colman Smith 1909 年作品，作者 1951 年去世，全球公版）。
- **GitHub**（备选，请自查 LICENSE）：
  - `OrionJDev/the-arcana`（全 78 张）
  - `krates98/tarotcardapi`（高清图 API）

## 合规提醒

RWS 1909 牌面为公版，但「Rider-Waite」名称与 US Games 的上色/修复版
可能有商标/版权。生产环境请：只用原扫描、不用其名称做品牌、保留来源台账。
