<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="assets/readme/banner-phone.webp">
    <source media="(prefers-color-scheme: dark)" srcset="assets/readme/banner-dark.webp">
    <img src="assets/readme/banner-light.webp" width="100%" alt="Your Code · T3 Code 桌面端的非官方增强前端">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases/latest"><b>下载最新版</b></a> ·
  <a href="#安装">安装</a> ·
  <a href="#使用效果">使用效果</a> ·
  <a href="WORKSPACE-UI.md">使用指南</a> ·
  <a href="docs/build.md">源码构建</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/iccsPr1nce/your-code/releases"><img src="https://img.shields.io/github/v/release/iccsPr1nce/your-code?color=0d9488" alt="最新正式版"></a>
  <a href="https://github.com/pingdotgg/t3code/tree/v0.1.18"><img src="https://img.shields.io/badge/T3%20Code-v0.1.18-334155" alt="基于 T3 Code v0.1.18"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-334155" alt="MIT 许可"></a>
</p>

<h3 align="center">选中一句回复，在侧聊里追问。主对话留在你刚才读到的地方。</h3>

<p align="center">
  Your Code 是 T3 Code 桌面端的非官方自定义前端，无需修改后端。<br>
  <sub>与 T3 Tools, Inc. 无隶属关系，未经其背书，也不由其维护。</sub>
</p>

## 安装

1. 打开 [最新发布页](https://github.com/iccsPr1nce/your-code/releases/latest)，下载 `Your-Code-v*.zip`，完整解压到固定目录。请跳过 GitHub 自动生成的 `Source code`。
2. 保存草稿，在 T3 Code 桌面端打开 **View → Use Custom Frontend…**。Windows 下按 `Alt` 显示菜单。
3. 选中直接包含 `index.html` 和 `assets` 的文件夹，确认来源可信后点击 **Trust and Use**。

重载后打开 **设置 → 前端强化** 调整偏好。随时可通过 **View → Restore Bundled Frontend** 切回官方界面。

## 使用效果

修复空数组报错时，选中 `reduce` 的「没给初始值」，就能在右侧追问传初始值和先判空有什么区别。讨论完，还可以把结论引用回主对话。

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme/sidechat-phone.webp">
  <img src="assets/readme/showcase-main.webp" width="100%" alt="主对话选中「没给初始值」后弹出引用菜单，右侧侧聊带着原文展开追问">
</picture>

- **找回阅读位置** · 跳到最新回复后，按鼠标后退侧键回到刚才那一行，按前进侧键再回到底部。
- **查看剩余额度** · 在底栏固定常用账户，点开查看各时间窗口的用量和重置时间。
- **管理长对话** · 悬停输入框内的上下文环查看缓存命中率，也可以为 Codex 设置闲置预警和自动压缩。

[更多功能与设置](WORKSPACE-UI.md) · [版本记录](https://github.com/iccsPr1nce/your-code/releases) · [反馈问题](https://github.com/iccsPr1nce/your-code/issues)
