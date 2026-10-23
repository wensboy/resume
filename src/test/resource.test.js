const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createResourceManager,
  listDataFiles,
  loadDataFile,
  parseRef,
  isRef,
  isSafePath,
  createRef,
  pathToFileUrl,
} = require('../packages/resource');

const config = require('../config');

function tempManager(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-res-'));
  return {
    dir,
    manager: createResourceManager({
      namespaces: {
        assets: path.join(dir, 'assets'),
        logo: path.join(dir, 'logo'),
        data: path.join(dir, 'data'),
        template: path.join(dir, 'template'),
      },
      ...extra,
    }),
  };
}

test('引用: 解析合法引用', () => {
  assert.deepEqual(parseRef('res://assets/phone.svg'), {
    namespace: 'assets',
    path: 'phone.svg',
  });
});

test('引用: 非法形式返回 null', () => {
  assert.equal(parseRef('assets/phone.svg'), null);
  assert.equal(parseRef('res://assets'), null);
  assert.equal(parseRef('http://x/y'), null);
  assert.equal(isRef('res://a/b'), true);
  assert.equal(isRef('a/b'), false);
});

test('引用: 协议可配置', () => {
  assert.equal(isRef('ref://assets/a.svg', 'ref'), true);
  assert.equal(isRef('res://assets/a.svg', 'ref'), false);
  assert.equal(createRef('assets', 'a.svg', 'ref'), 'ref://assets/a.svg');
  assert.deepEqual(parseRef('ref://assets/a.svg', 'ref'), {
    namespace: 'assets',
    path: 'a.svg',
  });
});

test('引用: 拦住越界路径', () => {
  assert.equal(isSafePath('../secret.svg'), false);
  assert.equal(isSafePath('a/../../secret.svg'), false);
  assert.equal(isSafePath('/etc/passwd'), false);
  assert.equal(isSafePath('C:\\secret.svg'), false);
  assert.equal(isSafePath('%2e%2e/secret.svg'), false);
  assert.equal(isSafePath('icons/phone.svg'), true);
});

test('管理器: 未知命名空间抛错', () => {
  const { manager } = tempManager();
  assert.throws(() => manager.resolve('res://nope/a.svg'), /未知的 res:\/\/ 命名空间/);
});

test('管理器: 越界引用抛错', () => {
  const { manager } = tempManager();
  assert.throws(() => manager.resolve('res://assets/../logo/x.svg'), /越界/);
});

test('命名空间隔离: 每个命名空间只认自己的根目录', () => {
  const { dir, manager } = tempManager();
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'logo'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'logo', 'kso.svg'), '<svg/>');

  assert.equal(manager.exists('res://logo/kso.svg'), true);
  assert.equal(manager.exists('res://assets/kso.svg'), false);
  assert.equal(manager.read('res://logo/kso.svg'), '<svg/>');
});

test('管理器: 自定义协议下解析与列举都跟着协议走', () => {
  const { dir, manager } = tempManager({ protocol: 'ref' });
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data', 'a.json'), '{}');

  assert.equal(manager.exists('ref://data/a.json'), true);
  assert.throws(() => manager.resolve('res://data/a.json'), /不是合法的 ref:\/\//);
  assert.deepEqual(manager.list('data'), ['ref://data/a.json']);
});

test('管理器: 读取缺失资源抛错并带上引用', () => {
  const { manager } = tempManager();
  assert.throws(() => manager.read('res://assets/none.svg'), /读取资源失败/);
});

test('管理器: toFileUrl 输出 file:// 绝对地址', () => {
  const { dir, manager } = tempManager();
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'assets', 'a.svg'), '<svg/>');

  const url = manager.toFileUrl('res://assets/a.svg');
  assert.match(url, /^file:\/\/\//);
  assert.ok(url.endsWith('/assets/a.svg'));
});

test('管理器: 按命名空间列举引用并跳过保留文件', () => {
  const { dir, manager } = tempManager();
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'data', 'b.json'), '{}');
  fs.writeFileSync(path.join(dir, 'data', 'a.json'), '{}');
  fs.writeFileSync(path.join(dir, 'data', 'schema.json'), '{}');
  fs.writeFileSync(path.join(dir, 'data', 'notes.txt'), '');

  assert.deepEqual(manager.list('data', { reserved: ['schema.json'] }), [
    'res://data/a.json',
    'res://data/b.json',
  ]);
});

test('模板隔离: scope 切换到具体模板目录', () => {
  const manager = createResourceManager(config.resource);
  const scoped = manager.scope({ template: 'default' });

  assert.equal(scoped.templateName, 'default');
  assert.equal(scoped.exists('res://template/index.html'), true);
  assert.equal(scoped.exists('res://template/index.css'), true);
});

test('模板隔离: 入口文件名可配置', () => {
  const manager = createResourceManager({
    ...config.resource,
    templateEntry: 'nope.html',
  });
  assert.throws(() => manager.scope({ template: 'default' }), /模板不存在/);
});

test('模板隔离: 不存在的模板抛错并提示可用模板', () => {
  const manager = createResourceManager(config.resource);
  assert.throws(() => manager.scope({ template: 'nope' }), /模板不存在: nope/);
});

test('管理器: 列出可用模板', () => {
  const manager = createResourceManager(config.resource);
  assert.ok(manager.listTemplates().includes('default'));
});

test('数据源: 列出数据文件并排除保留文件', () => {
  const manager = createResourceManager(config.resource);
  const files = listDataFiles(manager);

  assert.ok(files.length > 0);
  assert.ok(files.every((item) => !item.name.includes('schema')));
  assert.deepEqual(
    files.map((item) => item.name),
    [...files.map((item) => item.name)].sort()
  );
});

test('数据源: 加载数据并解析为对象', () => {
  const manager = createResourceManager(config.resource);
  const [first] = listDataFiles(manager);
  const data = loadDataFile(manager, first.ref);

  assert.equal(typeof data, 'object');
  assert.ok(data.header);
});

test('路径工具: 绝对路径转 file:// 地址', () => {
  assert.equal(pathToFileUrl('/tmp/a.html'), 'file:///tmp/a.html');
});
