<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/readme/banner-phone.webp" />
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/banner-dark.webp" />
    <img width="100%" alt="Your Code：把 T3 Code 桌面端改成顺手的样子。右侧示意底栏 80%/90% 额度变色提醒与主对话到侧聊的跨对话引用。" src="assets/readme/banner-light.webp" />
  </picture>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/download/v0.5.4/Your-Code-v0.5.4.zip"><b>下载 v0.5.4 前端 ZIP</b></a> |
  <a href="https://github.com/iccsPr1nce/your-code/releases">版本记录</a> |
  <a href="WORKSPACE-UI.md">使用指南</a> |
  <a href="#安装">安装</a> |
  <a href="docs/build.md">从源码构建</a> |
  <a href="README.en.md">Quick Start (EN)</a>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/tag/v0.5.4"><img src="https://img.shields.io/badge/Release-v0.5.4-0d9488" alt="Release v0.5.4" /></a>
  <a href="https://github.com/pingdotgg/t3code/tree/v0.1.18"><img src="https://img.shields.io/badge/T3%20Code-v0.1.18-334155" alt="Based on T3 Code v0.1.18" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb" alt="MIT License" /></a>
</p>

<h3 align="center">Your Code 是基于 T3 Code v0.1.18 的非官方自定义前端。</h3>

<p align="center">
  在侧栏查看账户额度、侧聊和子任务，在输入框查看上下文用量。<br />主对话和侧聊之间可以互相引用，常用项目也能配上自己的图标。
</p>

<p align="center">
  <sub>非官方项目，与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。<br />Unofficial custom frontend for T3 Code. Not affiliated with, endorsed by, or maintained by T3 Tools, Inc.</sub>
</p>

<p align="center">
  <img width="100%" alt="Your Code 工作台全貌。左侧是项目、会话和账户额度，中间是主对话和划词菜单，右侧是带原文引用的侧聊。" src="assets/readme/showcase-main.webp" />
  <br />
  <sub>在主对话里选中一段回复，就能在右侧继续追问。左侧会话卡片显示侧聊数量，左下角显示账户剩余额度。</sub>
</p>

## 界面改进

<table>
  <tr>
    <td width="50%" valign="top">
      <img width="100%" alt="会话卡片底部的「侧聊 1」入口与展开后的固定列表，以及侧栏顶部的通知排序铃铛" src="assets/readme/feature-sidechat.webp" />
      <br />
      <b>侧聊与子任务</b><br />悬停预览，点击固定。蓝点表示运行中，绿点表示有新回复待查看。
    </td>
    <td width="50%" valign="top">
      <img width="100%" alt="侧栏底部额度栏、多环境筛选弹窗，以及额度栏布局、80%/90% 变色提醒和按服务商平均设置" src="assets/readme/feature-quota.webp" />
      <br />
      <b>额度底栏</b><br />固定常看的账户和时间窗口。已用额度达到 80% 时显示黄色，达到 90% 时显示红色。
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img width="100%" alt="输入框内嵌当前工作副本、分支和权限控件，以及 5% 上下文用量环悬停显示 token 明细" src="assets/readme/feature-composer.webp" />
      <br />
      <b>输入框与上下文</b><br />悬停用量环查看输入、缓存和输出明细。环境、工作树、分支和权限控件收进输入框。
    </td>
    <td width="50%" valign="top">
      <img width="100%" alt="AI 生成的项目图标显示在侧栏会话卡片、顶部面包屑和项目选择器列表中" src="assets/readme/feature-icons.webp" />
      <br />
      <b>AI 项目图标</b><br />右键项目生成图标，方便在侧栏和项目列表里辨认。默认使用已登录的 Codex，图标保存在本机。
    </td>
  </tr>
</table>

**跨对话引用。** 选中主对话里的回复或 HTML 报告中的文字，可以带着原文去侧聊追问。选中侧聊里的结论，点击「引用到主对话」，内容会追加到草稿，发送前还能补充批注。

**会话排序。** 点开侧栏顶部的铃铛，待查看的回复排在最前，运行中的会话紧随其后。侧聊有新回复时，主对话也会出现在待查看区。

**长对话阅读。** 跳到底部看完新回复，按鼠标后退侧键就能回到之前读到的那一行，按前进侧键再回到底部。普通滚动不计入跳转记录。

**Codex 上下文管理。** 长对话闲置一段时间后，输入框上方会提醒缓存可能失效。也可以单独开启空闲自动压缩，自定等待时间和倒计时。

<details>
<summary>展开查看「设置 → 前端强化」截图</summary>
<br />
<p>
  <img src="assets/readme/compatibility.png" width="100%" alt="前后端版本匹配、后端升级提醒和前端更新设置" />
</p>
<p>
  <img src="assets/readme/codex-minutes.png" width="100%" alt="自定义 Codex 缓存预警、压缩等待时间和倒计时" />
</p>
<p>
  <img src="assets/readme/settings-sessions.webp" width="100%" alt="设置 → 前端强化：总开关，以及会话与通知、输入框分组下的各项开关" />
</p>
<p>
  <img src="assets/readme/settings-quota.webp" width="100%" alt="设置 → 前端强化 → 额度与底栏：额度来源、Agent 显示顺序、额度栏布局、变色提醒、按服务商平均" />
</p>
<p>
  <img src="assets/readme/settings-icons.webp" width="100%" alt="设置 → 前端强化 → 项目图标生成与单个项目的重新生成/清除操作，项目路径已打码" />
</p>
</details>

每个开关的完整行为说明写在 [使用指南](WORKSPACE-UI.md) 里。

## 安装

1. 前往 [Releases](https://github.com/iccsPr1nce/your-code/releases) 下载 **[Your-Code-v0.5.4.zip](https://github.com/iccsPr1nce/your-code/releases/download/v0.5.4/Your-Code-v0.5.4.zip)**，完整解压到一个长期保留的目录。
2. 先保存还没发送的草稿，在支持自定义前端的 T3 Code 桌面版里打开 **View → Use Custom Frontend…**（Windows 按 `Alt` 显示菜单，macOS 用顶部菜单）。
3. 选中直接包含 `index.html` 和 `assets` 的文件夹。自定义前端能访问客户端的数据和功能，确认来源可信后再点 **Trust and Use**。
4. 打开 **设置 → 前端强化** 按需调整开关。这里也能查看各环境的后端版本和兼容性。

> [!NOTE]
> GitHub 自动生成的 `Source code` 压缩包只用于源码开发，不能直接加载。请下载上方链接中的前端 ZIP。

**后续更新**　保存草稿，在「设置 → 前端强化」点击「检查更新」。支持原目录更新时，点击「更新并重载」，首次授权请选择当前使用的前端目录。

## 工作原理与自定义

Your Code 只维护增强组件、品牌资源和接入补丁。构建时把这些改动应用到指定版本的 T3 Code 源码上，生成可由桌面端直接加载的静态文件。无需修改后端。

```mermaid
flowchart LR
    T3["T3 Code v0.1.18<br/>干净上游源码"] --> Apply["apply.py<br/>叠加补丁与资源"]
    Patch["integration.patch<br/>最小接入改动"] --> Apply
    Custom["apps/web/src/custom-ui<br/>增强组件与品牌图标"] --> Apply
    Apply --> Build["pnpm build<br/>apps/web/dist"]
    Build --> Desktop(["T3 Code 桌面端<br/>Use Custom Frontend…"])

    style T3 fill:#1e293b,stroke:#64748b,color:#f8fafc
    style Patch fill:#1e293b,stroke:#64748b,color:#f8fafc
    style Custom fill:#0d9488,stroke:#54dfca,color:#ffffff
    style Apply fill:#334155,stroke:#94a3b8,color:#f8fafc
    style Build fill:#1e293b,stroke:#64748b,color:#f8fafc
    style Desktop fill:#0f172a,stroke:#54dfca,color:#f8fafc
```

想改布局或加功能，可以从 [增强组件](apps/web/src/custom-ui) 和 [接入补丁](integration.patch) 看起。[构建指南](docs/build.md) 列出了仓库结构和完整命令。欢迎在 [Issues](https://github.com/iccsPr1nce/your-code/issues) 分享你的界面或提交 PR。

## 常见问题

**切换前端会影响已有会话吗？**<br />
切换时只会重载桌面窗口，已有会话仍保存在原来的后端。重载前建议先保存草稿。

**升级 T3 Code 后界面打不开怎么办？**<br />
在桌面端菜单选择 **View → Restore Bundled Frontend** 即可恢复内置前端。即使自定义页面打不开，仍可使用这个菜单。

**AI 图标会写进项目仓库吗？**<br />
图标默认缓存在本机。选择同步到手机时，图标会写入项目所在环境的 T3 数据目录，Git 工作区保持不变。

## 许可

代码采用 [MIT](LICENSE) 许可。上游商标和品牌素材另受 [T3 Code 品牌政策](https://github.com/pingdotgg/t3code/blob/v0.1.18/TRADEMARK.md) 约束。
