/**
 * 青鸟 - Popup 脚本
 * 管理 Popup 界面的状态切换和用户交互
 */

import { initI18n, t } from '../utils/i18n.js';
import { getAllBookmarks } from '../utils/bookmarks.js';
import { getConfig, isConfigured, openTable } from '../utils/feishu.js';
import { isBookmarkRecord, requestSync } from '../utils/sync.js';

// ─── 视图管理 ─────────────────────────────────────────────────────────────────

const views = {
  disconnected: document.getElementById('view-disconnected'),
  connected: document.getElementById('view-connected'),
  syncing: document.getElementById('view-syncing'),
  done: document.getElementById('view-done'),
  error: document.getElementById('view-error'),
};

function showView(name) {
  Object.values(views).forEach((v) => v.classList.add('hidden'));
  views[name].classList.remove('hidden');
}

// ─── 初始化 ───────────────────────────────────────────────────────────────────

async function init() {
  // 初始化 i18n
  initI18n();

  const config = await getConfig();
  const state = await chrome.storage.local.get(['lastSyncTime', 'syncStatus', 'syncResult', 'syncError']);
  if (!isConfigured(config)) {
    showView('disconnected');
    return;
  }

  if (state.syncStatus === 'syncing') return sync('WAIT_FOR_SYNC');
  if (state.syncStatus === 'completed' && state.syncResult) {
    showResults(state.syncResult);
    await chrome.storage.local.remove(['syncStatus', 'syncResult']);
    return;
  }
  if (state.syncStatus === 'error' && state.syncError) {
    document.getElementById('error-msg').textContent = state.syncError;
    showView('error');
    await chrome.storage.local.remove(['syncStatus', 'syncError']);
    return;
  }

  showView('connected');

  // 并行加载本地书签数量和飞书记录数量
  const localCountEl = document.getElementById('local-count');
  const feishuCountEl = document.getElementById('feishu-count');

  try {
    const bookmarks = await getAllBookmarks();
    localCountEl.textContent = bookmarks.length;
  } catch {
    localCountEl.textContent = '—';
  }

  try {
    const table = await openTable(config);
    const records = await table.listRecords();
    feishuCountEl.textContent = records.filter(isBookmarkRecord).length;
  } catch {
    feishuCountEl.textContent = '—';
  }

  // 显示上次同步时间
  if (state.lastSyncTime) {
    const date = new Date(state.lastSyncTime);
    document.getElementById('last-sync-time').textContent =
      t('popupLastSync', formatTime(date));
  }
}

// ─── 事件绑定 ─────────────────────────────────────────────────────────────────

// 前往设置
document.getElementById('btn-go-settings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

document.getElementById('btn-settings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

function showResults(result) {
  document.getElementById('done-added').textContent = t('popupAddedX', String(result.added));
  document.getElementById('done-updated').textContent = t('popupUpdatedX', String(result.updated));
  showView('done');
}

async function sync(type) {
  showView('syncing');
  try {
    showResults(await requestSync(type));
  } catch (error) {
    document.getElementById('error-msg').textContent = error.message;
    showView('error');
  }
}

document.getElementById('btn-sync').addEventListener('click', () => sync());
document.getElementById('btn-back').addEventListener('click', init);
document.getElementById('btn-retry').addEventListener('click', () => sync());

// ─── 工具函数 ─────────────────────────────────────────────────────────────────

function formatTime(date) {
  const now = new Date();
  const diff = now - date;
  if (diff < 60_000) return t('timeJustNow');
  if (diff < 3_600_000) return t('timeMinutesAgo', Math.floor(diff / 60_000).toString());
  if (diff < 86_400_000) return t('timeToday', `${pad(date.getHours())}:${pad(date.getMinutes())}`);
  return t('timeDate', `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`);
}

function pad(n) {
  return String(n).padStart(2, '0');
}

// ─── 启动 ─────────────────────────────────────────────────────────────────────
init();
