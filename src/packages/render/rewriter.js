const { refAttrPattern, refPrefix } = require('../resource');

// 引用 -> file:// 绝对地址, 让临时 HTML 的位置不受约束
// 缺失资源: <img> 剔除整个元素并记录(替代 onerror 隐藏); 其它(如 <link>)直接抛错,
// 样式缺失会让排版崩坏, 不能静默

const IMG_TAG_RE = /<img\b[^>]*>/gi;

function rewriteAttribute(manager, match, prefix, quote, ref) {
  if (!manager.exists(ref)) return null;
  return `${prefix}${quote}${manager.toFileUrl(ref)}${quote}`;
}

function collectRefs(tag, protocol) {
  const refs = [];
  const scanner = new RegExp(refAttrPattern(protocol), 'gi');
  let match;
  while ((match = scanner.exec(tag)) !== null) refs.push(match[3]);
  return refs;
}

// missing 为被剔除的缺失引用
function rewriteRefs(html, manager) {
  if (typeof html !== 'string') {
    throw new Error('rewriteRefs 需要字符串入参');
  }

  const { protocol } = manager;
  const attrRe = () => new RegExp(refAttrPattern(protocol), 'gi');
  const missing = [];

  let result = html.replace(IMG_TAG_RE, (tag) => {
    let broken = false;
    const rewritten = tag.replace(attrRe(), (...args) => {
      const next = rewriteAttribute(manager, ...args);
      if (next === null) {
        broken = true;
        return args[0];
      }
      return next;
    });
    if (broken) {
      missing.push(...collectRefs(tag, protocol));
      return '';
    }
    return rewritten;
  });

  result = result.replace(attrRe(), (...args) => {
    const next = rewriteAttribute(manager, ...args);
    if (next === null) {
      // args: [match, prefix, quote, ref]
      throw new Error(`资源缺失: ${args[3]}(${args[1].trim()}指向的文件不存在)`);
    }
    return next;
  });

  // 仍有引用说明写在了不支持的位置
  if (result.includes(refPrefix(protocol))) {
    throw new Error(
      `存在未解析的 ${refPrefix(protocol)} 引用, 引用只能写在 src / href 属性上`
    );
  }

  return { html: result, missing };
}

module.exports = { rewriteRefs };
