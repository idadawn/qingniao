import {
  flattenBookmarks, getAllBookmarks, createBookmark, normalizeFolderPath, pathWithoutExtraBar,
} from './bookmarks.js';
import { getConfig, openTable } from './feishu.js';
import { t } from './i18n.js';

export function toFeishuFields(bookmark) {
  const ua = navigator.userAgent;
  return {
    标题: bookmark.title,
    URL: { link: bookmark.url, text: bookmark.url },
    文件夹路径: bookmark.folderPath,
    创建时间: bookmark.dateAdded,
    最后修改时间: bookmark.dateLastUsed || bookmark.dateAdded,
    来源浏览器: ua.includes('Edg/') ? 'Edge' : ua.includes('Chrome/') ? 'Chrome' : '其他',
    浏览器内部ID: bookmark.browserId,
    同步状态: '正常',
  };
}

function recordUrl(fields) {
  return typeof fields.URL === 'string' ? fields.URL : fields.URL?.link;
}

// 浏览器创建书签时会补齐根路径并编码非 ASCII 字符。仅用于比较，保留飞书原文。
function comparableUrl(url) {
  if (!/^https?:/i.test(url)) return url;
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}

export function sameUrl(left, right) {
  return left === right || comparableUrl(left) === comparableUrl(right);
}

export function isBookmarkRecord({ fields }) {
  return fields.同步状态 !== '已删除' && Boolean(fields.浏览器内部ID && recordUrl(fields));
}

export async function getLinks(table) {
  const stored = await chrome.storage.local.get(table.key);
  return stored[table.key] || {};
}

function contentKey(bookmark, path = bookmark.folderPath) {
  return JSON.stringify([path, comparableUrl(bookmark.url), bookmark.title]);
}

function matchesKey(bookmark, key) {
  if (contentKey(bookmark) === key) return true;
  const path = pathWithoutExtraBar(bookmark.folderPath);
  return path !== bookmark.folderPath && contentKey(bookmark, path) === key;
}

function group(index, key, item) {
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(item);
}

function takeUnlinked(group, links) {
  while (group?.length) {
    const item = group.pop();
    if (!links[item.browserId]) return item;
  }
}

export async function upload(table, bookmarks, links) {
  const records = await table.createRecords(bookmarks.map(toFeishuFields));
  for (const record of records) {
    const id = record.fields?.浏览器内部ID;
    if (id) links[id] = record.record_id;
  }
}

/** 预览和执行都先读取快照。此处不建字段、不写映射、不改变任何书签。 */
async function planSync(table) {
  const [tree, records, previous] = await Promise.all([
    chrome.bookmarks.getTree(), table.listRecords(), getLinks(table),
  ]);
  const local = flattenBookmarks(tree);
  const byId = new Map(local.map(item => [item.browserId, item]));
  const byRecord = new Map();
  const byContent = new Map();
  const insideExtraBar = new Map();
  for (const item of local) {
    const recordId = previous[item.browserId];
    if (recordId) byRecord.set(recordId, item);
    group(byContent, contentKey(item), item);
    const path = pathWithoutExtraBar(item.folderPath);
    if (path !== item.folderPath) group(insideExtraBar, contentKey(item, path), item);
  }

  const rows = [];
  const remoteKeys = new Set();
  const links = {};
  const removed = [];
  for (const record of records) {
    const { fields, record_id: recordId } = record;
    const source = byId.get(fields.浏览器内部ID);
    const known = byRecord.get(recordId);
    if (fields.同步状态 === '已删除') {
      const match = known || (source && sameUrl(source.url, recordUrl(fields)) ? source : null);
      if (match) removed.push({ match, recordId });
      continue;
    }
    if (!isBookmarkRecord(record)) continue;
    const remote = {
      title: fields.标题 ?? '',
      url: recordUrl(fields),
      folderPath: normalizeFolderPath(fields.文件夹路径),
    };
    const key = contentKey(remote);
    remoteKeys.add(key);
    rows.push({ recordId, fields, remote, key, source, match: known });
    if (known) links[known.browserId] = recordId;
  }
  // 先预留已保存的对应关系，再按来源匹配。不让一条重复行占用另一枚书签的记录。
  for (const row of rows) {
    const { source, remote, key, fields, recordId } = row;
    if (row.match || !source || links[source.browserId] || !sameUrl(source.url, remote.url)) continue;
    // 不同设备可能碰巧使用相同数字 ID，且在不同目录保存同一 URL。
    const sameOrigin = fields.创建时间 && source.dateAdded === fields.创建时间;
    if (!matchesKey(source, key) && (!sameOrigin || byContent.has(key) || insideExtraBar.has(key))) continue;
    row.match = source;
    links[source.browserId] = recordId;
  }

  const updates = [];
  const imports = new Map();
  const fieldsChanged = { titles: 0, urls: 0, folders: 0 };
  let paths = 0;
  for (const { fields, recordId, key, remote, match: reserved } of rows) {
    const match = reserved || takeUnlinked(byContent.get(key), links) || takeUnlinked(insideExtraBar.get(key), links);
    let changes = null;
    if (match) {
      links[match.browserId] = recordId;
      if (!matchesKey(match, key) &&
          (match.dateLastUsed || match.dateAdded || 0) > (fields.最后修改时间 || 0)) {
        // 只更新变动列，保留来源设备、创建时间和浏览器内部 ID。
        changes = { 最后修改时间: match.dateLastUsed || match.dateAdded };
        if (match.title !== remote.title) {
          changes.标题 = match.title;
          fieldsChanged.titles++;
        }
        if (!sameUrl(match.url, remote.url)) {
          changes.URL = { link: match.url, text: match.url };
          fieldsChanged.urls++;
        }
        if (match.folderPath !== remote.folderPath) {
          changes.文件夹路径 = match.folderPath;
          fieldsChanged.folders++;
        }
      }
    } else if (!byContent.has(key) && !insideExtraBar.has(key)) {
      imports.set(key, { remote, recordId });
    }
    if (fields.文件夹路径 !== remote.folderPath) {
      if (!changes) paths++;
      changes ??= {};
      changes.文件夹路径 ??= remote.folderPath;
    }
    if (changes) updates.push({ record_id: recordId, fields: changes });
  }
  for (const { match, recordId } of removed) links[match.browserId] ??= recordId;

  // 相同目录、标题和网址只补齐一次。副本全部保留在原处，不自动合并或删除。
  const remoteCopies = rows.length - remoteKeys.size;
  const missing = [];
  for (const item of local) {
    if (links[item.browserId]) continue;
    const key = contentKey(item);
    if (remoteKeys.has(key) || remoteKeys.has(contentKey(item, pathWithoutExtraBar(item.folderPath)))) continue;
    missing.push(item);
    remoteKeys.add(key);
  }
  const counts = {
    local: local.length, active: rows.length, imports: imports.size, uploads: missing.length,
    paths, edits: updates.length - paths, localCopies: local.length - byContent.size,
    remoteCopies, fieldsChanged,
  };
  return { tree, previous, links, imports, missing, updates, counts };
}

export async function previewSync(confirmedUrl) {
  const config = await getConfig();
  if (confirmedUrl !== config.tableUrl) throw new Error(t('optionsTableChanged'));
  const { counts } = await planSync(await openTable(config));
  return counts;
}

/** 按数据表记住本机 ID 的对应关系，导入时不覆盖来源浏览器的 ID。 */
export async function performSync(onImported = () => {}, confirmedUrl) {
  const config = await getConfig();
  if (confirmedUrl && confirmedUrl !== config.tableUrl) throw new Error(t('optionsTableChanged'));
  const table = await openTable(config);
  await table.initFields();
  const { tree, previous, links, imports, missing, updates } = await planSync(table);
  let completed = false;
  try {
    for (const { remote, recordId } of imports.values()) {
      const node = await createBookmark(remote, tree);
      onImported(node.id);
      links[node.id] = recordId;
    }
    await upload(table, missing, links);
    await table.updateRecords(updates);
    await chrome.storage.local.set({ lastSyncTime: Date.now() });
    completed = true;
    return { added: imports.size + missing.length, updated: updates.length, deleted: 0 };
  } finally {
    // 部分写入失败也要记住此前成功导入的书签，避免 onCreated 回写。
    await chrome.storage.local.set({ [table.key]: completed ? links : { ...previous, ...links } });
  }
}

export async function performFullReset(confirmedUrl) {
  const config = await getConfig();
  if (confirmedUrl !== config.tableUrl) throw new Error(t('optionsTableChanged'));
  const table = await openTable(config);
  await table.initFields();
  const [records, bookmarks] = await Promise.all([table.listRecords(), getAllBookmarks()]);
  await table.deleteRecords(records.map(record => record.record_id));
  const links = {};
  await upload(table, bookmarks, links);
  await chrome.storage.local.set({ [table.key]: links, lastSyncTime: Date.now() });
  return { total: bookmarks.length };
}

/** 由后台执行。关闭页面后，结果仍可从弹窗读取。 */
export async function requestSync(type = 'SYNC_BOOKMARKS', tableUrl) {
  const result = await chrome.runtime.sendMessage({ type, tableUrl });
  if (type !== 'RESET_BOOKMARKS') {
    await chrome.storage.local.remove(['syncStatus', 'syncResult', 'syncError']);
  }
  if (!result || result.error) throw new Error(result?.error || chrome.i18n.getMessage('popupSyncFailed'));
  return result;
}
