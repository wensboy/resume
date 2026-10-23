# 模板渲染与替换规则

渲染入口：`render(template, data)` → `src/packages/template/engine.js`（零依赖，纯函数）

## 两阶段渲染

| 阶段 | 函数 | 处理内容 |
| --- | --- | --- |
| 1. 区块 | `renderSections()` | `{{#key}}` / `{{^key}}` 循环与作用域 |
| 2. 变量 | `renderVariables()` | `{{path}}` 取值与过滤器 |

**顺序不可颠倒**：先展开区块确定作用域，再在该作用域下替换变量。
循环体内递归调用完整的 `render()`，因此嵌套区块（如 `experience` 内嵌 `details`）可正常工作。

## 区块 `{{#key}}...{{/key}}`

按 `key` 的值类型分四种行为：

| 值的类型 | 行为 |
| --- | --- |
| 数组 | 逐项渲染 body，每项注入元信息 |
| 对象 | 以该对象为作用域渲染 body 一次 |
| 真值（`true` / 非空字符串 / 非零数字） | 以当前作用域渲染 body 一次 |
| 假值（`null` / `undefined` / `false` / `''` / 空数组） | 整块不渲染 |

循环体内可用的元信息：

| 变量 | 含义 |
| --- | --- |
| `{{_index}}` | 下标，从 0 开始 |
| `{{_first}}` | 是否首项（布尔） |
| `{{_last}}` | 是否末项（布尔） |

> 数组项是**原始值**（字符串/数字）时，用 `{{.}}` 取当前项；
> 数组项是**对象**时，直接写字段名，如 `{{company}}`。

## 反向区块 `{{^key}}...{{/key}}`

与正向相反：值为假时渲染，为真时跳过。

实际用例——只在非末项后插入分隔符（对应原来写死在两条经历之间的 `<br />`）：

```html
</li>
{{^_last}}<br />{{/_last}}
{{/experience}}
```

以及按需追加 CSS 类（宽高比偏大的 logo 需要额外的宽幅类）：

```html
<img class="company-logo{{#logo_wide}} company-logo--wide{{/logo_wide}}" src="../{{company_logo}}" />
```

## 变量 `{{path}}`

| 写法 | 含义 |
| --- | --- |
| `{{header.name}}` | 点号路径逐层取值 |
| `{{gpa-rank}}` | 键名可含连字符（正则允许 `[\w.\-]`） |
| `{{.}}` | 当前作用域的值（循环中即当前项） |
| 路径不存在 | 输出空字符串，不报错 |

## 过滤器

语法：`{{path | filter:"参数"}}`

| 过滤器 | 作用 | 示例 |
| --- | --- | --- |
| `join` | 数组拼接，默认 `, ` | `{{information.job | join:"|"}}` → `agent开发|全栈开发|后台开发` |
| `upper` | 转大写 | `{{header.name | upper}}` |

新增过滤器只需在 `packages/template/engine.js` 的 `applyFilter()` 中追加分支。

## 值的替换规则（转义与加粗）

对每个变量值，处理顺序**严格**如下：

```
原始值 → escapeHtml() → **加粗** → <strong> → 输出
```

1. `escapeHtml()`：把 `&` `<` `>` 转成实体，防止数据里的标签被浏览器执行。
2. 再把 `**xxx**` 替换为 `<strong>xxx</strong>`。

因此：

| 数据里的写法 | 渲染结果 |
| --- | --- |
| `**ci 构建嵌入资源**` | `<strong>ci 构建嵌入资源</strong>` |
| `熟练使用 <b>Git</b>` | `熟练使用 &lt;b&gt;Git&lt;/b&gt;` （原样显示，不生效） |
| `** Mysql, Redis **` | `<strong> Mysql, Redis </strong>`（前后空格会保留） |

> 想保留原文里的反斜杠或星号时无转义语法，当前实现不支持。

## 数据约定

| 字段 / 约定 | 说明 |
| --- | --- |
| `**文本**` | 加粗。**不要在数据里写 HTML 标签** |
| `gpa-rank` 等连字符键名 | 支持，模板中直接写 `{{gpa-rank}}` |
| `company_logo` | `res://` 引用，如 `res://logo/xxx.svg`。省略该字段则不渲染 logo；引用指向的文件缺失时该 `<img>` 会被整块剔除，不影响排版 |
| `logo_wide: true` | 宽幅 logo（宽高比 > 2），自动加 `company-logo--wide` 类降低高度 |
| 数组字段 | `education` / `experience` / `project` / `skill` / `details` |
| `details` | `experience` 下是字符串数组；`project` 下是 `{label, content}` 对象数组 |
| `label` 字段 | 模板会自动补冒号，**数据里不要写冒号** |
| `template` | 可选，指定使用哪套模板（对应 `src/template/` 下的目录名） |
| 资源引用 | 一律写成 `res://<namespace>/<路径>`，只能出现在 `src` / `href` 属性上 |
| `src/static/schema.json` | 上述约定的完整声明（JSON Schema draft-07），新增数据文件时对照它填写；该文件被 `packages/resource/data.js` 的 `RESERVED_FILES` 排除，不参与构建；其中 examples 均为虚构示例 |

## 资源引用约定

模板里的图标、样式、logo 一律写成命名空间引用，由 `packages/resource` 解析、
`packages/render/rewriter.js` 重写成 `file://` 绝对地址：

```html
<link rel="stylesheet" href="res://template/index.css" />
<img src="res://assets/phone-solid.svg" width="18px" />
{{#company_logo}}<img class="company-logo" src="{{company_logo}}" alt="{{company}}" />{{/company_logo}}
```

| 写法 | 含义 |
| --- | --- |
| `res://template/index.css` | 当前模板目录下的样式文件 |
| `res://assets/phone-solid.svg` | 公开图标（`src/assets/public/`） |
| `res://logo/kso.svg` | 私有公司 logo（`src/assets/private/`） |
| `{{company_logo}}` | 数据里给出的引用字符串，格式同上 |

约束：

- 引用只能写在 `src` / `href` 属性上，其它位置会在重写阶段直接报错。
- 不要写 `../`、`./` 之类的相对路径，物理目录由命名空间统一映射。
- `onerror="this.style.display='none'"` 这类 `on*` 属性会被净化阶段剔除，
  缺失图标改为在重写阶段整块剔除 `<img>`。
- 协议名与命名空间映射在 `package.json#build.resource`，默认 `res://`；
  改协议后本文所有示例的前缀也要跟着换，见 [configuration.md](./configuration.md)。

## 完整示例

数据：

```json
{
  "template": "default",
  "experience": [
    {
      "company_logo": "res://logo/example-logo.svg",
      "company": "某公司",
      "details": ["使用**加权轮询**实现负载均衡."]
    }
  ]
}
```

模板：

```html
{{#experience}}
  <span>
    {{#company_logo}}<img class="company-logo{{#logo_wide}} company-logo--wide{{/logo_wide}}"
         src="{{company_logo}}" />{{/company_logo}}{{company}}
  </span>
  {{#details}}
    <p>- {{.}}</p>
  {{/details}}
{{/experience}}
```

输出（引用已重写为绝对地址）：

```html
  <span>
    <img class="company-logo"
         src="file:///<项目根>/src/assets/private/example-logo.svg" />某公司
  </span>
    <p>- 使用<strong>加权轮询</strong>实现负载均衡.</p>
```

## 模板维护提示

- 模板里的缩进与换行**不影响 PDF 显示**（HTML 空白折叠），只影响源码可读性，可放心调整。
- 区块标签允许前置缩进（正则含 `[ \t]*`），但闭合标签必须为 `{{/key}}` 且与开标签同名。
- 缺少闭合标签会直接抛错，不会静默吞掉内容。
