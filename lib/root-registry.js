/**
 * The dsh-codemode root registry for DSH 0.3.x.
 *
 * DSH 0.3.0 replaced the per-scope `ToolExecutor` with a selected root registry
 * (`ctx.tools.setRoot()`), and the executor's `describe()` is gone. The root's
 * `getAll()` is now the model-facing catalog, so masking lives here instead:
 *
 * - `getAll(scope)` drops every tool this preset does not own, so the model's
 *   `ToolStep` never declares it (a direct call fails as `UNKNOWN_TOOL`).
 * - `get(name, scope)` still resolves every entry, which is what keeps a masked
 *   tool callable from inside a `code_run` program.
 *
 * Attribution uses the scoped registration source `setRoot()` hands us through
 * `include()`: a global-layer name resolves with no scope, a preset-layer name
 * resolves in the preset scope, and an agent-layer name resolves only for the
 * viewing agent. This mirrors the 0.2.x `scope.js` rule on the 0.3.0 registry.
 *
 * @module dsh-codemode/root-registry
 */

import { ToolEntries } from '@deepseek-ai/dsh-tools/pipeline'
import { scopeOf } from '@deepseek-ai/dsh-scope'

import { isAlwaysNativeName, isHiddenName } from './rules.js'

/**
 * A native root that keeps a configurable slice of its entries out of the
 * model-facing catalog while leaving them resolvable for programs.
 */
export class CodemodeRootRegistry {
  /**
   * @param ctx - the preset-scoped context that selects this root.
   * @param options - normalized plugin config.
   * @param transportName - this package's program transport, always visible.
   */
  constructor(ctx, options, transportName) {
    this.options = options
    this.transportName = transportName
    this.presetScope = scopeOf(ctx)
    this.entries = new ToolEntries('dsh-codemode root')
    /** Registrations `setRoot()` includes, used for scope attribution. */
    this.source = undefined
  }

  /** @param tool - definition registered through `ctx.tools`. */
  register(tool) {
    return this.entries.register(tool)
  }

  /**
   * `setRoot()` includes the registrations each viewing scope sees. The first
   * inclusion is that source; later ones are ordinary inclusions.
   * @param registry - live entry source.
   */
  include(registry) {
    if (this.source === undefined) this.source = registry
    return this.entries.include(registry)
  }

  /** Every entry, masked or not; programs reach masked names through this. */
  get(name, scope) {
    return this.entries.get(name, scope)
  }

  /** The model-facing catalog: this preset's tools plus the transport. */
  getAll(scope) {
    return this.entries.getAll(scope).filter(tool => !this.isMasked(tool.name, scope))
  }

  /** Every entry for one viewing scope, masked or not (discovery tools). */
  all(scope) {
    return this.entries.getAll(scope)
  }

  /** The masked definitions for one viewing scope, for the static catalog. */
  masked(scope) {
    return this.entries.getAll(scope).filter(tool => this.isMasked(tool.name, scope))
  }

  /**
   * Whether one tool is kept out of the model-facing catalog.
   * @param name - tool name.
   * @param scope - viewing Agent, or undefined outside a model step.
   */
  isMasked(name, scope) {
    // The transport is how the model reaches everything else.
    if (name === this.transportName) return false
    // Name-only rules: the discovery tools, configured prefixes, hiddenTools.
    if (isHiddenName(name, this.options)) return true
    // Explicit nativeTools exemptions outrank the prefix rule.
    if (isAlwaysNativeName(name, this.options)) return false
    // The scope rule is inert when disabled or unattributable.
    if (this.options.nativeScope === false) return false
    const source = this.source
    if (source === undefined) return false

    const resolve = (viewing) => {
      try {
        return source.get(name, viewing)
      } catch {
        return undefined
      }
    }
    // Global layer: MCP servers and deployment-level plugin bundles.
    if (resolve(undefined) !== undefined) return true
    // Without a readable preset scope (a second `dsh-scope` instance, or a
    // host-level mount) only the global layer is attributable. Stay
    // conservative: mask MCP / deployment tools, keep preset and agent sets.
    if (this.presetScope === undefined) return false
    // Preset layer: this preset's own composition stays native.
    if (resolve(this.presetScope) !== undefined) return false
    // Agent layer: tools registered through `agent.ctx` (team, schedule sets).
    return resolve(scope) !== undefined
  }
}
