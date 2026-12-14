import Link from 'next/link'
import type { ContextSection } from '@/modules/unified-inbox/lib/adapters'
import type { OutboundLogRow, ThreadListRow, PersonEventRow, MergeRow } from '@/modules/unified-inbox/lib/db'
import type { ContactCategory, Person, PersonAddress, PersonIdentity, RecordLink } from '@/modules/unified-inbox/lib/types'
import { channelLabel, formatFull, formatWhen, inboxHref, participantLabel, threadUrlKey } from '@/modules/unified-inbox/lib/list'
import { addressLines } from '@/modules/unified-inbox/lib/contacts'
import { formatInSiteTimezone } from '@/lib/config/timezone'
import {
  OPEN_CAVEAT,
  SMTP_VERDICT_EXPLAINED,
  SMTP_VERDICT_LABELS,
  smtpDeliveryVerdict,
} from '@/lib/email/tracking/delivery'
import { BackIcon, CloseIcon, InboundIcon, OutboundIcon } from './icons'
import { PersonActionsBar, PersonActionsPanels, PersonActionsProvider } from './PersonActions'
import { ContactIdentities } from './ContactIdentities'
import { MarketingConsentField } from './MarketingConsentField'
import { ContextRail } from './ContextRail'

// One person, and everything about them the hub can honestly show.
//
// The timeline is the point of the whole people layer: two emails, a live chat
// and a phone call from one human, in the order they happened, plus the
// automated mail the site sent them - which no amount of reading a mailbox
// would ever find, because it goes out through the sending account and never
// touches anybody's Sent folder (D13).
//
// What it is NOT is a customer record with a value on it. There is no pipeline
// here, no stage, no score and no next action, and there is not going to be.

type Props = {
  adminPath: string
  base: string
  params: Record<string, string>
  /** Where the cross goes when the record is open over a conversation (see
   *  ContactModal) rather than in the reading pane. */
  closeHref?: string
  person: Person
  identities: PersonIdentity[]
  /** The further addresses, beyond the one in their own columns. */
  addresses: PersonAddress[]
  threads: ThreadListRow[]
  outbound: OutboundLogRow[]
  sections: ContextSection[]
  links: RecordLink[]
  /** Where the attached records that have a public page open, keyed by link id.
   *  See lib/record-urls.ts - in practice, the products. */
  publicUrls: Record<string, string>
  events: PersonEventRow[]
  merges: MergeRow[]
  /** The labels on them, in the list's own order. */
  categories: ContactCategory[]
  alsoHere: Person[]
  staffById: Record<string, string>
  canEdit: boolean
  canManage: boolean
  now: Date
  /** The site's timezone - this view is server-rendered, so nothing here may
   *  lean on the machine's own clock. */
  timezone: string
}

type TimelineItem =
  | { kind: 'thread'; at: Date; row: ThreadListRow }
  | { kind: 'sent'; at: Date; row: OutboundLogRow }

// What the queries behind this page stop at. Kept here beside the sentences
// that own up to them, because a timeline that simply stops is a timeline
// somebody trusts to be complete when it is not.
const THREAD_CAP = 50
const OUTBOUND_CAP = 25
const EVENT_CAP = 50

function buildTimeline(threads: ThreadListRow[], outbound: OutboundLogRow[]): TimelineItem[] {
  const items: TimelineItem[] = []
  for (const row of threads) {
    if (row.lastMessageAt) items.push({ kind: 'thread', at: row.lastMessageAt, row })
  }
  for (const row of outbound) items.push({ kind: 'sent', at: row.sentAt, row })
  return items.sort((a, b) => b.at.getTime() - a.at.getTime())
}

/** A date with no clock on it. When somebody first wrote in is a fact about a
 *  day, and a weekday and a time of day only make it harder to read. */
function formatDay(value: Date | string | null, timezone: string): string {
  if (!value) return ''
  return formatInSiteTimezone(value, timezone, { day: 'numeric', month: 'long', year: 'numeric' })
}

/** What one line of the record says. Everything written against a person today
 *  is a merge of one sort or another, which is why this used to describe every
 *  row as one - and would have gone on describing them as one the day something
 *  else started being written. */
function describeEvent(event: PersonEventRow): string {
  if (event.kind === 'merged') {
    if (event.detail?.split) return 'split them apart'
    if (event.detail?.undone) return 'undid a merge'
    return 'merged somebody in'
  }
  return 'made a change'
}

export function PersonView({
  adminPath, base, params, closeHref, person, identities, addresses, threads, outbound, sections, links,
  publicUrls, events, merges, categories, alsoHere, staffById, canEdit, canManage, now,
  timezone,
}: Props) {
  const timeline = buildTimeline(threads, outbound)
  const name = person.displayName || person.primaryEmail || 'Somebody'
  const postal = addressLines(person)
  const knownSince = formatDay(person.createdAt, timezone)
  const cappedThreads = threads.length >= THREAD_CAP
  const cappedOutbound = outbound.length >= OUTBOUND_CAP
  const stopsAt = [
    cappedThreads ? `${THREAD_CAP} most recent conversations` : null,
    cappedOutbound ? `${OUTBOUND_CAP} most recent automatic emails` : null,
  ].filter(Boolean).join(' and the ')

  return (
    <PersonActionsProvider
      personId={person.id}
      editHref={inboxHref(base, params, { person: person.id, edit: '1' })}
      identities={identities.map((i) => ({ id: i.id, value: i.value, kind: i.kind }))}
      merges={merges.map((m) => ({ id: m.id, loserName: m.loserName }))}
      canManage={canManage}
    >
      <div className="uin-thread">
        <div className="uin-thread-head">
          {/* Same two words as a conversation's: back on a phone, close on
              anything where the list is already beside it. */}
          <div className="uin-thread-top">
          <h2 className="uin-thread-subject">{name}</h2>
          {/* Beside their name, as icons: what you can do about somebody is
              part of who they are, and five worded buttons were a row of their
              own that overflowed the pane. */}
          {canEdit && <PersonActionsBar />}
          <Link className="uin-thread-close" href={closeHref ?? inboxHref(base, params, { person: null })} scroll={false}>
            <span className="uin-back-phone" aria-hidden="true">{BackIcon}<span className="uin-back-words">Back</span></span>
            <span className="uin-back-wide" aria-hidden="true">{CloseIcon}</span>
            <span className="sr-only">Close this person and go back to the list</span>
          </Link>
        </div>
          <div className="uin-thread-meta">
            {person.jobTitle && <span>{person.jobTitle}</span>}
            {person.organisationName && (
              <span>{person.jobTitle ? <>&middot; </> : null}{person.organisationName}</span>
            )}
            <span>
              {person.jobTitle || person.organisationName ? <>&middot; </> : null}
              {cappedThreads
                ? `${THREAD_CAP}+ conversations`
                : `${threads.length} conversation${threads.length === 1 ? '' : 's'}`}
            </span>
            {knownSince && <span>&middot; known since {knownSince}</span>}
          </div>
          {categories.length > 0 && (
            /* Under the name rather than in it: what somebody IS called and
               what somebody has been FILED as are two different lines. */
            <div className="uin-row-tags">
              {categories.map((category) => (
                <span className="uin-tag" key={category.id}>
                  <span className="uin-tag-text">{category.name}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="uin-thread-body">
          {canEdit && <PersonActionsPanels />}
          <div className="uin-person">
            <div className="uin-person-main">
              <section className="uin-ctx-block">
                <h3 className="uin-ctx-heading">How we reach them</h3>
                <ContactIdentities
                  personId={person.id}
                  identities={identities.map((i) => ({
                    id: i.id, kind: i.kind, value: i.value, source: i.source, label: i.label,
                  }))}
                  canEdit={canEdit}
                />
                {person.website && (
                  <p className="uin-ctx-sub">
                    <a href={person.website} rel="noreferrer noopener nofollow" target="_blank">
                      {person.website}
                    </a>
                  </p>
                )}
                {alsoHere.length > 0 && (
                  <p className="uin-ctx-sub">
                    Also at {person.organisationName}:{' '}
                    {alsoHere.map((other, index) => (
                      <span key={other.id}>
                        {index > 0 && ', '}
                        <Link href={inboxHref(base, params, { person: other.id })}>
                          {other.displayName || other.primaryEmail || 'Somebody'}
                        </Link>
                      </span>
                    ))}
                  </p>
                )}
              </section>

              {(postal.length > 0 || addresses.length > 0) && (
                <section className="uin-ctx-block">
                  <h3 className="uin-ctx-heading">Where they are</h3>
                  {/* An address on the lines it is posted on. Nobody reads a
                      postcode out of a comma-separated run. Each says what it
                      is for when it has been told. */}
                  {postal.length > 0 && (
                    <div className="uin-address-block">
                      {person.addressLabel && <span className="uin-tag">{person.addressLabel}</span>}
                      <address className="uin-ctx-sub uin-postal">
                        {postal.map((line) => <span key={line}>{line}</span>)}
                      </address>
                    </div>
                  )}
                  {addresses.map((extra) => (
                    <div className="uin-address-block" key={extra.id}>
                      {extra.label && <span className="uin-tag">{extra.label}</span>}
                      <address className="uin-ctx-sub uin-postal">
                        {addressLines(extra).map((line) => <span key={line}>{line}</span>)}
                      </address>
                    </div>
                  ))}
                </section>
              )}

              <section className="uin-ctx-block">
                <h3 className="uin-ctx-heading">Marketing emails</h3>
                <p className="uin-ctx-sub">
                  {person.marketingConsent === true
                    ? 'Happy to receive them'
                    : person.marketingConsent === false
                      ? 'Asked not to receive them'
                      : 'Not asked'}
                </p>
                {/* Where the answer came from and when - consent nobody can
                    trace back is consent nobody can show. */}
                {person.marketingConsent !== null && person.marketingConsentAt && (
                  <p className="uin-ctx-sub">
                    {person.marketingConsentSource ?? 'Recorded'}
                    {' · '}
                    {formatInSiteTimezone(person.marketingConsentAt, timezone, {
                      day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
                    })}
                  </p>
                )}
                {canEdit && <MarketingConsentField personId={person.id} consent={person.marketingConsent} />}
              </section>

              {person.notes && (
                <section className="uin-ctx-block">
                  <h3 className="uin-ctx-heading">Notes</h3>
                  <p className="uin-ctx-sub" style={{ whiteSpace: 'pre-wrap' }}>{person.notes}</p>
                </section>
              )}

              <section className="uin-ctx-block">
                <h3 className="uin-ctx-heading">Everything, in order</h3>
                {timeline.length === 0 ? (
                  <p className="uin-ctx-sub">
                    Nothing to show yet. Anything they write, and anything the site sends them, will
                    appear here.
                  </p>
                ) : (
                  <ul className="uin-timeline">
                    {timeline.map((item) =>
                      item.kind === 'thread' ? (
                        <li key={`t:${item.row.id}`} className="uin-timeline-row">
                          <span className="uin-timeline-icon">
                            {item.row.lastDirection === 'out' ? OutboundIcon : InboundIcon}
                          </span>
                          <div className="uin-ctx-main">
                            <Link href={inboxHref(base, params, { id: threadUrlKey(item.row, timezone), person: null })}>
                              {item.row.subject || '(no subject)'}
                            </Link>
                            <span className="uin-tag">{channelLabel(item.row.channel)}</span>
                            {item.row.unread && <span className="uin-tag">Unread</span>}
                          </div>
                          <span className="uin-ctx-sub">
                            {participantLabel(item.row)} &middot; {formatWhen(item.at, now, timezone)}
                          </span>
                        </li>
                      ) : (
                        <li key={`s:${item.row.id}`} className="uin-timeline-row">
                          <span className="uin-timeline-icon">{OutboundIcon}</span>
                          <div className="uin-ctx-main">
                            <span>{item.row.subject}</span>
                            <span className="uin-tag" title="Sent by the site rather than typed by anybody">
                              Sent automatically
                            </span>
                            {item.row.status === 'failed' && (
                              <span className="uin-tag uin-tag-failed">It did not send</span>
                            )}
                            {item.row.status === 'sent' && (
                              <OutboundLogTags row={item.row} now={now} timezone={timezone} />
                            )}
                          </div>
                          <span className="uin-ctx-sub">
                            {item.row.toAddress} &middot; {formatWhen(item.at, now, timezone)}
                          </span>
                        </li>
                      ),
                    )}
                  </ul>
                )}
                {/* A list that simply stopped was a list somebody would have
                    taken for the whole story. */}
                {stopsAt && (
                  <p className="uin-ctx-sub">
                    This list stops at the {stopsAt}. Anything older is still on the site; it is
                    just not on this page.
                  </p>
                )}
                {outbound.length > 0 && (
                  <p className="uin-ctx-sub">
                    Mail the site sent on its own is listed by what it was and when it went. There is
                    no copy of what it said, which is deliberate - a record of every email ever sent
                    would grow until it had to be thrown away.
                  </p>
                )}
              </section>

              {events.length > 0 && (
                <details>
                  <summary className="uin-chip uin-summary">What has been done to this record</summary>
                  <ul className="uin-log">
                    {events.map((event) => (
                      <li key={event.id}>
                        {(event.userId && staffById[event.userId]) || 'Somebody'}{' '}
                        {describeEvent(event)}
                        {' - '}
                        {formatFull(event.createdAt, timezone)}
                      </li>
                    ))}
                  </ul>
                  {events.length >= EVENT_CAP && (
                    <p className="uin-ctx-sub">Only the {EVENT_CAP} most recent are listed.</p>
                  )}
                </details>
              )}
            </div>

            <ContextRail
              adminPath={adminPath}
              threadId={null}
              sections={sections}
              links={links}
              publicUrls={publicUrls}
              // The same permission the conversation rail gets. Being able to
              // see what is attached to somebody and never being able to take
              // any of it off read as a broken button rather than a decision.
              canEditLinks={canEdit}
            />
          </div>
        </div>
      </div>
    </PersonActionsProvider>
  )
}

/**
 * What became of one automatic email, as far as anybody knows: the same few
 * words the labels under a sent reply use. Only ever the strongest one or two -
 * a bounce, a followed link, an open - and for mail sent through an ordinary
 * mail account, what the mail server said and nothing it did not.
 */
function OutboundLogTags({ row, now, timezone }: { row: OutboundLogRow; now: Date; timezone: string }) {
  const seen = row.engagement
  if (seen.bouncedAt) {
    return (
      <span className="uin-tag uin-tag-failed" title={SMTP_VERDICT_EXPLAINED.bounced}>
        It did not arrive
      </span>
    )
  }
  const verdict = row.transport === 'smtp'
    ? smtpDeliveryVerdict({ sentAt: row.sentAt, bouncedAt: null, deferredAt: seen.deferredAt, now })
    : null
  return (
    <>
      {seen.clickedAt && (
        <span
          className="uin-tag uin-tag-done"
          title={`A link in it was first followed ${formatFull(seen.clickedAt, timezone)}. Some office email systems check every link in a message as it arrives, so several at once straight after it landed is more likely their security than them.`}
        >
          Followed a link {formatWhen(seen.clickedAt, now, timezone)}
          {seen.clickCount > 1 ? ` (${seen.clickCount} times)` : ''}
        </span>
      )}
      {seen.openedAt ? (
        <span className="uin-tag uin-tag-done" title={`First opened ${formatFull(seen.openedAt, timezone)}. ${OPEN_CAVEAT}`}>
          Opened {formatWhen(seen.openedAt, now, timezone)}
          {seen.openCount > 1 ? ` (${seen.openCount} times)` : ''}
        </span>
      ) : seen.proxyOpenAt ? (
        <span className="uin-tag" title={`Their email program downloaded the pictures, which it often does before anybody has looked. ${OPEN_CAVEAT}`}>
          Their email app fetched it
        </span>
      ) : verdict && !seen.clickedAt ? (
        <span className="uin-tag" title={SMTP_VERDICT_EXPLAINED[verdict]}>
          {SMTP_VERDICT_LABELS[verdict]}
        </span>
      ) : null}
    </>
  )
}
