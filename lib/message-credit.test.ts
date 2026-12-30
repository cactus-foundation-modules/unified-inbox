import { describe, expect, it } from 'vitest'
import { isOnBehalfKey, messageCredit, onBehalfKey, repliedMessageIds } from './message-credit'

const STAFF = { chris: 'Chris', sarah: 'Sarah' }
const out = {
  authorUserId: 'chris',
  signedAsUserId: null as string | null, sentForColleague: false,
}

describe('messageCredit', () => {
  it('names the colleague it went out as, and says who sent it for them', () => {
    expect(messageCredit({ ...out, signedAsUserId: 'sarah', sentForColleague: true }, STAFF))
      .toEqual({ from: 'Sarah', onBehalf: "Sent by Chris on Sarah's behalf" })
  })

  it('says nothing extra about somebody sending their own', () => {
    expect(messageCredit({ ...out, signedAsUserId: 'chris' }, STAFF)).toEqual({ from: 'Chris', onBehalf: null })
    expect(messageCredit(out, STAFF)).toEqual({ from: 'Chris', onBehalf: null })
  })

  it('never puts a colleague’s message in the sender’s name when whose it was is not known', () => {
    const unknown = { from: null, onBehalf: "Sent by Chris on a colleague's behalf" }
    expect(messageCredit({ ...out, sentForColleague: true }, STAFF)).toEqual(unknown)
    expect(messageCredit({ ...out, signedAsUserId: 'gone', sentForColleague: true }, STAFF)).toEqual(unknown)
  })

  it('names nobody on mail nobody typed', () => {
    expect(messageCredit({ ...out, authorUserId: null }, STAFF)).toEqual({ from: null, onBehalf: null })
  })
})

describe('onBehalfKey', () => {
  it('is recognised again, and nothing else is', () => {
    expect(isOnBehalfKey(onBehalfKey('d1'))).toBe(true)
    expect(isOnBehalfKey('scheduled-d1')).toBe(false)
    expect(isOnBehalfKey(null)).toBe(false)
  })
})

describe('repliedMessageIds', () => {
  const message = (id: string, direction: 'in' | 'out' | 'note', over: object = {}) => ({
    id, direction, fromAddress: null, replyTo: null,
    toAddresses: [] as string[], ccAddresses: [] as string[], ...over,
  })

  it('does not call a first email, or a chaser nobody answered, a reply', () => {
    const to = { toAddresses: ['jane@example.com'] }
    expect([...repliedMessageIds([message('a', 'out', to), message('b', 'out', to)])]).toEqual([])
  })

  it('calls an answer to somebody who wrote in a reply, but not a forward of it', () => {
    expect([...repliedMessageIds([
      message('in', 'in', { fromAddress: 'Jane@Example.com' }),
      message('answer', 'out', { toAddresses: ['jane@example.com'] }),
      message('forward', 'out', { toAddresses: ['supplier@example.com'] }),
    ])]).toEqual(['answer'])
  })

  it('follows the address they asked for replies at', () => {
    expect([...repliedMessageIds([
      message('in', 'in', { fromAddress: 'noreply@example.com', replyTo: 'jane@example.com' }),
      message('answer', 'out', { toAddresses: ['jane@example.com'] }),
    ])]).toEqual(['answer'])
  })

  it('goes by order alone where a channel has no addresses', () => {
    expect([...repliedMessageIds([message('hello', 'out'), message('in', 'in'), message('answer', 'out')])])
      .toEqual(['answer'])
  })
})
