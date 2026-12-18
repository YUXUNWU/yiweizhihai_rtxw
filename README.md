# 经络穴位 · 可视化学习

中医人体穴位与常见病（按摩 / 艾灸）疗法的移动端 H5 可视化学习工程。点开即人体穴位图，免登录、免费、全 Cloudflare 部署。

> **国内访问**：`*.workers.dev` 后缀在中国大陆常被 DNS 污染/阻断，本工程额外绑定了自有域名子域 `tcm.yiweizhihai.fun` 作为国内主入口，两个入口共存、共享同一份数据。详见 [部署操作文档](./部署操作文档.md) 第六部分。

## 功能

- **人体可视化**：可旋转的 3D 人体示意模型（拖拽转向、滚轮/双指缩放，正/背面一键切换），另保留 2D SVG 示意视图；122 个穴位按 15 条经络着色，可点按、缩放、按经络筛选
- **穴位详情**：定位、主治、按摩手法、艾灸方法、禁忌注意、孕妇风险标注、关联病症反查
- **常见病疗法**：16 组常见不适（失眠、头痛、颈肩痛、风寒感冒、胃痛、痛经、膝痛…）的配穴方案、按摩/艾灸操作要点与就医提示
- **学习工具**：名称/拼音/国际编码/主治搜索、穴位定位 4 选 1 测验、最好成绩记录、免登录收藏（本机 + 云端同步）
- **两种进入方式**：链接直达 + 扫码直达，支持 `?p=穴位` / `?c=病症` 深链分享到具体知识点
- **医疗合规边界**：免责声明由 D1 下发，16 个孕妇风险穴位显式标注，高风险操作统一提示须专业医师处理
- **数据校验**：单测覆盖中文穴位名、国际编码格式与唯一性，避免「只写拼音」类问题回归

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | 原生 TypeScript + Three.js 3D + SVG 兜底 + esbuild；二维码用 `qrcode-generator` 纯本地生成 |
| 托管 | Cloudflare Workers Static Assets（边缘直返，不消耗 Worker 请求额度） |
| 后端 | 单 Worker `fetch()` 提供 `/api/*` JSON，5 分钟实例级缓存 |
| 数据库 | Cloudflare D1（SQLite），migrations 建表 + seed 灌数据 |
| 部署 | GitHub → Workers Builds（推荐）或 GitHub Actions |
| 域名 | `tcm-acupoints.<子域>.workers.dev` + `tcm.yiweizhihai.fun` 双入口 |

架构取舍、数据模型、免费额度核算、被否方案见 [架构设计与选型.md](./架构设计与选型.md)。

## 本地快速开始

```bash
npm install
npm test              # 数据源 2782 项断言 + Worker API 63 项断言
npm run check         # tsc --noEmit
npm run build         # 产物 public/
npm run d1:local      # 本地 D1 建表 + 灌数据
npm run dev           # http://127.0.0.1:8787/
```

完整上线流程（本地 9 步 → GitHub 3 步 → Cloudflare 5 步 → Git 集成）见 [部署操作文档.md](./部署操作文档.md)。

## 上线前唯一手动步骤

```bash
npm run d1:create     # 复制输出的 database_id
```

填进 `wrangler.jsonc` 的 `d1_databases[0].database_id`，然后 `npm run deploy`。

## 目录

```
src/frontend/     前端 TS / 3D 人体图 / 2D SVG 兜底 / 样式 / 二维码
src/worker/       Worker API 入口
src/shared/       唯一数据源 data.json（改内容从这里改）
scripts/          build / seed 生成 / 单测 / e2e 模拟
migrations/       D1 建表与数据种子
public/           构建产物（Workers Static Assets 目录，随仓库提交）
.github/workflows/ 备选 GitHub Actions 部署
```

## 声明

内容为中医科普学习资料，仅供知识学习与自我保健参考，**不构成诊断、治疗或用药建议**；穴位坐标为示意标注，非精确解剖定位。出现急症、持续或加重症状请及时就医；孕妇及实热/阴虚发热、皮肤破损、感觉减退人群操作前请咨询专业医师。
