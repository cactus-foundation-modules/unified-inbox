import { assembleBody } from './compose'
import { resolveProducts } from './products'
import { placeProducts } from './products/place'
import { plainTextToHtml } from './scheduled'
import type { Draft } from './types'

// A colleague's draft, as the email it would become - for reading it, never for
// sending it.
//
// The writing is markup with the catalogue slotted into it, and a product
// slotted in is only a placeholder until the send renders it. Shown as words,
// a quoted desk came out as one long run-on line of name, option, delivery and
// price; shown this way it is the same card the customer would get. Built by
// the same two steps the send takes - lib/products/place.ts, then assembleBody,
// which sanitises the typed half - and read today, the way a scheduled send
// reads the catalogue as it leaves.
//
// No signature and no quoted message: they are added as the email leaves, they
// are not what the author wrote, and the conversation it answers is on the
// screen anyway. The markup goes to the browser only through the sealed frame
// every email is shown in (app/api/drafts/[id]/body).

/** The draft's writing as an email body, products rendered in place. */
export async function draftPreviewHtml(draft: Pick<Draft, 'body' | 'bodyFormat' | 'products'>): Promise<string> {
  const bodyHtml = draft.bodyFormat === 'html' ? draft.body : plainTextToHtml(draft.body)
  const products = await resolveProducts(draft.products)
  return assembleBody({
    bodyHtml,
    products: placeProducts(bodyHtml, products.map((p) => p.choice)),
    signature: null,
    quoted: null,
  }).html
}
