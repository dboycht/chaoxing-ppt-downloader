<p align="center">
  <img src="assets/panel-icon.png" width="80" height="80" alt="叠放的课件卡片和下载箭头">
</p>

<h1 align="center">学习通课件下载</h1>

<p align="center">打开学习通章节，一键把已加载的 PPT 课件保存为 PDF。</p>

<p align="center">
  <a href="https://github.com/dboycht/chaoxing-ppt-downloader/releases/latest"><strong>下载最新版</strong></a>
  · <a href="#快速开始">快速开始</a>
  · <a href="#常见问题">常见问题</a>
  · <a href="https://github.com/dboycht/chaoxing-ppt-downloader/issues">问题反馈</a>
</p>

## 它能做什么

- **整页下载**。打开课程章节后，下载面板自动列出当前标签页及嵌入框架里已加载的 PPT，一次保存为 PDF。
- **文件可核对**。下载前可以查看课件清单和保存目录。工具会合并重复识别的课件，同名文件追加序号，下载结束后显示成功和失败数量。
- **轻量启动**。使用系统已安装的浏览器和 Node.js，ZIP 无需捆绑浏览器，也无需运行 `npm install`。

## 下载

两个平台均需 **Node.js 22 或更新版本**。选择对应系统的 ZIP，解压到一个文件夹。

| 平台 | 正式版 `1.0.1` | 浏览器与启动方式 |
| --- | --- | --- |
| macOS | [下载 ZIP · 17.5 KiB](https://github.com/dboycht/chaoxing-ppt-downloader/releases/download/1.0.1/chaoxing-ppt-downloader-1.0.1-macos-lite.zip) | 将 Microsoft Edge 安装到「应用程序」，在解压目录运行 `node main.cjs`。本机有 `/opt/homebrew/bin/bash` 时也可双击 `Start.command`。 |
| Windows x64 | [下载 ZIP · 22.0 KiB](https://github.com/dboycht/chaoxing-ppt-downloader/releases/download/1.0.1/chaoxing-ppt-downloader-1.0.1-windows-lite-x64.zip) | 双击 `start.bat`。优先启动 Microsoft Edge，找不到时尝试 Google Chrome。 |

## 快速开始

1. **登录并打开章节。** 启动后会打开浏览器和下载面板两个窗口。请在弹出的浏览器里登录自己的学习通账号，进入目标章节。
2. **核对课件清单。** 面板会随页面加载更新数量。有多个课程标签页时，可在面板里选择要下载的一页。
3. **保存 PDF。** 确认目录后点击「一键下载 PDF」。默认保存到「下载」文件夹下的「学习通课件」。

`1.0.2` 起还提供课程标签页切换与刷新、「关于」、保存目录选择、打开/复制目录以及打开或定位最近 PDF 等操作（macOS 使用 Finder，Windows 使用资源管理器）。

请仅保存你有权下载的课件。

## 常见问题

**课程里有 PPT，面板为什么显示 0 份？**<br>
先确认章节打开在工具弹出的浏览器窗口里，再滚动经过课件所在的位置。部分课件会等滚动到该处时才加载，收到课件响应后面板才会更新。

**保存得到什么格式？**<br>
工具保存的是学习通为该课件提供的 **PDF 预览文件**。文件名来自课件名称，下载清单只收录识别到的 PPT 类课件。

**会用到我平时的浏览器登录状态吗？**<br>
工具使用独立的临时浏览器配置。每次启动时请在新窗口手动登录。正常退出后会清理本次配置。

## 开发与反馈

源码解压后可直接运行：macOS 运行 `node main.cjs`（或 `Start.command`），Windows 双击 `start.bat`。运行时依赖仅为 Node.js 22+ 与系统已安装的 Edge（Windows 备用 Chrome），无需安装 npm 依赖。

```sh
pnpm start
pnpm test
bash scripts/package-macos.sh
node scripts/package-windows.cjs
```

打包结果位于 `out/`。报告问题时，请附上系统、浏览器版本、工具版本以及可复现的操作步骤。发布记录见 [Releases](https://github.com/dboycht/chaoxing-ppt-downloader/releases)，项目采用 [MIT 许可](LICENSE)。
