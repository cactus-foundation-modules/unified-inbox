import { prisma } from '@/lib/db/prisma'
import { INSTALLED_MODULE_WHERE } from '@/lib/modules/live-status'
import {
  MAX_PROOFREAD_SUGGESTIONS,
  ProofreadAnswer,
  ProofreadSuggestionSchema,
  type ProofreadSuggestion,
} from './proofread-schema'

// The spelling and grammar check that runs when somebody presses Send on an
// email, as far as THIS module is concerned: find whoever offers one, ask it,
// and refuse to believe more of the answer than has been checked.
//
// WHO checks is not this module's business and not core's either. A module that
// can do it publishes `ai.proofreader`, and this module reads it the way core
// reads `core.reply-suggestions`: the installed-module gate, the generated
// registry as the final word on what exists in this build, and a shape check
// instead of trust. Nothing here imports the module that answers, and a site
// without one has no check at all - which is the ordinary case, and the one
// sending must carry on through exactly as it always has.
//
// SERVER ONLY. The publisher reaches an API with somebody's key on it.

export const PROOFREADER_POINT = 'ai.proofreader'

/** How long the check may take before it is given up on. The composer waits a
 *  little longer than this, so it is this module's plain-English answer that
 *  reaches the screen and not the browser's own. */
export const PROOFREAD_TIMEOUT_MS = 22_000

/** What a publisher at `ai.proofreader` looks like. Stated here rather than
 *  imported, which is the point of an extension point. */
export type Proofreader = {
  label: string
  isEnabled(): Promise<boolean>
  proofread(input: { text: string; subject?: string | null }): Promise<unknown>
}

/** A failure with something a person can be told and a status to tell it with. */
export class ProofreadError extends Error {
  constructor(message: string, readonly status: number = 502) {
    super(message)
    this.name = 'ProofreadError'
  }
}

type ExtensionPointEntry = { point: string; id: string }

function isProofreader(value: unknown): value is Proofreader {
  if (!value || typeof value !== 'object') return false
  const one = value as Partial<Proofreader>
  return typeof one.proofread === 'function' && typeof one.isEnabled === 'function'
}

/** The first installed proofreader, or null. Never throws: a registry that will
 *  not load is a site with no proofreader. */
export async function findProofreader(): Promise<Proofreader | null> {
  try {
    // Dynamic on purpose, for the reason every other reader of a registry is: the
    // generated map imports module code, and a static edge to it can close an
    // import cycle that only a production build notices. The server map, because
    // a proofreader is server-only by contract.
    const { moduleServerExtensionPointComponents } = await import('@/lib/modules/extension-points.server')
    const components = moduleServerExtensionPointComponents[PROOFREADER_POINT] ?? {}
    if (Object.keys(components).length === 0) return null

    const modules = await prisma.module.findMany({
      where: { ...INSTALLED_MODULE_WHERE },
      select: { name: true, manifest: true },
      orderBy: { name: 'asc' },
    })
    for (const mod of modules) {
      const manifest = mod.manifest as { extensionPoints?: ExtensionPointEntry[] } | null
      for (const entry of manifest?.extensionPoints ?? []) {
        if (entry.point !== PROOFREADER_POINT) continue
        const found = components[entry.id]
        if (isProofreader(found)) return found
      }
    }
    return null
  } catch (err) {
    console.error('[unified-inbox] could not look for a proofreader', err)
    return null
  }
}

/** Whether a check could run right now. Cheap by contract - no call to any AI
 *  provider - because the composer asks once as it opens. */
export async function proofreadingAvailable(): Promise<boolean> {
  const proofreader = await findProofreader()
  if (!proofreader) return false
  try {
    return (await proofreader.isEnabled()) === true
  } catch (err) {
    console.error('[unified-inbox] the proofreader could not say whether it is switched on', err)
    return false
  }
}

/** The suggestions worth showing from whatever came back, each judged alone. */
export function readSuggestions(answer: unknown, checkedText: string): ProofreadSuggestion[] {
  const parsed = ProofreadAnswer.safeParse(answer)
  if (!parsed.success) throw new ProofreadError('The check came back in a form that could not be read.')
  const seen = new Set<string>()
  const kept: ProofreadSuggestion[] = []
  for (const raw of parsed.data.suggestions) {
    const one = ProofreadSuggestionSchema.safeParse(raw)
    if (!one.success) continue
    const { original, replacement } = one.data
    if (original.trim() === '' || original === replacement) continue
    // Only what is really in the email. A tidied-up quotation would be applied
    // to nothing, and shown to somebody as if it would be.
    if (!checkedText.includes(original)) continue
    const key = `${original}\u0000${replacement}`
    if (seen.has(key)) continue
    seen.add(key)
    kept.push({ original, replacement, reason: one.data.reason.trim() })
    if (kept.length >= MAX_PROOFREAD_SUGGESTIONS) break
  }
  return kept
}

function plainMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim() !== '' && err.message.length <= 300) return err.message.trim()
  return 'The check could not be done just now.'
}

/**
 * Checks one email's words. Throws {@link ProofreadError} for everything -
 * nothing installed (409), too slow (504), or the provider's own complaint
 * (502) - so the route has one thing to catch and the composer one sentence to
 * show.
 */
export async function proofreadEmail(
  input: { text: string; subject?: string | null },
  timeoutMs: number = PROOFREAD_TIMEOUT_MS,
): Promise<{ suggestions: ProofreadSuggestion[] }> {
  if (input.text.trim() === '') return { suggestions: [] }

  const proofreader = await findProofreader()
  if (!proofreader) throw new ProofreadError('Nothing on this site is set up to check emails at the moment.', 409)

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const answer = await Promise.race([
      proofreader.proofread({ text: input.text, subject: input.subject ?? null }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ProofreadError('The check took too long.', 504)), timeoutMs)
      }),
    ])
    return { suggestions: readSuggestions(answer, input.text) }
  } catch (err) {
    if (err instanceof ProofreadError) throw err
    console.error('[unified-inbox] the proofreader failed', err)
    throw new ProofreadError(plainMessage(err))
  } finally {
    if (timer) clearTimeout(timer)
  }
}
