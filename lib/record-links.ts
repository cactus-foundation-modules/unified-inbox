// What a record attached to a conversation is called, and where it lives.
//
// Its own file because both halves of the screen need it and they are not the
// same kind of component: the rail on a person's page is rendered on the
// server, and the row under a conversation's actions is a client island with a
// menu in it. A shared function beats the same table written twice and drifting.

import type { RecordLink } from '@/modules/unified-inbox/lib/types'

/** What a kind of record is called in front of somebody who does not build
 *  websites. Only ever the fallback: an adapter that gives a link a label of
 *  its own is the better answer every time, because "Order SO-1042" says more
 *  than "Order". Same shape and the same reason as channelLabel in lib/list.ts,
 *  and here for the same reason: without it a stored link with no label put the
 *  raw kind on the screen, so somebody reading their own inbox was shown
 *  "purchase-order". */
const RECORD_TYPE_LABELS: Record<string, string> = {
  order: 'Order',
  'purchase-order': 'Purchase order',
  quote: 'Quote',
  product: 'Product',
  variation: 'Variation',
  thread: 'Conversation',
}

export function recordLabel(link: RecordLink): string {
  return link.label || RECORD_TYPE_LABELS[link.recordType] || 'Record'
}

/** Where a stored link points, under the admin root. The href is not stored -
 *  it is rebuilt from what the link holds, so a module that changes its own
 *  page addresses does not leave every conversation on the site pointing at a
 *  page that has moved. */
export function recordHref(link: RecordLink): string | null {
  // Another conversation, attached as context (lib/related-threads.ts). Opened
  // on its own rather than in an address, so the screen settles which address
  // to show it in - the reader may be able to open it through a different one
  // from the person who attached it.
  if (link.moduleName === 'unified-inbox' && link.recordType === 'thread') {
    return `inbox?tab=unified-inbox&thread=${encodeURIComponent(link.recordId)}`
  }
  if (link.moduleName === 'shop' && link.recordType === 'order') return `m/shop/orders/${link.recordId}`
  if (link.moduleName === 'purchase-orders' && link.recordType === 'purchase-order') {
    return `m/purchase-orders/orders/${link.recordId}`
  }
  if (link.moduleName === 'quote-for-shop' && link.recordType === 'quote') {
    return `m/quote-for-shop/quotes/${link.recordId}`
  }
  // A variation is a product row of the shop's own - a hidden child of the
  // listing it belongs to - so it opens in the same editor its parent does.
  // Nothing here needs to know how the two are joined, which is exactly as much
  // as this module is allowed to know about variations.
  //
  // Only ever the fallback for a product: recordDestination below sends one to
  // the customer's own page where the shop publishes one, and lands here when
  // it does not - the product has been withdrawn, or the site has no address to
  // hang a link off. The editor is then the right answer, being where somebody
  // would go to find out why there is no page.
  if (link.moduleName === 'shop' && (link.recordType === 'product' || link.recordType === 'variation')) {
    return `m/shop/products/${link.recordId}`
  }
  return null
}

/**
 * The whole address a link on the screen opens: the customer's own page where
 * the record has one, and the record's page under the admin root otherwise.
 *
 * Both halves of the screen call this rather than recordHref, so a product
 * attached to a conversation opens the same page in the rail beside a person as
 * it does on the line under a conversation's subject.
 *
 * `publicUrls` is what publicRecordUrls in ./record-urls.ts worked out on the
 * server, keyed by link id. Empty is a perfectly good answer - a conversation
 * with nothing but orders on it has no public pages to offer.
 */
export function recordDestination(
  link: RecordLink,
  adminPath: string,
  publicUrls: Record<string, string>,
): string | null {
  const published = publicUrls[link.id]
  if (published) return published
  const href = recordHref(link)
  return href ? `/${adminPath}/${href}` : null
}
