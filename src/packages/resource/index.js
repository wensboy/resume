const {
  createResourceManager,
  ResourceManager,
} = require('./manager');
const {
  listDataFiles,
  loadDataFile,
  DATA_NAMESPACE,
} = require('./data');
const ref = require('./ref');

// 统一访问方式: res://<namespace>/<路径>; 引用无法越过自己命名空间的根目录
module.exports = {
  createResourceManager,
  ResourceManager,
  listDataFiles,
  loadDataFile,
  DATA_NAMESPACE,
  ...ref,
};
