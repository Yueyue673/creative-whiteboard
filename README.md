<p align="center">
  <img src="docs/brand/mark.svg" alt="创作白板标志" width="64" height="64">
</p>

<h1 align="center">创作白板</h1>

在浏览器里打开创作白板，把便签、图片、文件和表格摆在一起，用线连起相关内容。想把几张卡留给下次用，就一起存进**内容库**，用时再取一份副本。本机版需要 **Python 3.10 或更新版本**和 **Chrome 或 Edge**。不用注册，资料默认存在自己的电脑上。

<p align="center">
  <a href="https://github.com/Yueyue673/creative-whiteboard/releases/latest"><strong>下载最新本机版</strong></a> ·
  <a href="#三步开始">三步开始</a> ·
  <a href="docs/usage.md">使用说明</a> ·
  <a href="docs/status.md">版本区别</a> ·
  <a href="docs/posters/README.md">介绍海报</a>
</p>

<picture>
  <source media="(max-width: 600px)" srcset="docs/brand/reuse-paper-cover-mobile.png">
  <img src="docs/brand/reuse-paper-cover.png" alt="创作白板：这一组，下次接着用。纸面概念插画展示便签、表格与连线整组收存，在新白板取出副本继续；不是软件界面。">
</picture>

## 排一段片子

新建一张白板，打开左上角的「创作节点」，选「放入创作样例」。试着把一个 Part（片段）拖到相邻两段之间，再从它底部的接头拉一张便签，写下这段要用的声音。拖动整段时，可以看到镜头和便签一起换位置。

想试已有片段的嵌套，把下载包里的 [《退钥匙》](examples/return-keys-story.json) 拖进一张空白板，再把「门还开着」移入「清点最后一遍」。[创作节点操作说明](docs/story-workbench.md)

## 留下这一组，下次接着用

仓库自带的示例里，有关于一段画面的提问、观察和镜头表。想在下一张白板上接着用，可以把它们一起存为「观察与分镜」。

1. 在白板上选中要留下的内容，点「保存到库」，给这组内容起个名字。
2. 打开另一张白板，在内容库选中「观察与分镜」，按 **Ctrl＋Enter** 整组放入，或直接拖进画布。
3. 便签、表格和它们之间的连线会一起出现。在新白板上改这份副本，原白板和库中原件都保留原样。

需要把修改带回原件时，再从副本的「来源与版本」查看差异，决定更新哪一边。

![左侧内容库中的「观察与分镜」，以及右侧「下一次创作」白板上的副本。](docs/screenshots/readme-reuse.png)

<sub>本机版截图。公开示例里的四块内容和三条连线一起复制到了新白板。</sub>

[跟着做：保存一组内容 → 放到新白板 → 回看来源](docs/reuse.md)

## 看着原资料，继续写自己的这一份

先打开原白板，再打开存有副本的白板，点右上角「左右分栏」。这样就能对着左边的资料，在右边写新记录。便签写长了可以展开，写完回到刚才的位置。

![分栏截图。左边是原白板，右边的副本多了一句「这一份可以独立修改」。](docs/screenshots/readme-compare.png)

<sub>同一份公开示例：右边输入、撤销和重做后再保存，左边原文与内容库原件保持不变。</sub>

## 三步开始

第一次启动想对照截图，可以看[图文入门](docs/start.md)。先安装 [Python 3.10 或更新版本](https://www.python.org/downloads/)，准备好 Chrome 或 Edge。

**1. 下载并解压。** 打开[最新版下载页](https://github.com/Yueyue673/creative-whiteboard/releases/latest)，在 Assets 中下载以 `creative-whiteboard-local-` 开头的 ZIP，完整解压到单独的文件夹。更新时先保留旧程序及其 `data/`。

**2. 启动。** Windows 用户双击解压后的 `启动白板.cmd`。用白板时让启动窗口开着。[启动遇到问题时怎么办](docs/local-start-entry.md)

其他平台，或文件夹里没有这个入口时，在项目文件夹打开终端，运行：

```sh
python server.py
```

系统使用 `python3` 时，改为 `python3 server.py`。使用白板时保留这个终端窗口。

**3. 写第一张便签。** 页面打开后，双击空白处开始写。浏览器没有自动打开时，按启动窗口显示的地址访问白板，默认是 [http://127.0.0.1:18746/](http://127.0.0.1:18746/)。想先试试看，可以把项目里的 [examples/getting-started.json](examples/getting-started.json) 拖入画布，移动、编辑和连接其中的内容。

<details>
<summary>习惯使用 Git？</summary>

```sh
git clone --branch v2026.12.02 https://github.com/Yueyue673/creative-whiteboard.git
cd creative-whiteboard
python server.py
```

</details>

## 日常用得上的操作

| 想做什么 | 怎么做 |
| --- | --- |
| 记一条想法、继续编辑 | 双击空白处新建便签；双击便签编辑 |
| 把资料放进来 | 将文件拖入画布，或使用「导入」 |
| 看清整体、调整远近 | 点「全览」；Ctrl＋滚轮缩放；按住右键或中键拖动画布 |
| 连起两条内容 | 从选中内容边缘的圆点，拖向另一块内容 |
| 找回内容、撤销误操作 | Ctrl＋K 搜索；Ctrl＋Z 撤销；「恢复与历史」查看记录 |
| 按自己的习惯显示 | 在「外观」调整颜色和界面大小；选中文字或内容后调整字号 |

详细操作见 [使用说明](docs/usage.md)。运行应用不需要 npm；开发和测试方法见 [参与开发](CONTRIBUTING.md)。

## 版本、平台与保存位置

- **下载的是本机版。** 内容默认保存在项目的 `data/` 文件夹。备份时保留它；如果引用了其他目录的原文件，也要一起备份。历史记录不能代替独立备份。
- **主要面向电脑。** 本机运行和浏览器操作已在 Windows、Linux 环境核对；macOS 尚未完成实机验收。手机、平板上的复杂表格触摸输入仍有已知问题，暂建议在电脑上编辑。
- **账号版需要另行部署。** 带登录和工作区的网页版本在开发分支，尚未合并到默认分支，需要维护者部署并提供账号。本机版不能直接开放到公网使用。[查看版本区别与当前进度](docs/status.md)
- **多窗口不等于多人实时协作。** 同时改同一张白板可能产生保存冲突；外观设置和阅读位置也不会自动同步到所有设备。

「参考」入口用于整理查资料的任务和有来源的参考材料。应用本身不调用 AI 模型，不会代写或改写你的正文。[了解这个入口](docs/ai-workflow.md)

## 反馈与参与

遇到问题可以[提交 Issue](https://github.com/Yueyue673/creative-whiteboard/issues)，写下你想做什么、点了哪里、看到了什么。附截图前请去掉私人材料。想改文档或提交代码，可以看[参与开发](CONTRIBUTING.md)。

<details>
<summary>English</summary>

Creative Whiteboard is a browser-based workspace for notes, images, files and tables. Move them around a canvas, connect related items, and save a group to your library. Place an independent copy on another board and continue editing; the original stays in the library.

The local application needs Python 3.10+ and Chrome or Edge; no account is needed. Download and unzip the project, run `python server.py` from its folder, then open <http://127.0.0.1:18746/>. Keep the terminal open while using the app. Data is stored in `data/` by default. The interface and guides are currently in Chinese. [Getting started (Chinese)](docs/start.md) · [Four introduction posters (Chinese)](docs/posters/README.md).

The default branch is the local application. Account-based hosting is on the development branch and requires deployment; this is not a real-time collaborative editor. See [version status](docs/status.md).

</details>

---

[MIT License](LICENSE) · Creative Whiteboard contributors · Bundled html2canvas: [MIT](vendor/html2canvas.LICENSE). Imported media keeps its original license.
