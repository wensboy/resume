const pdf = require('./pdf');
const headless = require('./headless');

// 一个文件一个输出器, 新增输出器时在这里登记
const OUTPUTS = { [pdf.name]: pdf, [headless.name]: headless };

function listOutputs() {
  return Object.keys(OUTPUTS).sort();
}

function getOutput(name) {
  const definition = OUTPUTS[name];
  if (!definition) {
    throw new Error(`未知输出器: ${name}, 可选 ${listOutputs().join(' / ')}`);
  }
  return definition;
}

function createOutput(name, options = {}) {
  return getOutput(name).create(options);
}

// 产物路径由输出器决定; 不产文件的输出器返回 null
function resolveOutputPath(name, context) {
  const { resolveOutputPath: resolve } = getOutput(name);
  return typeof resolve === 'function' ? resolve(context) : null;
}

module.exports = { getOutput, createOutput, listOutputs, resolveOutputPath };
