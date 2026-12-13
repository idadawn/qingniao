/** 浏览器根目录不属于用户的文件夹路径。旧版全量同步曾把它们的显示名写进表格。 */
const rootNames = {
  bar: ['bookmarks bar', 'bookmarks toolbar', 'favorites bar', 'favourites bar', '书签栏', '書籤列', '收藏夹栏', '我的最愛列'],
  other: ['other bookmarks', 'other favorites', 'other favourites', '其他书签', '其他書籤', '其他收藏夹', '其他我的最愛'],
  mobile: ['mobile bookmarks', 'mobile favorites', 'mobile favourites', '移动设备书签', '移动书签', '行動裝置書籤', '移动收藏夹'],
};

function legacyRoot(title) {
  const name = title?.trim().toLowerCase();
  return Object.keys(rootNames).find(key => rootNames[key].includes(name));
}

// 旧版 Chromium 没有 folderType。仅对浏览器直接提供的根节点使用后备判断。
function rootType(node) {
  if (node.folderType === 'bookmarks-bar') return 'bar';
  return node.folderType || legacyRoot(node.title) || ({ 1: 'bar', 2: 'other', 3: 'mobile' })[node.id];
}

function writableRoots(tree) {
  return tree[0].children.filter(node => !node.unmodifiable && rootType(node) !== 'managed');
}

function formatPath(root, parts) {
  // 绝大多数书签保留容易编辑的 /工作/前端 格式。显式前缀也可表达同名普通文件夹。
  if (root === 'bar' && !legacyRoot(parts[0]) && !parts.some(part => part.includes('/') || !part)) {
    return '/' + parts.join('/');
  }
  const encoded = parts.map(part => part ? part.replaceAll('%', '%25').replaceAll('/', '%2F') : '%00');
  return root + ':/' + encoded.join('/');
}

function parsePath(path) {
  const raw = path || '/';
  const explicit = /^(bar|other|mobile):\//.exec(raw);
  if (explicit) {
    const parts = raw.slice(explicit[0].length).split('/').filter(Boolean);
    return {
      root: explicit[1],
      parts: parts.map(part => part === '%00' ? '' : part.replaceAll('%2F', '/').replaceAll('%25', '%')),
    };
  }
  const parts = raw.split('/').filter(Boolean);
  let root = 'bar';
  // 兼容旧全量、实时回写及反复导入产生的多层 Bookmarks bar。
  while (legacyRoot(parts[0])) {
    root = legacyRoot(parts.shift());
    if (root !== 'bar') break;
  }
  return { root, parts };
}

export function normalizeFolderPath(path) {
  const { root, parts } = parsePath(path);
  return formatPath(root, parts);
}

/** 仅用于比对旧记录。实际文件夹保持不动，等待用户确认整理。 */
export function pathWithoutExtraBar(path) {
  if (!path.startsWith('bar:/')) return path;
  const { parts } = parsePath(path);
  while (legacyRoot(parts[0]) === 'bar') parts.shift();
  return formatPath('bar', parts);
}

export function flattenBookmarks(nodes, parentPath, selectedIds) {
  const result = [];
  function visit(children, root, parts, includeAll = !selectedIds) {
    for (const node of children) {
      if (node.unmodifiable) continue;
      const selected = includeAll || selectedIds.has(node.id);
      if (node.url) {
        if (!selected) continue;
        result.push({
          browserId: node.id,
          title: node.title,
          url: node.url,
          folderPath: formatPath(root, parts),
          dateAdded: node.dateAdded,
          dateLastUsed: node.dateLastUsed || node.dateAdded,
        });
      } else if (node.children) {
        visit(node.children, root, [...parts, node.title], selected);
      }
    }
  }

  if (parentPath) {
    const { root, parts } = parsePath(parentPath);
    visit(nodes, root, parts);
    return result;
  }
  const [first] = nodes;
  const hasRoot = nodes.length === 1 && first.children && (first.id === '0' || (!first.id && !first.title));
  const roots = hasRoot ? first.children : nodes;
  for (const node of roots) {
    const type = rootType(node);
    if (node.unmodifiable || type === 'managed') continue;
    if (type && node.children) visit(node.children, type, []);
    else visit([node], 'bar', []);
  }
  return result;
}

export async function getAllBookmarks(selectedIds) {
  return flattenBookmarks(await chrome.bookmarks.getTree(), undefined, selectedIds);
}

/** 实时事件和全量同步共用同一个路径编码。 */
export async function getAncestorPath(parentId) {
  const parts = [];
  while (parentId && parentId !== '0') {
    const [folder] = await chrome.bookmarks.get(parentId);
    if (!folder.parentId || folder.parentId === '0' || folder.folderType) {
      return formatPath(rootType(folder) || 'bar', parts);
    }
    parts.unshift(folder.title);
    parentId = folder.parentId;
  }
  return formatPath('bar', parts);
}

export async function ensureFolderPath(folderPath, tree) {
  const { root, parts } = parsePath(folderPath);
  const roots = writableRoots(tree || await chrome.bookmarks.getTree());
  const target = roots.find(node => rootType(node) === root)
    || roots.find(node => rootType(node) === 'bar') || roots[0];
  if (!target) throw new Error(chrome.i18n.getMessage('noWritableFolder'));

  let parentId = target.id;
  for (const title of parts) {
    const children = await chrome.bookmarks.getChildren(parentId);
    const existing = children.find(child => !child.url && !child.unmodifiable && child.title === title);
    const folder = existing || await chrome.bookmarks.create({ parentId, title });
    parentId = folder.id;
  }
  return parentId;
}

export async function createBookmark({ title, url, folderPath }, tree) {
  const parentId = await ensureFolderPath(folderPath, tree);
  return chrome.bookmarks.create({ parentId, title, url });
}

/** 仅提示用户确认的候选目录，不根据名称自动搬动书签。 */
export async function findExtraBars() {
  const roots = writableRoots(await chrome.bookmarks.getTree());
  return roots.filter(root => rootType(root) === 'bar').flatMap(root =>
    root.children.filter(child => !child.url && !child.unmodifiable && legacyRoot(child.title) === 'bar')
      .map(child => ({ id: child.id, parentId: root.id, title: child.title, count: child.children.length }))
  );
}

export async function unwrapBar(candidate) {
  const current = (await findExtraBars()).find(folder => folder.id === candidate.id);
  if (!current || current.parentId !== candidate.parentId || current.title !== candidate.title ||
      current.count !== candidate.count) {
    throw new Error(chrome.i18n.getMessage('optionsFolderChanged'));
  }
  const children = await chrome.bookmarks.getChildren(current.id);
  for (const child of children) {
    await chrome.bookmarks.move(child.id, { parentId: current.parentId });
  }
  // remove 只允许删除空文件夹。并发新增的书签不会被递归删除。
  await chrome.bookmarks.remove(current.id);
}
