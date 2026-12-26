# 学习通课件下载

<img src="assets/panel-icon.png" alt="学习通课件下载图标" width="80" height="80">

面向 macOS 和 Windows 的轻量工具。用本机浏览器登录学习通，自动识别当前课程标签页已加载的 PPT 课件，一键批量保存为 PDF。请只下载你有权保存的课件。

## 下载与启动

在 [GitHub Releases](https://github.com/dboycht/chaoxing-ppt-downloader/releases/latest) 选择对应系统的 ZIP。两端均需要本机安装 Node.js 22 或更新版本，并使用本机已安装的浏览器。

| 平台 | 附件 | 解压后启动 |
| --- | --- | --- |
| macOS | `*-macos-lite.zip` | 将 Microsoft Edge 安装到「应用程序」，在解压目录运行 `node main.cjs`。装有 Homebrew Bash 时可双击 `Start.command`。 |
| Windows x64 | `*-windows-lite-x64.zip` | 双击 `start.bat`。工具优先使用 Microsoft Edge，找不到时尝试 Google Chrome。 |

## 使用

1. 在弹出的浏览器窗口登录学习通并打开课程章节。
2. 等下载面板显示课件数量。若课件随滚动加载，先滚动经过课件位置。
3. 确认保存目录后，点击「一键下载 PDF」。同名文件会追加序号，面板会显示下载结果。

macOS 1.0.2 面板支持切回和刷新课程页、选择或打开保存目录、复制路径，以及打开或定位最近下载的 PDF。

工具从课程页和嵌入框架已加载的课件响应中获取 PDF 地址，按课件去重后批量下载。

## 源码与打包

macOS 版可在源码目录运行 `pnpm start`，使用 `pnpm test` 跑单元测试。执行 `bash scripts/package-macos.sh` 可在 `out/` 生成 macOS ZIP。Windows 版的运行说明随 Windows ZIP 提供。

项目采用 [MIT 许可](LICENSE)。
