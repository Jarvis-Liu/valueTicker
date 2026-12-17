# ValueTicker

> 面向 A 股、场内 ETF 与指数的浏览器端实时行情监测与价格提醒工具。

ValueTicker 采用“前端直连行情源、后端轻量保存配置”的架构：行情轮询、分时趋势、提醒判断与浏览器通知都在浏览器侧完成；服务端负责自选分组、提醒规则及市场成交额时段快照的持久化。

![ValueTicker favicon](public/favicon.ico)

## 当前功能

- 自选分组：创建、重命名、删除、导入/导出，以及分组和组内证券拖拽排序。
- 证券管理：按代码或名称搜索，支持添加、删除、移动、复制；可显示创、科、北标签。
- 行情监测：腾讯/东方财富主行情适配、手动刷新、暂停/继续、交易日历状态与非交易时段调度。
- 分时趋势：普通 A 股、ETF 和常用指数优先走腾讯；北交所证券与韩国 KOSPI 走东方财富，以控制东财请求量。
- 价格提醒：支持涨幅超过、跌幅超过、价格涨至、价格跌至；包含冷却时间、单日次数限制、站内提醒和浏览器通知。
- 行情视图：名称/代码搜索、“只看提醒”筛选、行情健康度、Provider 延迟、提醒覆盖统计和移动端布局。
- 市场概览：上证、深成、创业板、科创 50、韩国 KOSPI 的行情与趋势；三市成交额采用腾讯直连计算，支持午盘和收盘的昨日同期对比。
- 提醒中心：展示当前会话内最近 20 条提醒，可清空站内记录。

## 项目文档

项目说明文档已统一整理到 [`docs/`](docs/README.md)：

- [产品需求与技术方案（PRD）](docs/股票实时监测与提醒系统_PRD_V2_精简版_Nuxt技术方案.md)
- [五阶段开发执行计划](docs/ValueTicker_五阶段开发执行计划.md)
- [Supabase 用户系统接入指南](docs/ValueTicker_Supabase用户系统接入指南.md)
- [主力净流入排行榜部署与验收](docs/主力净流入排行榜_部署与验收.md)

涉及功能设计或修改时，先按 [PRD 功能取舍标准](docs/股票实时监测与提醒系统_PRD_V2_精简版_Nuxt技术方案.md#功能取舍标准)判断是否值得做，再对照五阶段开发执行计划和[专题索引及规划命名规则](docs/README.md)。

## 架构概览

```text
浏览器（Nuxt / Vue / Pinia）
  ├─ Web Worker：行情轮询、分时趋势、提醒判断
  ├─ 腾讯 / 东方财富公开接口：浏览器直接请求
  ├─ Browser Notification：系统通知
  └─ Nitro API：配置 CRUD、成交额时段快照
       └─ Upstash Redis：原子配置写入与快照封存
```

> 行情接口不经过本站服务端代理。关闭页面、浏览器休眠或后台冻结时，监测与通知可能停止；回到页面后会按当前策略重新拉取数据。

## 开始使用

### 环境要求

- Node.js `>= 22.12.0`
- pnpm `10.x`
- 用于保存配置的 Upstash Redis（本地开发也需要）

### 安装与启动

```bash
pnpm install
```

在项目根目录创建 `.env.development.local`：

```bash
UPSTASH_REDIS_REST_URL=https://your-database.upstash.io
UPSTASH_REDIS_REST_TOKEN=your-token
MARKET_TURNOVER_CRON_SECRET=replace-with-a-random-secret
```

也兼容 Vercel KV 的 `KV_REST_API_URL`、`KV_REST_API_TOKEN`，以及 Vercel Marketplace 注入的同前缀变量。

```bash
pnpm dev
```

默认访问地址为 `http://localhost:3000`。

## 常用命令

```bash
pnpm dev        # 本地开发（自动读取 .env.development.local）
pnpm typecheck  # Nuxt / TypeScript 类型检查
pnpm lint       # ESLint
pnpm test       # Vitest 单元测试
pnpm build      # 生产构建
pnpm preview    # 本地预览生产构建
```

## 市场成交额快照规则

页面进入和手动刷新时，浏览器会请求腾讯的上证、深证、北证指数并合计三市成交额。服务端只保存三家交易所成交额、行情源更新时间和快照时间，不保存前端计算出的总额。

- `11:30–13:00`：可申请更新午盘快照；`12:00` 后首笔有效请求封存该快照。
- `15:00` 后：可申请更新收盘快照；`15:30` 后首笔有效请求封存该快照。
- 快照按 `交易日 + MIDDAY/CLOSE` 独立保存；封存后重复请求只返回既有数据。
- 页面展示总额使用万亿单位；与昨日同阶段的差额按亿/万亿自适应显示。

为避免没有在线用户时缺少快照，生产环境可使用 Supabase Cron 请求受密钥保护的
`POST /api/internal/market-turnover/capture`。该接口会在服务端低频请求腾讯成交额，校验三家交易所的行情日期和时间后，复用上述 Redis 封存规则；页面进入和手动刷新仍作为兜底。

在 Vercel 和本地环境中配置同一个 `MARKET_TURNOVER_CRON_SECRET`，并在 Supabase Vault 保存该密钥。Cron 请求必须携带：

```http
Authorization: Bearer <MARKET_TURNOVER_CRON_SECRET>
```

Supabase Cron 使用 UTC，建议配置以下工作日任务。重复调用是幂等重试，首次成功封存后不会覆盖快照：

| 用途 | 北京时间 | Cron 表达式 |
| --- | --- | --- |
| 午盘采集与重试 | 12:05、12:15、12:25 | `5,15,25 4 * * 1-5` |
| 收盘采集与重试 | 15:35、15:45、15:55 | `35,45,55 7 * * 1-5` |

定时接口仅接受当前服务端时段对应的数据。腾讯返回时间不属于当天，或者午盘/收盘时间尚未到达时，接口会拒绝写入，因此周中休市日不会封存上一交易日的旧行情。

## 数据源说明

| 场景 | 当前策略 |
| --- | --- |
| 主行情 | 腾讯与东方财富可在设置中切换 |
| 分时趋势（普通证券） | 腾讯 |
| 分时趋势（北交所、韩国 KOSPI） | 东方财富 |
| 三市成交额 | 腾讯 `sh000001,sz399001,bj899050` |
| 证券搜索 | 腾讯优先，百度财经兜底 |

公开行情接口的可用性、CORS、频率限制和字段口径可能变化；本项目不保证第三方免费接口在所有网络或生产域名下均可用。

## 开发状态与限制

- 当前 `requireUserId()` 使用 `local-dev-user` 作为开发占位身份。PRD 要求正式环境从服务端会话获取用户 ID，并实现真实登录、会话失效与数据隔离；这部分尚未接入。
- 交易日历当前以工作日规则兜底，尚未接入年度法定交易日历文件。
- 站内提醒仅保留当前页面会话；“清空”不会撤回已经发出的操作系统通知。
- 轮询依赖浏览器页面运行，不提供云端持续监测、短信、邮件或自动交易能力。
- 行情及成交额仅供学习与信息展示，不构成任何投资建议。

## 目录结构

```text
docs/              # PRD、开发计划、接入指南及部署验收文档
app/
  components/      # 页面组件、行情表格、提醒中心、分组与设置
  composables/     # Worker 通信、浏览器通知
  services/        # 行情 Provider 与 API 客户端
  stores/          # 用户配置与实时市场状态
  utils/           # 交易日历、提醒引擎、分时数据清洗
  workers/         # 行情轮询与提醒判断 Worker
server/
  api/             # 配置、分组、提醒、成交额快照接口
  services/        # Redis 原子存储、证券搜索
  utils/           # Redis、API 响应与时段判断
shared/
  schemas/         # Zod 数据契约
  types/           # 前后端共享类型
supabase/
  migrations/      # 可执行的数据库迁移 SQL
scripts/           # 开发、迁移和验证脚本
```
