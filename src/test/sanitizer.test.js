const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeHtml } = require('../packages/render/sanitizer');

test('剔除 script 标签及其内容', () => {
  const html = '<div>a</div><script>alert(1)</script><p>b</p>';
  assert.equal(sanitizeHtml(html), '<div>a</div><p>b</p>');
});

test('剔除自闭合 script', () => {
  assert.equal(sanitizeHtml('<p>x<script src="a.js" /></p>'), '<p>x</p>');
});

test('剔除 iframe / object / embed', () => {
  assert.equal(
    sanitizeHtml('<p>a<iframe src="x"></iframe>b<embed src="y" /></p>'),
    '<p>ab</p>'
  );
});

test('剔除 on* 事件属性(含 onerror)', () => {
  const html = '<img src="a.svg" onerror="this.style.display=\'none\'" width="18px" />';
  assert.equal(
    sanitizeHtml(html),
    '<img src="a.svg" width="18px" />'
  );
});

test('剔除无引号的 on* 事件属性', () => {
  assert.equal(sanitizeHtml('<a href="#" onclick=steal()>x</a>'), '<a href="#">x</a>');
});

test('剔除 javascript: 伪协议链接', () => {
  assert.equal(
    sanitizeHtml('<a href="javascript:alert(1)">x</a>'),
    '<a>x</a>'
  );
  assert.equal(
    sanitizeHtml("<img src='javascript:alert(1)' />"),
    '<img />'
  );
});

test('保留排版相关标签与属性(svg / path / class)', () => {
  const html =
    '<svg viewBox="0 0 512 512"><path fill="currentColor" d="M256 8C119 8"></path></svg>';
  assert.equal(sanitizeHtml(html), html);
});

test('保留普通内容与 res:// 引用(引用重写是下一步的事)', () => {
  const html = '<link rel="stylesheet" href="res://template/index.css" />';
  assert.equal(sanitizeHtml(html), html);
});

test('不误伤含 on 字样的普通属性', () => {
  const html = '<div data-donation="1" class="container">x</div>';
  assert.equal(sanitizeHtml(html), html);
});

test('非字符串入参抛错', () => {
  assert.throws(() => sanitizeHtml(null), /需要字符串入参/);
});
