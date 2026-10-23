const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

// 可配置项全部在 package.json#build, package.json 不能写注释, 键含义见 docs/configuration.md
function readBuildSection() {
  const pkgPath = path.join(rootDir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (!pkg.build) {
    throw new Error('package.json 缺少 build 配置, 见 docs/configuration.md');
  }
  for (const key of ['dirs', 'resource', 'browserPool', 'output']) {
    if (!pkg.build[key]) {
      throw new Error(`package.json#build 缺少 ${key}, 见 docs/configuration.md`);
    }
  }
  return pkg.build;
}

// "${VAR}" 取环境变量; 整值就是占位符且变量为空时返回 undefined(交给下游走默认)
function expandEnv(value) {
  if (Array.isArray(value)) return value.map(expandEnv);
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      result[key] = expandEnv(item);
    }
    return result;
  }
  if (typeof value !== 'string') return value;

  const whole = /^\$\{([A-Za-z_]\w*)\}$/.exec(value);
  if (whole) return process.env[whole[1]] || undefined;
  return value.replace(/\$\{([A-Za-z_]\w*)\}/g, (match, key) => process.env[key] || '');
}

function resolveDir(target) {
  return path.resolve(rootDir, target);
}

const build = expandEnv(readBuildSection());
const namespaces = {};
for (const [name, dir] of Object.entries(build.resource.namespaces || {})) {
  namespaces[name] = resolveDir(dir);
}

const render = build.render || {};

module.exports = {
  rootDir,

  staticDir: namespaces.data,
  privateAssetsDir: namespaces.logo,

  distDir: resolveDir(build.dirs.dist),
  tempDir: resolveDir(build.dirs.temp),

  // 资源访问: 协议 + 命名空间 -> 物理目录
  resource: {
    protocol: build.resource.protocol || 'res',
    defaultTemplate: build.resource.defaultTemplate || 'default',
    templateEntry: build.resource.templateEntry || 'index.html',
    exclude: build.resource.exclude || [],
    namespaces,
  },

  render: {
    sanitize: render.sanitize !== false,
    waitForFonts: render.waitForFonts !== false,
    waitForImages: render.waitForImages !== false,
    readyTimeout: render.readyTimeout == null ? 5000 : render.readyTimeout,
    tempFile: render.tempFile || '.__render_{name}.html',
  },

  browserPool: build.browserPool,
  output: build.output,
};
