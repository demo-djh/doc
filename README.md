# 文件共享

GitHub Pages 上的 PDF / 图片阅读器。文档地址使用 `https://demo-djh.github.io/doc/<doc-id>`。仓库带有 `demo` 和 `design-preview` 两份公开示例。

## 更换文件和水印

日常维护只使用 [文件目录](public/files/) 和 [分享配置](public/config/manifest.json)。在 GitHub 网页上修改并提交到 `main`，部署由 Actions 自动执行，直至工作流成功后再发送分享链接。

| 操作 | 修改位置 |
| --- | --- |
| 同一链接更换文件 | 在 `public/files/` 上传同名文件并提交。若更换文件名或扩展名，同时更新 `docs.<doc-id>.fileUrl` 和对应的 `type` |
| 更换所有文档的默认水印 | 编辑 `globalWatermark.text` |
| 更换一份文档的水印 | 编辑该文档的 `watermarkText`。删除该字段即可恢复全局默认 |
| 修改右下角红色水印 | 编辑该文档的 `shareDate`（分享日期，`YYYY-MM-DD`）。角标还会显示「受控文件」和「文件限制传播和复制」 |
| 新建分享链接 | 上传文件，在 `docs` 下新增一项，并使用该项的键作为 URL 末段 |
| 下线或定时过期 | 设置 `enabled: false` 可立即下线。默认从 `shareDate` 当天北京时间零点起满七天后失效，底栏省略截止时间。手动填写带时区的 `expireAt` 可覆盖默认期限，底栏会显示该时间 |

最小配置项示例

```json
"review-01": {
  "title": "方案预览",
  "type": "pdf",
  "fileUrl": "./files/review-01.pdf",
  "watermarkText": "仅供审阅 · 张三",
  "shareDate": "2026-12-03",
  "enabled": true
}
```

文档标识可用字母、数字、短横线和下划线，首字符为字母或数字。保留现有标识即可保留分享链接。PDF 使用 `type: "pdf"`，PNG、JPG 和 WebP 使用 `type: "image"`。外部链接使用 HTTPS，源站需允许 `https://demo-djh.github.io` 跨域读取。

例如 `shareDate: "2026-12-03"` 的默认截止时间为北京时间 2026-12-10 00:00。创建分享时，填写 `shareDate` 或明确指定 `expireAt`，否则阅读器无法确定有效期。

## 阅读与跳页

多页 PDF 的左侧缩略图栏在桌面默认展开，在手机默认收起。点标题旁的侧栏图标切换显示，点缩略图跳到对应页面。滚动阅读时，左栏高亮和底栏页码会随当前页更新。

向下滚动正文时顶栏自动收起，向上滚动或返回顶部时重新显示。用双指或触控板捏合可缩放文档。

## 配置选项

- `globalWatermark` 控制平铺水印的默认文案、样式和本地时间。默认格式 `YYYY-MM-DD HH:mm`，显示年月日和时分，每分钟重绘一次。
- 红框上方依次显示文件编号和公网出口 IP。文件编号来自分享链接末段。`globalWatermark.ipEndpoint` 可设置为返回 `{ "ip": "公网地址" }` 的 HTTPS 接口，跨域接口需允许预览站点访问。留空显示「未启用」，查询失败显示「暂不可用」。启用后，浏览器会在文档可预览时向该服务查询一次公网出口 IP。请求不携带文件编号、完整页面地址或 Cookie，服务可能收到站点来源。阅读器仅在当前页面显示地址，不保存查询结果。
- 将 `allowUrlText` 设为 `true` 可通过 `?w=` 传入 UTF-8 文本的 Base64URL 编码。优先级为 URL → 单篇 → 全局。Base64URL 是可逆编码，接收人可以改写 URL。
- `security` 控制右键与拖拽、复制与常用快捷键、打印和可选的开发者工具威慑。
- 远程配置可在仓库 **Settings → Secrets and variables → Actions → Variables** 设置 `VITE_CONFIG_ENDPOINT`，再运行一次部署。接口返回与本地配置一致的 JSON，并允许站点跨域访问。之后编辑接口内容将在下次加载时生效。同源相对文件地址始终以站点 `/doc/` 为基准。

## 首次部署和本地预览

将仓库命名为 `doc`，在 **Settings → Pages → Build and deployment** 选择 **GitHub Actions**，推送至 `main` 或手动运行 **Deploy GitHub Pages**。构建会为已登记文档生成静态入口，远程配置新增的路径由 `404.html` 继续提供阅读器。直接访问未知路径时，GitHub Pages 可返回 404 HTTP 状态，阅读器会展示对应提示。

```sh
npm ci
npm test
npm run dev
npm run build
```

开发服务器启动后访问其本地地址下的 `/doc/demo`。

## 分享边界

GitHub Pages 上的配置和文件可被直接请求。水印和浏览器拦截减少常规复制、另存和打印操作，截屏与原始文件请求仍可发生。禁用或过期控制阅读器页面。只发布允许公开的文件，敏感文件需要另外部署服务端访问鉴权。

站点根目录的 [robots.txt](https://demo-djh.github.io/robots.txt) 为 `/doc/` 声明 AI 抓取限制，覆盖预览页及同路径下的文件。平台是否执行取决于其抓取方式，外部文件地址则由源站规则决定。需要保护原件时，可只发布已经压平并加水印的预览副本，原件另存于私有存储。需要阻止未授权访问时，应由服务端在交付预览内容前校验权限。
