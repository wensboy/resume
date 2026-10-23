const path = require('path');
const { build } = require('./build');
const { listOutputs } = require('./packages/output');

// 只支持 --output / --template / --only 三个参数, 不引 CLI 库
function parseArgs(argv = []) {
  const options = {};
  for (const arg of argv) {
    const match = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!match) continue;
    options[match[1]] = match[2] == null ? true : match[2];
  }
  return options;
}

function printUsage(message) {
  if (message) console.error(message);
  console.error(
    `用法: node ${path.relative(process.cwd(), __filename)} [--output=${listOutputs().join('|')}] [--template=名字] [--only=数据文件名]`
  );
}

(async () => {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    printUsage();
    return;
  }

  if (options.output && !listOutputs().includes(options.output)) {
    printUsage(`未知输出器: ${options.output}`);
    process.exitCode = 1;
    return;
  }

  try {
    await build({
      output: options.output || 'pdf',
      template: typeof options.template === 'string' ? options.template : null,
      only: typeof options.only === 'string' ? options.only : null,
    });
  } catch (error) {
    console.error(`[build] 失败: ${error.message}`);
    // 并发渲染时可能同时失败多份, 逐条列出原因
    if (Array.isArray(error.errors)) {
      for (const item of error.errors) {
        console.error(`  - ${item.message}`);
      }
    }
    process.exitCode = 1;
  }
})();
