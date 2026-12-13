import { readFileSync } from 'node:fs';
import { mock } from 'node:test';

const messages = JSON.parse(readFileSync(new URL('../src/_locales/zh_CN/messages.json', import.meta.url)));

export const personal = {
  authMode: 'personal', personalBaseToken: 'pt-example',
  tableUrl: 'https://example.feishu.cn/base/testBase?table=tblMain',
};

export function mockChrome(config = {}) {
  const stored = structuredClone(config);
  const root = { id: '0', title: '', children: [
    { id: '20', parentId: '0', folderType: 'other', title: '其他书签', children: [] },
    { id: '42', parentId: '0', folderType: 'bookmarks-bar', title: '书签栏', children: [] },
  ] };
  const nodes = new Map([root, ...root.children].map(node => [node.id, node]));
  let next = 100;
  const store = {
    async get(keys) {
      return structuredClone(Object.fromEntries([keys].flat().map(key => [key, stored[key]])));
    },
    async set(values) { Object.assign(stored, structuredClone(values)); },
    async remove(keys) { for (const key of [keys].flat()) delete stored[key]; },
  };
  const bookmarks = {
    getTree: async () => structuredClone([root]),
    get: async id => [nodes.get(id)],
    getChildren: async id => [...nodes.get(id).children],
    async create(info) {
      const node = { id: String(next++), dateAdded: 10, ...info };
      if (!info.url) node.children = [];
      nodes.get(node.parentId).children.push(node);
      nodes.set(node.id, node);
      return node;
    },
    async move(id, { parentId }) {
      const node = nodes.get(id);
      const from = nodes.get(node.parentId).children;
      from.splice(from.indexOf(node), 1);
      nodes.get(parentId).children.push(node);
      node.parentId = parentId;
    },
    async remove(id) {
      const node = nodes.get(id);
      if (node.children?.length) throw new Error('Not empty');
      const from = nodes.get(node.parentId).children;
      from.splice(from.indexOf(node), 1);
      nodes.delete(id);
    },
  };
  globalThis.chrome = {
    storage: { local: store }, bookmarks,
    permissions: { contains: async () => true },
    i18n: { getMessage: (key, parts) => messages[key]?.message.replace(/\$(\d)/g, (_, n) => parts[n - 1]) },
  };
  return { stored, nodes, root, bookmarks };
}

export function record(id, path, title = id) {
  return {
    record_id: 'rec' + id,
    fields: {
      标题: title, URL: { link: 'https://example.com/' + title },
      浏览器内部ID: id, 文件夹路径: path, 最后修改时间: 10, 同步状态: '正常',
    },
  };
}

// 只模拟表格端点，未预期的请求直接报错。测试不会访问飞书。
export function fakeBase(records = []) {
  const calls = [];
  const fields = [{ field_id: 'main', field_name: '文本', type: 1, is_primary: true }];
  function respond(url, method, body, auth) {
    const target = new URL(url);
    const path = target.pathname;
    calls.push({ target, method, body, auth });
    if (path.endsWith('/tables')) return { items: [{ table_id: 'tblMain' }] };
    if (path.endsWith('/fields') && method === 'GET') return { items: fields };
    if (path.endsWith('/fields/main') && method === 'PUT') {
      Object.assign(fields[0], body);
      return {};
    }
    if (path.endsWith('/fields') && method === 'POST') {
      fields.push(body);
      return {};
    }
    if (path.endsWith('/records') && method === 'GET') return { items: records };
    if (path.endsWith('/batch_create')) {
      const added = body.records.map(({ fields }) => ({
        record_id: 'new' + fields.浏览器内部ID, fields,
      }));
      records.push(...added);
      return { records: added };
    }
    if (path.endsWith('/batch_update')) {
      for (const update of body.records) {
        const row = records.find(item => item.record_id === update.record_id);
        Object.assign(row.fields, update.fields);
      }
      return { records: body.records };
    }
    if (path.endsWith('/batch_delete')) {
      const kept = records.filter(item => !body.records.includes(item.record_id));
      records.splice(0, records.length, ...kept);
      return {};
    }
    throw new Error('Unexpected request ' + path);
  }
  return { calls, records, fields, respond };
}

export function mockFeishu(records) {
  const base = fakeBase(records);
  mock.method(globalThis, 'fetch', async (url, { method, body, headers }) => {
    const data = base.respond(url, method, body && JSON.parse(body), headers.Authorization);
    return Response.json({ code: 0, data });
  });
  return base;
}
