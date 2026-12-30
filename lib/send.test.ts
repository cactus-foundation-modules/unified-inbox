import { describe, it, expect, vi, beforeEach } from 'vitest'

// Nothing in this file talks to a mail server, a database or Brevo. The point
// of the send path is the ORDER it does things in - row first, send second,
// settle third, copy to Sent last and allowed to fail - and that order is only
// observable if every one of those is a spy you can put in sequence.
//
// It is also the only responsible way to test sending. A real send from a dev
// machine reaches a real person.

const db = vi.hoisted(() => ({
  getThread: vi.fn(),
  getInbox: vi.fn(),
  listInboxes: vi.fn(),
  getQuotableMessage: vi.fn(),
  newestMessageOnThread: vi.fn(),
  createOutboundThread: vi.fn(),
  insertOutboundMessage: vi.fn(),
  insertOutboundAttachment: vi.fn(async (): Promise<string> => 'att-1'),
  keepUploadsInBody: vi.fn(async (): Promise<number> => 0),
  // Nothing was dropped onto the message unless a test says so: everything
  // attached came out of the media library, which is the case that must NOT be
  // copied into a Sent folder.
  stagedUploadKeys: vi.fn(async (): Promise<Set<string>> => new Set()),
  settleDelivery: vi.fn(),
  recordAppendOutcome: vi.fn(),
  recordEvent: vi.fn(),
  // Nothing is on anybody's desk unless a test says the address belongs to
  // somebody; this answers "it took", and the tests below check whether it was
  // reached at all.
  assignThreadIfUnassigned: vi.fn(async (): Promise<boolean> => true),
  recordLink: vi.fn(),
  reopenForRetry: vi.fn(),
  // Nothing was marked done unless a test says it was, so nothing is reopened.
  reopenOnOurReply: vi.fn(async (): Promise<boolean> => false),
  touchThread: vi.fn(async (): Promise<void> => undefined),
  getMessage: vi.fn(),
  listAttachmentsForMessage: vi.fn(),
  getSettings: vi.fn(),
  // Nobody in here has an address of their own unless a test says so, which is
  // where every site starts.
  defaultInboxIdFor: vi.fn(async (_userId: string): Promise<string | null> => null),
  // And the address being sent from is a shared one unless a test says so.
  inboxIsSomebodysOwn: vi.fn(async (): Promise<boolean> => false),
}))

const transport = vi.hoisted(() => ({
  deliver: vi.fn(),
  transportForInbox: vi.fn(),
  sendingIdentity: vi.fn((inbox: { fromName: string | null; name: string; address: string }) => ({
    name: inbox.fromName ?? inbox.name,
    address: inbox.address,
  })),
}))

// Whose address it is. Its own module rather than part of the db mock, because
// it reads the staff list as well as the inbox - see lib/own-post.ts.
const ownPost = vi.hoisted(() => ({
  ownPostOwnerOf: vi.fn(async (): Promise<string | null> => null),
}))

const append = vi.hoisted(() => ({ appendToSent: vi.fn() }))
const mime = vi.hoisted(() => ({ buildRawMessage: vi.fn() }))
const standDown = vi.hoisted(() => ({ standDownScheduled: vi.fn(async (): Promise<unknown[]> => []) }))
const media = vi.hoisted(() => ({
  downloadMedia: vi.fn(),
  getActiveMediaProvider: vi.fn(),
  isMediaProviderConfigured: vi.fn(() => true),
}))

vi.mock('./db', () => db)
const rulesEngine = vi.hoisted(() => ({ applyRulesToMessage: vi.fn(async () => {}) }))
vi.mock('./rules-engine', () => rulesEngine)
vi.mock('./transport', async () => {
  const real = await vi.importActual<typeof import('./transport')>('./transport')
  return { ...real, ...transport }
})
vi.mock('./own-post', () => ownPost)
vi.mock('./append', () => append)
// What goes on a conversation alongside a record is the adapters' business and
// is tested there; here it only has to be asked.
const adapters = vi.hoisted(() => ({ linkRelatedRecords: vi.fn(async () => []) }))
vi.mock('./adapters', () => adapters)
vi.mock('./mime', () => mime)
vi.mock('./stand-down', () => standDown)
vi.mock('./attachments', () => ({ loadAttachmentBytes: vi.fn(), cacheAttachment: vi.fn() }))
vi.mock('@/lib/media/upload', () => ({ downloadMedia: media.downloadMedia }))
vi.mock('@/lib/config/env', () => ({
  getActiveMediaProvider: media.getActiveMediaProvider,
  isMediaProviderConfigured: media.isMediaProviderConfigured,
}))

import { sendMessage, retrySend } from './send'
import { loadAttachmentBytes } from './attachments'

const INBOX = {
  id: 'inbox-1',
  name: 'Sales',
  address: 'hi@deskwell.co.uk',
  connectionId: 'conn-1',
  imapFolder: 'INBOX',
  sentFolder: 'Sent Messages',
  isCatchAll: false,
  sendTransport: 'brevo' as const,
  hasBrevoKey: false,
  smtpHost: null,
  smtpPort: null,
  smtpUsername: null,
  hasSmtpPassword: false,
  fromName: 'Deskwell',
  signatureKind: 'html' as const,
  signature: null,
  signatureHtml: '<p>Deskwell</p>',
  signaturePuck: null,
  appendToSent: true,
  colour: null,
  sortOrder: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
}

const INBOUND = {
  id: 'msg-in-1',
  messageIdHeader: 'customer-1@customer.com',
  references: ['older@customer.com'],
  fromName: 'Jane Smith',
  fromAddress: 'jane@customer.com',
  replyTo: null as string | null,
  toAddresses: ['hi@deskwell.co.uk'],
  ccAddresses: ['colleague@customer.com'],
  subject: 'Chairs',
  bodyText: 'Do you have them in blue?',
  bodyHtml: '<p>Do you have them in blue?</p>',
  sentAt: new Date('2026-03-03T14:05:00Z'),
  direction: 'in' as const,
}

function baseRequest(overrides: Record<string, unknown> = {}) {
  return {
    threadId: 'thread-1',
    mode: 'reply' as const,
    bodyHtml: '<p>Yes, in blue.</p>',
    idempotencyKey: 'press-of-the-button-1',
    authorUserId: 'user-1',
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  // Delivery receipts off, which is how every site starts and what every test
  // below assumes unless it says otherwise.
  // Delivery receipts off; handing a colleague their own post on. Both are what
  // a fresh install gets.
  db.getSettings.mockResolvedValue({
    trackOpens: false, requestReadReceipts: false, autoAssignOwnPost: true,
  })
  // And the address being sent from belongs to nobody in particular.
  ownPost.ownPostOwnerOf.mockResolvedValue(null)
  // Nobody has an address of their own unless the test in question says so.
  db.defaultInboxIdFor.mockResolvedValue(null)
  db.inboxIsSomebodysOwn.mockResolvedValue(false)
  db.getThread.mockResolvedValue({
    id: 'thread-1',
    inboxId: 'inbox-1',
    channel: 'email',
    subject: 'Chairs',
    subjectNormalised: 'chairs',
    status: 'open',
  })
  db.getInbox.mockResolvedValue(INBOX)
  db.listInboxes.mockResolvedValue([INBOX])
  db.newestMessageOnThread.mockResolvedValue(INBOUND)
  db.insertOutboundMessage.mockImplementation(async (data: { threadId: string }) => ({
    row: { id: 'msg-out-1', threadId: data.threadId },
    created: true,
  }))
  db.listAttachmentsForMessage.mockResolvedValue([])
  transport.deliver.mockResolvedValue({ ok: true, providerMessageId: null })
  transport.transportForInbox.mockResolvedValue(null)
  append.appendToSent.mockResolvedValue({ ok: true, folder: 'Sent Messages', uid: 42 })
  mime.buildRawMessage.mockResolvedValue(Buffer.from('raw message'))
  media.getActiveMediaProvider.mockResolvedValue('B2')
})

describe('sendMessage - the order of operations', () => {
  it('writes the row as "sending" BEFORE anything reaches the network', async () => {
    const order: string[] = []
    db.insertOutboundMessage.mockImplementation(async () => {
      order.push('row')
      return { row: { id: 'msg-out-1', threadId: 'thread-1' }, created: true }
    })
    transport.deliver.mockImplementation(async () => {
      order.push('send')
      return { ok: true, providerMessageId: null }
    })
    db.settleDelivery.mockImplementation(async () => {
      order.push('settle')
    })

    const result = await sendMessage(baseRequest())

    expect(result.ok).toBe(true)
    expect(order).toEqual(['row', 'send', 'settle'])
  })

  it('settles the row as sent once it has gone', async () => {
    await sendMessage(baseRequest())
    expect(db.settleDelivery).toHaveBeenCalledWith('msg-out-1', {
      status: 'sent',
      providerMessageId: null,
    })
  })

  it('a crash between the row and the send leaves the row behind as evidence', async () => {
    transport.deliver.mockRejectedValue(new Error('process died'))
    await expect(sendMessage(baseRequest())).rejects.toThrow()
    // The row exists and says 'sending'. Nobody has to guess afterwards whether
    // the customer got it.
    expect(db.insertOutboundMessage).toHaveBeenCalledOnce()
    expect(db.insertOutboundMessage.mock.calls[0]![0]).toMatchObject({
      threadId: 'thread-1',
      inboxId: 'inbox-1',
    })
  })
})

describe('sendMessage - something finished with, answered', () => {
  // Our own reply never comes back through the collecting pass to say the
  // conversation is alive again - the copy in Sent is turned away as one we
  // already hold - so if it is not said here it is not said at all.

  it('puts a conversation that had been marked done back in Open', async () => {
    db.reopenOnOurReply.mockResolvedValue(true)

    await sendMessage(baseRequest())

    expect(db.reopenOnOurReply).toHaveBeenCalledWith('thread-1')
    expect(db.recordEvent).toHaveBeenCalledWith('thread-1', 'user-1', 'woken', {
      was: 'done',
      ours: true,
      messageId: 'msg-out-1',
    })
  })

  it('says nothing on the timeline when there was nothing to reopen', async () => {
    db.reopenOnOurReply.mockResolvedValue(false)

    await sendMessage(baseRequest())

    expect(db.recordEvent).not.toHaveBeenCalledWith(
      'thread-1', expect.anything(), 'woken', expect.anything(),
    )
  })

  it('only once the message has genuinely gone', async () => {
    transport.deliver.mockResolvedValue({ ok: false, error: 'The mail server refused it.' })

    await sendMessage(baseRequest())

    expect(db.reopenOnOurReply).not.toHaveBeenCalled()
  })

  it('is not asked at all of a conversation this send started', async () => {
    db.createOutboundThread.mockResolvedValue('thread-new')

    await sendMessage(baseRequest({ threadId: undefined, inboxId: 'inbox-1', mode: 'new', to: ['jane@customer.com'], subject: 'Chairs' }))

    expect(db.reopenOnOurReply).not.toHaveBeenCalled()
    // Nothing can be waiting on a conversation that did not exist.
    expect(standDown.standDownScheduled).not.toHaveBeenCalled()
  })
})

describe('sendMessage - to the top of the list', () => {
  // The list is ordered on the conversation's newest message, and our own
  // reply never comes back through the collecting pass to move it - so a
  // conversation answered from here used to stay wherever the customer's last
  // word had left it.

  it('rolls the conversation forward to now, as ours, once the email has gone', async () => {
    const before = Date.now()
    await sendMessage(baseRequest())

    expect(db.touchThread).toHaveBeenCalledTimes(1)
    const [threadId, data] = db.touchThread.mock.calls[0] as unknown as [string, {
      sentAt: Date; direction: string; markUnread: boolean; subject: string | null; inboxId: string | null
    }]
    expect(threadId).toBe('thread-1')
    expect(data.direction).toBe('out')
    expect(data.sentAt.getTime()).toBeGreaterThanOrEqual(before)
    // Leaves the title, the address and the unread flag exactly as they were.
    expect(data.markUnread).toBe(false)
    expect(data.subject).toBeNull()
    expect(data.inboxId).toBeNull()
  })

  it('does not move anything when the email did not go', async () => {
    transport.deliver.mockResolvedValue({ ok: false, error: 'The mail server refused it.' })

    await sendMessage(baseRequest())

    expect(db.touchThread).not.toHaveBeenCalled()
  })

  it('does not touch a conversation this send has just started', async () => {
    db.createOutboundThread.mockResolvedValue('thread-new')

    await sendMessage(baseRequest({ threadId: undefined, inboxId: 'inbox-1', mode: 'new', to: ['jane@customer.com'], subject: 'Chairs' }))

    expect(db.touchThread).not.toHaveBeenCalled()
  })
})

describe('sendMessage - a colleague answering first', () => {
  it('stands down anybody else\'s reply waiting on the conversation, never the sender\'s own', async () => {
    await sendMessage(baseRequest())

    expect(standDown.standDownScheduled).toHaveBeenCalledWith({
      threadId: 'thread-1',
      messageId: 'msg-out-1',
      direction: 'out',
      fromAddress: null,
      senderUserId: 'user-1',
    })
  })

  it('leaves them alone for a forward, which told the customer nothing', async () => {
    await sendMessage(baseRequest({ mode: 'forward', to: ['supplier@example.com'] }))

    expect(standDown.standDownScheduled).not.toHaveBeenCalled()
  })

  it('only once the message has genuinely gone', async () => {
    transport.deliver.mockResolvedValue({ ok: false, error: 'The mail server refused it.' })

    await sendMessage(baseRequest())

    expect(standDown.standDownScheduled).not.toHaveBeenCalled()
  })
})

describe('sendMessage - the signature at the foot of it', () => {
  // An inbox's signature signs off as the department, which is what a shared
  // address wants. Somebody given an address of their own has written one in
  // their own name there, and it goes out wherever they are answering from.
  const OWN = {
    ...INBOX,
    id: 'inbox-mine',
    name: 'Jo Bloggs',
    address: 'jo@deskwell.co.uk',
    signatureHtml: '<p>Jo Bloggs</p>',
  }

  it('uses the address the reply leaves from when the sender has none of their own', async () => {
    await sendMessage(baseRequest())
    expect(db.insertOutboundMessage.mock.calls[0]![0].bodyHtml).toContain('<p>Deskwell</p>')
  })

  it('uses the sender’s own address when they have one', async () => {
    db.defaultInboxIdFor.mockResolvedValue('inbox-mine')
    db.getInbox.mockImplementation(async (id: string) => (id === 'inbox-mine' ? OWN : INBOX))

    await sendMessage(baseRequest())

    const html = db.insertOutboundMessage.mock.calls[0]![0].bodyHtml
    expect(html).toContain('<p>Jo Bloggs</p>')
    expect(html).not.toContain('<p>Deskwell</p>')
    // The reply still LEAVES from the address it was sent from. Only the
    // signature is theirs.
    expect(db.insertOutboundMessage.mock.calls[0]![0].fromAddress).toBe('hi@deskwell.co.uk')
  })

  it('falls back to the sending address when their own has no signature', async () => {
    db.defaultInboxIdFor.mockResolvedValue('inbox-mine')
    db.getInbox.mockImplementation(async (id: string) =>
      (id === 'inbox-mine' ? { ...OWN, signatureHtml: null } : INBOX))

    await sendMessage(baseRequest())
    expect(db.insertOutboundMessage.mock.calls[0]![0].bodyHtml).toContain('<p>Deskwell</p>')
  })

  it('signs as the address being sent from when that address is somebody’s own', async () => {
    // Marcus wrote it, somebody else pressed Send, and it is leaving marcus@.
    // It signs as Marcus.
    db.inboxIsSomebodysOwn.mockResolvedValue(true)
    db.defaultInboxIdFor.mockResolvedValue('inbox-mine')
    db.getInbox.mockImplementation(async (id: string) => (id === 'inbox-mine' ? OWN : INBOX))

    await sendMessage(baseRequest())

    const html = db.insertOutboundMessage.mock.calls[0]![0].bodyHtml
    expect(html).toContain('<p>Deskwell</p>')
    expect(html).not.toContain('<p>Jo Bloggs</p>')
  })

  it('signs a colleague’s draft as the colleague who wrote it, not whoever pressed Send', async () => {
    // Sarah wrote it, the manager sent it out for her from a shared address.
    // Her own address's signature goes on it; the manager's never does.
    db.defaultInboxIdFor.mockImplementation(async (userId: string) =>
      (userId === 'user-sarah' ? 'inbox-mine' : 'inbox-manager'))
    db.getInbox.mockImplementation(async (id: string) =>
      (id === 'inbox-mine'
        ? OWN
        : id === 'inbox-manager'
          ? { ...OWN, id: 'inbox-manager', signatureHtml: '<p>The Manager</p>' }
          : INBOX))

    await sendMessage({ ...baseRequest(), writtenByUserId: 'user-sarah' })

    const html = db.insertOutboundMessage.mock.calls[0]![0].bodyHtml
    expect(html).toContain('<p>Jo Bloggs</p>')
    expect(html).not.toContain('<p>The Manager</p>')
    expect(db.defaultInboxIdFor).toHaveBeenCalledWith('user-sarah')
    // And the row says both: whose it is, and who pressed Send.
    expect(db.insertOutboundMessage.mock.calls[0]![0]).toMatchObject({
      authorUserId: 'user-1',
      signedAsUserId: 'user-sarah',
    })
  })

  it('records an individual address as its owner’s, whoever pressed Send', async () => {
    db.getInbox.mockResolvedValue({ ...INBOX, kind: 'individual', ownerUserId: 'user-marcus' })
    await sendMessage(baseRequest())
    expect(db.insertOutboundMessage.mock.calls[0]![0]).toMatchObject({
      authorUserId: 'user-1',
      signedAsUserId: 'user-marcus',
    })
  })

  it('records an ordinary send as the sender’s own', async () => {
    await sendMessage(baseRequest())
    expect(db.insertOutboundMessage.mock.calls[0]![0].signedAsUserId).toBe('user-1')
  })

  it('asks nothing about the sender when the address being sent from is somebody’s own', async () => {
    db.inboxIsSomebodysOwn.mockResolvedValue(true)

    await sendMessage(baseRequest())

    expect(db.defaultInboxIdFor).not.toHaveBeenCalled()
  })

  it('does not read the same inbox twice when their own is the one being sent from', async () => {
    db.defaultInboxIdFor.mockResolvedValue('inbox-1')
    await sendMessage(baseRequest())
    expect(db.getInbox.mock.calls.every((c) => c[0] === 'inbox-1')).toBe(true)
    expect(db.insertOutboundMessage.mock.calls[0]![0].bodyHtml).toContain('<p>Deskwell</p>')
  })
})

describe('sendMessage - idempotency (E14)', () => {
  it('a second press of the same button sends nothing', async () => {
    db.insertOutboundMessage.mockResolvedValue({
      row: { id: 'msg-out-1', threadId: 'thread-1' },
      created: false,
    })

    const result = await sendMessage(baseRequest())

    expect(result).toEqual({
      ok: true,
      messageId: 'msg-out-1',
      threadId: 'thread-1',
      alreadySent: true,
    })
    expect(transport.deliver).not.toHaveBeenCalled()
  })

  it('carries the caller token onto the row, which is what makes that possible', async () => {
    await sendMessage(baseRequest({ idempotencyKey: 'token-abc-123' }))
    expect(db.insertOutboundMessage.mock.calls[0]![0].idempotencyKey).toBe('token-abc-123')
  })
})

describe('sendMessage - headers (E11, and what S5/S7 depend on)', () => {
  it('sets our own Message-ID, stored without brackets and sent with them', async () => {
    await sendMessage(baseRequest())

    const stored = db.insertOutboundMessage.mock.calls[0]![0].messageIdHeader as string
    const sent = transport.deliver.mock.calls[0]![0].headers as Record<string, string>

    expect(stored).not.toMatch(/^</)
    expect(stored).toMatch(/@deskwell\.co\.uk$/)
    expect(sent['Message-ID']).toBe(`<${stored}>`)
  })

  it('threads the reply back to what it answers', async () => {
    await sendMessage(baseRequest())
    const sent = transport.deliver.mock.calls[0]![0].headers as Record<string, string>

    expect(sent['In-Reply-To']).toBe('<customer-1@customer.com>')
    expect(sent['References']).toBe('<older@customer.com> <customer-1@customer.com>')
  })

  it('emits nothing beyond those three', async () => {
    await sendMessage(baseRequest())
    const sent = transport.deliver.mock.calls[0]![0].headers as Record<string, string>
    expect(Object.keys(sent).sort()).toEqual(['In-Reply-To', 'Message-ID', 'References'])
  })

  it('carries the tracking tag and the receipt request when the site asks for them', async () => {
    db.getSettings.mockResolvedValue({ trackOpens: true, requestReadReceipts: true, autoAssignOwnPost: true })
    await sendMessage(baseRequest())

    const row = db.insertOutboundMessage.mock.results[0]!.value as Promise<{ row: { id: string } }>
    const { row: written } = await row
    const sent = transport.deliver.mock.calls[0]![0].headers as Record<string, string>

    // The tag is the message's own row id, which is what lets an event arriving
    // three days later find the reply it belongs to.
    expect(sent['X-Mailin-custom']).toBe(JSON.stringify({ uin: written.id }))
    expect(sent['Disposition-Notification-To']).toBe('<hi@deskwell.co.uk>')
  })

  it('leaves the tracking tag off an inbox sending through its own mail server', async () => {
    db.getSettings.mockResolvedValue({ trackOpens: true, requestReadReceipts: true, autoAssignOwnPost: true })
    db.getInbox.mockResolvedValue({ ...INBOX, sendTransport: 'smtp', smtpHost: 'mail.example.com' })
    await sendMessage(baseRequest())

    const sent = transport.deliver.mock.calls[0]![0].headers as Record<string, string>
    // Brevo is the only thing that hands the tag back, so on anything else it
    // would be a meaningless header travelling to a stranger. The read receipt
    // works on any transport and stays.
    expect(sent['X-Mailin-custom']).toBeUndefined()
    expect(sent['Disposition-Notification-To']).toBe('<hi@deskwell.co.uk>')
  })

  it('the copy filed in Sent carries the SAME Message-ID, which is what stops the loop', async () => {
    await sendMessage(baseRequest())

    const stored = db.insertOutboundMessage.mock.calls[0]![0].messageIdHeader as string
    const raw = mime.buildRawMessage.mock.calls[0]![0] as { headers: Record<string, string> }

    expect(raw.headers['Message-ID']).toBe(`<${stored}>`)
  })
})

describe('sendMessage - the sending identity (D3)', () => {
  it('goes out AS the inbox that is answering, not as the site', async () => {
    await sendMessage(baseRequest())
    expect(transport.deliver.mock.calls[0]![0].from).toEqual({
      name: 'Deskwell',
      address: 'hi@deskwell.co.uk',
    })
  })

  it('a second inbox answers as itself, which is the entire point', async () => {
    db.getInbox.mockResolvedValue({
      ...INBOX,
      id: 'inbox-2',
      name: 'Purchasing',
      address: 'marcus@deskwell.co.uk',
      fromName: 'Marcus at Deskwell',
    })

    await sendMessage(baseRequest())

    expect(transport.deliver.mock.calls[0]![0].from).toEqual({
      name: 'Marcus at Deskwell',
      address: 'marcus@deskwell.co.uk',
    })
  })

  it('stores the same address on the row that it sent under', async () => {
    await sendMessage(baseRequest())
    expect(db.insertOutboundMessage.mock.calls[0]![0].fromAddress).toBe('hi@deskwell.co.uk')
  })

  it('uses the site account when the inbox has none of its own', async () => {
    await sendMessage(baseRequest())
    expect(transport.deliver.mock.calls[0]![0].transport).toBeNull()
  })

  it('uses the inbox own account when it has one', async () => {
    transport.transportForInbox.mockResolvedValue({ provider: 'brevo', apiKey: 'inbox-key' })
    await sendMessage(baseRequest())
    expect(transport.deliver.mock.calls[0]![0].transport).toEqual({
      provider: 'brevo',
      apiKey: 'inbox-key',
    })
  })

  it('writes no Reply-To when it would only repeat the address it is sent from', async () => {
    // Which is every ordinary message from this module: an inbox answers as
    // itself. A Reply-To saying "answer the sender" says nothing, and every
    // spam scorer an owner is likely to check their mail against marks a
    // message down for carrying one.
    await sendMessage(baseRequest())
    expect(transport.deliver.mock.calls[0]![0].from.address).toBe('hi@deskwell.co.uk')
    expect(transport.deliver.mock.calls[0]![0].replyTo).toBeNull()
  })
})

describe('sendMessage - which message is being answered', () => {
  // Pressing Reply on the fourth message of nine quotes the fourth message.
  // Before this the composer said nothing about which one it meant, so the send
  // route quoted the newest on the conversation, and every reply written part
  // way up a long thread went out with the wrong words under it.
  const EARLIER = {
    ...INBOUND,
    id: 'msg-in-earlier',
    messageIdHeader: 'earlier@customer.com',
    references: ['oldest@customer.com'],
    subject: 'Chairs',
    bodyText: 'What are the sizes?',
    bodyHtml: '<p>What are the sizes?</p>',
    sentAt: new Date('2026-03-01T09:00:00Z'),
  }

  it('quotes the message the reply was written against, not the newest', async () => {
    db.getQuotableMessage.mockResolvedValue(EARLIER)
    await sendMessage(baseRequest({ inReplyToMessageId: 'msg-in-earlier' }))
    const sent = transport.deliver.mock.calls[0]![0]
    expect(sent.html).toContain('What are the sizes?')
    expect(sent.html).not.toContain('Do you have them in blue?')
  })

  it('threads against that message, so the customer sees the reply where they wrote', async () => {
    db.getQuotableMessage.mockResolvedValue(EARLIER)
    await sendMessage(baseRequest({ inReplyToMessageId: 'msg-in-earlier' }))
    const headers = transport.deliver.mock.calls[0]![0].headers as Record<string, string>
    expect(headers['In-Reply-To']).toBe('<earlier@customer.com>')
    expect(headers['References']).toBe('<oldest@customer.com> <earlier@customer.com>')
  })

  it('looks it up on the conversation being answered, never on its own', async () => {
    db.getQuotableMessage.mockResolvedValue(EARLIER)
    await sendMessage(baseRequest({ inReplyToMessageId: 'msg-in-earlier' }))
    expect(db.getQuotableMessage).toHaveBeenCalledWith('msg-in-earlier', 'thread-1')
  })

  it('falls back to the newest when what it names has gone, rather than losing the writing', async () => {
    // Deleted, or on another conversation entirely, which the scoped lookup
    // answers the same way: nothing. What somebody has typed still goes.
    db.getQuotableMessage.mockResolvedValue(null)
    const result = await sendMessage(baseRequest({ inReplyToMessageId: 'msg-somewhere-else' }))
    expect(result.ok).toBe(true)
    expect(transport.deliver.mock.calls[0]![0].html).toContain('Do you have them in blue?')
  })

  it('quotes the newest when nobody said which, which is the box under the conversation', async () => {
    await sendMessage(baseRequest())
    expect(db.getQuotableMessage).not.toHaveBeenCalled()
    expect(transport.deliver.mock.calls[0]![0].html).toContain('Do you have them in blue?')
  })
})

describe('sendMessage - recipients', () => {
  it('answers Reply-To rather than From when the sender set one (E13)', async () => {
    db.newestMessageOnThread.mockResolvedValue({ ...INBOUND, replyTo: 'sales@customer.com' })
    await sendMessage(baseRequest())
    expect(transport.deliver.mock.calls[0]![0].to).toEqual(['sales@customer.com'])
  })

  it('reply-all keeps the others and never copies us back in', async () => {
    await sendMessage(baseRequest({ mode: 'reply-all' }))
    const sent = transport.deliver.mock.calls[0]![0]
    expect(sent.to).toEqual(['jane@customer.com'])
    expect(sent.cc).toEqual(['colleague@customer.com'])
  })

  it('refuses rather than sending into the dark when there is nobody to answer', async () => {
    db.newestMessageOnThread.mockResolvedValue({ ...INBOUND, fromAddress: null, replyTo: null })
    const result = await sendMessage(baseRequest())
    expect(result).toEqual({ ok: false, reason: 'There is nobody to send this to. Add an address.' })
    expect(db.insertOutboundMessage).not.toHaveBeenCalled()
    expect(transport.deliver).not.toHaveBeenCalled()
  })

  it('carries a blind copy to the transport and to the row, apart from Cc', async () => {
    // The whole of what a Bcc is is that it is not in the headers the other
    // recipients read. Anything that folded it in with Cc would deliver the
    // same mail and tell everybody who was quietly copied in.
    const result = await sendMessage(baseRequest({ bcc: ['owner@deskwell.co.uk'] }))
    expect(result.ok).toBe(true)

    const sent = transport.deliver.mock.calls[0]![0]
    expect(sent.bcc).toEqual(['owner@deskwell.co.uk'])
    expect(sent.cc).not.toContain('owner@deskwell.co.uk')
    expect(sent.to).not.toContain('owner@deskwell.co.uk')

    // Stored, so the Sent copy is honest and a retry sends the same message
    // rather than a narrower one.
    expect(db.insertOutboundMessage.mock.calls[0]![0].bccAddresses).toEqual(['owner@deskwell.co.uk'])
    const raw = mime.buildRawMessage.mock.calls[0]![0] as { bcc: string[] }
    expect(raw.bcc).toEqual(['owner@deskwell.co.uk'])
  })

  it('never works a blind copy out from the conversation, whatever the mode', async () => {
    // Nobody was ever blind-copied by a message we can read - the header is not
    // there to read - so reply-all must not invent one.
    await sendMessage(baseRequest({ mode: 'reply-all' }))
    expect(transport.deliver.mock.calls[0]![0].bcc).toEqual([])
  })

  it('refuses an address that is not one, in the blind copies as well', async () => {
    const result = await sendMessage(baseRequest({ bcc: ['not an address'] }))
    expect(result).toEqual({ ok: false, reason: '"not an address" does not look like an email address.' })
    expect(transport.deliver).not.toHaveBeenCalled()
  })

  it('a forward goes out as the inbox, not as whoever wrote the original (E12)', async () => {
    const result = await sendMessage(
      baseRequest({ mode: 'forward', to: ['supplier@example.com'] }),
    )
    expect(result.ok).toBe(true)

    const row = db.insertOutboundMessage.mock.calls[0]![0]
    expect(row.fromAddress).toBe('hi@deskwell.co.uk')
    expect(row.fromAddress).not.toBe('jane@customer.com')

    const raw = mime.buildRawMessage.mock.calls[0]![0] as { from: { address: string } }
    expect(raw.from.address).toBe('hi@deskwell.co.uk')

    // The original sender is reproduced in the body instead, where it belongs.
    expect(row.bodyHtml).toContain('jane@customer.com')
    expect(row.subject).toBe('Fwd: Chairs')
  })
})

describe('sendMessage - failure (no silent failures anywhere)', () => {
  it('records the failure on the message and hands back a sentence, not a stack trace', async () => {
    transport.deliver.mockResolvedValue({
      ok: false,
      error: 'Brevo will not send from that address yet.',
    })

    const result = await sendMessage(baseRequest())

    expect(result).toEqual({ ok: false, reason: 'Brevo will not send from that address yet.' })
    expect(db.settleDelivery).toHaveBeenCalledWith('msg-out-1', {
      status: 'failed',
      error: 'Brevo will not send from that address yet.',
    })
  })

  it('does not file a copy in Sent for a message that never went', async () => {
    transport.deliver.mockResolvedValue({ ok: false, error: 'nope' })
    await sendMessage(baseRequest())
    expect(append.appendToSent).not.toHaveBeenCalled()
  })
})

describe('sendMessage - the copy in Sent is allowed to fail (D4)', () => {
  it('a failed copy is still a successful send', async () => {
    append.appendToSent.mockResolvedValue({
      ok: false,
      reason: 'The mail account was busy collecting messages.',
    })

    const result = await sendMessage(baseRequest())

    expect(result.ok).toBe(true)
    expect(db.recordAppendOutcome).toHaveBeenCalledWith('msg-out-1', {
      status: 'failed',
      error: 'The mail account was busy collecting messages.',
    })
    expect(db.settleDelivery).toHaveBeenCalledWith('msg-out-1', {
      status: 'sent',
      providerMessageId: null,
    })
  })

  it('an exception building the copy does not escape either', async () => {
    mime.buildRawMessage.mockRejectedValue(new Error('MIME exploded'))
    const result = await sendMessage(baseRequest())
    expect(result.ok).toBe(true)
    expect(db.recordAppendOutcome).toHaveBeenCalledWith('msg-out-1', {
      status: 'failed',
      error: 'MIME exploded',
    })
  })

  it('does not touch the mailbox at all when the inbox has not asked for it', async () => {
    db.getInbox.mockResolvedValue({ ...INBOX, appendToSent: false })
    const result = await sendMessage(baseRequest())
    expect(result.ok).toBe(true)
    expect(append.appendToSent).not.toHaveBeenCalled()
    expect(db.recordAppendOutcome).toHaveBeenCalledWith('msg-out-1', { status: 'skipped' })
  })

  it('records where the copy landed so the sync engine has it for free', async () => {
    await sendMessage(baseRequest())
    expect(db.recordAppendOutcome).toHaveBeenCalledWith('msg-out-1', {
      status: 'appended',
      folder: 'Sent Messages',
      uid: 42,
    })
  })
})

describe('sendMessage - attachments are never silently dropped (5.2)', () => {
  it('refuses an oversized file before a row is written or anything is sent', async () => {
    media.downloadMedia.mockResolvedValue(Buffer.alloc(21 * 1024 * 1024))

    const result = await sendMessage(
      baseRequest({
        attachments: [
          { key: 'k', url: 'https://cdn/x', filename: 'catalogue.pdf', contentType: 'application/pdf' },
        ],
      }),
    )

    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected a refusal')
    expect(result.reason).toContain('catalogue.pdf')
    expect(db.insertOutboundMessage).not.toHaveBeenCalled()
    expect(transport.deliver).not.toHaveBeenCalled()
  })

  it('refuses rather than sending without a file it could not read', async () => {
    media.downloadMedia.mockRejectedValue(new Error('gone'))

    const result = await sendMessage(
      baseRequest({
        attachments: [{ key: 'k', url: 'https://cdn/x', filename: 'quote.pdf', contentType: null }],
      }),
    )

    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected a refusal')
    expect(result.reason).toContain('quote.pdf')
    expect(transport.deliver).not.toHaveBeenCalled()
  })

  it('sends a sensible one and records it against the message', async () => {
    media.downloadMedia.mockResolvedValue(Buffer.alloc(1024))

    const result = await sendMessage(
      baseRequest({
        attachments: [
          { key: 'media/quote.pdf', url: 'https://cdn/quote.pdf', filename: 'quote.pdf', contentType: 'application/pdf' },
        ],
      }),
    )

    expect(result.ok).toBe(true)
    expect(transport.deliver.mock.calls[0]![0].attachments).toHaveLength(1)
    expect(db.insertOutboundAttachment).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'quote.pdf', mediaKey: 'media/quote.pdf', sizeBytes: 1024 }),
    )
  })

  it('keeps a photo in the writing out of the housekeeping sweep, and sends it as a picture not an attachment', async () => {
    const url = 'https://media.example.com/media/unified-inbox/outbound/abc-chair.jpg'
    const result = await sendMessage(
      baseRequest({
        bodyHtml: `<div>Here it is</div><div class="uin-pic uin-richtext-block" contenteditable="false" style="text-align:center;margin:8px 0"><img src="${url}" alt="Chair" width="320" style="width:320px;max-width:100%;height:auto;border:0;vertical-align:top"></div>`,
      }),
    )

    expect(result.ok).toBe(true)
    expect(db.keepUploadsInBody).toHaveBeenCalledWith(expect.arrayContaining([url]))
    const sent = transport.deliver.mock.calls[0]![0]
    expect(sent.html).toContain(`src="${url}"`)
    expect(sent.html).toContain('width="320"')
    expect(sent.html).not.toContain('contenteditable')
    expect(sent.attachments).toHaveLength(0)
  })

  it('carries the original attachments on a forward, and refuses if one cannot be fetched', async () => {
    db.listAttachmentsForMessage.mockResolvedValue([
      { id: 'att-1', filename: 'invoice.pdf', mediaKey: null, mediaProvider: null, mediaUrl: null },
    ])
    vi.mocked(loadAttachmentBytes).mockResolvedValue({
      ok: false,
      reason: 'The message is no longer on the mail server.',
      status: 404,
    })

    const result = await sendMessage(
      baseRequest({
        mode: 'forward',
        to: ['supplier@example.com'],
        includeOriginalAttachments: true,
      }),
    )

    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('expected a refusal')
    expect(result.reason).toContain('invoice.pdf')
    expect(transport.deliver).not.toHaveBeenCalled()
  })
})

describe('sendMessage - a conversation started from your own address', () => {
  // The arriving half of this is lib/sync.ts. This is the other end: writing to
  // a supplier from your own address and then finding the conversation filed as
  // nobody's work is the same complaint seen from the other side - and the copy
  // that comes back out of Sent is turned away as one we already hold, so if it
  // is not done here it is not done at all.

  it('puts a conversation started from somebody’s own address on their desk', async () => {
    db.createOutboundThread.mockResolvedValue('thread-new')
    ownPost.ownPostOwnerOf.mockResolvedValue('user-emma')

    const result = await sendMessage({
      inboxId: 'inbox-1',
      mode: 'new',
      to: ['supplier@example.com'],
      subject: 'The blue chairs',
      bodyHtml: '<p>Twelve please.</p>',
      idempotencyKey: 'press-own-1',
      authorUserId: 'user-emma',
    })

    expect(result.ok).toBe(true)
    expect(db.assignThreadIfUnassigned).toHaveBeenCalledWith('thread-new', 'user-emma')
    expect(db.recordEvent).toHaveBeenCalledWith(
      'thread-new', null, 'assigned', { to: 'user-emma', automatic: true },
    )
  })

  it('leaves a shared address alone - sending from sales@ does not make it yours', async () => {
    db.createOutboundThread.mockResolvedValue('thread-new')

    await sendMessage({
      inboxId: 'inbox-1',
      mode: 'new',
      to: ['supplier@example.com'],
      subject: 'The blue chairs',
      bodyHtml: '<p>Twelve please.</p>',
      idempotencyKey: 'press-shared-1',
      authorUserId: 'user-emma',
    })

    expect(db.assignThreadIfUnassigned).not.toHaveBeenCalled()
  })

  it('does nothing at all when the site has switched it off', async () => {
    db.createOutboundThread.mockResolvedValue('thread-new')
    ownPost.ownPostOwnerOf.mockResolvedValue('user-emma')
    db.getSettings.mockResolvedValue({
      trackOpens: false, requestReadReceipts: false, autoAssignOwnPost: false,
    })

    await sendMessage({
      inboxId: 'inbox-1',
      mode: 'new',
      to: ['supplier@example.com'],
      subject: 'The blue chairs',
      bodyHtml: '<p>Twelve please.</p>',
      idempotencyKey: 'press-off-1',
      authorUserId: 'user-emma',
    })

    expect(db.assignThreadIfUnassigned).not.toHaveBeenCalled()
  })

  it('never takes a conversation off the colleague already dealing with it', async () => {
    // A reply typed on a conversation somebody else has. The guard is a WHERE
    // clause at the database (see assignThreadIfUnassigned); this is the half
    // of it the send path is responsible for - it asks, and it does not write a
    // timeline entry for an answer of no.
    ownPost.ownPostOwnerOf.mockResolvedValue('user-emma')
    db.assignThreadIfUnassigned.mockResolvedValue(false)

    await sendMessage(baseRequest())

    expect(db.assignThreadIfUnassigned).toHaveBeenCalledWith('thread-1', 'user-emma')
    expect(db.recordEvent).not.toHaveBeenCalled()
  })
})

describe('sendMessage - starting a conversation (D12)', () => {
  it('opens a thread and links it to the record it is about', async () => {
    db.createOutboundThread.mockResolvedValue('thread-new')

    const result = await sendMessage({
      inboxId: 'inbox-1',
      mode: 'new',
      to: ['supplier@example.com'],
      subject: 'PO-1234',
      bodyHtml: '<p>Order attached.</p>',
      idempotencyKey: 'press-1',
      authorUserId: 'user-1',
      link: {
        moduleName: 'purchase-orders',
        recordType: 'purchase-order',
        recordId: 'po-1234',
        label: 'PO-1234',
      },
    })

    expect(result.ok).toBe(true)
    expect(db.createOutboundThread).toHaveBeenCalledOnce()
    expect(db.recordLink).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: 'thread-new',
        moduleName: 'purchase-orders',
        recordId: 'po-1234',
        linkedBy: 'user',
      }),
    )
  })

  it('insists on a subject rather than sending a blank one', async () => {
    const result = await sendMessage({
      inboxId: 'inbox-1',
      mode: 'new',
      to: ['supplier@example.com'],
      bodyHtml: '<p>Hello</p>',
      idempotencyKey: 'press-1',
      authorUserId: 'user-1',
    })
    expect(result).toEqual({ ok: false, reason: 'Give the message a subject.' })
  })
})

describe('retrySend', () => {
  const FAILED = {
    id: 'msg-out-1',
    threadId: 'thread-1',
    inboxId: 'inbox-1',
    direction: 'out' as const,
    messageIdHeader: 'uin.abc@deskwell.co.uk',
    deliveryStatus: 'failed',
    toAddresses: ['jane@customer.com'],
    ccAddresses: [],
    bccAddresses: [] as string[],
    subject: 'Re: Chairs',
    bodyHtml: '<p>Yes, in blue.</p>',
    bodyText: 'Yes, in blue.',
  }

  beforeEach(() => {
    db.getMessage.mockResolvedValue(FAILED)
    db.getQuotableMessage.mockResolvedValue({
      ...FAILED,
      references: ['older@customer.com', 'customer-1@customer.com'],
      sentAt: new Date(),
    })
    db.reopenForRetry.mockResolvedValue(true)
  })

  it('goes out under the same identity the first attempt used', async () => {
    await retrySend('msg-out-1')
    expect(transport.deliver.mock.calls[0]![0].from).toEqual({
      name: 'Deskwell',
      address: 'hi@deskwell.co.uk',
    })
  })

  it('sends the same blind copies the first attempt carried', async () => {
    db.getMessage.mockResolvedValue({ ...FAILED, bccAddresses: ['owner@deskwell.co.uk'] })
    await retrySend('msg-out-1')
    expect(transport.deliver.mock.calls[0]![0].bcc).toEqual(['owner@deskwell.co.uk'])
  })

  it('reuses the same Message-ID, so it is one message having another go', async () => {
    const result = await retrySend('msg-out-1')
    expect(result.ok).toBe(true)
    const sent = transport.deliver.mock.calls[0]![0].headers as Record<string, string>
    expect(sent['Message-ID']).toBe('<uin.abc@deskwell.co.uk>')
  })

  it('keeps the conversation it belonged to', async () => {
    await retrySend('msg-out-1')
    const sent = transport.deliver.mock.calls[0]![0].headers as Record<string, string>
    expect(sent['References']).toBe('<older@customer.com> <customer-1@customer.com>')
    expect(sent['In-Reply-To']).toBe('<customer-1@customer.com>')
  })

  it('refuses to race a send that may still be in flight', async () => {
    db.reopenForRetry.mockResolvedValue(false)
    const result = await retrySend('msg-out-1')
    expect(result.ok).toBe(false)
    expect(transport.deliver).not.toHaveBeenCalled()
  })

  it('does not send a message that already went', async () => {
    db.getMessage.mockResolvedValue({ ...FAILED, deliveryStatus: 'sent' })
    const result = await retrySend('msg-out-1')
    expect(result).toEqual({
      ok: true,
      messageId: 'msg-out-1',
      threadId: 'thread-1',
      alreadySent: true,
    })
    expect(transport.deliver).not.toHaveBeenCalled()
  })

  it('settles it again when the second go fails too', async () => {
    transport.deliver.mockResolvedValue({ ok: false, error: 'still no' })
    const result = await retrySend('msg-out-1')
    expect(result).toEqual({ ok: false, reason: 'still no' })
    expect(db.settleDelivery).toHaveBeenCalledWith('msg-out-1', {
      status: 'failed',
      error: 'still no',
    })
  })
})
