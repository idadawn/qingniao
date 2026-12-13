import { initI18n, t } from '../utils/i18n.js';
import {
  BASE_ACCESS, getConfig, isConfigured, parseFeishuTableUrl, openTable,
  getOAuthUrl, exchangeCodeForToken,
} from '../utils/feishu.js';
import { findExtraBars, unwrapBar } from '../utils/bookmarks.js';
import { previewSync, requestSync } from '../utils/sync.js';

const el = id => document.getElementById(id);
let saved;
let personal;

function status(id, message = '', error = false) {
  el(id).textContent = message;
  el(id).classList.toggle('error', error);
}

function setMode(useToken) {
  personal = useToken;
  el('personal-fields').hidden = !personal;
  el('personal-token').disabled = !personal;
  el('oauth-fields').hidden = personal;
  el('app-id').disabled = el('app-secret').disabled = personal;
  el('switch-mode').textContent = t(personal ? 'optionsUseOAuth' : 'optionsUseToken');
  el('btn-connect').textContent = t(personal ? 'optionsConnect' : 'optionsAuthorize');
  status('connection-status');
}

function render(edit = false) {
  const connected = isConfigured(saved);
  const showForm = edit || !connected;
  el('setup').hidden = !showForm;
  el('connected').hidden = el('advanced').hidden = showForm;
  el('advanced').open = false;
  el('cancel').hidden = !connected;
  el('setup-form').reset();
  if (showForm) {
    el('table-url').value = saved.tableUrl || '';
    el('personal-token').value = saved.personalBaseToken || '';
    el('app-id').value = saved.appId || '';
    el('app-secret').value = saved.appSecret || '';
    setMode(saved.authMode === 'personal' || !saved.appId);
  } else {
    el('table-link').href = el('table-link').textContent = saved.tableUrl;
    status('sync-status');
    status('reset-status');
  }
}

async function authorize() {
  const appId = el('app-id').value.trim();
  const appSecret = el('app-secret').value.trim();
  if (!appId || !appSecret) throw new Error(t('optionsAuthFillRequired'));
  const state = crypto.randomUUID();
  const redirect = chrome.identity.getRedirectURL();
  status('connection-status', t('optionsAuthWaiting'));
  const response = await chrome.identity.launchWebAuthFlow({
    url: getOAuthUrl(redirect, appId, state), interactive: true,
  });
  const params = new URL(response).searchParams;
  if (!response.startsWith(redirect) || params.get('state') !== state || !params.get('code')) {
    throw new Error(t('optionsAuthNoCode'));
  }
  const tokens = await exchangeCodeForToken(params.get('code'), { appId, appSecret });
  return { authMode: 'oauth', appId, appSecret, ...tokens, personalBaseToken: null };
}

async function usePersonalToken() {
  const personalBaseToken = el('personal-token').value.trim();
  if (!personalBaseToken || /\s/.test(personalBaseToken)) throw new Error(t('optionsInvalidToken'));
  if (!await chrome.permissions.request(BASE_ACCESS)) throw new Error(t('optionsPermissionDenied'));
  return {
    authMode: 'personal', personalBaseToken, appId: null, appSecret: null,
    userAccessToken: null, refreshToken: null, tokenExpiresAt: null,
  };
}

el('setup-form').addEventListener('submit', async event => {
  event.preventDefault();
  el('inputs').disabled = true;
  try {
    const tableUrl = el('table-url').value.trim();
    parseFeishuTableUrl(tableUrl);
    const credentials = await (personal ? usePersonalToken() : authorize());
    status('connection-status', t('optionsVerifying'));
    const table = await openTable({ ...credentials, tableUrl });
    await table.verify();
    // 验证通过后一次切换。取消、拒绝授权或字段初始化失败时仍沿用原配置。
    const next = { ...credentials, tableUrl: table.url };
    if (saved.tableUrl !== table.url) {
      Object.assign(next, { lastSyncTime: null, syncStatus: null, syncResult: null, syncError: null });
    }
    await chrome.storage.local.set(next);
    saved = next;
    render();
  } catch (error) {
    status('connection-status', error.message, true);
  } finally {
    el('inputs').disabled = false;
  }
});

el('switch-mode').addEventListener('click', () => setMode(!personal));
el('edit').addEventListener('click', () => render(true));
el('cancel').addEventListener('click', () => render());
el('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(el('redirect-uri').textContent);
    el('copy').textContent = t('optionsCopied');
    setTimeout(() => { el('copy').textContent = t('optionsCopy'); }, 1800);
  } catch {
    window.getSelection().selectAllChildren(el('redirect-uri'));
    status('connection-status', t('optionsManualCopy'));
  }
});

async function showRepair() {
  const folders = await findExtraBars();
  el('repair').hidden = !folders.length && !el('repair-status').textContent;
  el('repair').querySelector('.hint').hidden = !folders.length;
  el('folders').replaceChildren();
  for (const folder of folders) {
    const row = document.createElement('div');
    row.className = 'row';
    row.textContent = t('optionsFolderCount', folder.title, String(folder.count));
    const button = document.createElement('button');
    button.textContent = t('optionsMoveBack');
    button.addEventListener('click', async () => {
      if (!confirm(t('optionsRepairConfirm', folder.title, String(folder.count)))) return;
      setBusy(true);
      status('sync-status');
      try {
        await unwrapBar(folder);
        status('repair-status', t('optionsRepairDone'));
      } catch (error) {
        status('repair-status', error.message, true);
      } finally {
        setBusy(false);
      }
      await showRepair();
    });
    row.append(button);
    el('folders').append(row);
  }
}

function setBusy(busy) {
  for (const button of document.querySelectorAll('#connected button, #advanced button, #folders button')) {
    button.disabled = busy;
  }
}

el('preview').addEventListener('click', async () => {
  setBusy(true);
  status('sync-status', t('optionsPreviewing'));
  try {
    const { local, active, imports, uploads, paths, edits, localCopies, remoteCopies, fieldsChanged } =
      await previewSync(saved.tableUrl);
    const summary = t('optionsPreviewResult', ...[local, active, imports, uploads, paths, edits].map(String));
    const copies = localCopies || remoteCopies ? t('optionsCopies', String(localCopies), String(remoteCopies)) : '';
    const { titles, urls, folders } = fieldsChanged;
    const changes = edits ? t('optionsEdits', ...[titles, urls, folders].map(String)) : '';
    status('sync-status', [summary, changes, copies].filter(Boolean).join('\n'));
  } catch (error) {
    status('sync-status', error.message, true);
  } finally {
    setBusy(false);
  }
});

async function runSync(reset) {
  if (reset && !confirm(t('optionsResetConfirm'))) return;
  const id = reset ? 'reset-status' : 'sync-status';
  setBusy(true);
  if (reset) status('sync-status');
  status(id, t('popupSyncingBookmarks'));
  try {
    const result = await requestSync(reset ? 'RESET_BOOKMARKS' : 'SYNC_BOOKMARKS', saved.tableUrl);
    status(id, reset ? t('optionsResetSuccess', String(result.total))
      : t('notifySyncCompleteBody', String(result.added), String(result.updated)));
    await showRepair();
  } catch (error) {
    status(id, error.message, true);
  } finally {
    setBusy(false);
  }
}

el('sync').addEventListener('click', () => runSync(false));
el('btn-reset-sync').addEventListener('click', () => runSync(true));

initI18n();
if (document.documentElement.lang === 'en') el('guide').href += 'docs/guide-en.html';
el('redirect-uri').textContent = chrome.identity.getRedirectURL();
saved = await getConfig();
try {
  if (saved.tableUrl) parseFeishuTableUrl(saved.tableUrl);
  if (saved.authMode === 'personal' && !await chrome.permissions.contains(BASE_ACCESS)) {
    render(true);
    el('cancel').hidden = true;
    status('connection-status', t('optionsPermissionDenied'), true);
  } else {
    render();
  }
} catch (error) {
  render(true);
  el('cancel').hidden = true;
  status('connection-status', error.message, true);
}
await showRepair();
