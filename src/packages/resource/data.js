const path = require('path');
const { parseRef } = require('./ref');

const DATA_NAMESPACE = 'data';

function listDataFiles(manager) {
  if (!manager) throw new Error('listDataFiles 缺少管理器');

  return manager.list(DATA_NAMESPACE, { reserved: manager.exclude }).map((ref) => ({
    name: path.basename(parseRef(ref, manager.protocol).path, '.json'),
    ref,
  }));
}

function loadDataFile(manager, ref) {
  const raw = manager.read(ref);
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`解析 JSON 失败: ${ref}\n  ${error.message}`);
  }
}

module.exports = { DATA_NAMESPACE, listDataFiles, loadDataFile };
