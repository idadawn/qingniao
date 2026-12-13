import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { openTable, isConfigured, parseFeishuTableUrl, getOAuthUrl, exchangeCodeForToken } from '../src/utils/feishu.js';
import { mockChrome, mockFeishu, personal } from './fixtures.js';

afterEach(() => mock.restoreAll());

test('解析独立多维表格链接，拒绝无效地址和非飞书域名', () => {
  assert.deepEqual(parseFeishuTableUrl(personal.tableUrl + '&view=vew1'), { appToken: 'testBase', tableId: 'tblMain' });
  assert.deepEqual(parseFeishuTableUrl('https://example.feishu.cn/base/demo/?view=vew'), { appToken: 'demo', tableId: null });
  mockChrome();
  for (const url of ['https://example.feishu.cn/wiki/abc', 'https://evilfeishu.cn/base/test',
    'https://example.com/base/abc', 'https://example.feishu.cn/base/abc?table=../fields', 'javascript:alert(1)//base/abc']) {
    assert.throws(() => parseFeishuTableUrl(url), /base/);
  }
});

test('单表授权码使用专用域名，先校验默认表，已有字段复用且不删除数据', async () => {
  mockChrome({ ...personal, tableUrl: 'https://example.feishu.cn/base/testBase?view=vew1' });
  const base = mockFeishu([{ record_id: 'unrelated', fields: { 文本: '保留', 标题: 'test', 备注: '重要信息' } }]);
  const table = await openTable();
  await table.verify();
  assert.equal(table.url, 'https://example.feishu.cn/base/testBase?view=vew1&table=tblMain');
  assert.equal(base.fields.length, 8);
  assert.equal(base.fields[0].field_name, '标题');
  assert.ok(base.calls[1].target.pathname.endsWith('/tables/tblMain/records'));
  assert.ok(base.calls.every(call => call.target.hostname === 'base-api.feishu.cn' && call.auth === 'Bearer pt-example'));
  assert.equal(base.records.length, 1);
  base.calls.length = 0;
  await table.verify();
  assert.ok(base.calls.every(call => call.method === 'GET'));
});

test('撤销域名权限时不请求飞书，授权码失效时不写入表格', async () => {
  mockChrome(personal);
  const fetch = mock.method(globalThis, 'fetch', async () => Response.json({ code: 1011, msg: 'invalid' }));
  chrome.permissions.contains = async () => false;
  await assert.rejects(openTable(), /base-api.feishu.cn/);
  assert.equal(fetch.mock.callCount(), 0);
  chrome.permissions.contains = async () => true;
  await assert.rejects((await openTable()).verify(), /授权码/);
  assert.equal(fetch.mock.callCount(), 1);
});

test('已有 1.0.1 OAuth 配置不需要个人授权码和新权限', async () => {
  const legacy = { appId: 'id', appSecret: 'secret', userAccessToken: 'user', refreshToken: 'refresh',
    tokenExpiresAt: Date.now() + 3600000, tableUrl: personal.tableUrl };
  mockChrome(legacy);
  chrome.permissions.contains = async () => false;
  assert.equal(isConfigured(legacy), true);
  assert.equal(isConfigured({ ...legacy, authMode: 'personal' }), false);
  const base = mockFeishu();
  const table = await openTable();
  await table.verify();
  assert.ok(base.calls.every(call => call.auth === 'Bearer user' && call.target.hostname === 'open.feishu.cn'));
});

test('OAuth 更换应用时使用本次输入，验证前不覆盖已保存的凭证', async () => {
  const { stored } = mockChrome(personal);
  const redirect = 'https://example.chromiumapp.org/';
  const params = new URL(getOAuthUrl(redirect, 'newApp', 'state')).searchParams;
  assert.equal(params.get('state'), 'state');
  assert.equal(params.get('app_id'), 'newApp');
  assert.equal(params.get('redirect_uri'), redirect);
  mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(new URL(url).hostname, 'open.feishu.cn');
    if (url.endsWith('tenant_access_token/internal')) {
      assert.deepEqual(JSON.parse(request.body), { app_id: 'newApp', app_secret: 'newSecret' });
      return Response.json({ code: 0, tenant_access_token: 'tenant' });
    }
    assert.equal(request.headers.Authorization, 'Bearer tenant');
    return Response.json({ code: 0, data: { access_token: 'newUser', refresh_token: 'newRefresh', expires_in: 3600 } });
  });
  const tokens = await exchangeCodeForToken('code', { appId: 'newApp', appSecret: 'newSecret' });
  assert.equal(tokens.userAccessToken, 'newUser');
  assert.deepEqual(stored, personal);
});

test('字段冲突时连接失败，分页异常不能伪装成空表', async () => {
  mockChrome(personal);
  const base = mockFeishu();
  base.fields.push({ field_name: 'URL', type: 1 });
  const table = await openTable();
  await assert.rejects(table.verify(), /URL/);
  mock.restoreAll();
  mock.method(globalThis, 'fetch', async () => Response.json({ code: 0, data: { items: [], has_more: true } }));
  await assert.rejects(table.listRecords(), /网络/);
});

test('只要有下一页就继续读取，不把分页令牌拼到表格 URL 中', async () => {
  mockChrome(personal);
  const fetch = mock.method(globalThis, 'fetch', async url => {
    const page = new URL(url).searchParams;
    assert.equal(page.get('page_size'), '500');
    const next = page.get('page_token');
    if (next) assert.equal(next, 'test+page/2');
    return Response.json({ code: 0, data: { items: [next ? 2 : 1], has_more: !next, page_token: 'test+page/2' } });
  });
  const table = await openTable();
  assert.deepEqual(await table.listRecords(), [1, 2]);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(table.url, personal.tableUrl);
});
