const fs = require('fs');
const path = require('path');
const config = require('./config');
const { createResourceManager, listDataFiles } = require('./packages/resource');
const { createRenderer, createBrowserPool } = require('./packages/render');
const { createOutput, resolveOutputPath } = require('./packages/output');

function relativeToRoot(target) {
  return path.relative(config.rootDir, target);
}

function formatResult(name, result) {
  if (result.outputPath) {
    return `${name}.json -> ${relativeToRoot(result.outputPath)} (${(
      result.size / 1024
    ).toFixed(1)} KB)`;
  }

  const { timing, checks } = result;
  return [
    `${name}.json`,
    `[模板 ${result.template}]`,
    `加载 ${timing.loads} 次 avg ${timing.avgMs}ms (min ${timing.minMs} / max ${timing.maxMs})`,
    `图片 ${checks.imgLoaded}/${checks.imgTotal}`,
    `样式表 ${checks.styleSheets}`,
    `字体 ${checks.fonts}`,
    `占位残留 ${checks.leftoverPlaceholder ? '有' : '无'}`,
  ].join(' | ');
}

function removeTempDir() {
  try {
    fs.rmdirSync(config.tempDir);
  } catch (error) {
    // 非空(仍有在途文件)或不存在时跳过
  }
}

// output: 输出器名; template: 统一覆盖数据文件里的选择; only: 只处理指定数据文件
async function build(options = {}) {
  const outputName = options.output || 'pdf';
  const startedAt = Date.now();

  const manager = createResourceManager(config.resource);
  let dataFiles = listDataFiles(manager);
  if (options.only) {
    dataFiles = dataFiles.filter((item) => item.name === options.only);
  }
  if (dataFiles.length === 0) {
    throw new Error(
      `未在 ${relativeToRoot(config.staticDir)} 找到匹配的数据文件`
    );
  }

  console.log(
    `[build] 输出器: ${outputName}${options.template ? ` (模板: ${options.template})` : ''}`
  );
  console.log(
    `[build] 数据: ${dataFiles.length} 份 (${dataFiles
      .map((item) => item.name)
      .join(', ')})`
  );

  // 私有 logo 目录不随仓库公开, 缺失属正常情况, 只提示不中断
  if (!fs.existsSync(config.privateAssetsDir)) {
    console.log(
      `[build] 提示: 未找到 ${relativeToRoot(
        config.privateAssetsDir
      )}, 相关 logo 将自动隐藏`
    );
  }

  const pool = createBrowserPool(config.browserPool);
  const outputOptions = config.output[outputName] || {};
  const output = createOutput(outputName, outputOptions);
  const renderer = createRenderer({
    manager,
    pool,
    output,
    tempDir: config.tempDir,
    defaultTemplate: config.resource.defaultTemplate,
    templateEntry: config.resource.templateEntry,
    tempFile: config.render.tempFile,
    sanitize: config.render.sanitize,
    waitForFonts: config.render.waitForFonts,
    waitForImages: config.render.waitForImages,
    readyTimeout: config.render.readyTimeout,
  });

  if (!fs.existsSync(config.distDir)) {
    fs.mkdirSync(config.distDir, { recursive: true });
  }
  console.log(
    `[build] 浏览器池: ${config.browserPool.type} <=${pool.size} 实例, 并发上限 ${
      pool.concurrency
    }`
  );

  let results = [];
  try {
    results = await Promise.allSettled(
      dataFiles.map((item) =>
        renderer.render({
          dataRef: item.ref,
          outputPath: resolveOutputPath(outputName, {
            distDir: config.distDir,
            name: item.name,
            options: outputOptions,
          }),
          template: options.template || null,
        })
      )
    );
  } finally {
    await pool.close();
    removeTempDir();
  }

  const failures = results.filter((item) => item.status === 'rejected');
  for (const item of results) {
    if (item.status !== 'fulfilled') continue;
    const result = item.value;
    console.log(`[build] ${formatResult(result.name || '', result)}`.trim());
    for (const ref of result.missing || []) {
      console.log(`[build]   缺失资源已剔除: ${ref}`);
    }
  }

  if (failures.length > 0) {
    const reasons = failures.map((item) => item.reason);
    if (reasons.length === 1) throw reasons[0];
    throw new AggregateError(reasons, `${reasons.length} 份简历处理失败`);
  }

  // 校验型输出器: 页面状态不达标时整体判失败, 便于 CI 拦截
  const invalid = results
    .filter((item) => item.status === 'fulfilled' && item.value.ok === false)
    .map((item) => item.value);
  if (invalid.length > 0) {
    throw new Error(
      `页面校验未通过 ${invalid.length} 份: ${invalid
        .map((item) => item.name)
        .join(', ')}`
    );
  }

  console.log(
    `[build] 完成 ${results.length} 份, 耗时 ${Date.now() - startedAt}ms`
  );
  return results.map((item) => item.value);
}

module.exports = { build };
