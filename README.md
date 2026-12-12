# dsh-tokenrs

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件：把 [tokenrs](https://tokenrs.cc.cd) 的用量统计、每日免费额度领取和模型调用接到一起。

- **用量面板**：多账号、多 API key 汇总，**只统计设置页勾选的模型**，按账号展示今日 / 累计 / 今日剩余免费额度，14 天趋势图；额度是免费的，所以不显示金额，只显示还剩多少 tokens；
- **每日免费额度**：每个 tokenrs 账号每天可领 DeepSeek-V4.1-flash 的免费额度（tokenrs 当前发放 1 亿+ tokens，以实际领取为准），插件定时自动领取，也可以手动点一下；「今日剩余」只算这个模型的额度卡，不混入 agnes 等其它模型的卡；
- **按账号自定义领取时刻**：每个账号可以单独设一个领取时间（如 01:00 / 09:30 / 17:00），到点才领。领到的额度卡 24 小时有效，错开领取时刻就能让各账号的卡错开过期，避免所有账号在同一时刻一起失效出现空窗；
- **模型提供商**：在插件里直接填 tokenrs 账号密码，自动创建 / 复用 API key，注册成 DSH 的模型提供商（路由名 `tokenrs-account`），模型会出现在模型选择列表里；额度用尽时自动切到下一个账号；
- **QQ 内查询**：在 QQ 里发一条命令，直接回一张按账号统计的用量卡片（复用 [surfcore](https://github.com/yxl826/surfcore) 已配置好的 OneBot 连接，不用另外配机器人）。卡片是自定义背景图 + 毛玻璃悬浮框（和 surfcore-usage 同款），支持浅色 / 深色主题、上传自己的背景图、调不透明度和模糊度、改强调色，设置页里有「预览卡片」实时看出图效果。

插件不修改 DSH 自带的任何功能，只用公开的插件 API（`webServer`、`tools`、`llm`、`credentials` 等）把自身能力挂上去。

## 安装

三种方式，任选一种。

**1. 在 DSH 设置里装（图形界面）**

1. 打开「设置 → 插件 → 安装插件」；
2. 选择本仓库目录（或本仓库打包出来的 `.tgz`），确认安装；
3. 重启 DSH（或刷新页面）。

**2. 命令行 / 让 DSH 里的模型装**

在 DSH 的对话里直接把下面这句话发给模型即可，模型会自己跑插件管理器：

> 帮我安装插件：`install_bundle` 指向 `C:\\path\\to\\dsh-tokenrs`（或这个仓库地址），装完后 `set_bundle` 启用 `dsh-tokenrs`。

等价的命令行 / 工具调用：

```bash
# 插件管理器（DSH 内）
plugin_manager install_bundle(target="<绝对路径>/dsh-tokenrs")
plugin_manager set_bundle(target="dsh-tokenrs", enabled=true)

# 或者直接命令行
dsh plugin install --profile desktop "<绝对路径>/dsh-tokenrs"
```

**3. 从 npm / 本地 tarball**

```bash
npm pack            # 生成 dsh-tokenrs-1.3.8.tgz
plugin_manager install_bundle(target="./dsh-tokenrs-1.3.8.tgz")
```

安装后重启 DSH（或刷新页面），「设置 → 插件」里会多出 **tokenrs 用量** 一节。

> 插件包名固定是 `dsh-tokenrs`：DSH 的 bundle 是按包名解析的，改包名会让已经装好的条目失效，所以仓库名、显示名都跟着包名走。

## 开始使用

1. 打开「设置 → 插件 → tokenrs 用量」，填 tokenrs 账号的**用户名和密码**，点「登录 / 添加账号」；
   - 插件会调用 `/api/v1/auth/login` 拿 access token，然后查找 `dsh-plugin-*` 的 key，找不到就自动创建一把并保存；
   - API key 明文只存在本机 `~/.dsh/plugins/.data/dsh-tokenrs/state.json`，不会出现在界面或日志里。
2. 需要纯统计的话，也可以在「API Key 列表」里直接粘贴 `sk-...`（支持多个 key / 多个账号）。
3. 打开「每日额度 → 自动领取」（默认开启），插件每 5 分钟检查一次，到点自动领取；也可以点「立即检查 / 领取」。
   每个账号行下面有「每日领取时刻」，填一个时间（如 `09:30`）点保存，这个账号以后只在那之后领取；点「清除（不限时）」恢复成能领就领。多账号建议错开成不同时刻。
4. 在「模型列表（勾选显示）」里选择要暴露给 DSH 的模型；不勾选的不出现在模型选择器里。
5. 想用 QQ 查询：先装好 **surfcore** 并把它的 QQ 桥接跑起来（`<surfcore>/config.json` 里的 `snowluma` 段有 `wsUrl` / `httpUrl` / 主人 QQ），然后打开本插件的「QQ 内查询用量」，设置两条命令名（默认 `/tokenrs` 查看用量、`/tokenrsclaim` 领取额度）。只有主人 QQ 发的命令会被响应。

## 设置项

| 设置 | 说明 |
| --- | --- |
| tokenrs 地址 | 默认 `https://tokenrs.cc.cd` |
| 自动领取 | 开启后每 `检查间隔` 分钟检查一次，可领取时自动领取每日额度 |
| 每日领取时刻 | 每个账号单独设；空 = 不限时（能领就领），设了 HH:MM 则每天到点后才领，用来错开额度卡到期时间 |
| 检查间隔 | 1 ~ 60 分钟，默认 5 |
| API Key 列表 | 手动粘贴的 key，可用于只做用量统计 |
| 账号 | tokenrs 用户名 / 密码登录后自动生成，包含模型 key、额度、领取状态 |
| 模型列表 | 勾选要暴露给 DSH 的模型；默认收起，点「展开列表」才显示长列表 |
| QQ 内查询用量 | 打开后显示两个子项：查询用量命令、领取额度命令，外加「预览卡片」。需要先安装 **surfcore**，复用它的 OneBot 地址 / token / 主人 QQ |

## QQ 命令

| 命令（可自定义） | 效果 |
| --- | --- |
| `/tokenrs` | 回一张用量卡片：今日 / 累计 token、费用、14 天趋势、每个账号的今日 / 累计 / 剩余 / 领取状态；图片带「tokenrs 用量 YYYY-MM-DD」说明 |
| `/tokenrs refresh` | 同上，但跳过 45 秒用量缓存、强制重新拉一次数据，并允许立刻重发同一张图 |
| `/tokenrsclaim` | 立即为所有账号领取每日额度，回文字汇总 |

- 只响应主人 QQ（surfcore 配置里的 `ownerQQ`），其他人在群里发同名命令会静默忽略；
- 单条消息 6 秒内去重、同一张图 30 秒内只发一次，避免重载/多连接导致重复回复；带 `refresh` 时不受这条限制；
- 设置页的「QQ 内查询」里有个「预览卡片」按钮，不走 QQ 也能直接看当前会发出去的那张图。

## 模型提供商

插件会向 DSH 注册一个名为 `tokenrs-account` 的模型适配器：

- 模型目录来自 tokenrs 的 `/api/v1/catalog/models`，另外显式补上每日免费额度对应的 `deepseek-v4.1-flash`；
- 请求走 tokenrs 的 OpenAI 兼容接口 `/v1/chat/completions`，用账号下自动创建的 `dsh-plugin-*` key 鉴权；
- 多个账号时按「今日已用 token 最少」排序挑账号；遇到 401 / 402 / 429 或响应里出现额度不足字样，会标记该账号并换下一个；**已经开始输出内容后不会重试**（避免前端重复文本）；
- DSH 里可能同时看到 `tokenrs-account` 和 `tokenrs-account-vision`（vision 路由由 `dsh-vision-router` 包装）。

额度规则：每个 tokenrs 账号每天可领 DeepSeek-V4.1-flash 的免费额度（tokenrs 当前发放 1 亿+ tokens，按北京时间 00:00 重置）；插件按本机时区聚合每日用量，只统计设置页勾选的模型。

## HTTP API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/dsh-tokenrs/api/state` | 全部状态：用量、账号、领取、配置（30 秒缓存） |
| POST | `/dsh-tokenrs/api/config` | 保存配置（apiKeys / accounts / autoClaim / checkEveryMin / models / qq） |
| POST | `/dsh-tokenrs/api/check` | 立即检查并领取 |
| POST | `/dsh-tokenrs/api/accounts` | 账号增删；`action: "claimAt"` + `id` + `claimAt: "HH:MM"` 设置该账号的每日领取时刻（空串 = 不限时） |
| POST | `/dsh-tokenrs/api/accounts` | 登录添加账号 |
| POST | `/dsh-tokenrs/api/accounts/remove` | 删除账号 |
| GET | `/dsh-tokenrs/api/models` | 模型目录（含上下文 / 模态） |
| GET | `/dsh-tokenrs/api/qq/status` | QQ 通道状态（连接数、收帧数、最近错误） |
| GET | `/dsh-tokenrs/api/qq/preview` | 预览用量卡片（文本 + base64 JPEG） |
| POST | `/dsh-tokenrs/api/provider/test` | 用账号 key 直接测一次对话 |

## 数据文件

| 路径 | 内容 |
| --- | --- |
| `~/.dsh/plugins/.data/dsh-tokenrs/config.json` | 插件配置（key / 账号 / 自动领取 / 模型勾选 / QQ 设置） |
| `~/.dsh/plugins/.data/dsh-tokenrs/state.json` | 运行时凭据：access / refresh token、账号 API key、领取记录 |
| `~/.dsh/plugins/.data/dsh-tokenrs/qq-debug.log` | QQ 通道调试日志（收到的命令、发出的图、WS 连接事件） |
| `~/.dsh/plugins/.data/dsh-tokenrs/client-errors.log` | 设置页渲染错误上报 |

## 已知限制

- QQ 功能依赖 **surfcore** 的 OneBot 配置（`<surfcore>/config.json` 的 `snowluma` 段；旧版 `dsh-surfcore-usage` 缓存在 `~/.dsh/surfcore-usage/config.json` 的配置也能读），没装 surfcore 时开关不可用；
- 模型提供商依赖宿主 `llm` 服务的适配器契约（duck-typed，无类型依赖），DSH 大版本升级后可能需要适配；
- tokenrs 的 `/api/v1/keys` 列表不返回 key 明文，明文只保存在本机 state.json；换机器需要重新登录账号；
- 免费额度是按账号发放（DeepSeek-V4.1-flash，每天约 1 亿 tokens），不是按 key；插件已按账号去重，不会把多个 key 的用量重复相加；领到的卡里还有 agnes 等其它模型的 15 天卡，「今日剩余」只统计 DeepSeek-V4.1-flash 的当日卡。
- tokenrs 前面的 openresty 网关有自己的超时：带大图/长上下文的请求偶尔会返回 `504 Gateway Time-out`（HTML）。插件会把这类 5xx 当成临时故障，在还没吐出内容前换账号重试一次；如果仍然失败，会把 HTML 换成一句「网关超时/上游不可用」，不会把整段 HTML 甩到界面上。

## 开发

```bash
node --check index.js
node --check client.js
node --check provider.js

# 出图脚本（需要 Pillow + 微软雅黑字体）
python lib/render_tokenrs.py model.json out.jpg     # CLI：单次出图
python lib/render_tokenrs.py --worker              # 常驻：stdin 每行一个请求，出图快一倍
```

出图性能：背景 / 投影 / 毛玻璃都在逻辑分辨率合成（只有文字层走 2 倍超采样），
输出用 JPEG 而不是 PNG。实测一次出图 ~0.5 秒；`renderImage()` 会保持一个常驻
python worker 复用进程和缓存，只有在 worker 起不来时才回退到每次新起进程的 CLI 模式。

## License

MIT
