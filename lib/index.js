/**
 * dsh-codemode — Code Mode preset for DeepSeek Harness 0.3.x.
 *
 * DSH 0.3.0 replaced the per-scope `ToolExecutor` with a selected root registry
 * (`ctx.tools.setRoot()`); the root's `getAll()` is now the model-facing
 * catalog. This package therefore installs a root registry that keeps standard
 * tools native, hides every tool the preset does not own from the catalog, and
 * leaves them resolvable so a `code_run` program can call them.
 *
 * Four jobs, all scoped to sessions joined to the preset:
 *
 * 1. register the discovery tools (list / search / describe) — ordinary tools,
 *    masked from the catalog, callable only from inside a program;
 * 2. register this package's PTC transport (`code_run` by default);
 * 3. select a root registry (`CodemodeRootRegistry`) whose `getAll()` drops
 *    foreign and discovery tools while `get()` still resolves them; and
 * 4. supply the Code Mode instructions as the `tools:sdk` section, including
 *    the static tool catalog.
 *
 * @module dsh-codemode
 */

import { createDiscoveryTools } from './discovery.js'
import { createRetention } from './retention.js'
import { CodemodeRootRegistry } from './root-registry.js'
import {
  buildCatalogRows,
  buildCodemodeSectionText,
  isMcpToolName,
  namespaceOf,
  normalizeConfig,
} from './rules.js'
import { createTransportTool } from './transport.js'

export const name = 'dsh-codemode'
export const inject = ['tools', 'systemPrompt']

/** How many masked-listing decisions the debug ring keeps. */
const DEBUG_RING = 50

export function apply(ctx, config = {}) {
  const options = normalizeConfig(config)
  const runToolName = options.runToolName
  const logger = ctx.logger ?? {}
  const log = (level, message) => {
    try {
      logger[level]?.(message)
    } catch {
      /* logging must never fail a turn */
    }
  }

  // 0. retained-environment lifecycle
  const retention = createRetention()
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => retention.dispose(), 'dsh-codemode retained environments')
  }

  // The root registry and the transport share one unmasked view: the root owns
  // attribution, the transport binds every entry a program may call.
  const root = new CodemodeRootRegistry(ctx, options, runToolName)
  const transport = createTransportTool(ctx, options, {
    retention,
    all: (scope) => root.all(scope),
  })

  // 1. discovery tools and the root registry. The root is constructed before
  // registration so the discovery tools can read the unmasked view from it.
  const debugRing = []
  const remember = (entry) => {
    debugRing.push(entry)
    while (debugRing.length > DEBUG_RING) debugRing.shift()
  }
  for (const definition of createDiscoveryTools(ctx, options, runToolName, {
    root,
    getDebug: () => ({ assemblies: debugRing.length, entries: debugRing }),
    remember,
  })) {
    ctx.tools.register(definition)
  }

  // 2. transport
  ctx.tools.register(transport)

  // 3. root: `setRoot()` includes the registrations each viewing scope sees.
  if (typeof ctx.tools.setRoot !== 'function') {
    log('warn', '[dsh-codemode] this DSH build has no ctx.tools.setRoot(); cannot mask the request surface. '
      + 'dsh-codemode requires DSH 0.3.0 or later.')
    return
  }
  ctx.tools.setRoot(root)

  // 4. Code Mode instructions in place of the generated SDK section.
  if (options.sdkSection && typeof ctx.systemPrompt?.section === 'function') {
    ctx.systemPrompt.section({
      name: 'tools:sdk',
      order: ctx.systemPrompt.getSectionOrder?.('TOOLS_SDK') ?? 5000,
      interpolate: false,
      text: (context) => sectionText(ctx, root, options, context),
    })
  }

  log('info', `[dsh-codemode] active: transport [${runToolName}], root registry masks [${options.hiddenPrefixes.join(', ')}]`)
}

/**
 * Build the Code Mode section for one assembly.
 * @param ctx - the plugin context (for the PTC runtime format).
 * @param root - the selected root registry.
 * @param options - normalized config.
 * @param context - assembly context carrying the step's Agent.
 */
function sectionText(ctx, root, options, context) {
  const scope = context?.toolStep?.agent
  const masked = root.masked(scope)
  const names = masked.map(tool => tool.name).filter(name => !options.metaTools.includes(name))
  const catalog = options.staticCatalog ? buildCatalogRows(masked, options) : undefined
  return buildCodemodeSectionText({
    runToolName: options.runToolName,
    metaTools: options.metaTools,
    hidden: { total: names.length, namespaces: namespaceSummary(names) },
    catalog,
    searchLimit: options.searchLimit,
    programFormat: ctx.get?.('ptcRuntime')?.programFormat,
  })
}

/** Count masked names per namespace for the fallback section. */
function namespaceSummary(names) {
  const buckets = new Map()
  for (const name of names) {
    const namespace = namespaceOf(name)
    const entry = buckets.get(namespace) ?? {
      namespace,
      count: 0,
      kind: isMcpToolName(name) ? 'mcp' : 'plugin',
    }
    entry.count += 1
    buckets.set(namespace, entry)
  }
  return [...buckets.values()].sort((a, b) => (a.namespace < b.namespace ? -1 : a.namespace > b.namespace ? 1 : 0))
}

export { CodemodeRootRegistry } from './root-registry.js'
export {
  buildCatalogRows,
  buildCodemodeSectionText,
  filterAssemblyTools,
  isForeignName,
  isHiddenName,
  isMaskedName,
  normalizeConfig,
  summarizeHidden,
} from './rules.js'
export { createDiscoveryTools, visibleDefinitions } from './discovery.js'
export { createTransportTool, parameterSchema, ProgramFailedError } from './transport.js'
export { createRetention, rootProvider } from './retention.js'
export { createPool, normalizeMaxParallel } from './pool.js'
