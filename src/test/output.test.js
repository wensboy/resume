const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  createOutput,
  getOutput,
  listOutputs,
  resolveOutputPath,
} = require('../packages/output');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'resume-out-'));
}

const DEFAULT_CHECKS = {
  title: 'tom',
  styleSheets: 1,
  fonts: 'loaded',
  imgTotal: 6,
  imgLoaded: 6,
  leftoverPlaceholder: false,
  scrollHeight: 1000,
};

function harness({ checks = DEFAULT_CHECKS, ready = { fonts: 'loaded', images: 6 } } = {}) {
  const calls = [];
  const page = {
    async pdf(options) {
      calls.push(['pdf', options]);
      fs.writeFileSync(options.path, '%PDF-1.4 fake');
    },
    async evaluate() {
      calls.push(['checks']);
      return checks;
    },
  };
  const load = async (url, options) => {
    calls.push(['load', url, options]);
    return ready;
  };

  return { page, load, calls, names: () => calls.map((call) => call[0]) };
}

test('注册表: 内置 pdf 与 headless 两个输出器', () => {
  assert.deepEqual(listOutputs(), ['headless', 'pdf']);
});

test('注册表: 未知输出器抛错并列出可选项', () => {
  assert.throws(() => createOutput('nope'), /未知输出器: nope/);
  assert.throws(() => getOutput('nope'), /未知输出器: nope/);
});

test('注册表: 产物路径与文件名模板可配置', () => {
  assert.equal(
    resolveOutputPath('pdf', { distDir: '/x/dist', name: 'backend' }),
    path.join('/x', 'dist', 'backend.pdf')
  );
  assert.equal(
    resolveOutputPath('pdf', {
      distDir: '/x/dist',
      name: 'backend',
      options: { filename: '{name}-简历.pdf' },
    }),
    path.join('/x', 'dist', 'backend-简历.pdf')
  );
  assert.equal(
    resolveOutputPath('headless', { distDir: '/x/dist', name: 'backend' }),
    null,
    'headless 不落盘'
  );
});

test('pdf 输出器: 先加载并就绪, 再导出', async () => {
  const output = createOutput('pdf', {
    page: { waitUntil: 'networkidle' },
    pdf: { format: 'A4' },
  });
  const dir = tempDir();
  const target = path.join(dir, 'a.pdf');
  const { page, load, names, calls } = harness();

  const result = await output.run({
    page,
    load,
    htmlPath: path.join(dir, 'a.html'),
    outputPath: target,
  });

  assert.equal(result.outputPath, target);
  assert.equal(result.size, 13);
  assert.deepEqual(result.ready, { fonts: 'loaded', images: 6 });
  assert.deepEqual(names(), ['load', 'pdf'], '页面就绪后才出图');
  assert.match(calls[0][1], /^file:\/\//);
  assert.deepEqual(calls[0][2], { waitUntil: 'networkidle' });
  assert.equal(calls[1][1].format, 'A4');
  assert.equal(calls[1][1].path, target);
});

test('pdf 输出器: 缺少 outputPath 时抛错', async () => {
  const output = createOutput('pdf');
  const { page, load } = harness();
  await assert.rejects(
    () => output.run({ page, load, htmlPath: '/a.html' }),
    /缺少 outputPath/
  );
});

test('headless 输出器: 重复加载并统计耗时', async () => {
  const output = createOutput('headless', { repeat: 3 });
  const { page, load } = harness();

  const result = await output.run({ page, load, htmlPath: '/a.html' });

  assert.equal(result.outputPath, null);
  assert.equal(result.timing.loads, 3);
  assert.ok(result.timing.avgMs >= 0);
});

test('headless 输出器: 全部通过时 ok 为 true', async () => {
  const output = createOutput('headless', { repeat: 1 });
  const { page, load } = harness();
  const result = await output.run({ page, load, htmlPath: '/a.html' });

  assert.equal(result.ok, true);
  assert.equal(result.checks.imgLoaded, result.checks.imgTotal);
  assert.equal(result.checks.styleSheets > 0, true);
  assert.equal(result.checks.fonts, 'loaded');
});

test('headless 输出器: 图片未全部加载时 ok 为 false', async () => {
  const output = createOutput('headless', { repeat: 1 });
  const { page, load } = harness({
    checks: { ...DEFAULT_CHECKS, imgTotal: 6, imgLoaded: 4 },
  });

  const result = await output.run({ page, load, htmlPath: '/a.html' });
  assert.equal(result.ok, false);
});

test('headless 输出器: 样式未生效时 ok 为 false', async () => {
  const output = createOutput('headless', { repeat: 1 });
  const { page, load } = harness({ checks: { ...DEFAULT_CHECKS, styleSheets: 0 } });

  const result = await output.run({ page, load, htmlPath: '/a.html' });
  assert.equal(result.ok, false);
});

test('headless 输出器: 字体未就绪时 ok 为 false', async () => {
  const output = createOutput('headless', { repeat: 1 });
  const { page, load } = harness({ checks: { ...DEFAULT_CHECKS, fonts: 'loading' } });

  const result = await output.run({ page, load, htmlPath: '/a.html' });
  assert.equal(result.ok, false);
});

test('headless 输出器: 占位符残留时 ok 为 false', async () => {
  const output = createOutput('headless', { repeat: 1 });
  const { page, load } = harness({
    checks: { ...DEFAULT_CHECKS, leftoverPlaceholder: true },
  });

  const result = await output.run({ page, load, htmlPath: '/a.html' });
  assert.equal(result.ok, false);
});
