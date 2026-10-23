const path = require('path');

const DEFAULT_PROTOCOL = 'res';
const PATTERN_CACHE = new Map();

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function refPrefix(protocol = DEFAULT_PROTOCOL) {
  return `${protocol}://`;
}

// <protocol>://<namespace>/<相对路径>; 引用不允许越出命名空间根目录
function isRef(value, protocol = DEFAULT_PROTOCOL) {
  return typeof value === 'string' && value.startsWith(refPrefix(protocol));
}

// 非法引用返回 null, 由调用方决定如何处理
function parseRef(ref, protocol = DEFAULT_PROTOCOL) {
  if (!isRef(ref, protocol)) return null;

  let pattern = PATTERN_CACHE.get(protocol);
  if (!pattern) {
    pattern = new RegExp(
      `^${escapeRegExp(protocol)}:\\/\\/([a-z][\\w-]*)\\/(.+)$`
    );
    PATTERN_CACHE.set(protocol, pattern);
  }

  const match = pattern.exec(ref.trim());
  if (!match) return null;
  return { namespace: match[1], path: match[2] };
}

// 属性级匹配: 引用只认 src / href, 供 rewriter 使用
function refAttrPattern(protocol = DEFAULT_PROTOCOL) {
  return `(\\s(?:src|href)\\s*=\\s*)(["'])(${escapeRegExp(
    refPrefix(protocol)
  )}[^"']*)\\2`;
}

function createRef(namespace, rel, protocol = DEFAULT_PROTOCOL) {
  return `${refPrefix(protocol)}${namespace}/${rel}`;
}

function isSafePath(rel) {
  if (!rel) return false;
  // 绝对路径(C:\x 或 /x)与 UNC 一律拒绝
  if (path.isAbsolute(rel) || /^\\\\/.test(rel)) return false;
  if (rel.includes('\0')) return false;

  let decoded = rel;
  try {
    decoded = decodeURIComponent(rel);
  } catch (error) {
    return false; // 非法百分号编码
  }

  for (const candidate of [rel, decoded]) {
    // 盘符(含 URL 编码形式)与 .. 上跳都要挡掉
    if (/^[a-zA-Z]:/.test(candidate)) return false;
    if (candidate.split(/[\\/]/).includes('..')) return false;
  }
  return true;
}

function pathToFileUrl(filePath) {
  const normalized = path.resolve(filePath).replace(/\\/g, '/');
  return normalized.startsWith('/')
    ? `file://${normalized}`
    : `file:///${normalized}`;
}

module.exports = {
  DEFAULT_PROTOCOL,
  refPrefix,
  isRef,
  parseRef,
  refAttrPattern,
  createRef,
  isSafePath,
  pathToFileUrl,
};
