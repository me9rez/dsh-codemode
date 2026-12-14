# dsh-codemode

面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) **0.3.x** 的
**Code Mode 预设**：标准工具照常原生调用；本预设之外的工具（MCP 服务端、profile
级插件、按 Agent 注册的工具集）不进模型工具列表，改由一个静态目录展示，并在
`code_run` 程序内按需调用。

本项目从 [MuWinds/dsh-codemode](https://github.com/MuWinds/dsh-codemode) fork 后
独立维护，已适配 DSH 0.3.0 的 root registry 架构。

## 它解决什么

普通模式下，每个可见工具都会把完整 JSON Schema 放进请求：工具一多（MCP、
插件、子 Agent 工具集），上下文和费用都被工具定义吃掉。内置 PTC 模式走向另一
个极端：只暴露 `run_code`，所有工具都只能在程序里调。

dsh-codemode 取中间路线：

- **标准工具**（`pwsh`、`read`、`write`、`glob`…）保持原生，模型直接调用；
- **其余工具**不进工具列表，但在系统提示的静态目录里列出「名字 + 参数键 +
  一句话」，模型知道有什么、怎么调；
- 需要完整参数时，在 `code_run` 程序内用 `code_tools_describe` 取；
- `code_run` 程序里可以 `await tools.<name>({...})` 调用任意已注册工具，包括被
  目录藏起来的那些。

## 与内置 PTC 的区别

| | 内置 PTC | dsh-codemode |
|---|---|---|
| 模型可见工具 | 只有 `run_code` | 标准工具 + `code_run` |
| 其余工具 | 全部程序内 | 目录可见、程序内可调 |
| 工具清单 | 完整 TypeScript SDK | 名字 + 参数键 + 一句话 |
| 发现方式 | SDK 即清单 | 静态目录 + `code_tools_list/search/describe` |
| 适合 | 工具极多、全程序化编排 | 保留常用工具手感、藏起长尾 |

同一个 scope 只能有一个 root，两者不叠加。

## 工作方式（DSH 0.3.x）

```text
ctx.tools.setRoot(CodemodeRootRegistry)
  ├─ getAll(scope)  -> 标准工具 + code_run      （模型工具列表）
  └─ get(name, scope) -> 全部注册项              （程序内 dispatch）
```

- root 的 `getAll()` 就是模型可见目录，遮蔽在这里完成；`get()` 不过滤，所以
  被藏起来的工具仍能被 `code_run` 的子调用执行。
- 遮蔽规则看两组事实：名字规则（`metaTools`、`hiddenPrefixes`、`hiddenTools`、
  `nativeTools`）和 scope 归属（global 层 / preset 层 / agent 层）。
- 模型直呼被遮蔽工具会被 harness 以 `UNKNOWN_TOOL` 拒绝（它不在该步的
  `ToolStep` 声明里），不需要额外的执行期拒绝。
- 不再需要 `@deepseek-ai/dsh-tool-executor-native`。

## 安装

它是 **preset 包**，不是普通插件。正确做法：

1. 把包装进 profile 的依赖（本地开发用 `link:`，或 `github:me9rez/dsh-codemode`）：

   ```powershell
   dsh plugin --profile desktop add "link:C:\path\to\dsh-codemode"
   # 或
   dsh plugin --profile desktop add "github:me9rez/dsh-codemode"
   ```

2. 把包内的 `cordis.patch.yml` 中 `preset-codemode` 那段加到 profile 的
   `cordis.patch.yml`：

   ```yaml
   - insert:
       - id: preset-codemode
         name: '@deepseek-ai/dsh-agent-preset'
         config:
           id: codemode
           name: "代码编排模式"
           description: "标准工具保持原生，MCP 与外部插件工具收进 code_run 程序，按需发现和调用。"
           order: 5
           plugins:
             # … 从包内 cordis.patch.yml 复制 …
             - id: root-codemode
               name: 'dsh-codemode'
               config:
                 staticCatalog: true
   ```

3. **不要**把 `dsh-codemode` 加进 `dsh.profile.bundles`。它在 bundle 列表里会被
   当成 profile 根插件挂载，导致所有会话（包括 standard）都出现 `code_run`。

4. 重启 DSH，新建会话时选择 **代码编排模式**。

## 配置

配置写在 preset 的 `root-codemode.config` 里。

| 键 | 默认值 | 含义 |
|---|---|---|
| `nativeScope` | `true` | 按 scope 归属遮蔽：global 层（MCP、profile 插件）与 agent 层（按 Agent 注册的工具集）都会被藏 |
| `hiddenPrefixes` | `['mcp__']` | 额外按名字前缀遮蔽 |
| `nativeTools` | `[]` | 白名单：这些名字始终原生可见（`code_run` 永远原生） |
| `hiddenTools` | `[]` | 黑名单：这些名字始终遮蔽 |
| `metaTools` | `[code_tools_list, code_tools_search, code_tools_describe, code_debug]` | 发现工具；它们自身也只在程序内可调 |
| `runToolName` | `code_run` | 程序传输工具名；`run_code` 是保留名，不可用 |
| `staticCatalog` | `true` | 在系统提示里渲染被遮蔽工具的静态目录 |
| `catalogLimit` | `60` | 目录最多列多少条，超出部分提示用 list / search |
| `catalogParamKeys` | `true` | 目录里是否列参数键（完整 schema 始终不进请求面） |
| `searchLimit` | `8` | `code_tools_search` 默认返回条数 |
| `maxDescriptionChars` | `240` | 目录与列表里描述的截断长度 |
| `maxParallelSubCalls` | `10` | 一个程序内并发只读子调用上限 |
| `guard` | `true` | 拒绝模型直呼被遮蔽工具（0.3.x 主要由 `ToolStep` 兜底） |
| `sdkSection` | `true` | 注入 Code Mode 说明段 |
| `debug` | `true` | 注册 `code_debug` 工具 |

## 在程序里调用工具

```js
// 无参数也要传对象；裸调 tools.foo() 会被 runtime 拒绝
const hits = await tools.code_tools_list({})

// 完整 schema
const schema = await tools.code_tools_describe({ name: 'mcp__okx__market_get_ticker' })

// 调用被遮蔽的工具
const ticker = await tools.mcp__okx__market_get_ticker({ instId: 'BTC-USDT' })

// 输出：console.log 或末尾表达式
console.log(ticker)
```

规则：

- 每次调用传**一个对象参数**；没有参数就传 `{}`，否则报
  `binding arguments must be lossless JSON`。
- 只有 `function-body` 形态支持顶层 `return`；`repl` / `scoped-repl` / `script`
  用末尾表达式或 `console.log`。安装的环境通常是后者。
- 子调用走完整的策略、审批、超时管线，但**不写会话日志**，不可回放。
- 不提供程序级沙箱升级（`sandbox_permissions` 不开放）；每个子调用各自走标准策略。

## 限制

- **scope 归属依赖 DSH 的 `dsh.scope` 标签**。读不到标签时（例如把包挂在 host
  层而不是 preset 里），自动退化为只按名字规则 + 只遮 global 层，不会误遮。
- **静态目录不是零成本**。它比完整 schema 省一个数量级，但工具很多时仍会占
  提示词；用 `staticCatalog: false` 可退化成命名空间计数。
- **发现工具是词法检索**。`code_tools_search` 不做语义召回，冷门命名可能搜不
  到；静态目录正是为了避免只靠它。上游 PR #1 的混合检索尚未合入。
- 依赖 DSH 0.3.x 的 root registry 与 PTC runtime 结构，升级 DSH 时应重新验证。

## 版本线

| 插件版本 | 目标 DSH | 接缝 |
|---|---|---|
| `0.4.x`（本仓库） | **0.3.0-rc.1 及以后** | 自定义 root registry（`ctx.tools.setRoot`）+ 自写 `code_run` |
| `0.3.x`（上游历史） | 0.2.2-rc.5 | 插件自带 `ToolExecutor`（`ctx.tools.setExecutor`） |
| `0.2.x`（上游历史） | 0.2.1 整线 | 预设行 `mode: native` + `system-prompt/assemble` |

## 开发

```powershell
node --test                                   # 单元测试
node tools/gen-preset.mjs <standard.patch.yml> # 从官方 preset 重新生成 cordis.patch.yml
```

架构细节见 [docs/internals.md](./docs/internals.md)。

## License

MIT
