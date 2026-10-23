// playwright 只在实际要用真实浏览器时才加载, 便于测试时注入假实例
const PLAYWRIGHT_TYPES = { chromium: 'chromium', firefox: 'firefox', webkit: 'webkit' };

function loadBrowserType(type) {
  if (!PLAYWRIGHT_TYPES[type]) {
    throw new Error(
      `不支持的浏览器类型: ${type}, 可选 ${Object.keys(PLAYWRIGHT_TYPES).join(' / ')}`
    );
  }
  return require('playwright')[type];
}

// 并发上限 = size * maxPagesPerBrowser, 超出的请求排队而非无限开实例
// 租约制: 调用方拿不到 browser 本体, 页面随租约释放, 无法漏关
// 自愈 + 空闲回收 + close() 统一出口, 保证进程不残留浏览器

// 去掉未设置的项, 让 executablePath 留空时走 playwright 的默认查找
function compact(options = {}) {
  const result = {};
  for (const [key, value] of Object.entries(options)) {
    if (value != null) result[key] = value;
  }
  return result;
}

async function closeBrowser(slot) {
  const browser = await slot.ready.catch(() => null);
  if (browser) await browser.close().catch(() => {});
}

class BrowserLease {
  constructor(pool, slot) {
    this.pool = pool;
    this.slot = slot;
    this.context = null;
    this.released = false;
  }

  async newPage() {
    if (this.released) throw new Error('租约已释放, 不能再创建页面');
    if (!this.context) {
      this.context = await this.slot.browser.newContext();
    }
    return this.context.newPage();
  }

  async release() {
    if (this.released) return;
    this.released = true;

    const { context } = this;
    this.context = null;
    // 关闭 context 会连带关闭其下所有页面, 页面级异常不影响额度归还
    if (context) await context.close().catch(() => {});

    this.pool._returnSlot(this.slot);
  }
}

class BrowserPool {
  constructor(options = {}) {
    const {
      type = 'chromium',
      browserType = null, // 测试时可注入假实例, 不加载 playwright
      launch = {},
      size = 1,
      maxPagesPerBrowser = 1,
      idleTimeout = 0,
      acquireTimeout = 0,
    } = options;

    if (!browserType && !PLAYWRIGHT_TYPES[type]) {
      throw new Error(
        `不支持的浏览器类型: ${type}, 可选 ${Object.keys(PLAYWRIGHT_TYPES).join(' / ')}`
      );
    }

    this.type = type;
    this.browserType = browserType;
    this.launchOptions = compact(launch);
    this.size = Math.max(1, size);
    this.maxPagesPerBrowser = Math.max(1, maxPagesPerBrowser);
    this.idleTimeout = Math.max(0, idleTimeout);
    this.acquireTimeout = Math.max(0, acquireTimeout);

    this.slots = [];
    this.waiters = new Set();
    this.closed = false;
  }

  get concurrency() {
    return this.size * this.maxPagesPerBrowser;
  }

  async acquire() {
    if (this.closed) throw new Error('浏览器池已关闭, 不能再借出实例');

    const deadline =
      this.acquireTimeout > 0 ? Date.now() + this.acquireTimeout : null;
    const slot = await this._acquireSlot(deadline);

    // 借用期间池被关闭: 归还额度, 不把已关掉的实例交出去
    if (this.closed) {
      this._returnSlot(slot);
      throw new Error('浏览器池已关闭, 未完成的渲染任务被放弃');
    }

    return new BrowserLease(this, slot);
  }

  // 调用前应先等所有任务结束, 否则在途页面会被强制中断
  async close() {
    if (this.closed) return;
    this.closed = true;

    const slots = this.slots.slice();
    this.slots.length = 0;

    const waiters = Array.from(this.waiters);
    this.waiters.clear();

    for (const slot of slots) {
      slot.dead = true;
      clearTimeout(slot.idleTimer);
      slot.idleTimer = null;
    }
    for (const waiter of waiters) {
      waiter.reject(new Error('浏览器池已关闭, 未完成的渲染任务被放弃'));
    }

    await Promise.all(slots.map(closeBrowser));
  }

  stats() {
    return {
      browsers: this.slots.length,
      maxBrowsers: this.size,
      concurrency: this.concurrency,
      inUse: this.slots.reduce((sum, slot) => sum + slot.leased, 0),
    };
  }

  async _acquireSlot(deadline) {
    for (;;) {
      // 同步占位, 避免并发请求同时命中同一个额度
      const slot = this._reserve();

      if (slot) {
        try {
          await slot.ready;
        } catch (error) {
          this._dropSlot(slot);
          throw error;
        }
        slot.pending -= 1;
        slot.leased += 1;
        clearTimeout(slot.idleTimer);
        slot.idleTimer = null;
        return slot;
      }

      await this._waitForCapacity(deadline);
    }
  }

  _reserve() {
    if (this.closed) return null;

    let slot = this.slots.find(
      (item) => item.leased + item.pending < this.maxPagesPerBrowser
    );
    if (!slot && this.slots.length < this.size) slot = this._createSlot();

    if (!slot) return null;
    slot.pending += 1;
    return slot;
  }

  _createSlot() {
    const slot = {
      browser: null,
      ready: null,
      leased: 0,
      pending: 0,
      dead: false,
      idleTimer: null,
    };

    if (!this.browserType) this.browserType = loadBrowserType(this.type);

    slot.ready = this.browserType
      .launch(this.launchOptions)
      .then((browser) => {
        // 启动完成时池若已关闭/已摘除, 立刻关掉, 避免进程残留
        if (slot.dead) {
          browser.close().catch(() => {});
          throw new Error('浏览器实例启动完成时, 池已关闭或已回收该实例');
        }
        slot.browser = browser;
        browser.on('disconnected', () => this._dropSlot(slot));
        return browser;
      })
      .catch((error) => {
        if (!slot.dead) this._dropSlot(slot);
        throw error;
      });

    this.slots.push(slot);
    return slot;
  }

  _returnSlot(slot) {
    slot.leased -= 1;
    if (slot.leased < 0) slot.leased = 0;

    if (slot.dead) {
      this._notify();
      return;
    }

    if (this.idleTimeout > 0 && slot.leased === 0 && slot.pending === 0) {
      clearTimeout(slot.idleTimer);
      slot.idleTimer = setTimeout(() => this._reap(slot), this.idleTimeout);
      // 空闲回收不能拖住进程退出
      if (slot.idleTimer.unref) slot.idleTimer.unref();
    }

    this._notify();
  }

  _reap(slot) {
    slot.idleTimer = null;
    if (slot.dead || slot.leased > 0 || slot.pending > 0) return;
    this._dropSlot(slot);
  }

  _dropSlot(slot) {
    const index = this.slots.indexOf(slot);
    if (index >= 0) this.slots.splice(index, 1);

    slot.dead = true;
    clearTimeout(slot.idleTimer);
    slot.idleTimer = null;

    const { browser } = slot;
    slot.browser = null;
    if (browser) browser.close().catch(() => {});

    this._notify();
  }

  _waitForCapacity(deadline) {
    return new Promise((resolve, reject) => {
      // 池在排队期间被关闭时立即失败, 避免挂死
      if (this.closed) {
        reject(new Error('浏览器池已关闭, 未完成的渲染任务被放弃'));
        return;
      }

      let timer = null;
      const fail = () => {
        cleanup();
        reject(
          new Error(
            `等待浏览器实例超时(${this.acquireTimeout}ms), 可增大 size / maxPagesPerBrowser`
          )
        );
      };
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        this.waiters.delete(waiter);
      };
      const waiter = {
        // 被唤醒后交给 _acquireSlot 重试占位, 抢不到会带着原 deadline 继续等
        wake: () => {
          cleanup();
          resolve();
        },
        reject: (error) => {
          cleanup();
          reject(error);
        },
      };

      if (deadline != null) {
        const wait = deadline - Date.now();
        if (wait <= 0) {
          fail();
          return;
        }
        timer = setTimeout(fail, wait);
      }

      this.waiters.add(waiter);
    });
  }

  _notify() {
    for (const waiter of Array.from(this.waiters)) waiter.wake();
  }
}

function createBrowserPool(options = {}) {
  return new BrowserPool(options);
}

module.exports = { BrowserPool, BrowserLease, createBrowserPool };
