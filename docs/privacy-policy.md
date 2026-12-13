# 青鸟隐私政策 · Qingniao Privacy Policy

2026 年 12 月 14 日更新 · [English](#english)

青鸟在浏览器与您指定的飞书多维表格之间同步和恢复书签。您决定连接哪一张表，也决定表格的共享范围。**连接成功后，浏览器书签变动会自动传到所选表格。** 开发者不接收您的书签或连接凭证。扩展不含广告、行为追踪、分析服务或远程执行的代码。

## 使用哪些数据

| 数据 | 用途、存储与传输 |
| --- | --- |
| 多维表格链接、表格授权码 | 保存在当前浏览器配置的本地存储中。使用表格和数据表标识及授权码向飞书 Base 接口验证和读写所选表格。 |
| 自建应用的 App ID、App Secret、访问和刷新令牌 | 仅在选择自建应用时使用。保存在本机，用于飞书授权、续期和表格读写。 |
| 书签标题、完整网址、目录路径、创建时间、浏览器提供的上次使用时间、变动时间、来源浏览器、书签内部 ID、同步状态 | 从浏览器和指定表格读取，用于比对、同步和恢复书签。上次使用时间不可用时使用创建时间。网址可能含私人参数，请限制表格的共享范围。 |
| 书签与表格记录的对应关系、同步时间、计数和错误状态 | 保存在本机，用于避免重复导入、显示进度和报告错误。 |

青鸟不读取完整浏览历史，不读取网页正文或表单输入。同步所用的网址、标题和时间来自书签。验证连接会读取目标表，必要时设置标题列和补齐字段。「预览同步」比对两端数据，不改动书签或表格。「立即同步」会读写书签与表格记录。「整理书签栏」需要您确认后才会移动本机项目。

## 权限与数据去向

| 权限 | 用途 |
| --- | --- |
| `bookmarks` | 读取、补齐和整理书签，并监听新增、编辑、移动、删除。 |
| `storage` | 在 `chrome.storage.local` 保存当前连接、记录对应关系和同步状态。 |
| `identity` | 选择自建应用时打开飞书 OAuth 授权页，接收回调。 |
| `notifications` | 在后台同步完成或失败时发送系统通知。 |
| `https://base-api.feishu.cn/*` | 可选权限。在使用表格授权码连接时申请，用于验证和读写表格。 |
| `https://open.feishu.cn/*` | 用于自建应用授权、令牌续期和表格读写。 |

扩展通过 HTTPS 直接访问飞书接口。授权码和应用凭证仅发送给飞书，不写入书签记录。表格内容可由获得该表访问权限的人查看，受您的共享设置和飞书服务规则约束。开发者不出售用户数据，不将其用于广告、信用评估、贷款或其他无关用途。青鸟对从 Google API 获取的信息的使用和传输遵守 [Chrome 网上应用店用户数据政策](https://developer.chrome.com/docs/webstore/program-policies/user-data)，包括有限使用要求。

## 停止同步和删除数据

- 在浏览器中停用扩展可暂停同步。可在飞书停用表格授权码或撤销自建应用授权，也可以在浏览器中撤销可选的站点权限。
- 本机设置和记录对应关系会保留到被替换或清除。卸载扩展会清除该扩展的本地存储，保留浏览器书签和飞书表格记录。
- 在本机删除已关联的书签会将对应行标为「已删除」。如需清除飞书副本，请先停止相关设备的同步，再在飞书中删除对应行，并按飞书的规则管理回收站和备份。
- 「清空并重新上传」会在确认后删除目标数据表的所有行，再上传本机书签。整理目录无需执行该操作。

如有疑问，请通过[项目支持页](https://github.com/idadawn/qingniao/issues)联系开发者。请勿公开表格链接、授权码、密钥或书签内容。

## English

Updated December 14, 2026

Qingniao syncs and restores bookmarks between your browser and the Feishu Base you choose. **After a successful connection, local bookmark changes are sent automatically to that table.** The developer receives neither bookmarks nor credentials. The extension includes no ads, tracking, analytics or remotely executed code.

### Data and purpose

- **Connection details.** The extension stores the Base link and personal Base token in your browser profile. It sends the Base and table identifiers and the token to Feishu to verify and access the selected table. If you choose a custom Feishu app, Qingniao stores its App ID, App Secret, access token and refresh token locally for authorization, renewal and table access.
- **Bookmark data.** Qingniao reads bookmark titles, full URLs, folders, creation, last-use and change timestamps, source browser, bookmark IDs and sync status from the browser and selected table to match and restore bookmarks. It uses the creation time when a last-use time is unavailable. URLs may contain private parameters. Qingniao does not read your full browsing history, page bodies or web form entries.
- **Local state.** Bookmark-to-record mappings, sync times, counts and error status stay in local extension storage to prevent duplicate imports and report results.

Connecting may rename the primary text field and create missing fields. **Review changes** compares bookmarks and records without changing them. **Sync Now** reads and writes to the browser and the selected table. Moving the contents of a suspected extra folder requires your confirmation.

### Permissions and recipients

Qingniao uses `bookmarks` to read, restore and organize bookmarks and listen for changes, `storage` to keep local settings and mappings, `identity` for optional custom app OAuth, and `notifications` to report sync results. Personal token setup requests optional access to `https://base-api.feishu.cn/*`. Custom apps use `https://open.feishu.cn/*` for authorization and table access.

The extension sends sync data directly to Feishu over HTTPS. Credentials are sent only to Feishu and are never added to bookmark rows. People with access to the table may see your bookmarks. Review your sharing settings and Feishu’s service rules. The developer does not sell user data or use it for advertising, creditworthiness, lending or unrelated purposes. Qingniao’s use and transfer of information received from Google APIs complies with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data), including the Limited Use requirements.

### Retention and deletion

Disable Qingniao to pause syncing. You can disable the personal token or revoke app authorization in Feishu, or revoke optional site access in the browser. Local settings and mappings remain until replaced or cleared. Uninstalling removes extension storage and leaves browser bookmarks and Feishu records intact.

Deleting a linked local bookmark marks its row as deleted. To remove a Feishu copy, stop syncing on connected devices and delete the row in Feishu. Feishu’s retention and recovery rules apply. **Clear table and upload again** deletes every row in the selected table after confirmation and uploads your local bookmarks.

Contact the developer through [project support](https://github.com/idadawn/qingniao/issues). Omit table links, tokens, secrets and bookmark contents from public requests.
