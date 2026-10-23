const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createResourceManager } = require('../packages/resource');
const { rewriteRefs } = require('../packages/render/rewriter');

function setup(files = [], extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-rew-'));
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'template'), { recursive: true });
  for (const file of files) {
    fs.writeFileSync(path.join(dir, file), '<svg/>');
  }
  return createResourceManager({
    namespaces: {
      assets: path.join(dir, 'assets'),
      template: path.join(dir, 'template'),
    },
    ...extra,
  });
}

test('把 res:// 引用重写为 file:// 绝对地址', () => {
  const manager = setup(['assets/phone-solid.svg', 'template/index.css']);
  const { html } = rewriteRefs(
    '<link href="res://template/index.css" /><img src="res://assets/phone-solid.svg" />',
    manager
  );

  assert.ok(!html.includes('res://'));
  assert.match(html, /href="file:\/\/\/[^"]*index\.css"/);
  assert.match(html, /src="file:\/\/\/[^"]*phone-solid\.svg"/);
});

test('图片资源缺失时整块剔除并记录', () => {
  const manager = setup();
  const { html, missing } = rewriteRefs(
    '<span><img class="company-logo" src="res://assets/none.svg" />公司</span>',
    manager
  );

  assert.equal(html, '<span>公司</span>');
  assert.deepEqual(missing, ['res://assets/none.svg']);
});

test('样式表缺失时抛错(排版依赖样式, 不能静默)', () => {
  const manager = setup();
  assert.throws(
    () => rewriteRefs('<link href="res://template/index.css" />', manager),
    /资源缺失: res:\/\/template\/index\.css/
  );
});

test('引用写在非 src/href 位置时抛错', () => {
  const manager = setup(['assets/phone-solid.svg']);
  assert.throws(
    () => rewriteRefs('<div data-src="res://assets/phone-solid.svg"></div>', manager),
    /未解析的 res:\/\/ 引用/
  );
});

test('保留非引用链接(如外链地址)不受影响', () => {
  const manager = setup(['assets/phone-solid.svg']);
  const { html } = rewriteRefs(
    '<img src="res://assets/phone-solid.svg" /><a href="https://github.com/x">Github</a>',
    manager
  );

  assert.ok(html.includes('href="https://github.com/x"'));
});

test('单引号引用同样可重写', () => {
  const manager = setup(['assets/phone-solid.svg']);
  const { html } = rewriteRefs("<img src='res://assets/phone-solid.svg' />", manager);

  assert.match(html, /src='file:\/\/\/[^']*phone-solid\.svg'/);
});

test('自定义协议: 按配置的协议重写', () => {
  const manager = setup(['assets/phone-solid.svg'], { protocol: 'ref' });
  const { html } = rewriteRefs('<img src="ref://assets/phone-solid.svg" />', manager);

  assert.match(html, /src="file:\/\/\/[^"]*phone-solid\.svg"/);
  assert.throws(
    () => rewriteRefs('<div data-src="ref://assets/phone-solid.svg"></div>', manager),
    /未解析的 ref:\/\/ 引用/
  );
});

test('非字符串入参抛错', () => {
  assert.throws(() => rewriteRefs(null, setup()), /需要字符串入参/);
});
