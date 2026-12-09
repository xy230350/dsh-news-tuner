# dsh-news-tuner

**不用注册、不上传：5 个滑块轻松调节，拖一下列表立刻重排。**

装在 DeepSeek Harness 里，位置在 **设置 → 新闻偏好**。

## 它是什么

给你的新闻加一根手。

- 五个类别：**钱 / 活 / 用 / 当地速报 / 出行**，各一根 0–3 的滑块（1.0 是中性）；
- 拖一下就看见：左边的榜**当场重排**，不重新抓、不等模型、不发请求——重排是在你本机对这一整天的候选池算的；
- 填「我所在的地方」，当地新闻只认你写的地名；学生身份额外认本校/校园；
- 屏蔽词、屏蔽来源，不想看的直接消失；
- 数据都在本地：`~/.dsh-news-tuner/`（偏好 `偏好.json`、结果 `data/YYYY-MM-DD.json`）。**你的偏好和阅读记录不会上传**；抓取时会向新闻站点发普通 HTTPS 请求，这是唯一的外连。

## 它不做什么

- 不做摘要、不调大模型、不收费；
- 不替你决定“哪条重要”——顺序只由你的滑块和抓取规则决定。

## 安全

- 插件开在宿主的 HTTP 端口上，但每条请求先过 `connection.requestRejection`：Host/Origin 不对、或没带浏览器认证的请求，直接 401/403，读写和触发生效都到不了；
- 需要 DeepSeek Harness **0.2.3 及以上**（`engines.dsh` 已限定）。

## 打分怎么算

```
score = 源权重
      + 1.5 × min(命中类别的权重和, 2)     ← 沾生活才加
      + 热度（HN 分 / Lobsters 分，各自封顶）
      不沾生活、又不是科技源、也没有热度 → −4
```

源权重写在 `fetch.js` 的 `FEEDS` 里（中新网 2.6、IT之家 1.2、少数派 0.9、机核 1.0、Hacker News 1.4、Lobsters 1.3）。

## 装法

```
plugin_manager: install_bundle   <本包目录或 npm 包名>
plugin_manager: set_bundle       dsh-news-tuner  enabled=true
```

**第二行不能省**：`install_bundle` 只装依赖，不会把包写进 profile 的 `dsh.profile.bundles`。少了它，插件不加载、设置页看不到，而且不一定报错。

装完重启 DSH。

## 依赖

- Node ≥ 22（用内置 `fetch`），**无第三方依赖、不需要 python**；
- 首次运行会自动建好 `~/.dsh-news-tuner/` 并写入默认偏好；
- 想换数据目录：在插件配置里填 `newsDir`；想换抓取脚本：填 `fetchCommand`。

## 三条踩坑（写 DSH 插件必看）

1. 挂设置栏用 `ctx.slots.inject('settings.section', () => ctx.slots.register({...}, Page))`，
   直接 `ctx.slots.register` 会静默失败。
2. 注册代码包 `try/catch`；不包的话一旦抛错，整个 DSH 起不来。
3. `remove_bundle` 会摘掉 bundles 行，重新 install 也不会加回来，所以装完补 `set_bundle`。

## 许可

MIT

## 发布（等你方便时）

**推 GitHub**：网页新建空仓库 `dsh-news-tuner`（什么都别勾）→ 双击本目录 `推上GitHub.bat`。
提示登录时用户名 `xy230350`，密码栏填 Personal Access Token。

**发 npm**（要上架插件市场才需要）：

```bash
npm login          # 浏览器里登录你的 npm 账号
npm publish        # 在本目录执行
```

包名 `dsh-news-tuner` 目前无人占用。
