const { test } = require('node:test');
const assert = require('node:assert/strict');
const { render } = require('../packages/template');

test('变量: 点号路径取值', () => {
  assert.equal(render('{{header.name}}', { header: { name: 'tom' } }), 'tom');
});

test('变量: 键名可含连字符', () => {
  assert.equal(render('{{gpa-rank}}', { 'gpa-rank': '10%' }), '10%');
});

test('变量: 路径不存在时输出空串且不报错', () => {
  assert.equal(render('[{{a.b.c}}]', {}), '[]');
});

test('区块: 数组循环, 逐项渲染', () => {
  const out = render('{{#skill}}<li>{{label}}</li>{{/skill}}', {
    skill: [{ label: '后端' }, { label: '前端' }],
  });
  assert.equal(out, '<li>后端</li><li>前端</li>');
});

test('区块: 循环体内可用元信息', () => {
  const out = render(
    '{{#list}}{{_index}}{{_first}}{{_last}}|{{/list}}',
    { list: ['a', 'b', 'c'] }
  );
  assert.equal(out, '0truefalse|1falsefalse|2falsetrue|');
});

test('区块: 字符串数组用 {{.}} 取当前项', () => {
  assert.equal(render('{{#details}}<p>- {{.}}</p>{{/details}}', {
    details: ['a', 'b'],
  }), '<p>- a</p><p>- b</p>');
});

test('区块: 对象切换作用域', () => {
  const out = render(
    '{{#tech}}{{label}}: {{content}}{{/tech}}',
    { tech: { label: '主要技术', content: 'Go' } }
  );
  assert.equal(out, '主要技术: Go');
});

test('区块: 假值整块不渲染', () => {
  const out = render('a{{#missing}}b{{/missing}}c', {});
  assert.equal(out, 'ac');
});

test('反向区块: 假值时渲染', () => {
  const out = render('{{^_last}}<br />{{/_last}}', { _last: false });
  assert.equal(out, '<br />');
});

test('过滤器: join 用指定分隔符拼接数组', () => {
  const out = render('{{information.job | join:"|"}}', {
    information: { job: ['后端', '全栈'] },
  });
  assert.equal(out, '后端|全栈');
});

test('过滤器: upper 转大写', () => {
  assert.equal(render('{{name | upper}}', { name: 'tom' }), 'TOM');
});

test('过滤器: 未知过滤器原样输出', () => {
  assert.equal(render('{{name | nope}}', { name: 'tom' }), 'tom');
});

test('转义与加粗: 先转义再还原 ** 为 strong', () => {
  assert.equal(
    render('{{text}}', { text: '**加粗**' }),
    '<strong>加粗</strong>'
  );
});

test('转义与加粗: 数据里的 HTML 标签被转义为纯文本', () => {
  assert.equal(
    render('{{text}}', { text: '<b>粗</b>' }),
    '&lt;b&gt;粗&lt;/b&gt;'
  );
});

test('嵌套区块: experience 内嵌 details', () => {
  const template = '{{#experience}}{{#details}}<p>- {{.}}</p>{{/details}}{{/experience}}';
  const out = render(template, {
    experience: [{ details: ['a', 'b'] }, { details: ['c'] }],
  });
  assert.equal(out, '<p>- a</p><p>- b</p><p>- c</p>');
});

test('模板缺少闭合标签时抛错', () => {
  assert.throws(() => render('{{#a}}x', { a: [1] }), /缺少闭合标签/);
});
