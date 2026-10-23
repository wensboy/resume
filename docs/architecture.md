# 目录结构与模块职责

## 目录树

```
resume/
├── src/                                 # 全部源码
│   ├── index.js                         #   CLI 入口(参数解析 + 兜底错误)
│   ├── config.js                        #   配置加载器: 读 package.json#build 并归一化
│   ├── build.js                         #   构建编排(应用层, 唯一知道全流程的模块)
│   ├── packages/                        #   可独立复用的功能包
│   │   ├── template/                    #     模板: 解析与占位替换
│   │   │   ├── index.js                 #       对外出口
│   │   │   └── engine.js                #       模板引擎(零依赖纯函数)
│   │   ├── resource/                    #     资源: 加载与 namespace 隔离
│   │   │   ├── index.js                 #       对外出口
│   │   │   ├── manager.js               #       命名空间注册与统一访问
│   │   │   ├── ref.js                   #       res:// 引用解析与越界防护
│   │   │   └── data.js                  #       简历数据源扫描与加载
│   │   ├── render/                      #     渲染: 净化 + 浏览器
│   │   │   ├── index.js                 #       对外出口 + 渲染编排
│   │   │   ├── sanitizer.js             #       HTML 净化
│   │   │   ├── rewriter.js              #       res:// → file:// 重写
│   │   │   ├── page.js                  #       页面加载与「字体/图标就绪」判定
│   │   │   └── browser-pool.js          #       浏览器池
│   │   └── output/                      #     输出: 单文件一个输出器
│   │       ├── index.js                 #       输出器注册表
│   │       ├── pdf.js                    #       PDF 输出器(简历生成)
│   │       └── headless.js              #       headless 输出器(压测/校验)
│   ├── template/                        #   多模板目录
│   │   └── <template_name>/              #     一个目录 = 一套模板
│   │       ├── index.html               #       固定的模板入口文件
│   │       └── *.css                     #       由 index.html 引入
│   ├── test/                            #   所有测试文件(*.test.js)
│   ├── static/                          # ★ 数据源: 每个 *.json 产出同名 PDF
│   │   ├── <name>.json                   #     简历数据(backend / sre / ...)
│   │   └── schema.json                   #     字段结构说明, 不参与构建
│   └── assets/
│       ├── public/                       #   公开通用图标, 随仓库公开
│       └── private/                      # ★ 私有 logo(真实公司标识), 已 gitignore
├── docs/                                 # 本文档
└── dist/                                 # 构建产物(已 gitignore)
    └── backend.pdf
```

分组原则：

| 层级 | 放什么 | 不放什么 |
| --- | --- | --- |
| `src/` 根 | 只有 `index.js`(入口) / `config.js`(配置) / `build.js`(编排) | 功能模块 |
| `packages/template/` | 字符串 → 字符串的纯渲染 | 文件 IO、配置 |
| `packages/resource/` | 一切资源的读取与命名空间隔离 | 模板语法、浏览器 |
| `packages/render/` | 净化、引用重写、浏览器池与渲染编排 | 数据扫描 |
| `packages/output/` | 一个文件一个输出器（决定产物形态） | 页面加载细节 |
| `template/<name>/` | 该模板的 `index.html` 与 `*.css` | 其它模板的资源 |

> `static/` 与 `assets/` 是**数据/资源目录**而非代码，因此不进 `packages/`，
> 由 `package.json#build.resource.namespaces` 映射到命名空间后统一访问。

## 配置来源

行为参数一律不写在代码里，集中在 `package.json` 的 `build` 段，由 `src/config.js` 读取：

| 配置段 | 控制什么 |
| --- | --- |
| `build.dirs` | 产物目录、临时 HTML 目录 |
| `build.resource` | 资源协议（`res://`）、模板缺省与入口文件名、命名空间 → 物理目录 |
| `build.render` | 是否净化、就绪等待项与超时、临时文件命名 |
| `build.browserPool` | 浏览器类型、launch 参数、并发与回收策略 |
| `build.output` | 各输出器的参数（文件名模板、`page.goto` / `page.pdf` 参数、压测次数） |

`${VAR}` 会按环境变量展开。逐项说明见 [configuration.md](./configuration.md)。

## 资源与命名空间隔离

所有资源（模板、图标、logo、数据）只通过一种写法访问：

```
res://<namespace>/<相对路径>
```

协议名（默认 `res`）与命名空间映射都在 `package.json#build.resource` 中配置，
代码里不写死；详见 [configuration.md](./configuration.md)。

| 命名空间 | 物理目录 | 内容 | 是否公开 |
| --- | --- | --- | --- |
| `template` | `src/template/<name>/` | 模板的 `index.html` 与 `*.css`（可切换） | ✅ |
| `assets` | `src/assets/public/` | 公开通用图标（电话 / 邮箱 / GitHub 等） | ✅ |
| `logo` | `src/assets/private/` | 真实公司 logo | ❌ 已 gitignore |
| `data` | `src/static/` | 真实简历数据 | ❌ 已 gitignore |

隔离规则：

- 引用只能落在自己命名空间的根目录内，`..`、绝对路径、盘符、URL 编码的 `..` 一律拒绝（防目录穿越）。
- 命名空间之间互不可见：`res://assets/kso.svg` 不会读到 `logo` 目录下的同名文件。
- 模板命名空间可切换：`manager.scope({ template: 'default' })` 返回一个作用域受限的新管理器，
  不同模板共用同一套替换引擎，但彼此看不到对方目录。

统一 API（`src/packages/resource/index.js`）：

| 方法 | 作用 |
| --- | --- |
| `resolve(ref)` | 引用 → 绝对路径（越界/未知命名空间抛错） |
| `read(ref)` | 读取文本（缺失时抛错并带上引用） |
| `exists(ref)` | 是否存在 |
| `toFileUrl(ref)` | 引用 → `file://` 绝对地址 |
| `list(namespace, { ext, reserved })` | 列举该命名空间下的引用（升序） |
| `scope({ template })` | 切换模板命名空间，得到新管理器 |
| `listTemplates()` | 列出可用模板（`src/template/` 下含 `index.html` 的目录） |

物理目录搬家只需改 `package.json#build.resource.namespaces`，模板与数据里的引用不用动。

## 敏感信息隔离

仓库公开时，真实简历数据与真实公司 logo 都不应进入版本库，通过 `.gitignore` 隔离：

| 目录 | 内容 | 是否公开 |
| --- | --- | --- |
| `src/assets/public/` | 通用图标 | ✅ 随仓库公开 |
| `src/assets/private/` | 真实公司 logo | ❌ 已 gitignore |
| `src/static/*.json` | 真实简历数据 | ❌ 已 gitignore（`schema.json` / `example.json` 例外，二者为脱敏样例） |

因此从仓库克隆后，本地**没有** `src/assets/private/`，公司 logo 引用会解析失败。
渲染时缺失的 `<img>` 会被整块剔除，图标自动消失、排版不受影响；
`build.js` 会检测该目录并打印一行提示，不中断构建。

## 模块职责

| 模块 | 职责 | 边界 |
| --- | --- | --- |
| `src/index.js` | 解析 `--output/--template/--only`，调用 `build()`，失败时置 `process.exitCode = 1` | 不含业务逻辑 |
| `src/config.js` | 读取 `package.json#build`：展开 `${VAR}`、把相对路径转绝对路径、给可选项兜底 | 不含业务逻辑 |
| `src/build.js` | 流程编排：建管理器 → 扫描数据 → 并发渲染 → 汇报；持有浏览器池并负责关闭 | 不关心模板语法 |
| `packages/template/` | 纯函数：`render(模板字符串, 数据对象) → HTML 字符串` | 不碰文件系统、不依赖 config |
| `packages/resource/` | 命名空间注册、`res://` 解析与越界防护、读取、列举、模板作用域 | 不解析模板、不认识浏览器 |
| `packages/render/` | HTML 净化 → 引用重写 → 落成临时文件 → 借页面 → 交给输出器 | 不决定产物形态 |
| `packages/render/page.js` | `gotoPage()`：导航后等待字体与图标就绪 | 不关心产物怎么生成 |
| `packages/render/browser-pool.js` | 实例的创建、复用、排队、自愈、回收、统一关闭 | 不知道 PDF 的存在 |
| `packages/output/` | 一个文件一个输出器，决定加载方式与产物形态 | 不创建/关闭浏览器实例 |

依赖方向单向：

```
index.js → build.js ─┬→ packages/template
                     ├→ packages/resource
                     └→ packages/render ─┬→ packages/template
                                         ├→ packages/render/sanitizer
                                         ├→ packages/render/rewriter
                                         └→ packages/render/browser-pool
                     └→ packages/output
config.js ←──────────┴─ (被上述模块引用, 自身不反向依赖)
```

`packages/template` 不依赖 `config.js` 与 `fs`，可单独测试或原样复制到其它项目；
`packages/render/browser-pool.js` 只依赖注入的 `browserType`，测试时可换成假实例。

## 浏览器池

PDF 只能由 Chromium 导出（playwright 的 `page.pdf()` 在 firefox / webkit 上不可用），
池的并发上限为 `size × maxPagesPerBrowser`：

```json
"browserPool": {
  "size": 2,
  "maxPagesPerBrowser": 2
}
```

并发为 4 时，5 份简历的任务分配：

```
                  ┌─ page 1 ─简历A
   实例1 (最多2页)─┴─ page 2 ─简历B
                  ┌─ page 3 ─简历C
   实例2 (最多2页)─┴─ page 4 ─简历D
                        └── 简历E 排队, 等任一页面归还
```

| 机制 | 说明 |
| --- | --- |
| 懒启动 | 有请求才 `launch()`；没有渲染任务时不占用任何浏览器进程 |
| 并发上限 | 池满时请求排队等待，而不是无限开实例把内存打满 |
| 租约制 | `acquire()` 返回租约，外部拿不到 `browser` 本体，因此无法漏关；租约内创建的页面在 `release()` 时随 context 一起关闭 |
| 自愈 | 实例启动失败或意外 `disconnected` 时立即摘除，后续请求另起实例 |
| 空闲回收 | 实例空闲超过 `idleTimeout` 后自动关闭（`0` 表示不回收）；回收定时器 `unref()`，不拖住进程退出 |
| 统一出口 | `close()` 关闭全部实例并唤醒等待者，进程不会残留浏览器 |

参数在 `package.json#build.browserPool` 中调整，详见 [configuration.md](./configuration.md)。

## 多模板

`src/template/` 下每个子目录是一套模板，`index.html` 是固定入口，`*.css` 由它引入：

```
src/template/
├── default/            # 当前唯一模板
│   ├── index.html
│   └── index.css
└── <新模板>/
    ├── index.html
    └── *.css
```

选择模板的优先级：**CLI `--template=` > 数据文件里的 `template` 字段 > `build.resource.defaultTemplate`**。
新增模板只需新建目录，模板引擎与渲染流程零改动。

## 数据流

```
src/static/*.json ──(data 命名空间)──┐
                                     ├─→ template 替换 ─→ HTML 净化 ─→ res:// 重写
src/template/<name>/index.html ──────┘                                     │
                                                                           ↓
src/template/<name>/*.css ─(template 命名空间)──→ file:// 绝对地址 ─→ 临时 HTML
src/assets/public/*.svg    ─(assets 命名空间)───→ file:// 绝对地址 ─→ 临时 HTML
src/assets/private/*.svg   ─(logo 命名空间)─────→ 存在则保留, 缺失则剔除该 <img>
                                                                           ↓
                                                        浏览器池(Chromium ×N, 并发 M)
                                                                           ↓
                                                        输出器(pdf / headless) → dist/<name>.pdf
```

## 产物命名规则

| 输入 | 输出 |
| --- | --- |
| `src/static/backend.json` | `dist/backend.pdf` |
| `src/static/frontend.json` | `dist/frontend.pdf` |

- 名称取自**文件名**（去掉扩展名），与 JSON 内容无关。
- 数据文件按文件名升序处理，保证多次构建顺序稳定。
- `dist/` 已加入 `.gitignore`，构建产物不纳入版本管理。
- `src/static/schema.json` 是字段结构说明，被 `build.resource.exclude` 排除，**不会产出 PDF**。
  如需新增其他「非数据」的辅助 JSON，把文件名加进该配置项即可。

## 扩展位置

| 想加的功能 | 建议改动点 |
| --- | --- |
| 新的模板能力（新过滤器） | `packages/template/engine.js` 的 `applyFilter()` |
| 新的一类资源（如字体） | `package.json#build.resource.namespaces` 注册命名空间 |
| 更强的 HTML 净化规则 | `packages/render/sanitizer.js` |
| 换 PDF 引擎参数 | `package.json#build.output.pdf.pdf` |
| 新的产物形态（如图片 / HTML 快照） | `packages/output/` 新增一个文件并在 `index.js` 登记 |
| 调并发 / 实例数 | `package.json#build.browserPool` |
| 新增模板 | `src/template/<name>/index.html` + `*.css` |
