const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createBrowserPool } = require('../packages/render/browser-pool');
const {
  sleep,
  createFakeBrowserType,
} = require('./helpers/fake-browser');

async function use(pool, holdMs = 0) {
  const lease = await pool.acquire();
  try {
    const page = await lease.newPage();
    if (holdMs > 0) await sleep(holdMs);
    void page;
  } finally {
    await lease.release();
  }
}

test('懒启动: 没有请求时不启动任何实例', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({ browserType, size: 2, maxPagesPerBrowser: 2 });

  assert.equal(browserType.launchedCount(), 0);
  await pool.close();
  assert.equal(browserType.launchedCount(), 0);
});

test('并发上限 = size * maxPagesPerBrowser', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({ browserType, size: 2, maxPagesPerBrowser: 2 });

  let live = 0;
  let peak = 0;
  const task = async () => {
    const lease = await pool.acquire();
    live += 1;
    peak = Math.max(peak, live);
    await sleep(20);
    live -= 1;
    await lease.release();
  };

  await Promise.all([task(), task(), task(), task(), task()]);

  assert.equal(peak, 4);
  assert.equal(pool.stats().concurrency, 4);
  assert.equal(browserType.launchedCount(), 2);
  await pool.close();
});

test('串行: size=1,maxPages=1 时逐个执行', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({ browserType, size: 1, maxPagesPerBrowser: 1 });

  let live = 0;
  let peak = 0;
  const task = async () => {
    const lease = await pool.acquire();
    live += 1;
    peak = Math.max(peak, live);
    await sleep(10);
    live -= 1;
    await lease.release();
  };

  await Promise.all([task(), task(), task()]);

  assert.equal(peak, 1);
  assert.equal(browserType.launchedCount(), 1);
  await pool.close();
});

test('排队超时: 等不到额度时抛错', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({
    browserType,
    size: 1,
    maxPagesPerBrowser: 1,
    acquireTimeout: 20,
  });

  const results = await Promise.allSettled([
    use(pool, 60),
    use(pool),
  ]);

  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /等待浏览器实例超时/);
  await pool.close();
});

test('自愈: 实例断开后摘除并另起实例', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({ browserType, size: 1, maxPagesPerBrowser: 1 });

  await use(pool);
  assert.equal(pool.stats().browsers, 1);

  browserType.launched[0].emit('disconnected');
  assert.equal(pool.stats().browsers, 0);

  await use(pool);
  assert.equal(pool.stats().browsers, 1);
  assert.equal(browserType.launchedCount(), 2);
  await pool.close();
});

test('自愈: 在途实例崩溃时归还额度不报错', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({ browserType, size: 1, maxPagesPerBrowser: 1 });

  const lease = await pool.acquire();
  await lease.newPage();
  browserType.launched[0].emit('disconnected');
  await lease.release();

  assert.equal(pool.stats().browsers, 0);
  await pool.close();
});

test('空闲回收: 超时后关闭实例, 再次取用重新拉起', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({
    browserType,
    size: 1,
    maxPagesPerBrowser: 1,
    idleTimeout: 20,
  });

  await use(pool);
  assert.equal(pool.stats().browsers, 1);

  await sleep(60);
  assert.equal(pool.stats().browsers, 0);
  assert.equal(browserType.closedCount(), 1);

  await use(pool);
  assert.equal(browserType.launchedCount(), 2);
  await pool.close();
});

test('启动失败: 抛出原始错误且不残留槽位', async () => {
  const browserType = createFakeBrowserType({ failLaunch: true });
  const pool = createBrowserPool({ browserType, size: 1, maxPagesPerBrowser: 1 });

  await assert.rejects(() => use(pool), /fake launch failed/);
  assert.equal(pool.stats().browsers, 0);
  await pool.close();
});

test('关闭: 关闭全部实例并拦截后续借用', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({ browserType, size: 1, maxPagesPerBrowser: 1 });

  await use(pool);
  await pool.close();

  assert.equal(pool.stats().browsers, 0);
  assert.equal(browserType.closedCount(), 1);
  await assert.rejects(() => pool.acquire(), /浏览器池已关闭/);
});

test('关闭: 唤醒排队中的请求并让其失败', async () => {
  const browserType = createFakeBrowserType();
  const pool = createBrowserPool({ browserType, size: 1, maxPagesPerBrowser: 1 });

  const pending = use(pool, 50);
  const queued = use(pool);
  await pool.close();

  const results = await Promise.allSettled([pending, queued]);
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /浏览器池已关闭|未完成的渲染任务被放弃/);
});

test('构造参数: 未知浏览器类型抛错', () => {
  assert.throws(() => createBrowserPool({ type: 'nope' }), /不支持的浏览器类型/);
});

test('构造参数: 非法 size 与 maxPagesPerBrowser 被兜底为 1', () => {
  const pool = createBrowserPool({
    browserType: createFakeBrowserType(),
    size: 0,
    maxPagesPerBrowser: -1,
  });

  assert.equal(pool.stats().concurrency, 1);
});
