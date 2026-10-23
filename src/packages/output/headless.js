const { pathToFileUrl } = require('../resource');

// 只加载不落盘: 重复加载压测 + 校验页面状态, 任一不通过 ok = false

// 在浏览器里执行, 必须自包含
function collectChecks() {
  const images = Array.from(document.querySelectorAll('img'));
  const loaded = images.filter((img) => img.complete && img.naturalWidth > 0);
  const text = document.body ? document.body.innerText : '';

  return {
    title: document.title,
    styleSheets: document.styleSheets.length,
    fonts: document.fonts ? document.fonts.status : 'unsupported',
    imgTotal: images.length,
    imgLoaded: loaded.length,
    leftoverPlaceholder: /\{\{|\}\}/.test(text),
    scrollHeight: document.documentElement.scrollHeight,
  };
}

function summarize(durations) {
  const total = durations.reduce((sum, item) => sum + item, 0);
  return {
    loads: durations.length,
    totalMs: total,
    avgMs: durations.length ? Math.round(total / durations.length) : 0,
    minMs: durations.length ? Math.min(...durations) : 0,
    maxMs: durations.length ? Math.max(...durations) : 0,
  };
}

module.exports = {
  name: 'headless',
  create(options = {}) {
    const { page: pageOptions = {}, repeat = 1 } = options;

    return {
      name: 'headless',

      async run({ page, load, htmlPath }) {
        const durations = [];
        for (let i = 0; i < Math.max(1, repeat); i += 1) {
          const startedAt = Date.now();
          // 计时包含「字体与图标就绪」的等待, 与真实出图成本对齐
          await load(pathToFileUrl(htmlPath), pageOptions);
          durations.push(Date.now() - startedAt);
        }

        const checks = await page.evaluate(collectChecks);
        const ok =
          checks.imgTotal === checks.imgLoaded &&
          checks.styleSheets > 0 &&
          checks.fonts === 'loaded' &&
          !checks.leftoverPlaceholder;

        return {
          outputPath: null,
          timing: summarize(durations),
          checks,
          ok,
        };
      },
    };
  },
};
