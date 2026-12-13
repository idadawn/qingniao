import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const manifest = JSON.parse(read('src/manifest.json'));

test('新增的表格 API 权限只在快速连接时申请', () => {
  assert.deepEqual(manifest.host_permissions, ['https://open.feishu.cn/*']);
  assert.deepEqual(manifest.optional_host_permissions, ['https://base-api.feishu.cn/*']);
  assert.equal(manifest.version, JSON.parse(read('package.json')).version);
});

test('首次连接只要求表格链接和授权码，自建应用和重置操作默认收起', () => {
  const html = read('src/' + manifest.options_ui.page);
  const inputs = [...html.matchAll(/<input\b[^>]*>/g)].map(match => match[0]);
  const required = inputs.filter(tag => /\brequired\b/.test(tag) && !/\bdisabled\b/.test(tag));
  assert.deepEqual(required.map(tag => tag.match(/\bid="([^"]+)"/)[1]), ['table-url', 'personal-token']);
  assert.match(required[0], /type="url"/);
  assert.match(required[1], /type="password"/);
  assert.match(html, /<div id="oauth-fields" hidden>/);
  assert.match(html, /<details id="advanced" hidden>/);
  assert.match(html, /data-i18n="optionsDisclosure"/);
});

test('正式版名称、双语说明和商店截图与设置页对应', () => {
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(read('CHANGELOG.md').includes('## [' + manifest.version + ']'));
  for (const [locale, guide, listing] of [
    ['zh_CN', 'README.md', 'listing-zh-CN.txt'], ['en', 'docs/guide-en.md', 'listing-en.txt'],
  ]) {
    const labels = JSON.parse(read('src/_locales/' + locale + '/messages.json'));
    for (const key of ['extensionName', 'extTitle', 'popupTitle', 'optionsTitle']) {
      assert.doesNotMatch(labels[key].message, /preview|预览版/i);
    }
    const text = read(guide);
    const store = read('store-assets/' + listing);
    for (const key of ['optionsConnect', 'optionsPreview', 'popupSyncNow', 'optionsMoveBack']) {
      assert.ok(text.includes(labels[key].message), guide + ': ' + key);
      assert.ok(store.includes(labels[key].message), listing + ': ' + key);
    }
    for (const name of ['01-connect', '02-review']) {
      const file = 'store-assets/screenshots/' + locale + '/' + name + '.png';
      assert.ok(text.includes(file));
      const image = readFileSync(new URL('../' + file, import.meta.url));
      assert.equal(image.toString('ascii', 1, 4), 'PNG');
      assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1280, 800]);
    }
  }
});

test('设置、弹窗和后台引用的中英文消息及插值参数齐全', () => {
  const zh = JSON.parse(read('src/_locales/zh_CN/messages.json'));
  const en = JSON.parse(read('src/_locales/en/messages.json'));
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  const files = [manifest.background.service_worker, manifest.options_ui.page, manifest.action.default_popup,
    'options/options.js', 'popup/popup.js', 'utils/bookmarks.js', 'utils/feishu.js', 'utils/sync.js'];
  const sources = files.map(path => read('src/' + path)).join('\n');
  for (const [, key] of sources.matchAll(/(?:data-i18n(?:-title)?="|\bt\('|getMessage\(')(\w+)/g)) {
    assert.ok(zh[key]?.message, key);
  }
  for (const [key, value] of Object.entries(zh)) {
    const slots = text => (text.match(/\$\d/g) || []).sort();
    assert.deepEqual(slots(value.message), slots(en[key].message), key);
  }
});
