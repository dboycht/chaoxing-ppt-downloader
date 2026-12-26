# 学习通课件下载 · macOS 轻量版

<img src="assets/icon.png" alt="学习通课件下载图标" width="112" height="112">

用本机的 Microsoft Edge 登录学习通，自动识别当前课程标签页中已加载的 PPT 课件，一键保存为 PDF。请只下载你有权保存的课件。

## 启动

需要 macOS、「应用程序」中的 Microsoft Edge 和 Node.js 22 或更新版本。

解压后在目录中运行 `node main.cjs`。本机装有 Homebrew Bash 时，也可双击 `Start.command`。从源码运行可用 `pnpm start`，无需安装 npm 依赖。

## 使用

1. 在新弹出的 Edge 窗口登录学习通，打开课程章节。
2. 下载面板自动显示当前课程标签页已识别的课件。若课件随滚动加载，请滚动经过课件位置。开了多个章节时，可以在面板里指定标签页。
3. 点击「一键下载 PDF」。默认保存到「下载/学习通课件」，可以在面板中改成其他绝对路径。同名文件会追加序号，失败原因会留在面板里。
4. 关闭下载面板或点「退出」，工具会关闭本次 Edge 实例并清理其临时浏览器配置。每次启动需在独立窗口重新登录。

作品的 PDF 版来自页面自身加载的课件响应。工具在该 Edge 实例内监听带 `flag=normal` 的响应，读取 PPT 文件名和 PDF 地址，并跟踪课程标签页和 iframe。尚未加载的课件会在浏览器收到响应后出现在清单上。

## 开发与打包

`pnpm test` 运行单元测试。执行 `bash scripts/package-macos.sh` 将轻量 ZIP 写到 `out/`。ZIP 中包含启动器、源文件和文档，运行使用本机 Edge 与 Node.js。

多端协同先同步私有协作仓，再核对产品仓提交和 tag。macOS 主开发端维护 `package.json` 的版本，按用户批准的顺序处理 tag 和 Release。验收记录包含源码提交、实测结果和附件位置。
