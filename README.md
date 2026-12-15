# 导演工具箱核心 · Director Toolbox Core

## 简体中文

这是导演工具箱的本机入口和 Web 工作台代码，不是办公室 Mac 的整机工程副本。当前候选不随包安装推理模型、分镜复刻的第三方代码、语音运行时、Final Cut 扩展或客户项目。模块菜单可能仍显示这些可选工作台。

### 开发预览

macOS，Node.js 20 或以上。建议把开发数据放在新目录，以免与已安装的正式版共用状态：

```sh
DIRECTOR_DATA_ROOT="$HOME/Documents/DirectorToolboxDev" PORT=14312 npm start
```

访问 http://127.0.0.1:14312 。已核验隔离目录中的首页返回 HTTP 200；尚未验证各独立工作台或原生 App 的完整工作流。可选 AI 服务要自己配置，不要把密钥加到 Git。

## English

This candidate contains the local launcher and web workspace code, not a copy of the production machine. It does not bundle inference models, the third-party video replication code, speech runtimes, the Final Cut extension, or client projects. The launcher may still list optional modules.

For a development preview on macOS with Node.js 20 or newer, run the command above and open http://127.0.0.1:14312 . The home page returned HTTP 200 with isolated data; end-to-end module workflows and the native app have not been validated. Configure optional AI services separately and never commit credentials.

## 许可证 / License

原创核心采用 [MIT](LICENSE)。第三方组件不随本仓库分发。

The original core is licensed under [MIT](LICENSE). Third-party modules are not distributed with this repository.
