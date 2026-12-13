import { t } from './i18n.js';

const OPEN_API = 'https://open.feishu.cn/open-apis';
const BASE_API = 'https://base-api.feishu.cn/open-apis';
export const BASE_ACCESS = { origins: ['https://base-api.feishu.cn/*'] };
const CONFIG_KEYS = [
  'authMode', 'tableUrl', 'personalBaseToken', 'appId', 'appSecret',
  'userAccessToken', 'refreshToken', 'tokenExpiresAt',
];

export function getConfig() {
  return chrome.storage.local.get(CONFIG_KEYS);
}

export function isConfigured(config) {
  if (!config.tableUrl) return false;
  // 1.0.1 的 OAuth 配置没有 authMode。
  if (config.authMode === 'personal') return Boolean(config.personalBaseToken);
  return Boolean(config.appId && config.appSecret && (config.refreshToken ||
    (config.userAccessToken && Date.now() < config.tokenExpiresAt)));
}

const REQUIRED_FIELDS = [
  { field_name: 'URL', type: 15, ui_type: 'Url' },
  { field_name: '文件夹路径', type: 1, ui_type: 'Text' },
  { field_name: '创建时间', type: 2, ui_type: 'Number' },
  { field_name: '最后修改时间', type: 2, ui_type: 'Number' },
  {
    field_name: '来源浏览器',
    type: 3,
    ui_type: 'SingleSelect',
    property: {
      options: [
        { name: 'Chrome' },
        { name: 'Edge' },
        { name: 'Safari' },
        { name: 'Firefox' },
        { name: 'Opera' },
        { name: '其他' }
      ]
    },
  },
  { field_name: '浏览器内部ID', type: 1, ui_type: 'Text' },
  {
    field_name: '同步状态',
    type: 3,
    ui_type: 'SingleSelect',
    property: { options: [{ name: '正常' }, { name: '已删除' }] },
  },
];

// 仅重试读取。新增记录、换取授权码等非幂等请求不能在超时后直接重发。
async function request(url, token, method = 'GET', body, retries = method === 'GET' ? 2 : 0) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(url, {
      method, headers, body: JSON.stringify(body), signal: controller.signal, redirect: 'error',
    });
    const data = await response.json();
    if (response.ok === false || data.code !== 0) {
      if (data.code === 1011 && url.startsWith(BASE_API)) throw new Error(t('optionsInvalidToken'));
      throw new Error(t('feishuRequestFailed', String(data.code ?? response.status), data.msg || response.statusText));
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError) {
      if (!retries) throw new Error(t('feishuNetworkError'));
      await new Promise(resolve => setTimeout(resolve, 1000));
      return request(url, token, method, body, retries - 1);
    }
    if (error instanceof SyntaxError) throw new Error(t('feishuNetworkError'));
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function getOAuthUrl(redirectUri, appId, state) {
  const url = new URL(`${OPEN_API}/authen/v1/authorize`);
  url.search = new URLSearchParams({
    app_id: appId, redirect_uri: redirectUri, scope: 'bitable:app', state,
  });
  return url.toString();
}

async function oauthTokens({ appId, appSecret }, grant) {
  const tenant = await request(`${OPEN_API}/auth/v3/tenant_access_token/internal`, null, 'POST', {
    app_id: appId, app_secret: appSecret,
  });
  const endpoint = grant.code ? 'access_token' : 'refresh_access_token';
  const { data } = await request(`${OPEN_API}/authen/v1/${endpoint}`, tenant.tenant_access_token, 'POST', grant);
  if (!data?.access_token || !data.expires_in) throw new Error(t('optionsReconnect'));
  return {
    userAccessToken: data.access_token,
    refreshToken: data.refresh_token || grant.refresh_token || '',
    tokenExpiresAt: Date.now() + data.expires_in * 1000,
  };
}

export function exchangeCodeForToken(code, credentials) {
  return oauthTokens(credentials, { grant_type: 'authorization_code', code });
}

async function getValidUserToken(config) {
  if (config.userAccessToken && Date.now() < config.tokenExpiresAt - 5 * 60 * 1000) {
    return config.userAccessToken;
  }
  if (!config.refreshToken) throw new Error(t('optionsReconnect'));
  const refreshed = await oauthTokens(config, {
    grant_type: 'refresh_token', refresh_token: config.refreshToken,
  });
  const stored = await getConfig();
  if (stored.appId === config.appId && stored.refreshToken === config.refreshToken) {
    await chrome.storage.local.set(refreshed);
  }
  return refreshed.userAccessToken;
}

export function parseFeishuTableUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(t('optionsInvalidUrl'));
  }
  const match = /^\/base\/([a-zA-Z0-9_-]+)\/?$/.exec(parsed.pathname);
  const tableId = parsed.searchParams.get('table') || null;
  if (parsed.protocol !== 'https:' || !/(^|\.)feishu\.cn$/.test(parsed.hostname) ||
      parsed.username || parsed.password || parsed.port || !match || (tableId && !/^[\w-]+$/.test(tableId))) {
    throw new Error(t('optionsInvalidUrl'));
  }
  return { appToken: match[1], tableId };
}

/** 两种凭证分别绑定固定的飞书域名。所有入口都使用解析后的同一张数据表。 */
export async function openTable(config) {
  config ??= await getConfig();
  if (!isConfigured(config)) throw new Error(t('popupNotConnectedDesc'));
  const { appToken, tableId: specified } = parseFeishuTableUrl(config.tableUrl);
  const personal = config.authMode === 'personal';
  if (personal && !await chrome.permissions.contains(BASE_ACCESS)) throw new Error(t('optionsPermissionDenied'));
  const token = personal ? config.personalBaseToken : await getValidUserToken(config);
  const tables = `${personal ? BASE_API : OPEN_API}/bitable/v1/apps/${appToken}/tables`;
  let tableId = specified;
  if (!tableId) {
    const { data } = await request(tables, token);
    const items = data.items || [];
    tableId = (items.find(item => item.is_default) || items[0])?.table_id;
    if (!tableId) throw new Error(t('optionsNoTable'));
  }
  const url = new URL(config.tableUrl);
  url.searchParams.set('table', tableId);
  const endpoint = `${tables}/${tableId}`;

  async function list(resource) {
    const items = [];
    const page = new URL(`${endpoint}/${resource}`);
    page.searchParams.set('page_size', resource === 'records' ? '500' : '100');
    while (true) {
      const { data } = await request(page.href, token);
      items.push(...(data.items || []));
      if (!data.has_more) return items;
      if (!data.page_token || data.page_token === page.searchParams.get('page_token')) {
        throw new Error(t('feishuNetworkError'));
      }
      page.searchParams.set('page_token', data.page_token);
    }
  }

  async function initFields() {
    const fields = await list('fields');
    const primary = fields.find(field => field.is_primary);
    const title = { field_name: '标题', type: 1 };
    const required = [title, ...REQUIRED_FIELDS];
    for (const field of required) {
      const existing = fields.find(item => item.field_name === field.field_name);
      if (existing && existing.type !== field.type) {
        throw new Error(t('optionsWrongFieldType', field.field_name));
      }
    }
    const names = new Set(fields.map(field => field.field_name));
    for (const field of required) {
      if (names.has(field.field_name)) continue;
      if (field === title && primary?.type === 1 && !required.some(item => item.field_name === primary.field_name)) {
        await request(`${endpoint}/fields/${primary.field_id}`, token, 'PUT', title);
      } else {
        await request(`${endpoint}/fields`, token, 'POST', field);
      }
    }
  }

  async function batch(action, records, size = 100) {
    const results = [];
    for (let i = 0; i < records.length; i += size) {
      const { data } = await request(`${endpoint}/records/batch_${action}`, token, 'POST', {
        records: records.slice(i, i + size),
      });
      results.push(...(data?.records || []));
    }
    return results;
  }

  return {
    key: `bookmarkLinks:${appToken}:${tableId}`,
    url: url.href,
    initFields,
    async verify() {
      await request(`${endpoint}/records?page_size=1`, token);
      await initFields();
    },
    listRecords: () => list('records'),
    createRecords: fields => batch('create', fields.map(item => ({ fields: item }))),
    updateRecords: records => batch('update', records),
    deleteRecords: ids => batch('delete', ids, 500),
  };
}
