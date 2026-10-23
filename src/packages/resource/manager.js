const fs = require('fs');
const path = require('path');
const {
  DEFAULT_PROTOCOL,
  parseRef,
  isSafePath,
  createRef,
  refPrefix,
  pathToFileUrl,
} = require('./ref');

const TEMPLATE_NAMESPACE = 'template';

// 命名空间互不可见: 引用只能落在自己命名空间的根目录内, 物理映射见 package.json#build.resource
class ResourceManager {
  constructor({
    protocol = DEFAULT_PROTOCOL,
    templateEntry = 'index.html',
    exclude = [],
    namespaces = {},
    templateName = null,
  } = {}) {
    this.protocol = protocol;
    this.templateEntry = templateEntry;
    this.exclude = exclude;
    this.templateName = templateName;
    this.namespaces = new Map();
    for (const [name, root] of Object.entries(namespaces)) {
      this.namespaces.set(name, path.resolve(root));
    }
  }

  // 多模板共用一套引擎, 但彼此看不到对方的目录
  scope({ template } = {}) {
    if (!template) return this;

    const root = this.namespaces.get(TEMPLATE_NAMESPACE);
    if (!root) throw new Error(`未注册 ${TEMPLATE_NAMESPACE} 命名空间`);

    const scoped = new ResourceManager({
      protocol: this.protocol,
      templateEntry: this.templateEntry,
      exclude: this.exclude,
      templateName: template,
    });
    for (const [name, value] of this.namespaces) {
      scoped.namespaces.set(name, value);
    }
    scoped.namespaces.set(TEMPLATE_NAMESPACE, path.join(root, template));

    const entry = createRef(TEMPLATE_NAMESPACE, this.templateEntry, this.protocol);
    if (!scoped.exists(entry)) {
      throw new Error(
        `模板不存在: ${template}(缺少 ${this.templateEntry}), 可用模板: ${
          this.listTemplates().join(', ') || '无'
        }`
      );
    }
    return scoped;
  }

  listTemplates() {
    const root = this.namespaces.get(TEMPLATE_NAMESPACE);
    if (!root || !fs.existsSync(root)) return [];
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .filter((entry) =>
        fs.existsSync(path.join(root, entry.name, this.templateEntry))
      )
      .map((entry) => entry.name)
      .sort();
  }

  resolve(ref) {
    const parsed = parseRef(ref, this.protocol);
    if (!parsed) throw new Error(`不是合法的 ${refPrefix(this.protocol)} 引用: ${ref}`);

    const root = this.namespaces.get(parsed.namespace);
    if (!root) {
      throw new Error(`未知的 ${refPrefix(this.protocol)} 命名空间: ${parsed.namespace}`);
    }
    if (!isSafePath(parsed.path)) {
      throw new Error(`引用越界(不允许绝对路径或 ..): ${ref}`);
    }

    const target = path.resolve(root, parsed.path);
    if (target !== root && !target.startsWith(root + path.sep)) {
      throw new Error(`引用越界(逃出命名空间根目录): ${ref}`);
    }
    return target;
  }

  exists(ref) {
    return fs.existsSync(this.resolve(ref));
  }

  read(ref) {
    const target = this.resolve(ref);
    try {
      return fs.readFileSync(target, 'utf8');
    } catch (error) {
      throw new Error(`读取资源失败: ${ref}\n  ${error.message}`);
    }
  }

  toFileUrl(ref) {
    return pathToFileUrl(this.resolve(ref));
  }

  list(namespace, { ext = '.json', reserved = [] } = {}) {
    const root = this.namespaces.get(namespace);
    if (!root) throw new Error(`未知的 ${refPrefix(this.protocol)} 命名空间: ${namespace}`);
    if (!fs.existsSync(root)) return [];

    const skip = new Set(reserved.map((item) => item.toLowerCase()));
    return fs
      .readdirSync(root)
      .filter((file) => file.toLowerCase().endsWith(ext.toLowerCase()))
      .filter((file) => !skip.has(file.toLowerCase()))
      .sort()
      .map((file) => createRef(namespace, file, this.protocol));
  }
}

function createResourceManager(options = {}) {
  return new ResourceManager(options);
}

module.exports = { ResourceManager, createResourceManager };
