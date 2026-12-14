# dsh-codemode

A **Code Mode preset for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 0.3.x**:
standard tools stay natively callable, while every tool this preset does not own
(MCP servers, profile-level plugins, per-Agent tool sets) is kept out of the model's
tool list, shown in a static catalog, and called from inside a `code_run` program.

Independently maintained after a fork of
[MuWinds/dsh-codemode](https://github.com/MuWinds/dsh-codemode); ported to the DSH
0.3.0 root-registry architecture.

## What it is for

In normal mode every visible tool puts its full JSON Schema into the request. With
many tools (MCP, plugins, subagent sets) that schema text dominates context and
cost. The built-in PTC mode goes the other way: only `run_code` is exposed and every
tool is called from a program.

dsh-codemode sits in between:

- **standard tools** (`pwsh`, `read`, `write`, `glob`, …) stay native and directly callable;
- **everything else** leaves the tool list but appears in a static catalog with
  name, parameter keys, and a one-line description;
- full schemas are fetched on demand with `code_tools_describe` inside `code_run`;
- a program can `await tools.<name>({...})` any registered tool, masked ones included.

## Versus the built-in PTC mode

| | Built-in PTC | dsh-codemode |
|---|---|---|
| Model-visible tools | `run_code` only | standard tools + `code_run` |
| Everything else | program-only | catalog-visible, program-callable |
| Tool listing | full TypeScript SDK | name + parameter keys + one line |
| Discovery | the SDK is the list | static catalog + `code_tools_list/search/describe` |
| Fits | many tools, fully programmatic | keep common tools native, hide the long tail |

One root per scope: the two modes do not stack.

## How it works (DSH 0.3.x)

```text
ctx.tools.setRoot(CodemodeRootRegistry)
  ├─ getAll(scope)   -> standard tools + code_run   (model tool list)
  └─ get(name, scope) -> every registration          (program dispatch)
```

- `getAll()` is the model-facing catalog, so masking happens there; `get()` does not
  filter, which keeps masked tools executable by a program sub-call.
- Masking combines name rules (`metaTools`, `hiddenPrefixes`, `hiddenTools`,
  `nativeTools`) with scope attribution (global / preset / agent layers).
- A model-direct call to a masked name fails as `UNKNOWN_TOOL` because it is not in
  that step's `ToolStep` — no extra runtime denial is needed.
- `@deepseek-ai/dsh-tool-executor-native` is no longer required.

## Install

This is a **preset package**, not a regular plugin.

1. Add it to the profile's dependencies (local dev with `link:`, or the GitHub repo):

   ```powershell
   dsh plugin --profile desktop add "link:C:\path\to\dsh-codemode"
   # or
   dsh plugin --profile desktop add "github:me9rez/dsh-codemode"
   ```

2. Add the `preset-codemode` entry from the package's `cordis.patch.yml` to the
   profile's `cordis.patch.yml`:

   ```yaml
   - insert:
       - id: preset-codemode
         name: '@deepseek-ai/dsh-agent-preset'
         config:
           id: codemode
           name: "Code Mode"
           description: "Standard tools stay native; MCP and out-of-preset tools move into code_run programs."
           order: 5
           plugins:
             # … copied from the package's cordis.patch.yml …
             - id: root-codemode
               name: 'dsh-codemode'
               config:
                 staticCatalog: true
   ```

3. **Do not** add `dsh-codemode` to `dsh.profile.bundles`. As a bundle it mounts as a
   profile-root plugin and gives every session (standard included) a `code_run`.

4. Restart DSH and pick **Code Mode** when creating a session.

## Configuration

Set under `root-codemode.config`.

| Key | Default | Meaning |
|---|---|---|
| `nativeScope` | `true` | Mask by scope: global layer (MCP, profile plugins) and agent layer (per-Agent tool sets) |
| `hiddenPrefixes` | `['mcp__']` | Extra name-prefix masking |
| `nativeTools` | `[]` | Always-native names (`code_run` is always native) |
| `hiddenTools` | `[]` | Always-masked names |
| `metaTools` | `[code_tools_list, code_tools_search, code_tools_describe, code_debug]` | Discovery tools; program-only |
| `runToolName` | `code_run` | Program transport name; `run_code` is reserved |
| `staticCatalog` | `true` | Render the masked-tool catalog into the system prompt |
| `catalogLimit` | `60` | Max catalog rows before falling back to list/search |
| `catalogParamKeys` | `true` | Show parameter keys in the catalog (schemas never enter the request) |
| `searchLimit` | `8` | Default `code_tools_search` rows |
| `maxDescriptionChars` | `240` | Description truncation |
| `maxParallelSubCalls` | `10` | Concurrent read-only sub-calls per program |
| `guard` | `true` | Deny model-direct calls to masked names |
| `sdkSection` | `true` | Inject the Code Mode section |
| `debug` | `true` | Register `code_debug` |

## Calling tools from a program

```js
// always pass an object, even when empty; a bare tools.foo() is rejected
const hits = await tools.code_tools_list({})

// full schema
const schema = await tools.code_tools_describe({ name: 'mcp__okx__market_get_ticker' })

// call a masked tool
const ticker = await tools.mcp__okx__market_get_ticker({ instId: 'BTC-USDT' })

// output: console.log or a final expression
console.log(ticker)
```

Rules:

- One object argument per call; use `{}` for no parameters, or the runtime rejects it
  with `binding arguments must be lossless JSON`.
- Only `function-body` programs accept a top-level `return`; `repl` / `scoped-repl` /
  `script` use a final expression or `console.log`.
- Sub-calls keep the full policy, approval, and timeout pipeline but are **not written
  to the session log** and cannot be replayed.
- No program-level sandbox escalation; each sub-call follows the standing policy.

## Limitations

- **Scope attribution depends on DSH's `dsh.scope` tag.** Without a readable tag
  (host-level mount), it degrades to name rules plus global-layer masking only.
- **The static catalog is not free.** It saves an order of magnitude over full
  schemas, but still costs prompt tokens; use `staticCatalog: false` for a
  namespace-count-only surface.
- **Discovery is lexical.** `code_tools_search` does not do semantic recall; the
  static catalog exists to avoid relying on it alone. Upstream PR #1's hybrid
  ranking is not merged here.
- Built on the DSH 0.3.x root registry and PTC runtime; re-verify on DSH upgrades.

## Version lines

| Plugin | Target DSH | Seam |
|---|---|---|
| `0.4.x` (this repo) | **0.3.0-rc.1 and later** | custom root registry (`ctx.tools.setRoot`) + own `code_run` |
| `0.3.x` (upstream history) | 0.2.2-rc.5 | bundled `ToolExecutor` (`ctx.tools.setExecutor`) |
| `0.2.x` (upstream history) | 0.2.1 line | preset `mode: native` + `system-prompt/assemble` |

## Development

```powershell
node --test                                    # unit tests
node tools/gen-preset.mjs <standard.patch.yml> # regenerate cordis.patch.yml
```

See [docs/internals.md](./docs/internals.md) for internals.

## License

MIT
