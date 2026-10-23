# 构建与加载流程

## 调用链

```
pnpm build             (= pnpm pdf)
pnpm check             (headless 压测 + 校验)
└─ node src/index.js [--output=pdf|headless] [--template=名字] [--only=数据文件]
   └─ build(options)                                            src/build.js
      ├─ createResourceManager(config.resource)                  packages/resource
      ├─ listDataFiles(manager)                                 扫描 data 命名空间下的 *.json
      ├─ 检测 privateAssetsDir                                   缺失时仅提示(私有 logo 不随仓库公开)
      ├─ createBrowserPool(config.browserPool)                  packages/render  (懒启动)
      ├─ createOutput(name, config.output[name])                packages/output
      └─ Promise.allSettled(每份数据一个 render)                  并发上限 = size × maxPagesPerBrowser
         └─ renderer.render()                                    packages/render
            ├─ loadDataFile(manager, dataRef)                    读数据
            ├─ manager.scope({ template })                       切换模板命名空间
            ├─ render(templateHtml, data)                        packages/template 占位替换
            ├─ sanitizeHtml(html)                                HTML 净化
            ├─ rewriteRefs(html, scope)                          res:// → file://
            ├─ 写临时文件                                         config.tempDir/.__render_<name>.html
            ├─ pool.acquire() → lease.newPage()                  借页面
            ├─ output.run({ page, htmlPath, outputPath, name })    输出器产出
            └─ lease.release() + 删除临时文件                      finally 内保证执行
```

## 逐步说明

### 1. CLI `src/index.js`

```js
const options = parseArgs(process.argv.slice(2));
await build({
  output: options.output || 'pdf',
  template: ...,
  only: ...,
});
```

支持三个参数：

| 参数 | 作用 |
| --- | --- |
| `--output=pdf\|headless` | 选择输出器 |
| `--template=名字` | 统一覆盖所有数据文件的模板选择 |
| `--only=数据文件名` | 只处理指定数据文件（不含扩展名），调试用 |

参数不合法时打印用法并置 `process.exitCode = 1`。并发失败多份时逐条打印子错误。

### 2. 配置与资源管理器 `src/config.js` + `packages/resource`

```js
const config = require('./config');                     // 读 package.json#build
const manager = createResourceManager(config.resource); // protocol / 入口 / exclude / namespaces
manager.read('res://template/index.html');   // 读模板
manager.exists('res://logo/kso.svg');        // 判断私有 logo 是否存在
manager.scope({ template: 'default' });      // 切换模板命名空间
```

`config.js` 只做读取与归一化：展开 `${VAR}` 环境变量、把相对路径转成绝对路径、给可选项兜底。
协议名、命名空间、并发、渲染参数、输出器参数都在 `package.json#build`，逐项见
[configuration.md](./configuration.md)。

所有路径访问都收敛到资源管理器：模板、图标、logo、数据都通过 `res://` 引用，
不再有散落在各处的 `../assets`、`./index.css` 之类的相对路径。

### 3. 模板替换 `packages/template`

```js
const rendered = render(templateHtml, data);
```

纯函数，入参是模板字符串与数据对象，产出 HTML 字符串。详见 [template-syntax.md](./template-syntax.md)。

### 4. HTML 净化 `packages/render/sanitizer.js`

```js
const clean = sanitizeHtml(rendered);
```

| 规则 | 说明 |
| --- | --- |
| 剔除 `<script>` | 连同内容与自闭合写法一起移除 |
| 剔除 `on*` 事件属性 | `onerror` / `onclick` 等，含单引号、双引号、无引号写法 |
| 剔除伪协议链接 | `href/src` 上的 `javascript:` / `vbscript:` |
| 剔除嵌入容器 | `iframe` / `object` / `embed` / `applet` |
| 保留其它内容 | `svg`、`path`、`class`、普通文本等排版相关内容不动 |

因为净化会剔除 `on*`，**模板里不要再写 `onerror="this.style.display='none'"` 来隐藏缺失图标**，
缺失的 `<img>` 由下一步的引用重写阶段整块剔除。

### 5. 引用重写 `packages/render/rewriter.js`

```js
const { html, missing } = rewriteRefs(clean, scope);
```

- 把 `src` / `href` 上的 `res://<ns>/<path>` 解析成 `file://` 绝对地址。
- 引用只能写在 `src` / `href` 上；写在其它位置会在兜底检查里直接报错。
- `<img>` 的引用缺失 → 整个 `<img>` 元素剔除，并把引用记入 `missing`（构建时提示，不中断）。
- 其它标签（如 `<link>`）的引用缺失 → 抛错，样式缺失会让产物排版崩坏，不能静默。

重写后引用都是绝对地址，因此**临时文件放在哪都能正常加载资源**。

### 6. 借页面与输出 `packages/render` + `packages/output`

```js
const lease = await pool.acquire();
try {
  const page = await lease.newPage();
  // 页面加载与就绪判定由渲染器提供, 参数来自 config.render
  const load = (url, gotoOptions) =>
    gotoPage(page, url, gotoOptions, {
      fonts: waitForFonts,
      images: waitForImages,
      timeout: readyTimeout,
    });

  const result = await output.run({ page, load, htmlPath, outputPath, name });
  return { ...result, name, template, missing };
} finally {
  await lease.release();
  removeFile(htmlPath);
}
```

输出器**不直接调用 `page.goto`**，统一用渲染器传入的 `load()`，它内部走
`packages/render/page.js` 的 `gotoPage()`：

```js
async function gotoPage(page, url, gotoOptions, readyOptions) {
  await page.goto(url, gotoOptions);
  return page.evaluate(waitUntilReady, readyOptions);
}
```

`waitUntilReady()` 在页面内执行，行为由 `build.render` 控制：

1. `waitForFonts` 为真时等 `document.fonts.ready` —— 字体没就绪就出图，中文可能渲染成问号或方框；
2. `waitForImages` 为真时等所有 `complete === false` 的 `<img>` 触发一次 `load` / `error`；
3. `readyTimeout` 兜底超时（默认 5 秒，`0` 表示不设上限），资源异常时不让渲染无限等待。

返回 `{ fonts, images }`，pdf 输出器把它带进结果（便于排查），headless 输出器把它计入压测耗时。

输出器接口（`packages/output/<name>.js`）：

```js
module.exports = {
  name: 'pdf',
  // 产物路径由输出器自己定义; 不落盘的输出器不实现该方法
  resolveOutputPath({ distDir, name, options }) {
    return path.join(distDir, options.filename.replace(/\{name\}/g, name));
  },
  create(options) {
    return {
      name: 'pdf',
      async run({ page, load, htmlPath, outputPath, name }) {
        await load(pathToFileUrl(htmlPath), options.page);
        // 自行决定产出什么
        return { outputPath, size };
      },
    };
  },
};
```

| 输出器 | 行为 | 产物 |
| --- | --- | --- |
| `pdf` | `load` 后 `page.pdf()` | `build.output.pdf.filename` 指定，默认 `dist/<name>.pdf` |
| `headless` | `load` 重复 `repeat` 次统计耗时，再 `evaluate` 收集页面状态 | 不落盘，只返回压测与校验结果 |

`headless` 的校验项：

| 检查 | 不通过的表现 |
| --- | --- |
| 图片是否全部加载 | `imgLoaded < imgTotal`（资源没加载上，PDF 体积会骤降） |
| 样式表是否生效 | `styleSheets === 0`（CSS 没引入） |
| 字体是否就绪 | `fonts !== 'loaded'`（`document.fonts.status` 仍为 `loading`） |
| 占位符是否残留 | 页面文本里出现 `{{` 或 `}}`（数据缺字段） |

任一不通过则 `ok = false`，`build()` 抛出「页面校验未通过」，CI 可据此拦截。

### 7. 并发与收口 `src/build.js`

```js
results = await Promise.allSettled(dataFiles.map(renderOne));
// finally: await pool.close()
```

- 并发上限 = `size × maxPagesPerBrowser`，超出排队，无需额外加锁。
- 用 `Promise.allSettled` 而非 `Promise.all`：并发下若直接 `all`，先失败的任务会让其余任务的
  rejection 变成 unhandled rejection。全部落地后再统一判定成败。
- `pool.close()` 在 `finally` 内、且在所有任务都 settle 之后执行，不会打断在途渲染。
- 某份数据失败不影响其它份；全部结束后汇总为 `AggregateError` 抛出。
- 日志按**完成顺序**输出，不是数据文件的排序顺序。

## 字体与中文渲染

Linux 上没有中文字体时，Chromium 会把中文渲染成方框或问号（字形缺失，不是乱码问题）。

字体栈在 `src/template/default/index.css`：

```css
:root {
  --font-family:
    "Times New Roman", "Microsoft YaHei", "Microsoft YaHei UI",
    "Noto Sans CJK SC", sans-serif;
}
```

| 场景 | 实际效果 |
| --- | --- |
| 两个字体都装好 | 西文用 Times New Roman，中日韩字符回退到微软雅黑 |
| 缺 Times New Roman | 雅黑自带拉丁字形，西文也落到雅黑（不会出现问号） |
| 缺中文字体 | 中文变成方框/问号 —— CSS 兜不住，必须装字体 |

顺序不能反：把 `Microsoft YaHei` 放到最前面会让西文也用雅黑，永远轮不到 Times New Roman。
CSS 本身没有「按语言切换字体」的能力，靠的就是字体栈「谁有这个字形就用谁」。

字体就绪由 `gotoPage()` 保证（见上节）：导航完成后等 `document.fonts.ready` 再出图，
避免首帧还没应用字体就被 `page.pdf()` 抓走。

自检：

```bash
fc-match "Times New Roman"   # 期望 times.ttf: "Times New Roman"
fc-match "Microsoft YaHei"   # 期望 msyh.ttc: "Microsoft YaHei"
fc-list :lang=zh family      # 列出系统可用的中文字体
```

## 已知陷阱：不要用 `page.setContent()`

早期实现用 `page.setContent(html)` 直接注入字符串，结果：

| 表现 | 原因 |
| --- | --- |
| `.container` 的 `max-width` 变成 `none` | 外链 CSS 未加载 |
| 主标题图标色变成 `rgb(0,0,0)` | 同上 |
| 6 个 `<img>` 全部 `complete === false` | 图标未加载 |
| PDF 从 447 KB 掉到 285 KB | 上述资源全部缺失 |
| `requestfailed` 事件却为空 | 请求根本没发出，而非请求失败 |

根因：`setContent()` 的文档源是 `about:blank`，无法解析 `file://` 相对资源；
注入 `<base href="file:///...">` 也无效。

现在临时 HTML 会落盘，`renderPdf` 一类动作只接受 `htmlPath`，从接口上杜绝该用法；
且引用被重写成绝对地址，不再依赖「临时文件必须放在模板目录」这条隐含约束。

## 错误处理

| 场景 | 行为 |
| --- | --- |
| `package.json` 缺 `build` 段 | `config.js` 抛出「缺少 build 配置」，指向 [configuration.md](./configuration.md) |
| 数据目录无匹配文件 | 抛出「未找到匹配的数据文件」 |
| JSON 语法错误 | 抛出「解析 JSON 失败」，附带引用与原始错误 |
| 模板缺少闭合标签 | `render()` 抛出「模板缺少闭合标签: `{{/key}}`」 |
| 模板不存在 | `manager.scope()` 抛出「模板不存在」，并列出可用模板 |
| 引用非法 / 越界 | `manager.resolve()` 抛出「不是合法的 res:// 引用」或「越界」 |
| 未知命名空间 | `manager` 抛出「未知的 res:// 命名空间」 |
| 资源读取失败 | `manager.read()` 抛出「读取资源失败」 |
| `<link>` 等必需资源缺失 | `rewriteRefs()` 抛出「资源缺失」 |
| 引用写在非 `src/href` 位置 | `rewriteRefs()` 抛出「存在未解析的 res:// 引用」 |
| 浏览器启动失败 | playwright 原始错误，通常提示 Chromium 未安装 |
| 排队等不到实例 | 超过 `acquireTimeout` 抛出「等待浏览器实例超时」，提示增大 `size` / `maxPagesPerBrowser` |
| 池已关闭仍来借用 | 抛出「浏览器池已关闭」 |
| 实例意外断开 | 不抛错：实例被摘除，后续请求另起实例（自愈） |
| 多份简历同时失败 | `build()` 抛 `AggregateError`，入口逐条打印子错误 |
| 校验型输出器不达标 | `build()` 抛出「页面校验未通过 N 份」 |
| 私有 logo 目录缺失 | **不报错**，打印一行提示，缺失的 `<img>` 自动剔除 |

## 排错清单

1. **PDF 体积骤降** → 资源未加载，跑 `pnpm check` 看「图片 x/x」与「样式表」两项。
2. **页面出现 `{{xxx}}` 字面量** → 数据里缺该字段，或键名拼写不符；`pnpm check` 会报「占位残留 有」。
3. **加粗丢失** → 数据里写成了 `<strong>`，应改为 `**文本**`（HTML 标签会被转义）。
4. **Chromium 找不到** → 先 `pnpm exec playwright install chromium`；要指定系统浏览器则设置
   `CHROMIUM_PATH`，或改 `build.browserPool.launch`。
5. **并发上不去 / 排队超时** → 调大 `build.browserPool.size` 与 `maxPagesPerBrowser`（两者相乘）。
6. **内存吃紧** → 调小 `size`，或设置 `idleTimeout` 让空闲实例自动回收。
7. **公司 logo 不显示** → 确认 `src/assets/private/` 下存在对应文件。该目录被 `.gitignore` 排除，
   克隆仓库后本地默认没有；此时该 `<img>` 会被整块剔除，排版不受影响。
8. **模板未生效** → 确认目录名与 `template` 字段一致，且目录下有 `index.html`；
   CLI 的 `--template=` 会覆盖数据文件里的选择。
9. **中文显示为方框 / 问号** → 系统缺中文字体。先 `fc-match "Microsoft YaHei"` 确认能否解析；
   把 Windows 字体链到 `/usr/share/fonts` 后执行 `fc-cache -fv`，再重跑构建。
10. **改了 `protocol` 后样式 / 图标全丢** → 模板与数据里的引用仍是旧协议，没被解析。
   把 `res://` 统一替换成新协议，或用 `pnpm check` 定位（样式表 0 / 图片 x/x 会直接报错）。
