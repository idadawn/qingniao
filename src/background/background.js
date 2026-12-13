import { getConfig, isConfigured, openTable } from '../utils/feishu.js';
import { flattenBookmarks, getAncestorPath, getAllBookmarks } from '../utils/bookmarks.js';
import { getLinks, isBookmarkRecord, performFullReset, performSync, sameUrl, upload } from '../utils/sync.js';
import { t } from '../utils/i18n.js';

// 飞书不支持并发写同一张表。排队也使导入产生的 onCreated 在对应关系建立后才执行。
let queue = Promise.resolve();
const importedIds = new Set();
function enqueue(action) {
  const task = queue.then(action);
  queue = task.catch(error => console.error('[青鸟]', error.message));
  return task;
}

async function withTable(action) {
  const config = await getConfig();
  if (!isConfigured(config)) return;
  const table = await openTable(config);
  await action(table, await getLinks(table));
}

chrome.bookmarks.onCreated.addListener((id, bookmark) => {
  if (!bookmark.url) return;
  enqueue(() => {
    if (importedIds.delete(id)) return;
    return withTable(async (table, links) => {
      if (links[id]) return;
      const path = await getAncestorPath(bookmark.parentId);
      await upload(table, flattenBookmarks([bookmark], path), links);
      await chrome.storage.local.set({ [table.key]: links });
    });
  });
});

// 兼容升级前尚未建立本地映射的记录。同一个浏览器 ID 可能来自不同设备。
async function updateBookmarks(table, links, bookmarks, change, removed = false) {
  const updates = [];
  let records;
  for (const bookmark of bookmarks) {
    const localId = bookmark.browserId;
    if (!links[localId]) {
      if (!records) {
        records = new Map();
        for (const record of (await table.listRecords()).filter(isBookmarkRecord)) {
          const id = record.fields.浏览器内部ID;
          if (!records.has(id)) records.set(id, []);
          records.get(id).push(record);
        }
      }
      const record = records.get(localId)?.find(({ fields }) =>
        sameUrl(fields.URL?.link || fields.URL, bookmark.url) || (change?.url && fields.标题 === bookmark.title));
      if (!record) continue;
      links[localId] = record.record_id;
    }
    const fields = { 最后修改时间: Date.now() };
    if (removed) {
      fields.同步状态 = '已删除';
    } else if (!change) {
      fields.文件夹路径 = bookmark.folderPath;
    } else {
      if (change.title !== undefined) fields.标题 = change.title;
      if (change.url !== undefined) fields.URL = { link: change.url, text: change.url };
    }
    updates.push({ record_id: links[localId], fields });
    if (removed) delete links[localId];
  }
  if (!updates.length) return;
  await table.updateRecords(updates);
  await chrome.storage.local.set({ [table.key]: links });
}

chrome.bookmarks.onChanged.addListener((id, change) => {
  enqueue(() => withTable(async (table, links) => {
    const [node] = await chrome.bookmarks.getSubTree(id);
    const path = await getAncestorPath(node.parentId);
    // 文件夹改名只更新其下的路径，不能将子书签改成文件夹名。
    await updateBookmarks(table, links, flattenBookmarks([node], path), node.url ? change : null);
  }));
});

// 整理旧文件夹会连续触发许多移动事件。同批只读取一次树和表，合并写入路径。
let moved = new Set();
chrome.bookmarks.onMoved.addListener(id => {
  const scheduled = moved.size > 0;
  moved.add(id);
  if (scheduled) return;
  enqueue(async () => {
    const selected = moved;
    moved = new Set();
    await withTable(async (table, links) => {
      await updateBookmarks(table, links, await getAllBookmarks(selected));
    });
  });
});

chrome.bookmarks.onRemoved.addListener((id, { node }) => {
  if (!node.url && !node.children?.length) return;
  enqueue(() => withTable((table, links) =>
    updateBookmarks(table, links, flattenBookmarks([node], '/'), null, true)));
});

let syncing;
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  let task;
  if (request.type === 'SYNC_BOOKMARKS') {
    syncing ??= enqueue(() => doBackgroundSync(request.tableUrl)).finally(() => { syncing = null; });
    task = syncing;
  } else if (request.type === 'WAIT_FOR_SYNC') {
    task = syncing || chrome.storage.local.get(['syncStatus', 'syncError', 'syncResult']).then(state => {
      if (state.syncStatus === 'completed') return state.syncResult;
      throw new Error(state.syncError || t('popupSyncFailed'));
    });
  } else if (request.type === 'RESET_BOOKMARKS') {
    task = enqueue(() => performFullReset(request.tableUrl));
  } else {
    return;
  }
  task.then(sendResponse, error => sendResponse({ error: error.message }));
  return true;
});

async function doBackgroundSync(tableUrl) {
  let title, message, result;
  try {
    await chrome.storage.local.set({ syncStatus: 'syncing', syncStartTime: Date.now() });
    result = await performSync(id => importedIds.add(id), tableUrl);
    await chrome.storage.local.set({ syncStatus: 'completed', syncResult: result });
    title = t('notifySyncCompleteTitle');
    message = t('notifySyncCompleteBody', String(result.added), String(result.updated));
  } catch (error) {
    title = t('notifySyncErrorTitle');
    message = error.message || t('notifySyncErrorBody');
    await chrome.storage.local.set({ syncStatus: 'error', syncError: message });
  }
  try {
    await chrome.notifications.create({
      type: 'basic', iconUrl: chrome.runtime.getURL('assets/icons/icon48.png'), title, message,
    });
  } catch (error) {
    console.warn('[青鸟]', error.message);
  }
  return result || { error: message };
}
