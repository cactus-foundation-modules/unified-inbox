import { beforeEach, describe, expect, it, vi } from 'vitest'

const points: Record<string, Record<string, unknown>> = {}
vi.mock('@/lib/modules/extension-points.server', () => ({ moduleServerExtensionPointComponents: points }))

const findMany = vi.fn()
vi.mock('@/lib/db/prisma', () => ({ prisma: { module: { findMany: (...args: unknown[]) => findMany(...args) } } }))

import { ProofreadError, findProofreader, proofreadEmail, proofreadingAvailable, readSuggestions, readWarnings } from './proofread'

const manifestWith = (id = 'ai') => ({
  name: 'ai',
  manifest: { extensionPoints: [{ point: 'ai.proofreader', id }] },
})

function install(proofreader: unknown, id = 'ai') {
  points['ai.proofreader'] = { [id]: proofreader }
  findMany.mockResolvedValue([manifestWith(id)])
}

beforeEach(() => {
  for (const key of Object.keys(points)) delete points[key]
  findMany.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('findProofreader', () => {
  it('is null when nothing is registered, without touching the database', async () => {
    expect(await findProofreader()).toBeNull()
    expect(findMany).not.toHaveBeenCalled()
  })

  it('finds the one the manifest names', async () => {
    const one = { label: 'AI', isEnabled: async () => true, proofread: async () => ({ suggestions: [] }) }
    install(one)
    expect(await findProofreader()).toBe(one)
  })

  it('ignores leftover bundle code when the module is not installed', async () => {
    points['ai.proofreader'] = { ai: { isEnabled: async () => true, proofread: async () => ({}) } }
    findMany.mockResolvedValue([])
    expect(await findProofreader()).toBeNull()
  })

  it('ignores an entry the manifest does not name', async () => {
    points['ai.proofreader'] = { other: { isEnabled: async () => true, proofread: async () => ({}) } }
    findMany.mockResolvedValue([manifestWith('ai')])
    expect(await findProofreader()).toBeNull()
  })

  it('skips something that does not look like a proofreader', async () => {
    install({ proofread: async () => ({}) })
    expect(await findProofreader()).toBeNull()
  })

  it('is null rather than an error when the database will not answer', async () => {
    points['ai.proofreader'] = { ai: { isEnabled: async () => true, proofread: async () => ({}) } }
    findMany.mockRejectedValue(new Error('down'))
    expect(await findProofreader()).toBeNull()
  })
})

describe('proofreadingAvailable', () => {
  it('is false with none installed', async () => {
    expect(await proofreadingAvailable()).toBe(false)
  })

  it('follows isEnabled', async () => {
    install({ label: 'AI', isEnabled: async () => false, proofread: async () => ({}) })
    expect(await proofreadingAvailable()).toBe(false)
    install({ label: 'AI', isEnabled: async () => true, proofread: async () => ({}) })
    expect(await proofreadingAvailable()).toBe(true)
  })

  it('is false when isEnabled throws', async () => {
    install({ label: 'AI', isEnabled: async () => { throw new Error('boom') }, proofread: async () => ({}) })
    expect(await proofreadingAvailable()).toBe(false)
  })
})

describe('readSuggestions', () => {
  it('keeps what is really in the text and drops the rest', () => {
    const out = readSuggestions({
      suggestions: [
        { original: 'recieved', replacement: 'received', reason: ' Spelling ' },
        { original: 'not here', replacement: 'x', reason: '' },
        { original: 'same', replacement: 'same', reason: '' },
        { original: '  ', replacement: 'x', reason: '' },
        { original: 'recieved', replacement: 'received', reason: 'dup' },
        { nonsense: true },
        'text',
      ],
    }, 'I recieved it, same as before')
    expect(out).toEqual([{ original: 'recieved', replacement: 'received', reason: 'Spelling', field: 'body' }])
  })

  it('defaults a missing reason', () => {
    expect(readSuggestions({ suggestions: [{ original: 'a', replacement: 'b' }] }, 'a')[0]?.reason).toBe('')
  })

  it('caps the list', () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ original: `w${i}`, replacement: `v${i}` }))
    const text = many.map((m) => m.original).join(' ')
    expect(readSuggestions({ suggestions: many }, text)).toHaveLength(50)
  })

  it('refuses an answer that is not the shape asked for', () => {
    expect(() => readSuggestions('nope', 'x')).toThrow(ProofreadError)
    expect(() => readSuggestions({ suggestions: 3 }, 'x')).toThrow(ProofreadError)
  })
})

describe('proofreadEmail', () => {
  it('answers an empty email without asking anybody', async () => {
    const proofread = vi.fn()
    install({ label: 'AI', isEnabled: async () => true, proofread })
    expect(await proofreadEmail({ text: '   ' })).toEqual({ suggestions: [], warnings: [] })
    expect(proofread).not.toHaveBeenCalled()
  })

  it('passes the text and subject through and returns the suggestions', async () => {
    const proofread = vi.fn(async () => ({ suggestions: [{ original: 'teh', replacement: 'the', reason: 'Spelling' }] }))
    install({ label: 'AI', isEnabled: async () => true, proofread })
    const out = await proofreadEmail({ text: 'teh cat', subject: 'Hi' })
    expect(proofread).toHaveBeenCalledWith({ text: 'teh cat', subject: 'Hi' })
    expect(out.suggestions).toHaveLength(1)
  })

  it('says 409 when nothing is installed', async () => {
    await expect(proofreadEmail({ text: 'hello' })).rejects.toMatchObject({ status: 409 })
  })

  it('passes a short plain-English complaint through as a 502', async () => {
    install({ label: 'AI', isEnabled: async () => true, proofread: async () => { throw new Error('The key was refused.') } })
    await expect(proofreadEmail({ text: 'hello' })).rejects.toMatchObject({ status: 502, message: 'The key was refused.' })
  })

  it('does not pass a huge message through', async () => {
    install({ label: 'AI', isEnabled: async () => true, proofread: async () => { throw new Error('x'.repeat(500)) } })
    await expect(proofreadEmail({ text: 'hello' })).rejects.toMatchObject({ message: 'The check could not be done just now.' })
  })

  it('gives up with a 504 when it takes too long', async () => {
    install({ label: 'AI', isEnabled: async () => true, proofread: () => new Promise(() => {}) })
    await expect(proofreadEmail({ text: 'hello' }, 20)).rejects.toMatchObject({ status: 504 })
  })

  it('treats a nonsense answer as a failure, not a clean bill of health', async () => {
    install({ label: 'AI', isEnabled: async () => true, proofread: async () => 'fine' })
    await expect(proofreadEmail({ text: 'hello' })).rejects.toBeInstanceOf(ProofreadError)
  })
})

describe('subjects and warnings', () => {
  it('keeps a subject suggestion only when the subject was sent', () => {
    const answer = { suggestions: [
      { original: 'ordr', replacement: 'order', reason: 'Spelling', field: 'subject' },
      { original: 'teh', replacement: 'the', reason: 'Spelling' },
    ] }
    expect(readSuggestions(answer, 'teh cat', 'Your ordr').map((s) => s.field)).toEqual(['subject', 'body'])
    expect(readSuggestions(answer, 'teh cat', null).map((s) => s.field)).toEqual(['body'])
  })

  it('only offers the extra fields to a checker when they apply', async () => {
    const proofread = vi.fn(async () => ({ suggestions: [] }))
    install({ label: 'AI', isEnabled: async () => true, proofread })
    await proofreadEmail({ text: 'hi there', subject: 'Hello', attachmentCount: 0, checkSubject: true })
    expect(proofread).toHaveBeenCalledWith({ text: 'hi there', subject: 'Hello', attachmentCount: 0, checkSubject: true })
    await proofreadEmail({ text: 'hi there', subject: 'Hello', checkSubject: true })
    expect(proofread).toHaveBeenLastCalledWith({ text: 'hi there', subject: 'Hello', checkSubject: true })
    await proofreadEmail({ text: 'hi there', subject: '  ', checkSubject: true })
    expect(proofread).toHaveBeenLastCalledWith({ text: 'hi there', subject: '  ' })
  })

  it('takes the checker\'s warning, and de-duplicates it against the backstop', () => {
    const ai = { suggestions: [], warnings: [{ kind: 'missing-attachment', message: 'Mentions one.' }, { kind: 'bogus', message: 'x' }] }
    expect(readWarnings(ai, 'See attached.', 0)).toEqual([{ kind: 'missing-attachment', message: 'Mentions one.' }])
  })

  it('adds the backstop warning when the checker said nothing, and only when nothing is attached', () => {
    const quiet = { suggestions: [] }
    expect(readWarnings(quiet, 'See attached.', 0)).toEqual([
      { kind: 'missing-attachment', message: 'This email mentions an attachment, but nothing is attached.' },
    ])
    expect(readWarnings(quiet, 'See attached.', 1)).toEqual([])
    expect(readWarnings(quiet, 'See attached.', undefined)).toEqual([])
    expect(readWarnings(quiet, 'Hello.', 0)).toEqual([])
  })

  it('still warns when the checker is an old one that sends no warnings', async () => {
    install({ label: 'AI', isEnabled: async () => true, proofread: async () => ({ suggestions: [] }) })
    const out = await proofreadEmail({ text: 'Please see the attached.', attachmentCount: 0 })
    expect(out.warnings).toHaveLength(1)
  })
})
