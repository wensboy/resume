const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const configPath = require.resolve('../config');
const rootDir = path.resolve(__dirname, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

function loadConfig() {
  delete require.cache[configPath];
  return require(configPath);
}

test('配置来源: 可配置项都在 package.json#build', () => {
  assert.ok(pkg.build, 'package.json 需要 build 段');
  for (const key of ['dirs', 'resource', 'render', 'browserPool', 'output']) {
    assert.ok(pkg.build[key], `package.json#build 缺少 ${key}`);
  }
});

test('配置: 命名空间映射为绝对路径', () => {
  const config = loadConfig();
  const { namespaces } = config.resource;

  assert.deepEqual(Object.keys(namespaces).sort(), [
    'assets',
    'data',
    'logo',
    'template',
  ]);
  for (const [name, dir] of Object.entries(namespaces)) {
    assert.equal(path.isAbsolute(dir), true, `${name} 应为绝对路径`);
    assert.ok(dir.startsWith(rootDir));
  }
});

test('配置: 协议与模板入口可配置且有默认值', () => {
  const config = loadConfig();

  assert.equal(config.resource.protocol, pkg.build.resource.protocol);
  assert.equal(config.resource.defaultTemplate, pkg.build.resource.defaultTemplate);
  assert.equal(config.resource.templateEntry, pkg.build.resource.templateEntry);
});

test('配置: render 参数带上缺省兜底', () => {
  const config = loadConfig();

  assert.equal(typeof config.render.sanitize, 'boolean');
  assert.equal(typeof config.render.waitForFonts, 'boolean');
  assert.equal(typeof config.render.waitForImages, 'boolean');
  assert.equal(typeof config.render.readyTimeout, 'number');
  assert.match(config.render.tempFile, /\{name\}/);
});

test('配置: 目录与实际构建目录一致', () => {
  const config = loadConfig();

  assert.equal(config.distDir, path.join(rootDir, pkg.build.dirs.dist));
  assert.equal(config.tempDir, path.join(rootDir, pkg.build.dirs.temp));
  assert.equal(config.staticDir, config.resource.namespaces.data);
  assert.equal(config.privateAssetsDir, config.resource.namespaces.logo);
});

test('配置: 输出器参数原样透出', () => {
  const config = loadConfig();

  assert.equal(config.output.pdf.filename, pkg.build.output.pdf.filename);
  assert.equal(config.output.headless.repeat, pkg.build.output.headless.repeat);
  assert.equal(typeof config.browserPool.size, 'number');
});

test('配置: ${VAR} 未设置时留空, 设置后取环境变量', () => {
  const original = process.env.CHROMIUM_PATH;
  try {
    delete process.env.CHROMIUM_PATH;
    assert.equal(loadConfig().browserPool.launch.executablePath, undefined);

    process.env.CHROMIUM_PATH = '/opt/chromium';
    assert.equal(loadConfig().browserPool.launch.executablePath, '/opt/chromium');
  } finally {
    if (original == null) delete process.env.CHROMIUM_PATH;
    else process.env.CHROMIUM_PATH = original;
    loadConfig();
  }
});
