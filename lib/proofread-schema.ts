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

/** Where a suggestion applies. Left out by a checker that predates the subject
 *  being checked, which means the email's body. */
export const ProofreadField = z.enum(['subject', 'body'])
export type ProofreadFieldName = z.infer<typeof ProofreadField>

export const ProofreadSuggestionSchema = z.object({
  original: z.string().min(1),
  replacement: z.string(),
  reason: z.string().default(''),
  field: ProofreadField.default('body').catch('body'),
})

export type ProofreadSuggestion = z.infer<typeof ProofreadSuggestionSchema>

/** What the composer sends. */
export const ProofreadBody = z.object({
  text: z.string().max(MAX_PROOFREAD_CHARS, 'That is too long to check in one go.'),
  subject: z.string().max(500).nullish(),
  /** How many files are attached, when the composer knows. */
  attachmentCount: z.number().int().min(0).max(1000).optional(),
  attachmentNames: z.array(z.string().max(300)).max(100).optional(),
  /** The subject is on screen and can be changed, so it may be checked too. */
  checkSubject: z.boolean().optional(),
})

/** Something to say before the email goes, whatever the suggestions are. */
export const ProofreadWarningSchema = z.object({
  kind: z.literal('missing-attachment'),
  message: z.string().min(1).max(300),
})
export type ProofreadWarning = z.infer<typeof ProofreadWarningSchema>

export const MISSING_ATTACHMENT_MESSAGE = 'This email mentions an attachment, but nothing is attached.'

/** What the check answers with. A suggestion that fails is dropped on its own
 *  rather than failing the lot. */
export const ProofreadAnswer = z.object({
  suggestions: z.array(z.unknown()),
  /** Each judged on its own, like a suggestion. Absent from an older checker. */
  warnings: z.array(z.unknown()).optional(),
})

/** What the availability route answers with. */
export const ProofreadAvailability = z.object({ available: z.boolean() })
