import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureFolderPath, findExtraBars, flattenBookmarks, getAllBookmarks,
  getAncestorPath, normalizeFolderPath, unwrapBar,
} from '../src/utils/bookmarks.js';
import { mockChrome } from './fixtures.js';

test('旧全量路径和实时路径还原到浏览器真实根目录，重复同步复用同一文件夹', async () => {
  const { nodes } = mockChrome();
  for (const path of ['/', '', undefined, 'Bookmarks bar', '/书签栏/', 'Favorites bar', '書籤列']) {
    assert.equal(await ensureFolderPath(path), '42');
  }
  const work = await ensureFolderPath('Bookmarks bar/工作/前端');
  for (const path of ['/工作/前端', '/Bookmarks bar/工作/前端', '书签栏/Bookmarks bar/工作/前端']) {
    assert.equal(await ensureFolderPath(path), work);
    assert.equal(normalizeFolderPath(path), '/工作/前端');
  }
  assert.deepEqual(nodes.get('42').children.map(node => node.title), ['工作']);
  assert.equal(await ensureFolderPath('Other bookmarks'), '20');
  assert.equal(await ensureFolderPath('mobile:/'), '42');
});

test('全量与实时导出一致，其他书签、同名自建目录和特殊字符可往返', async () => {
  const { bookmarks } = mockChrome();
  const create = (parentId, title) => bookmarks.create({ parentId, title });
  const work = await create('42', '工作');
  const nested = await create(work.id, 'Bookmarks bar');
  const alias = await create('42', 'Bookmarks bar');
  const other = await create('20', 'Book/100%2F');
  const empty = await create('42', '');
  for (const parentId of ['42', work.id, nested.id, alias.id, other.id, empty.id]) {
    await bookmarks.create({ parentId, title: parentId, url: 'https://example.com/' });
  }
  const all = await getAllBookmarks();
  assert.equal(all.length, 6);
  for (const bookmark of all) {
    const path = await getAncestorPath(bookmark.title);
    assert.equal(path, bookmark.folderPath);
    assert.equal(normalizeFolderPath(path), path);
    assert.equal(await ensureFolderPath(path), bookmark.title);
  }
  assert.equal(await getAncestorPath(nested.id), '/工作/Bookmarks bar');
  assert.equal(await getAncestorPath(work.id), '/工作');
  assert.equal(await getAncestorPath('42'), '/');
  assert.equal(await getAncestorPath('20'), 'other:/');
});

test('旧 Chromium 和非英文根名不外泄，托管目录不参与写入', async () => {
  const { root, bookmarks } = mockChrome();
  delete root.children[1].folderType;
  root.children[1].title = 'Bookmarks bar';
  root.children.unshift({ id: '1', title: 'managed', unmodifiable: 'managed', children: [] });
  await bookmarks.create({ parentId: '42', title: 'A', url: 'https://a.example/' });
  assert.equal(await ensureFolderPath('书签栏'), '42');
  assert.equal(flattenBookmarks([root])[0].folderPath, '/');
  root.children[2].folderType = 'bookmarks-bar';
  root.children[2].title = 'Lesezeichenleiste';
  assert.equal(flattenBookmarks([root])[0].folderPath, '/');
});

test('手动整理仅移动外层内容，保留 ID、子目录及重名书签', async () => {
  const { bookmarks, nodes } = mockChrome();
  const info = { title: 'A', url: 'https://example.com/' };
  const kept = await bookmarks.create({ parentId: '42', ...info });
  const extra = await bookmarks.create({ parentId: '42', title: 'Bookmarks bar' });
  const child = await bookmarks.create({ parentId: extra.id, ...info });
  const dir = await bookmarks.create({ parentId: extra.id, title: '工作' });
  const nested = await bookmarks.create({ parentId: dir.id, ...info });
  const [candidate] = await findExtraBars();
  assert.equal(candidate.count, 2);
  await unwrapBar(candidate);
  assert.deepEqual(nodes.get('42').children.map(n => n.id), [kept.id, child.id, dir.id]);
  assert.equal(nested.parentId, dir.id);
  assert.equal(nodes.has(extra.id), false);
  assert.deepEqual(await findExtraBars(), []);
});

test('确认前发生变动的目录不会被误整理', async () => {
  const { bookmarks, nodes } = mockChrome();
  const dir = await bookmarks.create({ parentId: '42', title: '书签栏' });
  const [candidate] = await findExtraBars();
  await bookmarks.create({ parentId: dir.id, title: '新建' });
  await assert.rejects(unwrapBar(candidate), /变动/);
  assert.equal(nodes.get(dir.id).children.length, 1);
});

test('批量移动只更新所选节点及其子书签，父子同时选中时不重复更新', async () => {
  const { bookmarks } = mockChrome();
  const work = await bookmarks.create({ parentId: '42', title: '工作' });
  const site = { title: '示例', url: 'https://example.org/' };
  const a = await bookmarks.create({ parentId: work.id, ...site });
  const b = await bookmarks.create({ parentId: work.id, ...site });
  const c = await bookmarks.create({ parentId: '42', ...site });
  await bookmarks.create({ parentId: '20', ...site });
  const moved = await getAllBookmarks(new Set([work.id, b.id, c.id]));
  assert.deepEqual(moved.map(item => item.browserId), [a.id, b.id, c.id]);
  assert.deepEqual(moved.map(item => item.folderPath), ['/工作', '/工作', '/']);
});
