# 资源与命名空间隔离

所有资源（模板、图标、logo、数据）只有一种访问写法：

```
<protocol>://<namespace>/<相对路径>
```

协议名默认 `res`，与命名空间映射一起在 `package.json#build.resource` 里配置
（见 [configuration.md](./configuration.md)）。由 `src/packages/resource` 统一解析，
`src/packages/render/rewriter.js` 在渲染时重写成浏览器可直接加载的 `file://` 绝对地址。

## 命名空间

| 命名空间 | 物理目录 | 内容 | 是否随仓库公开 |
| --- | --- | --- | --- |
| `template` | `src/template/<name>/` | 模板的 `index.html` 与 `*.css`（可切换） | ✅ |
| `assets` | `src/assets/public/` | 公开通用图标（电话 / 邮箱 / GitHub / RSS 等） | ✅ |
| `logo` | `src/assets/private/` | 真实公司 logo | ❌ 已 gitignore |
| `data` | `src/static/` | 真实简历数据 | ❌ 已 gitignore |

映射写在 `package.json`（路径相对项目根）：

```json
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
}
```

`src/config.js` 读取后转成绝对路径，`createResourceManager(config.resource)` 交给管理器。

## 隔离规则

1. **命名空间之间互不可见**：`res://assets/kso.svg` 不会读到 `logo` 目录下的同名文件。
2. **禁止越界**：`..`、绝对路径、盘符、URL 编码的 `..`（`%2e%2e`）一律拒绝，防目录穿越。
3. **模板可切换**：`manager.scope({ template: 'default' })` 返回作用域受限的新管理器，
   模板命名空间指向 `src/template/default/`；不同模板共用同一套替换引擎，彼此看不到对方目录。
4. **物理目录对上层透明**：搬家 / 重命名只改 `package.json#build.resource.namespaces`，模板与数据里的引用不动。
5. **协议可变**：改 `protocol` 后所有引用要同步换前缀，否则不再被当作引用（`pnpm check` 会报错）。

## API

| 方法 | 作用 | 失败行为 |
| --- | --- | --- |
| `resolve(ref)` | 引用 → 绝对路径 | 未知命名空间 / 越界抛错 |
| `read(ref)` | 读取文本 | 缺失抛错并带上引用 |
| `exists(ref)` | 是否存在 | — |
| `toFileUrl(ref)` | 引用 → `file://` 地址 | 同 `resolve` |
| `list(namespace, { ext, reserved })` | 列举引用（升序） | 未知命名空间抛错 |
| `scope({ template })` | 切换模板命名空间 | 模板不存在抛错并列出可用模板 |
| `listTemplates()` | 列出可用模板 | 目录缺失返回空数组 |

`parseRef()` / `isRef()` / `createRef()` 都接受可选的第二个参数 `protocol`（默认 `res`）；
`isSafePath()` / `pathToFileUrl()` 与协议无关。这些是 `ref.js` 里的纯函数，可单独使用。

## 引用写法示例

```html
<!-- 当前模板的样式 -->
<link rel="stylesheet" href="res://template/index.css" />

<!-- 公开图标 -->
<img src="res://assets/phone-solid.svg" width="18px" />

<!-- 私有公司 logo: 引用写在数据里, 缺失时整块剔除 -->
{{#company_logo}}<img class="company-logo" src="{{company_logo}}" alt="{{company}}" />{{/company_logo}}
```

对应数据：

```json
{
  "template": "default",
  "experience": [
    { "company_logo": "res://logo/example-logo.svg" }
  ]
}
```

## 新增资源的步骤

| 想加的东西 | 做法 |
| --- | --- |
| 一个新图标 | 文件放 `src/assets/public/`，模板里写 `res://assets/xxx.svg` |
| 一个新公司 logo | 文件放 `src/assets/private/`，数据里写 `res://logo/xxx.svg` |
| 一套新模板 | 新建 `src/template/<名字>/`，放 `index.html` 与 `*.css`；用 `template` 字段或 `--template=` 选择 |
| 一类新资源（如字体） | 在 `package.json#build.resource.namespaces` 里加一条映射即可，无需改渲染代码 |
