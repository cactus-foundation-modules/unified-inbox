import { z } from 'zod'

// The shapes the spelling and grammar check speaks in, shared by the route that
// answers it and the composer that asks. Zod only - nothing in here may import
// the database, because the composer is a client component.

/** Longest stretch of a draft sent for checking. The module that does the
 *  checking has the same ceiling; asking for more only buys an error. */
export const MAX_PROOFREAD_CHARS = 20_000

/** How many suggestions are ever shown. An email with more mistakes than this
 *  has bigger problems than this dialog. */
export const MAX_PROOFREAD_SUGGESTIONS = 50

export const ProofreadSuggestionSchema = z.object({
  original: z.string().min(1),
  replacement: z.string(),
  reason: z.string().default(''),
})

export type ProofreadSuggestion = z.infer<typeof ProofreadSuggestionSchema>

/** What the composer sends. */
export const ProofreadBody = z.object({
  text: z.string().max(MAX_PROOFREAD_CHARS, 'That is too long to check in one go.'),
  subject: z.string().max(500).nullish(),
})

/** What the check answers with. A suggestion that fails is dropped on its own
 *  rather than failing the lot. */
export const ProofreadAnswer = z.object({
  suggestions: z.array(z.unknown()),
})

/** What the availability route answers with. */
export const ProofreadAvailability = z.object({ available: z.boolean() })
