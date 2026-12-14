'use client'

import { useEffect } from 'react'

// Puts the open conversation's readable address in the address bar.
//
// A conversation's address is its subject and the moment it began (threadUrlKey
// in lib/list.ts). Every link this screen draws itself is already written that
// way, but plenty of ways in are not: a notification sent last month, a
// colleague's pasted link, a rule's "Open" button, a record on another module's
// page - all of them carry the bare id, and all of them still open. Once one has
// opened, this swaps the id in the address bar for the readable form, so what
// somebody copies out of it next is the readable one.
//
// Replaced rather than pushed: it is the same page, and a Back button that
// steps from the readable address to the ugly one would be a Back button that
// appears to do nothing.

export function ThreadAddress({ urlKey }: { urlKey: string }) {
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('thread') === urlKey && !url.searchParams.has('id')) return
    url.searchParams.delete('id')
    url.searchParams.set('thread', urlKey)
    window.history.replaceState(null, '', `${url.pathname}?${url.searchParams.toString()}${url.hash}`)
  }, [urlKey])
  return null
}
