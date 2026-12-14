import { renderProductTable, renderProductText } from './render'
import { refKey, slotRefs } from './slots'
import type { ProductChoice } from './types'

/**
 * Where each catalogue item goes in a piece of writing, rendered.
 *
 * A product the writing has a slot for is rendered on its own and dropped into
 * that slot; one with no slot - a draft written before the catalogue went into
 * the writing box, or a caller that only sent references - runs on under the
 * writing the way it always did.
 *
 * Shared by the send (lib/send.ts) and by the preview of a colleague's draft
 * (lib/draft-preview.ts), so a draft read before it goes looks like the email
 * that will leave. Pure: the choices are already resolved against the shop.
 */
export function placeProducts(
  bodyHtml: string,
  choices: readonly ProductChoice[],
): {
  placed: Map<string, { html: string; text: string }>
  trailing: { html: string; text: string } | null
} {
  const slotted = new Set(slotRefs(bodyHtml).map(refKey))
  const placed = new Map<string, { html: string; text: string }>()
  const trailing: ProductChoice[] = []
  for (const choice of choices) {
    if (slotted.has(refKey(choice))) {
      placed.set(refKey(choice), {
        html: renderProductTable([choice], { inline: true }),
        text: renderProductText([choice]),
      })
    } else {
      trailing.push(choice)
    }
  }
  return {
    placed,
    trailing: trailing.length > 0
      ? { html: renderProductTable(trailing), text: renderProductText(trailing) }
      : null,
  }
}
