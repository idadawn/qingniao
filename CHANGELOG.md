# 更新日志

所有版本的更新内容记录。

## [1.1.0] - 2026-12-14

### 书签回到原来的位置

- 恢复书签时自动识别旧路径中的 `Bookmarks bar`、`Favorites bar`、`书签栏` 等根目录名。原来直接放在书签栏的链接仍放在书签栏，子文件夹层级保持不变。
- 已经出现额外目录的用户可打开「设置 → 整理书签栏」，核对名称和数量后点「移回书签栏」。每次整理一层，只移除已搬空的外层目录。同名项全部保留。

### 更简单的连接与同步

- 填写飞书多维表格链接和表格授权码即可连接。首次使用时按需申请 `base-api.feishu.cn` 访问权限。已配置的自建应用 OAuth 可继续使用。
- 在「预览同步」中先查看导入、上传、路径修正、其他更新和重复副本的数量。预览不改动书签或表格。确认后再点「立即同步」。
- 修复跨设备导入回写、旧版多份相同书签被重复上传、网址格式变化引起重复更新的问题。移动或重命名文件夹时，同步更新子书签的路径。

### 升级提示

建议所有设备都更新后再同步。验证连接会设置标题列并补齐缺少的字段，请使用书签专用表。普通同步保留已有副本和无关行，跳过标记为「已删除」的记录。整理旧目录无需使用「清空并重新上传」。

### English

Qingniao 1.1.0 restores bookmarks directly to the bookmarks bar and preserves subfolders. To repair a folder created by an older version, open Settings, check the folder name and count, then select **Move to bookmarks bar**. Existing copies are kept.

Connect with a Feishu Base link and a personal Base token, or keep your existing OAuth connection. **Review changes** shows proposed changes without writing to either side. Update all devices before syncing. You do not need to clear your table.

[使用指南](https://idadawn.github.io/qingniao/) · [User guide](https://idadawn.github.io/qingniao/docs/guide-en.html) · [隐私说明 / Privacy](https://idadawn.github.io/qingniao/docs/privacy-policy.html)

## [1.0.1] - 2026-03-25

### 🌍 国际化（i18n）
- 完整 UI 国际化支持：Popup 和 Options 页面所有文本支持中英文切换
- 新增 `src/_locales/` 语言包，包含 `zh_CN`（简体中文）和 `en`（英语）
- 新增 `src/utils/i18n.js` 工具模块，提供 `t()` 翻译函数和 `initI18n()` 页面初始化
- 后台通知消息支持国际化（同步完成/失败通知）
- 默认语言为中文，根据浏览器语言设置自动切换

## [1.0.0] - 2026-03-25

### 🚀 新功能

**飞书授权与配置**
- Options 页面：支持填写 App ID、App Secret、多维表格 URL
- 通过 `chrome.identity` 完成飞书 OAuth 2.0 授权，自动获取并刷新 user_access_token
- 多维表格连接验证：自动创建缺失字段、重命名主键列为「标题」、清除示例数据

**浏览器 → 飞书实时同步**
- 监听 `chrome.bookmarks.onCreated`：新增书签实时推送至飞书
- 监听 `chrome.bookmarks.onChanged`：标题/URL 变更实时更新飞书记录
- 监听 `chrome.bookmarks.onMoved`：文件夹路径变更实时更新飞书记录
- 监听 `chrome.bookmarks.onRemoved`：删除书签在飞书中标记为「已删除」（保留历史）

**飞书 → 浏览器手动同步**
- Popup「立即同步」按钮触发双向全量比对
- 冲突策略：以最后修改时间较新的一方为准
- 飞书独有书签自动写入浏览器（含文件夹路径自动创建）

**全量导入 / 重置**
- Options 页面提供「清空飞书表格并重新全量同步」危险操作入口
- 支持 500 条/批的分批写入，兼容大量书签场景

**Popup 界面**
- 5 种状态切换：未连接 / 已连接 / 同步中 / 同步完成 / 错误
- 已连接状态展示本地书签数、飞书记录数、上次同步时间
- 同步完成后展示新增/更新数量摘要

**飞书 API 客户端**（`utils/feishu.js`）
- 带超时（fetchWithTimeout）和自动重试（withRetry）的请求封装
- 支持分页查询（page_size=500）、批量新增（≤100条/批）、批量删除（≤500条/批）
- 飞书多维表格 URL 解析，支持带/不带 `?table=` 参数的多种格式

**项目基础**
- 初始化「青鸟」项目结构，建立 `docs/superpowers` 文档体系（设计文档 + 实现计划）
- 扩展基础框架：Manifest V3、Background Service Worker（ES Module）、Popup、Options
