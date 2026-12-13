# Qingniao · Bookmark Sync

[Chrome Web Store](https://chromewebstore.google.com/detail/djmoalgbnagaamajngmbfibpgcdjghdh) · [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/befmmopfoeopfghdjiecnelaipkcajea) · [Stable release](https://github.com/idadawn/qingniao/releases/latest) · [中文指南](https://idadawn.github.io/qingniao/)

Qingniao syncs Chrome bookmarks or Edge favorites with a Feishu Base you choose. On another device, connect the same table to restore missing bookmarks. Links on the bookmarks bar go straight back to the bar. Nested links keep their folders.

**Upgrading from an earlier version?** Update all devices to 1.1.0 or later before syncing. Existing Feishu OAuth connections continue to work. If an earlier sync created an extra folder, see “Move bookmarks out of an extra folder” below.

## Connect with two fields

Open Qingniao from the toolbar and go to Settings. Use a dedicated table you can edit, preferably an empty one. People with access to this table can see your bookmarks.

1. **Base link**. In [Feishu Base](https://my.feishu.cn/base), select the target table and copy its full HTTPS address containing `/base/`. Keep the `?table=…` parameter to select a specific table. Without it, Qingniao uses the default or first table. Wiki links containing `/wiki/` are unsupported.
2. **Personal Base token**. In the top right of the Base, choose **Plugins** (插件) → **Custom plugins** (自定义插件) → **Get token** (获取授权码). Enable the token (启用授权码), confirm, then copy it into Qingniao. Signing in to Feishu alone does not grant this access. Keep the token private.

Select **Connect and save**. Allow access to `base-api.feishu.cn` when prompted. Qingniao checks the table, may rename its primary text field to 标题, and creates missing fields. Only a verified connection is saved. **Once connected, local bookmark changes are sent automatically to the selected table.**

![Connect with a Base link and a personal Base token using sample data](../store-assets/screenshots/en/01-connect.png)

## Review and sync

| Action | Result |
| --- | --- |
| **Review changes** | Counts planned imports, uploads, path corrections and other updates without changing bookmarks or table records. |
| **Sync Now** | Imports missing bookmarks and uploads local ones missing from the table. Run this on the receiving device to get new links. |
| Add, edit or move a bookmark in the browser | Sends the change to Feishu. Moving or renaming a folder updates its bookmarks’ paths. |
| Delete a local bookmark | Marks its linked row as 已删除 (deleted). Existing copies on other devices stay in place. |

Regular sync leaves existing local bookmarks in place. It skips rows marked as deleted and rows without a browser bookmark ID or URL. Matching uses saved links between bookmarks and rows, along with the folder, title and URL. A URL can appear in several folders. Existing copies are kept.

![Review the proposed changes and check for an extra bookmarks bar folder](../store-assets/screenshots/en/02-review.png)

## Move bookmarks out of an extra folder

1. Open Settings and look for **Organize the bookmarks bar**. This section appears when a matching folder is present. You can use it without connecting to Feishu.
2. Check the name and item count. Leave any folder you created yourself in place.
3. For an extra **Bookmarks bar** or **Favorites bar** folder created by an earlier sync, select **Move to bookmarks bar** and confirm. Qingniao moves its bookmarks and subfolders, keeps items with matching names, then removes the empty outer folder. Check each extra layer separately.
4. If connected, review changes and sync to update stored paths.

**Do not clear your table to fix a folder.** The **Clear table and upload again** command under **Advanced** deletes every row in the selected table, including unrelated rows, before uploading local bookmarks. Back up your table first if you intend to rebuild it.

## Connection help

- If access fails, verify that the token belongs to the selected Base, that you can edit the table, and that site access is allowed. Choose **Edit connection** to replace a token. A failed check preserves your existing connection.
- If tokens are unavailable, choose **Use a custom Feishu app instead**. Grant your app the `bitable:app` user permission in the [Feishu developer console](https://open.feishu.cn/app), register the redirect URL shown in Settings and follow your organization’s approval process. Enter the Base link, App ID and App Secret, then authorize the app.
- If field types conflict, use a new dedicated table. Qingniao stores the title, URL, folder path, creation and last-use timestamps, source browser, bookmark ID and sync status. It uses the creation time when a last-use time is unavailable.
- For manual installation, extract the extension ZIP from the [stable release](https://github.com/idadawn/qingniao/releases/latest), open `chrome://extensions/` or `edge://extensions/`, enable Developer mode and load the folder containing `manifest.json`. Keep only one copy of Qingniao enabled per browser profile.

[Privacy policy](privacy-policy.md) · [Release notes](../CHANGELOG.md) · [Report an issue](https://github.com/idadawn/qingniao/issues)

Remove private URLs, tokens, app secrets and personal bookmarks from public reports.
