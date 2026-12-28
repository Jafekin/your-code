# 构建 Your Code

[返回首页](../README.md)

本仓库维护增强组件和接入补丁。构建时，脚本会检查 T3 Code 源码的提交号和工作区状态，再应用补丁。请使用全新的上游检出目录。

## 从源码构建

需要 Git、`Node.js 26.14.0`、`pnpm 12.26.0` 和 Python 3。在本仓库根目录执行以下命令，会新建一个干净的构建目录：

```sh
git clone --depth 1 --branch v0.1.18 https://github.com/pingdotgg/t3code.git ../your-code-build
python apply.py ../your-code-build
cd ../your-code-build
pnpm install --filter "@t3tools/web..." --filter "@t3tools/monorepo" --filter "./oxlint-plugin-t3code" --frozen-lockfile
cd apps/web
pnpm run build
```

构建产物位于 `apps/web/dist`。打包桌面端自定义前端时保留默认连接设置，不要配置 `VITE_HTTP_URL` 或 `VITE_WS_URL`。如需对外发布，请去掉源映射、`.vite` 和 `.well-known`，并保留 `LICENSE` 与第三方许可清单。

## 自定义入口

| 路径 | 说明 |
| --- | --- |
| [`apps/web/src/custom-ui/`](../apps/web/src/custom-ui) | 新增的增强组件、状态逻辑、样式与中英文词条（底栏样式见 [`usage-toolbar.css`](../apps/web/src/custom-ui/usage-toolbar.css)） |
| [`apps/web/public/`](../apps/web/public) | 应用图标、favicon 与 `manifest.webmanifest` |
| [`apps/web/src/components/`](../apps/web/src/components) | 替换上游的品牌文字与图标组件 |
| [`integration.patch`](../integration.patch) | 接入 T3 Code `v0.1.18` 的最小补丁 |
| [`apply.py`](../apply.py) | 把补丁和 `apps/` 叠加到干净上游检出的脚本 |
| [`WORKSPACE-UI.md`](../WORKSPACE-UI.md) | 各项开关与交互细则的使用指南 |
| [`assets/readme/`](../assets/readme) | README 展示图与双主题横幅 |

## 许可

代码采用 [MIT](../LICENSE) 许可。上游商标和品牌素材另受 [T3 Code 品牌政策](https://github.com/pingdotgg/t3code/blob/v0.1.18/TRADEMARK.md) 约束。
