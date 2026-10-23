# 配置项

所有可配置项集中在 `package.json` 的 `build` 段，代码里不再硬编码路径、协议、文件名或渲染参数。

`package.json` 是 JSON、不能写注释，因此本文件就是 `build` 段各键的说明书。
`src/config.js` 只做三件事：读取、展开 `${VAR}`、把相对路径归一化为绝对路径。

```json
{
  "build": {
    "dirs": { "dist": "dist", "temp": "dist/.tmp" },
    "resource": {
      "protocol": "res",
      "defaultTemplate": "default",
      "templateEntry": "index.html",
      "exclude": ["schema.json"],
      "namespaces": {
        "template": "src/template",
        "assets": "src/assets/public",
        "logo": "src/assets/private",
        "data": "src/static"
      }
    },
    "render": {
      "sanitize": true,
      "waitForFonts": true,
      "waitForImages": true,
      "readyTimeout": 5000,
      "tempFile": ".__render_{name}.html"
    },
    "browserPool": { "...": "见下表" },
    "output": { "pdf": { "...": "见下表" }, "headless": { "...": "见下表" } }
  }
}
```

## dirs

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `dist` | `dist` | 产物根目录，相对项目根 |
| `temp` | `dist/.tmp` | 渲染用的临时 HTML 目录，用完即删 |

## resource（资源协议与命名空间）

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `protocol` | `res` | 资源协议，引用写成 `<protocol>://<namespace>/<路径>` |
| `defaultTemplate` | `default` | 未在数据文件里指定 `template` 时使用的模板 |
| `templateEntry` | `index.html` | 模板入口文件名，同时用于校验模板目录是否有效 |
| `exclude` | `["schema.json"]` | `data` 命名空间下不参与构建的文件名 |
| `namespaces.<name>` | 见上 | 命名空间 → 物理目录，相对项目根 |

改 `protocol` 的影响：

```json
"protocol": "ref"        // 之后引用要写成 ref://template/index.css
```

协议只在一处配置，但**模板 HTML 与数据文件里的引用也要同步改**，否则引用不会被解析、
样式与图标会加载失败（`pnpm check` 会因「样式表 0 / 图片 x/x」报错）。

改 `namespaces` 只影响物理位置，模板与数据里的引用（`res://assets/xxx.svg`）不用动。

## render（渲染控制）

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `sanitize` | `true` | 出图前是否做 HTML 净化（剔除 script / `on*` / `javascript:`） |
| `waitForFonts` | `true` | 出图前等 `document.fonts.ready`，关掉可能拿到问号字形 |
| `waitForImages` | `true` | 出图前等未完成的 `<img>`（`load` / `error` 都算完成） |
| `readyTimeout` | `5000` | 就绪等待上限（ms），`0` 表示不设上限 |
| `tempFile` | `.__render_{name}.html` | 临时文件名模板，`{name}` 为数据文件名 |

## browserPool（浏览器池）

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `type` | `chromium` | `chromium` / `firefox` / `webkit`；PDF 只能由 chromium 导出 |
| `launch` | 见上 | 原样透传给 playwright 的 `launch()`，支持 `${VAR}` |
| `size` | `2` | 同时存活的实例数上限 |
| `maxPagesPerBrowser` | `2` | 单实例同时渲染的页数上限；并发 = `size × maxPagesPerBrowser` |
| `idleTimeout` | `30000` | 空闲实例自动回收时间（ms），`0` 表示不回收 |
| `acquireTimeout` | `60000` | 排队等实例的超时（ms），`0` 表示一直等 |

## output（输出器）

`output.<name>` 是各输出器的私有参数，由输出器自己解释；新增输出器时在这里加一段即可。

| 键 | 说明 |
| --- | --- |
| `pdf.filename` | 产物文件名模板，`{name}` 为数据文件名，如 `{name}.pdf` |
| `pdf.page` | 透传给 `page.goto()`，如 `waitUntil` / `timeout` |
| `pdf.pdf` | 透传给 `page.pdf()`，如 `format` / `margin` / `printBackground` |
| `headless.repeat` | 压测时单份重复加载次数 |
| `headless.page` | 透传给 `page.goto()` |

## `${VAR}` 环境变量展开

配置值里可以用 `${VAR}` 引用环境变量，读取时展开：

```json
"executablePath": "${CHROMIUM_PATH}"
```

| 写法 | 结果 |
| --- | --- |
| 整个值就是 `${VAR}`，且变量为空 | 视为未配置（不下传），走 playwright 默认查找 |
| 值里只含部分 `${VAR}`，且变量为空 | 替换为空串 |
| 变量有值 | 替换为该值 |

`${VAR}` 只支持字母、数字与下划线组成的变量名，会递归作用于嵌套对象与数组。

## 与 CLI 参数的关系

| 来源 | 优先级 | 作用 |
| --- | --- | --- |
| `--template=名字` | 最高 | 覆盖所有数据文件的模板选择 |
| 数据文件里的 `template` | 中 | 单份数据指定模板 |
| `build.resource.defaultTemplate` | 最低 | 兜底 |

`--output` / `--only` 只影响本次执行，不写配置。
