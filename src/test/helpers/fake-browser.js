// 通过 browser-pool 的 browserType 注入点接入, 测试不依赖 playwright 与真实浏览器

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createFakePage(overrides = {}) {
  return {
    goto: async () => {},
    pdf: async () => {},
    evaluate: async () => ({}),
    close: async () => {},
    ...overrides,
  };
}

function createFakeBrowserType(options = {}) {
  const { launchDelay = 0, failLaunch = false } = options;
  const launched = [];
  const closed = [];

  return {
    launched,
    closed,
    launchedCount: () => launched.length,
    closedCount: () => closed.length,

    async launch() {
      if (launchDelay > 0) await sleep(launchDelay);
      if (failLaunch) throw new Error('fake launch failed');

      const browser = {
        handlers: {},
        on(event, fn) {
          this.handlers[event] = fn;
        },
        emit(event) {
          const fn = this.handlers[event];
          if (fn) fn();
        },
        async newContext() {
          return {
            async newPage() {
              return createFakePage();
            },
            async close() {},
          };
        },
        async close() {
          closed.push(browser);
        },
      };

      launched.push(browser);
      return browser;
    },
  };
}

module.exports = { sleep, createFakePage, createFakeBrowserType };
