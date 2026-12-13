import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { getAllBookmarks, findExtraBars, unwrapBar } from '../src/utils/bookmarks.js';
import { performSync, performFullReset, previewSync } from '../src/utils/sync.js';
import { mockChrome, mockFeishu, personal, record } from './fixtures.js';

afterEach(() => mock.restoreAll());

const unchanged = { titles: 0, urls: 0, folders: 0 };

test('只读预览对重复记录、旧目录、删除和本地修改的统计与执行一致', async () => {
  const { bookmarks, stored } = mockChrome(personal);
  const dir = await bookmarks.create({ parentId: '42', title: 'Bookmarks bar' });
  await bookmarks.create({ parentId: dir.id, title: 'A', url: 'https://example.com/A' });
  const local = await bookmarks.create({ parentId: '42', title: 'new', url: 'https://example.com/B', dateAdded: 20 });
  await bookmarks.create({ parentId: '42', title: 'D', url: 'https://example.com/D' });
  const deleted = record('d', '/目录', 'deleted');
  deleted.fields.同步状态 = '已删除';
  const base = mockFeishu([record('a', 'Bookmarks bar', 'A'), record(local.id, '/', 'B'),
    record('c', '书签栏/目录', 'C'), record('copy', '/目录', 'C'), deleted, { fields: {} }]);
  base.records[1].fields.创建时间 = local.dateAdded;
  const before = structuredClone([await bookmarks.getTree(), stored, base.records]);
  const expected = { local: 3, active: 4, imports: 1, uploads: 1, paths: 2, edits: 1, localCopies: 0, remoteCopies: 1,
    fieldsChanged: { ...unchanged, titles: 1 } };
  assert.deepEqual(await previewSync(personal.tableUrl), expected);
  assert.deepEqual([await bookmarks.getTree(), stored, base.records], before);
  assert.ok(base.calls.every(({ method, target }) => method === 'GET' && target.pathname.endsWith('/records')));
  assert.deepEqual(await performSync(), { added: 2, updated: 3, deleted: 0 });
  const batch = base.calls.find(call => call.target.pathname.endsWith('batch_update'));
  const updated = batch.body.records.find(row => row.record_id === 'rec' + local.id);
  assert.deepEqual(updated.fields, { 标题: 'new', 最后修改时间: 20 });
  assert.deepEqual(await previewSync(personal.tableUrl),
    { local: 4, active: 5, imports: 0, uploads: 0, paths: 0, edits: 0, localCopies: 0, remoteCopies: 1, fieldsChanged: unchanged });
});

test('旧表两端都有完全重复的书签，逐条配对且优先保留同源记录', async () => {
  const { bookmarks, stored } = mockChrome(personal);
  const site = { parentId: '42', title: 'A', url: 'https://example.com/A' };
  const first = await bookmarks.create(site);
  const second = await bookmarks.create(site);
  const base = mockFeishu([record('x', '/Bookmarks bar', 'A'), record(second.id, '书签栏', 'A'),
    record('y', '/Bookmarks bar/Bookmarks bar', 'A')]);
  const counts = { local: 2, active: 3, imports: 0, uploads: 0, paths: 3, edits: 0, localCopies: 1, remoteCopies: 2,
    fieldsChanged: unchanged };
  assert.deepEqual(await previewSync(personal.tableUrl), counts);
  assert.deepEqual(await performSync(), { added: 0, updated: 3, deleted: 0 });
  const links = structuredClone(stored['bookmarkLinks:testBase:tblMain']);
  assert.equal(links[first.id], 'recx');
  assert.equal(links[second.id], 'rec' + second.id);
  base.records.reverse();
  assert.deepEqual(await performSync(), { added: 0, updated: 0, deleted: 0 });
  assert.deepEqual(stored['bookmarkLinks:testBase:tblMain'], links);
  assert.equal(base.records.length, 3);
  assert.equal((await getAllBookmarks()).length, 2);
});

test('本机完全相同的副本只补齐一次，表内副本不足也不会重复上传', async () => {
  const { bookmarks } = mockChrome(personal);
  const site = { parentId: '42', title: 'A', url: 'https://example.com/A' };
  await bookmarks.create(site);
  await bookmarks.create(site);
  const base = mockFeishu([]);
  assert.equal((await previewSync(personal.tableUrl)).uploads, 1);
  assert.equal((await performSync()).added, 1);
  assert.equal((await performSync()).added, 0);
  assert.equal(base.records.length, 1);
  assert.equal((await getAllBookmarks()).length, 2);
});

test('数字 ID 相同、URL 相同但位置不同且来源未知时也不覆盖对方', async () => {
  const { bookmarks } = mockChrome(personal);
  const local = await bookmarks.create({ parentId: '42', title: 'A', url: 'https://example.com/A', dateAdded: 25 });
  const base = mockFeishu([record(local.id, '/保留', 'A')]);
  assert.deepEqual(await performSync(), { added: 2, updated: 0, deleted: 0 });
  assert.deepEqual(base.records.map(r => r.fields.文件夹路径), ['/保留', '/']);
  assert.deepEqual(await performSync(), { added: 0, updated: 0, deleted: 0 });
});

test('切换表格以后，旧设置页不会预览或写入新的目标表', async () => {
  mockChrome(personal);
  const base = mockFeishu([]);
  const oldUrl = 'https://example.feishu.cn/base/other';
  await assert.rejects(previewSync(oldUrl), /变更/);
  await assert.rejects(performSync(undefined, oldUrl), /变更/);
  assert.equal(base.calls.length, 0);
});

test('已有映射的改址和移动只提交有差异的列，预览按字段分别计数', async () => {
  const { stored, bookmarks } = mockChrome(personal);
  const dir = await bookmarks.create({ parentId: '42', title: '新位置' });
  const a = await bookmarks.create({ parentId: dir.id, title: 'A', url: 'https://example.com/new', dateAdded: 25 });
  stored['bookmarkLinks:testBase:tblMain'] = { [a.id]: 'recforeign' };
  const base = mockFeishu([record('foreign', 'Bookmarks bar/旧位置', 'A')]);
  const preview = await previewSync(personal.tableUrl);
  assert.deepEqual(preview.fieldsChanged, { titles: 0, urls: 1, folders: 1 });
  assert.equal(preview.edits, 1);
  assert.equal(preview.paths, 0);
  await performSync();
  const batch = base.calls.find(c => c.target.pathname.endsWith('/batch_update'));
  assert.deepEqual(batch.body.records[0].fields, {
    最后修改时间: 25, URL: { link: a.url, text: a.url }, 文件夹路径: '/新位置',
  });
  assert.deepEqual(await performSync(), { added: 0, updated: 0, deleted: 0 });
});

test('旧路径只修正路径列，新设备分配不同 ID 后连续同步没有新增和回写', async () => {
  const { bookmarks, stored } = mockChrome(personal);
  const local = await bookmarks.create({ parentId: '42', title: 'L', url: 'https://local.example/' });
  const rows = [record('51', 'Bookmarks bar', 'A'), record('52', '/Bookmarks bar/工作', 'B'),
    record('53', '其他书签/阅读', 'C'), record('54', 'Bookmarks bar', 'D')];
  rows[3].fields.同步状态 = '已删除';
  const base = mockFeishu(rows);
  const imported = [];
  assert.deepEqual(await performSync(id => imported.push(id)), { added: 4, updated: 3, deleted: 0 });
  assert.equal(imported.length, 3);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map(row => row.fields.文件夹路径), ['/', '/工作', 'other:/阅读', 'Bookmarks bar', '/']);
  const links = stored['bookmarkLinks:testBase:tblMain'];
  assert.equal(links[imported[0]], 'rec51');
  assert.equal(links[local.id], 'new' + local.id);
  assert.equal(rows[0].fields.浏览器内部ID, '51');
  assert.deepEqual(await findExtraBars(), []);
  const updates = base.calls.find(call => call.target.pathname.endsWith('batch_update'));
  assert.deepEqual(updates.body.records[0], { record_id: 'rec51', fields: { 文件夹路径: '/' } });
  base.calls.length = 0;
  assert.deepEqual(await performSync(), { added: 0, updated: 0, deleted: 0 });
  assert.equal((await getAllBookmarks()).length, 4);
  assert.ok(base.calls.every(call => call.method === 'GET'));
});

test('两台机器的本地数字 ID 碰撞不会丢失或覆盖不同 URL 的书签', async () => {
  const { bookmarks } = mockChrome(personal);
  const local = await bookmarks.create({ parentId: '42', title: 'L', url: 'https://local.example/' });
  const base = mockFeishu([record(local.id, '/', 'R')]);
  assert.equal((await performSync()).added, 2);
  assert.equal((await performSync()).added, 0);
  assert.deepEqual(base.records.map(row => row.fields.标题), ['R', 'L']);
  assert.deepEqual((await getAllBookmarks()).map(item => item.title), ['L', 'R']);
});

test('已导入但未整理的旧外层目录不导致再次导入或把外层写给其他设备', async () => {
  const { bookmarks } = mockChrome(personal);
  const folder = await bookmarks.create({ parentId: '42', title: 'Bookmarks bar' });
  const item = await bookmarks.create({ parentId: folder.id, title: 'A', url: 'https://example.com/A', dateAdded: 200 });
  const base = mockFeishu([record('old', 'Bookmarks bar', 'A'), record(item.id, '/Bookmarks bar', 'A')]);
  assert.equal((await performSync()).added, 0);
  assert.equal((await performSync()).added, 0);
  assert.deepEqual(base.records.map(row => row.fields.文件夹路径), ['/', '/']);
  assert.equal((await getAllBookmarks()).length, 1);
  await unwrapBar((await findExtraBars())[0]);
  assert.equal((await performSync()).added, 0);
  assert.equal((await getAllBookmarks())[0].folderPath, '/');
});

test('同一 URL 在两个不同文件夹仍独立同步，空记录和已删除记录不导入', async () => {
  mockChrome(personal);
  const deleted = record('3', 'Bookmarks bar/三', 'same');
  deleted.fields.同步状态 = '已删除';
  const blank = { record_id: 'blank', fields: {} };
  const base = mockFeishu([record('1', 'Bookmarks bar/一', 'same'), record('2', 'Bookmarks bar/二', 'same'), deleted, blank]);
  await performSync();
  assert.equal((await performSync()).added, 0);
  assert.deepEqual((await getAllBookmarks()).map(item => item.folderPath), ['/一', '/二']);
  assert.equal(base.records.length, 4);
});

test('只在比较时规范化浏览器自动补齐的根路径和中文编码，保留查询、片段和子路径', async () => {
  const { bookmarks } = mockChrome(personal);
  const sites = ['https://Example.com:443', 'https://example.com/中文', 'https://example.com/a?x=1#part',
    'https://example.com/a?x=2#part', 'https://example.com/a?x=1#other', 'https://example.com/a/?x=1#part'];
  for (const url of sites.slice(0, 3)) {
    await bookmarks.create({ parentId: '42', title: 'A', url: new URL(url).href, dateAdded: 100 });
  }
  const rows = sites.map((url, index) => {
    const item = record('foreign' + index, '/', 'A');
    item.fields.URL = { link: url };
    return item;
  });
  mockFeishu(rows);
  assert.deepEqual(await performSync(), { added: 3, updated: 0, deleted: 0 });
  assert.deepEqual(rows.map(r => r.fields.URL.link), sites);
  assert.equal((await getAllBookmarks()).length, sites.length);
  assert.deepEqual(await performSync(), { added: 0, updated: 0, deleted: 0 });
});

test('全量重置沿用同一套路径和批次限制', async () => {
  const { bookmarks } = mockChrome(personal);
  for (let i = 0; i < 105; i++) {
    await bookmarks.create({ parentId: '42', title: String(i), url: 'https://test.example/' + i });
  }
  const base = mockFeishu([record('1', 'Bookmarks bar/待清空')]);
  await assert.rejects(performFullReset('https://example.feishu.cn/base/other'), /变更/);
  assert.equal(base.calls.length, 0);
  assert.equal((await performFullReset(personal.tableUrl)).total, 105);
  assert.deepEqual(base.calls.filter(c => c.target.pathname.endsWith('batch_create')).map(c => c.body.records.length), [100, 5]);
  assert.ok(base.records.every(r => r.fields.文件夹路径 === '/'));
  assert.equal((await performSync()).added, 0);
});
