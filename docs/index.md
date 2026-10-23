# Resume 文档

基于 HTML/CSS 模板 + JSON 数据生成简历 PDF 的小工具。

核心模型：**一个数据文件产出一份同名 PDF**；渲染能力收口在 `src/packages/` 下，
模板与数据都通过 `res://` 引用资源。

## 快速开始

```bash
pnpm install    # 首次安装依赖(仅 playwright), 会触发浏览器下载
pnpm build      # 读取 src/static/*.json, 输出 dist/<文件名>.pdf
```

| 命令 | 等价 | 作用 |
| --- | --- | --- |
| `pnpm build` | `node src/index.js` | 生成 PDF（默认输出器） |
| `pnpm pdf` | `node src/index.js --output=pdf` | 同上，显式指定 |
| `pnpm check` | `node src/index.js --output=headless` | headless 加载做压测与校验，不落盘 |
| `pnpm test` | `node --test src/test/*.test.js` | 跑全部测试 |

pnpm 10 起默认拦截依赖的构建脚本，`pnpm-workspace.yaml` 的 `allowBuilds.playwright`
就是为放开 playwright 的 postinstall（下载浏览器）而留的。

所有可配置项（资源协议与命名空间、渲染控制、并发、输出器）都在 `package.json` 的 `build` 段，
逐项说明见 [configuration.md](./configuration.md)。

`playwright` 安装时会下载 chromium / firefox / webkit 三个浏览器，
而本工具只需要 chromium（PDF 只能由 Chromium 导出）。想省去多余下载：

```bash
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install   # 跳过自动下载
pnpm exec playwright install chromium             # 只装需要的 chromium
```

## 索引

| 文档 | 说明 |
| --- | --- |
| [configuration.md](./configuration.md) | `package.json#build` 全部配置项：目录、资源协议与命名空间、渲染控制、浏览器池、输出器 |
| [architecture.md](./architecture.md) | 目录结构、模块职责、资源命名空间、浏览器池、多模板 |
| [build-pipeline.md](./build-pipeline.md) | 构建加载流程、并发模型、净化与引用重写、错误处理、排错提示 |
| [resource.md](./resource.md) | `res://` 命名空间映射、隔离规则与统一访问 API |
| [template-syntax.md](./template-syntax.md) | 模板占位语法、渲染替换规则与数据约定 |

## 常见操作

| 我想… | 怎么做 |
| --- | --- |
| 新增一份简历 | 在 `src/static/` 新建 `xxx.json`，执行 `pnpm build` → `dist/xxx.pdf` |
| 修改文案 / 经历 | 只改 `src/static/*.json`，不要动 HTML |
| 调整排版样式 | 改 `src/template/default/index.css` |
| 改字体 | 改 `src/template/default/index.css` 里的 `--font-family`（西文 Times New Roman，中文微软雅黑） |
| 改动页面结构 | 改 `src/template/default/index.html`（占位符模板） |
| 新增一套模板 | 新建 `src/template/<名字>/`，放 `index.html` 与 `*.css` |
| 指定用哪套模板 | 数据文件写 `"template": "名字"`，或用 `--template=名字` 统一覆盖 |
| 只构建一份调试 | `pnpm build --only=backend` |
| 上线前自检 | `pnpm check`（校验不过会返回非零退出码） |
| 调大 PDF 生成并发 | 改 `package.json#build.browserPool` 的 `size` 与 `maxPagesPerBrowser`（并发 = 两者相乘） |
| 换浏览器可执行文件 | 设置环境变量 `CHROMIUM_PATH`，或改 `build.browserPool.launch` |
| 改产物文件名 / 渲染参数 | 见 [configuration.md](./configuration.md) 的 `output` 与 `render` 两节 |
| 新增真实公司 logo | 文件放 `src/assets/private/`，数据里写 `company_logo: "res://logo/xxx.svg"` |
| 新增通用图标 | 文件放 `src/assets/public/`，模板里写 `src="res://assets/xxx.svg"` |
| 公开仓库前检查 | 确认 `src/static/*.json` 与 `src/assets/private/` 已在 `.gitignore` 内 |

## 四条硬约束

1. **`src/template/*/index.html` 中不出现任何真实文案**，所有文本一律来自 `src/static/*.json`。
2. **加粗用 `**文本**` 表达**。数据里直接写 HTML 标签会被转义（安全设计，防止数据注入标签）。
3. **资源只能写成 `res://<namespace>/<路径>`**，且只能出现在 `src` / `href` 属性上；
   不要退回相对路径，也不要用 `page.setContent()` 注入字符串。原因见 [build-pipeline.md](./build-pipeline.md)。
4. **真实信息只能放在已 gitignore 的目录**（`src/static/`、`src/assets/private/`）。
   模板、`src/assets/public/`、`docs/` 中不得出现真实姓名、公司名或公司 logo。详见 [architecture.md](./architecture.md)。

## 快速自检

构建后若 `dist/*.pdf` 体积明显偏小（约 285 KB 而不是 447 KB），说明页面资源没加载上，
先跑 `pnpm check` 看校验项，排查方向见 [build-pipeline.md](./build-pipeline.md) 的「已知陷阱」一节。

中文显示为方框或问号说明系统缺中文字体（CSS 无法兜底），先用 `fc-match "Microsoft YaHei"`
确认字体会被解析到，见 [build-pipeline.md](./build-pipeline.md) 的「字体与中文渲染」一节。

构建日志应包含输出器与池信息，例如：

```
[build] 输出器: pdf
[build] 数据: 3 份 (backend, example, sre)
[build] 浏览器池: chromium <=2 实例, 并发上限 4
```

若并发上限小于数据份数，多出来的任务会排队而非并行，详见 [architecture.md](./architecture.md) 的「浏览器池」一节。
