// 模板语法见 docs/template-syntax.md

const VAR_RE =
  /\{\{\s*(\.|[\w.\-]+)(?:\s*\|\s*(\w+)(?:\s*:\s*"([^"]*)")?)?\s*\}\}/g;

function lookup(context, path) {
  if (path === '.') {
    return context && typeof context === 'object' && '_self' in context
      ? context._self
      : context;
  }
  return path
    .split('.')
    .reduce((acc, key) => (acc == null ? undefined : acc[key]), context);
}

function isFalsey(value) {
  return (
    value == null ||
    value === false ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function applyFilter(value, filter, arg) {
  if (filter === 'join') {
    return Array.isArray(value) ? value.join(arg == null ? ', ' : arg) : value;
  }
  if (filter === 'upper') {
    return value == null ? '' : String(value).toUpperCase();
  }
  return value;
}

function formatValue(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(formatValue).join('');
  // 先转义保证安全, 再把 **强调** 还原成 strong, 避免数据里的标签直接生效
  return escapeHtml(value).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function withMeta(item, index, total) {
  const meta = {
    _index: index,
    _first: index === 0,
    _last: index === total - 1,
  };
  return item !== null && typeof item === 'object'
    ? Object.assign({}, item, meta)
    : Object.assign({ _self: item }, meta);
}

function expand(kind, key, body, context) {
  const value = lookup(context, key);

  if (kind === '^') {
    return isFalsey(value) ? render(body, context) : '';
  }
  if (Array.isArray(value)) {
    return value
      .map((item, index) => render(body, withMeta(item, index, value.length)))
      .join('');
  }
  if (value && typeof value === 'object') {
    return render(body, value);
  }
  return value ? render(body, context) : '';
}

function renderSections(template, context) {
  const re = /[ \t]*\{\{([#^])\s*([\w.\-]+)\s*\}\}/g;
  let result = '';
  let cursor = 0;
  let match;

  while ((match = re.exec(template)) !== null) {
    const key = match[2];
    const closeTag = `{{/${key}}}`;
    const closeIndex = template.indexOf(closeTag, re.lastIndex);
    if (closeIndex < 0) throw new Error(`模板缺少闭合标签: ${closeTag}`);

    const body = template.slice(re.lastIndex, closeIndex);
    result += template.slice(cursor, match.index);
    result += expand(match[1], key, body, context);

    cursor = closeIndex + closeTag.length;
    re.lastIndex = cursor;
  }

  return result + template.slice(cursor);
}

function renderVariables(template, context) {
  return template.replace(VAR_RE, (full, path, filter, arg) =>
    formatValue(applyFilter(lookup(context, path), filter, arg))
  );
}

function render(template, context) {
  return renderVariables(renderSections(template, context), context);
}

module.exports = { render, lookup };
