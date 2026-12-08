# 白龙书屋 · 项目架构版

白龙书屋是面向长篇小说的创作工作台。源码包包含前端、领域逻辑、存储适配器和接口测试。项目可在本地运行，也可以在此基础上替换存储与写作执行器。

## 本地运行

需要 Node.js 24 或更高版本。解压后，在本目录执行以下命令。项目使用 Node.js 自带的 SQLite，无需安装 npm 依赖。

```sh
node local/server.mjs
```

然后在浏览器打开 `http://127.0.0.1:4180`。首次启动是空书架，本地数据写入 `.local/studio.sqlite`。如果想另外建一个空白工作区，可使用独立端口与目录：

```sh
node local/server.mjs --port 4181 --data-dir .local/sandbox
```

打开 `http://127.0.0.1:4181`。两个工作区分别保存。

## 可直接运行的功能

- 在书架、章节、书内模块和跨书模块库中维护小说。书稿、候选、引用与快照保存到本地数据库。
- 在独立世界项目中编辑全文、别名和构思议题，查看版本与提案。小说可引用已确认的世界版本。书内支持导入世界书原件、按别名查找、分段读取、开写前确认取材。
- 章节页和叙事画布共用故事事件、时间轴、人物认知、明暗线和钩子。可编辑卡片与连线、进入分画布、查询原文出处，以及预览章节大纲和世界书之间的互转结果。
- 在章节写作中可选段、核对并冻结本轮资料，运行本地模拟执行器。回稿进入对应章节的待审区，由作者确认采纳。

## 从自己的 AI 对话操作书屋

使用支持 MCP 的本机 AI 客户端。首次启动时开启权限：

```sh
node local/server.mjs --ai-access edit
```

`edit` 可查阅和编辑资料、编辑画布及章节属性，并把候选送回待审。`read` 只开放读取。书屋页面的「AI 接入」可查看当前授权。连接凭据留在使用者自己的数据目录，客户端启动时自动读取。重启时沿用原凭据。怀疑凭据已泄露时，以 `--ai-access edit --rotate-ai-token` 重启书屋，并重启原客户端。

在 AI 客户端中添加一个本机 MCP 服务。将示例路径替换为解压位置，Windows 上使用正斜线，或将反斜线写成双反斜线。客户端找不到 `node` 时，使用 Node.js 可执行文件的绝对路径。

```json
{
  "mcpServers": {
    "bailong": {
      "command": "node",
      "args": ["/ABSOLUTE_PATH/bailong-studio-core/local/mcp-stdio.mjs"]
    }
  }
}
```

上面的结构适用于 `mcpServers` 配置。使用 `.vscode/mcp.json` 时，顶层改用 `servers`，在 `bailong` 下同时设 `"type": "stdio"`。已有配置中加入 `bailong` 项即可。参考 [Claude Code 接入文档](https://code.claude.com/docs/en/mcp) 和 [VS Code MCP 文档](https://code.visualstudio.com/docs/agent-customization/mcp-servers)。

连接独立工作区时，可启动 `node local/server.mjs --port 4181 --data-dir .local/sandbox --ai-access edit`。将 `--port`、`4181`、`--data-dir`、独立工作区数据目录的绝对路径依次追加到客户端 `args`。建好自己的书籍和章节后，可以在 AI 对话中指定书名与章节：

> 用白龙书屋工具打开我指定的章节，查相关设定和已写正文。列出建议采用的条目，等我确认后再写，把稿子送回这一章的待审区。

也可以在对话里直接要求修改指定角色卡、世界条目或画布，再让 AI 读回确认。指定原句的改写可以作为待审替换稿。候选稿进入对应章节，由作者在书屋里采纳。模型及客户端的登录由每位使用者在自己的客户端完成，书屋凭据只授权书屋工具。

提供标准输入输出和本机 Streamable HTTP 两种接入。HTTP 端点为 `http://127.0.0.1:4180/mcp/client`，供可设置 `Authorization: Bearer` 的 MCP 客户端使用。令牌从数据目录的 `.bailong-mcp-token` 读取，请把它保存在客户端的凭据配置里。远端浏览器平台需要独立部署可访问的 HTTPS 网关与访问授权。参见 [MCP 传输规范](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)。

## 执行与部署范围

内置执行器返回固定演示稿，用于验证取材、回写和审核流转。`local/server.mjs` 的 `startStudio({generate})` 可注入生成函数，传入材料与返回格式见 `local/preview-executor.mjs`。

源码保留独立写作的领取和回稿协议、世界专精委托、订阅设备编排及导演与演员分工。单机页面提供本地模拟回稿，第三方对话可以通过本机 MCP 直接取材、编辑并回稿。托管平台集成、远程设备和多用户服务需要各自的适配与部署。单机入口绑定 `127.0.0.1`，以一个本地作者身份运行。

## 源码入口

| 路径 | 用途 |
| --- | --- |
| `site/` | 浏览器应用、书籍与章节编辑、叙事画布、世界项目 |
| `worker.mjs` | Web 请求、业务 API 和本地 MCP 工具入口 |
| `scene-compiler.mjs`、`writing-tasks.mjs` | 章节取材、冻结与待审任务 |
| `canvas-tools.mjs`、`narrative-tools.mjs` | 卡片、关系、叙事线与人物认知 |
| `worldbook.mjs`、`world-projects.mjs`、`world-design.mjs` | 世界书检索、世界项目与专精任务 |
| `writing-modes.mjs`、`executor-service.mjs`、`directed-chapters.mjs` | 写作模式、执行设备协议和导演编排 |
| `drizzle/`、`local/storage.mjs` | 数据迁移与本地存储适配 |
| `local/server.mjs`、`local/preview-executor.mjs` | 单机运行入口与生成适配点 |
| `local/mcp-stdio.mjs`、`local/mcp-client.mjs`、`local/chat-draft.mjs` | 第三方 AI 对话协议、权限与章节任务冻结 |

第三方客户端通过 `/mcp/client` 读取 `tools/list`。`/mcp` 是架构版内部业务入口，供本机书屋及回归测试使用。

## 测试

```sh
node --test
```

接口测试在临时空库中创建编号记录，验证资料修改、取材确认和待审回稿。
