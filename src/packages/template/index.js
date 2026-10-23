const { render, lookup } = require('./engine');

// 纯函数出口: 不碰文件系统、不认识 res://, 也不认识浏览器
module.exports = { render, lookup };
