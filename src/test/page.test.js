const { test } = require('node:test');
const assert = require('node:assert/strict');
const { gotoPage, waitUntilReady } = require('../packages/render/page');

function withDocument(fake, fn) {
  const original = global.document;
  global.document = fake;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      global.document = original;
    });
}

test('就绪判定: 字体 ready 后返回字体状态与图片数量', async () => {
  let waited = false;
  const ready = {
    then(resolve) {
      waited = true;
      resolve();
    },
  };

  const info = await withDocument(
    { fonts: { status: 'loaded', ready }, images: [{ complete: true }] },
    () => waitUntilReady()
  );

  assert.equal(waited, true, '等待了 document.fonts.ready');
  assert.deepEqual(info, { fonts: 'loaded', images: 1 });
});

test('就绪判定: 未完成加载的图片会被等待', async () => {
  const events = [];
  const pendingImage = {
    complete: false,
    addEventListener(event, handler) {
      events.push(event);
      if (event === 'load') handler();
    },
  };

  await withDocument(
    {
      fonts: { status: 'loaded', ready: Promise.resolve() },
      images: [{ complete: true }, pendingImage],
    },
    () => waitUntilReady()
  );

  assert.deepEqual(events, ['load', 'error'], 'load 与 error 都要兜住');
});

test('就绪判定: 可关闭字体与图片等待', async () => {
  const info = await withDocument(
    {
      fonts: { status: 'loading', ready: new Promise(() => {}) },
      images: [{ complete: false, addEventListener() {} }],
    },
    () => waitUntilReady({ fonts: false, images: false, timeout: 0 })
  );

  assert.equal(info.fonts, 'loading', '未等待字体, 状态原样返回');
  assert.equal(info.images, 1);
});

test('就绪判定: 超时会结束等待', async () => {
  const startedAt = Date.now();
  await withDocument(
    {
      fonts: { status: 'loading', ready: new Promise(() => {}) },
      images: [],
    },
    () => waitUntilReady({ timeout: 30 })
  );

  assert.ok(Date.now() - startedAt >= 25, '超时后不再阻塞');
});

test('就绪判定: 环境没有字体 API 时降级为 unsupported', async () => {
  const info = await withDocument({ images: [] }, () => waitUntilReady());

  assert.equal(info.fonts, 'unsupported');
  assert.equal(info.images, 0);
});

test('gotoPage: 先导航再等就绪, 并透传参数', async () => {
  const calls = [];
  const page = {
    async goto(url, options) {
      calls.push(['goto', url, options]);
    },
    async evaluate(fn, options) {
      calls.push(['evaluate', typeof fn, options]);
      return { fonts: 'loaded', images: 3 };
    },
  };

  const info = await gotoPage(
    page,
    'file:///a.html',
    { waitUntil: 'networkidle' },
    { fonts: true, images: false, timeout: 1000 }
  );

  assert.deepEqual(info, { fonts: 'loaded', images: 3 });
  assert.deepEqual(calls, [
    ['goto', 'file:///a.html', { waitUntil: 'networkidle' }],
    ['evaluate', 'function', { fonts: true, images: false, timeout: 1000 }],
  ]);
});

test('gotoPage: 导航失败时不继续等待就绪', async () => {
  let evaluated = false;
  const page = {
    async goto() {
      throw new Error('导航失败');
    },
    async evaluate() {
      evaluated = true;
    },
  };

  await assert.rejects(() => gotoPage(page, 'file:///a.html'), /导航失败/);
  assert.equal(evaluated, false);
});
