// 只做减法: 剔除 script / 嵌入容器 / on* 事件 / javascript: 伪协议,
// 排版相关标签与属性(svg / path / class)原样保留

const SCRIPT_RE = /<script\b[^>]*>[\s\S]*?<\/script\s*>|<script\b[^>]*\/\s*>/gi;

const EMBED_RE =
  /<\s*(iframe|object|embed|applet)\b[^>]*>[\s\S]*?<\/\s*\1\s*>|<\s*(?:iframe|object|embed|applet)\b[^>]*\/\s*>/gi;

const EVENT_RE = /\s+on[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;

// 连同属性名与前置空白一起剔除
const JS_URL_RE =
  /\s(?:href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*'|(?:javascript|vbscript):[^\s>]*)/gi;

function sanitizeHtml(html) {
  if (typeof html !== 'string') {
    throw new Error('sanitizeHtml 需要字符串入参');
  }

  return html
    .replace(SCRIPT_RE, '')
    .replace(EMBED_RE, '')
    .replace(EVENT_RE, '')
    .replace(JS_URL_RE, '');
}

module.exports = { sanitizeHtml };
