<p align="center"><img src="apps/web/public/icon-192x192.png" alt="" width="76"></p>
<h1 align="center">Your Code</h1>

**Your Code 是基于 [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16) 的非官方自定义前端。** 与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。

Your Code is an unofficial custom frontend for T3 Code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.

[下载 v0.3.3 前端 ZIP](https://github.com/iccsPr1nce/your-code/releases/download/v0.3.3/Your-Code-v0.3.3.zip) · [版本记录](https://github.com/iccsPr1nce/your-code/releases) · [使用指南](WORKSPACE-UI.md)

## 欢迎 DIY 你的前端

你希望打开工作台时，第一眼看到什么？也许是每个 Agent 还剩多少额度，也许是刚刚跑完、等你查看的那几个会话。每个人都有自己的习惯，这也是它叫 **Your Code** 的原因。

想先试试不同的布局？在 **设置 → 前端强化** 里就能调整额度栏、会话排序和输入框控件，改完马上生效。

想自己动手做一版？欢迎 Fork 这个仓库！可以从 [底栏样式](apps/web/src/custom-ui/usage-toolbar.css) 改起，换上[自己的图标](apps/web/public)，或者在 [前端组件目录](apps/web/src/custom-ui) 里做一个你一直想要的小功能。改好后，按[从源码构建](#从源码构建)的步骤生成前端，再用桌面端加载它。

做出了顺手的界面，欢迎在 [Issues](https://github.com/iccsPr1nce/your-code/issues) 里晒张截图，聊聊你的设计。也欢迎提交 PR，把好点子分享给大家。

## 安装

1. 在 Releases 下载 **Your-Code-v0.3.3.zip**，完整解压到一个可以长期保留的目录。GitHub 自动生成的 Source code 压缩包仅供开发。
2. 保存草稿，在支持自定义前端的 T3 Code 桌面版中打开 **View → Use Custom Frontend…**。Windows 可按 Alt 显示菜单，macOS 使用顶部菜单。
3. 选择直接包含 `index.html` 和 `assets` 的文件夹。自定义前端可访问客户端数据和功能，请核实来源后再选择 **Trust and Use**。
4. 打开 **设置 → 前端强化**。偏好保存在本机，发行包不带个人配置。遇到兼容问题可从 **View → Restore Bundled Frontend** 恢复内置前端。

## 功能

- **额度监控**　筛选环境、排序 Agent、按账户查看或按服务商平均。可选五种布局，已用达到 80% 和 90% 时分别以黄底深色字、红底白字提醒。
- **额度栏位置**　可与工具图标同行，也可放在上方或下方。独立显示时拖动上边缘调整高度，双击恢复自动高度。
- **会话管理**　通知排序优先展示待查看和运行中的会话。打开未读的完成会话后，卡片留在优先区，切换会话时再归位。侧聊、子任务可从会话卡片展开。
- **Windows 通知**　会话完成横幅默认按系统设置的时长收起，可在「前端强化」里切回常驻。
- **输入框**　悬停查看上下文用量，直接操作环境、工作树、分支和权限控件。
- **引用和批注**　主对话与侧聊互相引用，可复制侧聊链接。在自包含 HTML 报告中选择文字即可引用，支持回跳。
- **AI 项目图标**　可手动生成方形图标，新建项目自动生成默认关闭。支持已登录的 Codex 和直连 OpenAI / Gemini API，图标只保存在本地。

## Quick start

Download the built ZIP from Releases and extract it. In T3 Code Desktop, choose **View → Use Custom Frontend…** and select the folder containing `index.html`. Only trust builds you have verified. To undo, choose **View → Restore Bundled Frontend**. This version targets desktop v0.1.16.

## 从源码构建

仓库保存增强组件、品牌资源和针对固定上游版本的补丁。使用 Git、Node.js 26.14.0、pnpm 12.26.0 和 Python 3。在此仓库根目录执行以下命令，创建全新的构建目录。

```sh
git clone --depth 1 --branch v0.1.16 https://github.com/pingdotgg/t3code.git ../your-code-build
python apply.py ../your-code-build
cd ../your-code-build
pnpm install --filter "@t3tools/web..." --filter "@t3tools/monorepo" --filter "./oxlint-plugin-t3code" --frozen-lockfile
cd apps/web
pnpm run build
```

成品目录为 `apps/web/dist`。构建桌面前端时保留默认连接设置，请勿配置 `VITE_HTTP_URL` 或 `VITE_WS_URL`。发布时排除源映射、`.vite` 和 `.well-known`，保留 LICENSE 和第三方许可清单。

## 许可

代码采用 [MIT](LICENSE) 许可。上游商标与品牌素材另受[上游品牌政策](https://github.com/pingdotgg/t3code/blob/v0.1.16/TRADEMARK.md)约束。v0.0.1 至 v0.2.0 标签记录早期开发补丁，首个公开发行包为 v0.3.0。
