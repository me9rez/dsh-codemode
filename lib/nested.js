/**
 * Program-nesting marker shared by the transport and (historically) the
 * executor. Kept free of any `@deepseek-ai/*` import so the transport works
 * against DSH 0.3.x, which no longer ships `dsh-tool-executor-native`.
 *
 * The transport marks the signal it hands to `ctx.tools.execute()`, because the
 * batch input has no `parent` field: the registry mints execution tokens inside
 * its own pipeline, and a plugin-owned transport cannot create one. The marker
 * rides an AbortSignal instance, which a model cannot fabricate, and the
 * `:ptc:` call id is kept as a second, belt-and-braces signal.
 *
 * @module dsh-codemode/nested
 */

/** Symbol key the transport stamps onto the signal it passes to `tools.execute()`. */
export const NESTED_MARK = Symbol.for('dsh-codemode.nested')

/**
 * Whether one batch call came from inside a program rather than the model.
 * @param call - one batch entry.
 * @returns whether the call is program-nested.
 */
export function isNestedCall(call) {
  if (call === undefined || call === null) return false
  const signal = call.signal
  if (signal !== undefined && signal !== null && signal[NESTED_MARK] === true) return true
  return String(call.id ?? '').includes(':ptc:')
}

/**
 * Mark one signal as belonging to a program sub-call.
 * @param signal - the signal the transport will pass to the registry.
 * @returns the same signal, marked.
 */
export function markNested(signal) {
  try {
    if (signal !== undefined && signal !== null && typeof signal === 'object') {
      Object.defineProperty(signal, NESTED_MARK, { value: true, enumerable: false, configurable: true })
    }
  } catch {
    /* a frozen signal still carries the `:ptc:` call id, so marking is best-effort */
  }
  return signal
}
