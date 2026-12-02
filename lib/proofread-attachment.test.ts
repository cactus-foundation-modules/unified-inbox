import { describe, expect, it } from 'vitest'
import { mentionsAttachment } from './proofread-attachment'

describe('mentionsAttachment', () => {
  it.each([
    'Please see the attached invoice.',
    'I am attaching our brochure.',
    'The ATTACHMENT has the details.',
    'Enclosed is the signed form.',
    'I am enclosing a cheque.',
    'Please find my CV.',
    "I've included the PDF for you.",
    'We have added a spreadsheet with the prices.',
    'See the PDF for sizes.',
    'Find attached the quote.',
    'The attatched file has the sizes.',
    'It is attached to this email.',
    'Hello,\n\nthanks, see attachments.',
  ])('spots %s', (text) => {
    expect(mentionsAttachment(text)).toBe(true)
  })

  it.each([
    'hello,\n\nthanks for your email.\n\ngoodbye.',
    'The desk is unattached to the wall.',
    'The shelf is attached to the wall with screws.',
    "I'm very attached to this chair.",
    'There is no attachment this time.',
    'Nothing attached, I am afraid.',
    'It is not attached.',
    'Please find below the details you asked for.',
    'Please find the following list of sizes.',
    '',
  ])('leaves %s alone', (text) => {
    expect(mentionsAttachment(text)).toBe(false)
  })

  it('ignores a quoted older message', () => {
    expect(mentionsAttachment('Thanks, got it.\n\n> see the attached invoice\n> and enclosed form')).toBe(false)
    expect(mentionsAttachment('Thanks, got it.\n\nOn Tuesday 1 December 2026, Sam Smith <sam@example.com> wrote:\nPlease see the attached invoice')).toBe(false)
  })

  it('still counts the writer\'s own words above a quote', () => {
    expect(mentionsAttachment('Attached is the form.\n\n> older words')).toBe(true)
  })
})
