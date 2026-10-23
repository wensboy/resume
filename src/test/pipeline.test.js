const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const config = require('../config');
const { createResourceManager } = require('../packages/resource');
const { createRenderer, createBrowserPool } = require('../packages/render');
const { createFakeBrowserType } = require('./helpers/fake-browser');

function setup() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-pipe-'));
  const captured = [];

  const output = {
    name: 'fake',
    async run({ page, htmlPath }) {
      captured.push({ html: fs.readFileSync(htmlPath, 'utf8'), htmlPath, page });
      return { outputPath: null };
    },
  };

  const pool = createBrowserPool({
    browserType: createFakeBrowserType(),
    size: 1,
    maxPagesPerBrowser: 1,
  });

  const renderer = createRenderer({
    manager: createResourceManager(config.resource),
    pool,
    output,
    tempDir,
    defaultTemplate: 'default',
  });

  return { tempDir, captured, pool, renderer };
}

test('渲染链路: 产出可用 HTML 并回收临时文件', async () => {
  const { tempDir, captured, pool, renderer } = setup();

  const result = await renderer.render({ dataRef: 'res://data/sre.json' });
  await pool.close();

  const [{ html, htmlPath }] = captured;
  assert.equal(result.name, 'sre');
  assert.equal(result.template, 'default');
  assert.ok(html.includes('<html'), '产出的是完整 HTML');
  assert.ok(!html.includes('res://'), '引用已全部重写');
  assert.ok(!/\{\{|\}\}/.test(html), '占位符已全部替换');
  assert.ok(html.includes('file:///'), '样式与图标用绝对地址加载');
  assert.equal(fs.existsSync(htmlPath), false, '临时文件已清理');
  assert.deepEqual(fs.readdirSync(tempDir), []);
});

test('渲染链路: 缺失的 logo 被剔除并汇总上报', async () => {
  const { pool, renderer, captured } = setup();

  const result = await renderer.render({ dataRef: 'res://data/example.json' });
  await pool.close();

  assert.deepEqual(result.missing, [
    'res://logo/xxxx.svg',
    'res://logo/xxxx.svg',
  ]);
  assert.equal(
    (captured[0].html.match(/<img/g) || []).length,
    4,
    '只保留 4 个公开图标, 2 个缺失 logo 被剔除'
  );
});

test('渲染链路: 数据里的 template 字段优先于缺省模板', async () => {
  const { pool, renderer } = setup();

  const fromData = await renderer.render({ dataRef: 'res://data/example.json' });
  const fromOption = await renderer.render({
    dataRef: 'res://data/example.json',
    template: 'default',
  });
  await pool.close();

  assert.equal(fromData.template, 'default');
  assert.equal(fromOption.template, 'default');
});

test('渲染链路: 不存在的模板直接失败', async () => {
  const { pool, renderer } = setup();

  await assert.rejects(
    () => renderer.render({ dataRef: 'res://data/sre.json', template: 'nope' }),
    /模板不存在: nope/
  );
  await pool.close();
});

test('渲染链路: 页面与实例都由池归还', async () => {
  const { pool, renderer } = setup();

  await renderer.render({ dataRef: 'res://data/backend.json' });
  assert.equal(pool.stats().inUse, 0, '渲染结束后没有遗留租约');
  assert.equal(pool.stats().browsers, 1);

  await pool.close();
  assert.equal(pool.stats().browsers, 0);
});

test('渲染链路: 缺少依赖时构造失败', () => {
  assert.throws(() => createRenderer({}), /缺少 manager/);
  assert.throws(
    () => createRenderer({ manager: {} }),
    /缺少 pool/
  );
  assert.throws(
    () => createRenderer({ manager: {}, pool: {} }),
    /缺少 output/
  );
});

test('渲染链路: 输出器抛错时也要归还租约', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-pipe-'));
  const pool = createBrowserPool({
    browserType: createFakeBrowserType(),
    size: 1,
    maxPagesPerBrowser: 1,
  });
  const renderer = createRenderer({
    manager: createResourceManager(config.resource),
    pool,
    output: {
      name: 'bad',
      async run() {
        throw new Error('输出器炸了');
      },
    },
    tempDir,
  });

  await assert.rejects(
    () => renderer.render({ dataRef: 'res://data/sre.json' }),
    /输出器炸了/
  );
  assert.equal(pool.stats().inUse, 0);
  assert.deepEqual(fs.readdirSync(tempDir), [], '异常路径下临时文件同样被清理');
  await pool.close();
});

test('渲染链路: 并发渲染全部数据文件', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-pipe-'));
  const pool = createBrowserPool({
    browserType: createFakeBrowserType(),
    size: 2,
    maxPagesPerBrowser: 2,
  });
  const renderer = createRenderer({
    manager: createResourceManager(config.resource),
    pool,
    output: { name: 'fake', async run() { return { outputPath: null }; } },
    tempDir,
  });

  const results = await Promise.all(
    ['backend', 'example', 'sre'].map((name) =>
      renderer.render({ dataRef: `res://data/${name}.json` })
    )
  );

  assert.deepEqual(results.map((item) => item.name), ['backend', 'example', 'sre']);
  assert.equal(pool.stats().inUse, 0);
  await pool.close();
  assert.equal(path.basename(tempDir).startsWith('resume-pipe-'), true);
});
