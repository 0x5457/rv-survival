# Pixelcore 美术烤制源（全部代码绘制，无图片生成）

游戏里的 `src/render/assets/env_dusk.png`、`env_night.png`、`rv_plate.png` 是用
[pixelcore](https://github.com/xikhar/pixelcore) WebGL2 像素引擎写的两个场景脚本烤出来的（逐像素、调色板量化、
Bayer 抖动、真实 2D 光照/阴影/遮蔽，没有调用任何图片生成模型）。`crew_he.png` / `crew_zhou.png` 取自
`nb3-pixel-character-craft`（pixel-barista 的 CC0 侧视 chibi 示范作品）的 4 帧行走精灵图（3×3 像素块无损降采样 +
色键透明化）。

## 重新烤制

```bash
npx skills add https://github.com/xikhar/pixelcore --skill pixelcore
node .agents/skills/pixelcore/scripts/new-project.mjs pixel_art --size 640x360 --force
cp tools/art/env_plate.js pixel_art/main.js
cp tools/art/rv_plate.js pixel_art/rv.js
cd pixel_art && PX_PORT=8099 CHROME=/usr/sbin/chromium node ../.agents/skills/pixelcore/scripts/serve.mjs --port 8099 --detach
PX_PORT=8099 CHROME=/usr/sbin/chromium node ../.agents/skills/pixelcore/scripts/shot.mjs 'index.html?plate=env' --out ../tmp-env-dusk.png --t 0 --strict
PX_PORT=8099 CHROME=/usr/sbin/chromium node ../.agents/skills/pixelcore/scripts/shot.mjs 'index.html?plate=env&night=1' --out ../tmp-env-night.png --t 0 --strict
PX_PORT=8099 CHROME=/usr/sbin/chromium node ../.agents/skills/pixelcore/scripts/shot.mjs 'index.html?plate=rv' --out ../tmp-rv-raw.png --t 0 --strict
# rv 原图是纯 #FF00FF 底：把洋红像素 alpha 置 0 得到 rv_plate.png（RGBA）
```

`env_plate.js` 与 `rv_plate.js` 里分别是黄昏/寒夜公路远景、以及剖面房车（车壳 + 木墙车厢内景，128..512 ×
106..234 为车内区域，对应游戏内 12×4 格）。改完脚本重新截图即可迭代画面。
