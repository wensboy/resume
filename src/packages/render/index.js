const fs = require('fs');
const path = require('path');
const { render: renderTemplate } = require('../template');
const { loadDataFile, createRef } = require('../resource');
const { sanitizeHtml } = require('./sanitizer');
const { rewriteRefs } = require('./rewriter');
const { createBrowserPool } = require('./browser-pool');
const { gotoPage } = require('./page');

function removeFile(filePath) {
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    // 已被清理则跳过, 不覆盖真正的渲染错误
  }
}

// 产物形态由输出器决定, 渲染器负责把页面准备妥当并归还资源
function createRenderer(options = {}) {
  const {
    manager,
    pool,
    output,
    tempDir,
    defaultTemplate = 'default',
    templateEntry = 'index.html',
    tempFile = '.__render_{name}.html',
    sanitize = true,
    waitForFonts = true,
    waitForImages = true,
    readyTimeout = 5000,
  } = options;

  if (!manager) throw new Error('createRenderer 缺少 manager');
  if (!pool) throw new Error('createRenderer 缺少 pool');
  if (!output) throw new Error('createRenderer 缺少 output');
  if (!tempDir) throw new Error('createRenderer 缺少 tempDir');

  const templateRef = createRef('template', templateEntry, manager.protocol);

  async function render({ dataRef, outputPath = null, template = null }) {
    const data = loadDataFile(manager, dataRef);
    const scope = manager.scope({
      template: template || data.template || defaultTemplate,
    });

    const rendered = renderTemplate(scope.read(templateRef), data);
    const safeHtml = sanitize ? sanitizeHtml(rendered) : rendered;
    const { html, missing } = rewriteRefs(safeHtml, scope);

    const name = path.basename(dataRef, '.json');
    const htmlPath = path.join(tempDir, tempFile.replace('{name}', name));
    fs.mkdirSync(tempDir, { recursive: true });
    fs.writeFileSync(htmlPath, html);

    const lease = await pool.acquire();
    try {
      const page = await lease.newPage();
      const load = (url, gotoOptions = {}) =>
        gotoPage(page, url, gotoOptions, {
          fonts: waitForFonts,
          images: waitForImages,
          timeout: readyTimeout,
        });

      const result = await output.run({ page, load, htmlPath, outputPath, name });
      return { ...result, name, template: scope.templateName, missing };
    } finally {
      await lease.release();
      removeFile(htmlPath);
    }
  }

  return { render };
}

module.exports = { createRenderer, createBrowserPool, rewriteRefs, sanitizeHtml };
