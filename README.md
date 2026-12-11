<p align="center">
  <img src="module-art.webp" alt="Unified Inbox" width="640" />
</p>

# Unified Inbox

Every conversation with every customer and supplier in one place: email, live
chat, contact form enquiries, calls, texts and WhatsApp, with the site's own
records sitting beside them. One screen instead of five, and a shared history
instead of whatever happens to be on somebody's phone.

Each of those arrives from a module that owns it, and each gets its own entry
down the left. A module may publish more than one - the telephony module
publishes the phone and WhatsApp separately, because they are two different
things to the person answering them - and any of them can be switched off the
list in Settings without anything stopping being collected.

It is not a CRM. There are no pipelines, no deals and no lead scoring. People
exist here for one reason only: so two emails, a live chat and a phone call from
the same human collapse into one story.

## What is in this version

- **Mail accounts.** Point it at the mailbox you already use, with a Test
  connection button that opens it, lists your folders and says in plain English
  what went wrong when it cannot.
- **Inboxes.** The addresses people write to. One mail account can serve several
  of them, each with its own name on the replies, its own signature and its own
  staff. Each one is either **shared** - the business's, read by the team - or
  **individual**, one colleague's own post.
- **Signatures.** One per inbox, written whichever way suits: typed as rich
  text, pasted as the markup your organisation already uses, or built out of the
  same blocks your site's emails are built from. Fill-in tags for the address,
  its name and the name replies go out under, and a preview before you save.
- **Who can read what.** A shared inbox with nobody named on it is open to
  everybody who can see the hub. Name one person and it becomes theirs alone,
  which is how the accounts address stays away from the rest of the team. A
  individual inbox goes further: it belongs to one named colleague and nobody else
  opens it, an administrator included. They keep the configuration - its name,
  its folder, whose it is, whether it exists at all - and lose the reading, which
  is the only version of that promise worth making. Nothing is converted by an
  update: every address on an existing site stays shared until somebody says
  otherwise.
- **Copied in means copied in.** A customer's email to one address with a
  colleague copied in shows in both of their tabs as one conversation - one
  unread mark, one reply - rather than only in whichever address came first.
- **Their own post, on their own desk.** Anything arriving at an address that
  belongs to one colleague is handed to that colleague as it lands, and so is
  anything they send from it, so it stops counting as work nobody has picked up
  when nobody else could pick it up anyway. Shared addresses are left alone, a
  conversation somebody already has is never taken off them, and there is a tick
  to switch the whole thing off.
- **Everything of yours in one place.** Opening the hub lands you on whatever
  you keep at the top of your rail - your own inbox until you drag something
  else above it - and your own inbox is where everything handed to you shows up - even
  when it arrived at a shared address. There is no separate "assigned to me"
  list to remember to check, because a list you have to remember to check is a
  list that goes unchecked. The handful of places at the top of the rail -
  your address, All, Mentioned, Drafts, Scheduled, Sent - can be dragged into
  whatever order suits how you work, and that order is yours alone: nobody
  else's screen moves. **Spam** and **Bin** sit behind a **More** button
  underneath, because they are the two nobody opens on purpose; the button says
  how much is waiting in them, and standing in either one leaves it showing.
- **Collecting the post.** Mail is gathered on the site's own schedule, from the
  inbox and the folders you file things into, so a message read on a phone is
  still here.
- **A nudge when post arrives.** The first time somebody opens the hub they are
  offered browser notifications for everything they can read - their own
  address, the shared ones they are on and colleagues' they have been let into -
  and the bell at the foot of the rail turns them on and off after that. They
  come through the browser's own push service, so they arrive with the tab
  closed, on a Mac and on an iPhone or iPad from the Home Screen app, with the
  site's own icon on them. A browser without push falls back to asking from an
  open tab.
- **On a phone or a tablet.** The same mail program, one pane at a time: the
  rail becomes a bar along the top that says where you are, and pressing it
  slides the whole list of places in from the left. Dialogs and menus come up
  from the bottom edge, and everything is sized for a finger. The page holds
  still rather than zooming in when you tap into a box, and you can always
  pinch back out if you need to.
- **One message, full screen.** The dots on any message, on any screen, offer
  **Open full screen**, which gives that one message the whole window - a
  message narrower than the window sits in the middle of it.
- **Reading and replying.** One screen: your addresses along the top as tabs,
  where each conversation stands underneath them - open, snoozed, done or the
  lot - the conversations below, and whichever one you have open beside them.
  Reply, reply to everybody, forward, or leave a note only your colleagues see.
  Reply to something you sent and it goes to whoever you sent it to, not back
  to you. The arrow you press is the message you answer: a reply written against the
  fourth message of nine quotes that fourth message and threads against it,
  rather than quoting whatever happens to be at the bottom, and a draft
  remembers which one it was answering. **Show the earlier messages** under the
  writing box opens what will be quoted, in full, before it goes.
  A brand new message opens in a box over the top, so the list stays where it
  was. A conversation read the ordinary way round - oldest first - opens on
  what was last said rather than at the beginning, so a thread with forty
  messages in it does not have to be scrolled through to reach the one that has
  just arrived.
- **A queue on a shared address.** An address the whole team reads gets one
  more tab in front of the rest: **Unassigned** - the open conversations nobody
  has picked up yet. Take one and it leaves the tab, which is the point of it:
  the morning is finished when that number is gone. It is only offered on a
  shared address. Somebody's own inbox is on their desk by definition, and
  across every address at once "has anybody taken this" is a question with no
  one team behind it.
- **A reply on another channel goes back the way it came.** A WhatsApp message,
  a text, a live chat or an enquiry is answered down the channel it arrived on,
  so the writing box on one of those does not ask who it is going to - it says
  so, above the words. No To, Cc, Bcc or Subject line, no paperclip, and no
  Forward, because there is nowhere to forward one to. Email keeps the whole
  box, unchanged.
- **Emphasis, where the channel has emphasis.** The strip is seven buttons on
  an email: bold, italic, strikethrough, a colour, a link and the two kinds of
  list. WhatsApp has three of those and writes them with a marker rather than a
  tag - bold is `*like this*`, italic `_like this_`, strikethrough
  `~like this~` - so a WhatsApp reply gets those three and no others, and what
  you type in bold arrives in bold. A
  channel declares its own markers on its provider (`capabilities.textStyles`),
  and that one declaration decides both which buttons appear and what the words
  are wrapped in on the way out, so a button on that strip can never be one
  whose work is quietly thrown away. A channel that declares nothing takes
  plain words and gets no strip at all.
- **Several at once.** Click a conversation to read it, then hold shift and
  click one further down: everything between the two is picked, and the bar
  above the list marks the lot as done, read or unread, or puts them back.
  Cmd-click - ctrl on Windows - picks out odd ones anywhere in the list, and
  there is a box above it for the whole screenful. No tick box sitting in front
  of every row for the two mornings a week anybody wants one.
  Two or more picked and the reading pane shows the pile instead of whatever was
  open: the one picked last on top, with its newest message in full, and the
  edges of the rest underneath - press one to bring it forward, **Open** to read
  the top one, Escape or the cross to put the pile down. Pick down to one and it
  simply opens, so a tick and an open conversation never disagree.
- **The bin.** A waste basket at the top of every conversation, and a **Delete**
  button on the bar when several are picked. It works the way the junk sign
  beside it works, which is to say it is yours: what you delete leaves your
  lists and changes nothing at all on a colleague's screen. A conversation
  deleted out of somebody's own address goes into **their** bin rather than
  yours, so covering their post while they are away cannot fill your own bin
  with a fortnight of theirs - and their bin hangs under their name on the rail,
  which is how a mis-click while covering gets put back. Nothing is destroyed by
  being deleted, and nothing empties itself after thirty days: the bin holds
  what you put in it until somebody presses **Empty bin**, in the head of the
  folder, and answers the question it puts up. That press is the one thing on
  the screen that genuinely throws something away - it takes the conversations
  away from everybody who could see them, there is no way back, and it takes the
  permission that looks after the site rather than the one that reads it.
  Somebody writing on a deleted conversation brings it back out of every bin,
  unread, so a reply can never be emptied away before anybody has read it.
  **Nothing is ever deleted from your mail account.** Whatever arrived by email
  is still sitting in the mailbox it arrived in; this only clears what is held
  here. And an emptied bin stays empty: a chat, an enquiry, a call or a text is
  a copy of something the module that owns it still holds, so what was thrown
  away is written down as thrown away and the next collection walks past it
  rather than fetching it back. If the customer writes on that chat again it
  comes back with what they have just said, and not with the history that was
  destroyed.
- **Merging conversations.** One conversation sometimes arrives as two - a
  different address on Thursday, a subject line somebody edited, a colleague
  forwarding it in. Pick them and press Merge, and everything folds into the one
  that started it, in date order, under the subject people recognise. Nothing is
  thrown away and it can be separated out again afterwards. Merging across two
  of your addresses is allowed and is the point of it - a conversation between
  four people spanning two inboxes becomes one - and it lets everybody on either
  address read the whole of it, which the confirmation says in as many words
  before it happens. It stays merged when somebody replies. Where the
  conversations have different subject lines, the confirmation lists them and
  you pick the one the merged conversation keeps; separating out the one whose
  subject you picked puts the old subject back.
- **Renaming a conversation.** Click the subject at the head of a conversation
  and type a better one; Enter keeps it, Escape leaves it as it was. Only the
  name people here read changes - the customer's next reply still carries the
  old subject and still lands in the right place - and texts, calls and chats
  keep their new name when they are collected again.
- **Tidying up one message.** The dots beside a message hold two entries for
  the times threading has guessed wrong, and both ask before they do anything.
  **Move to its own conversation** takes one message out and starts a fresh
  conversation with it - for the stray that got glued on because two customers
  both wrote "Re: Quote" - and if that turns out to be wrong, merge the two back
  together. **Delete this message** throws one message away and leaves the rest
  of the conversation exactly as it was. It goes for everybody who can see the
  address and it does not come back on the next collection, which is why both
  take the same permission as merging rather than the everyday one. Nothing is
  deleted from your mail account, and a message another part of the site owns -
  a chat, an enquiry, a call - can be deleted but not moved, because the part
  that owns it decides what is in its conversations.
- **A discussion, a call or a text.** The arrow beside the write button opens
  the three things that are not an email. A **discussion** is a conversation
  with your colleagues - the box opens on the To line, and it lands in your own
  address and in the address of everybody you put it to, as one conversation
  rather than a copy each. Subject, message, and nothing on it is ever sent
  anywhere, so there is no Reply on it, only the note box. A **call** rings your phone first, then theirs, out of one of the site's
  own numbers. A **text** goes to a mobile. The last two need something on the
  site that makes calls and sends texts - the Twilio module today - and neither
  is offered when there is not one. Neither is written down here either: the
  part of the site that placed the call files it back as a phone conversation,
  which is one record rather than two disagreeing ones.
- **Asking a colleague.** Tag somebody in an internal note - the @ button on
  the note line at the foot of a conversation - and it lands on their own
  **Mentioned** list. Theirs alone: they can set it
  aside until Thursday, mark it done and open it again, and none of that touches
  where the conversation itself stands, so three people asked about one order do
  not close it from under each other. Being asked also lets them read that one
  conversation whether or not the address it sits in was ever shared with them -
  one conversation, not the address, and reading rather than answering.
- **Sent.** One row per message that has left, newest first, with who it went
  to, which address it left as, and what became of it where the site is
  watching. Opening one opens the conversation it belongs to. Two folders, and
  the difference is whose. **Sent** at the top of the rail is *yours*: what you
  have sent, from your own address and from every shared one you write from, and
  nothing a colleague wrote. Every shared address has its own **Sent** hanging
  under it - hover the name and the coloured dot turns into an arrow - and that
  one is the address's: everything that has left sales@, whoever wrote it,
  including the mail the site sends on its own. Colleagues' addresses open out
  the same way, into their Sent, their Mentioned and their bin.
- **Drafts.** Save a half-written reply, or a message you have not finished
  starting, and it waits under the **Drafts** tab until you come back to it.
  Your own only: a shared address does not mean a shared notepad, and nobody
  else can read, finish or throw away what you have started - not even somebody
  who can send as the same address. A reply goes back under its conversation
  with the words still in the box; a new message opens where you left it.
  Sending one clears it away, and setting a time on one moves it next door to
  **Scheduled**. The tab is only there while there is something in
  it - save nothing and there is nothing to see, so the folder appears the
  moment you put something down and goes again once the last one has left.
  Covering a colleague's address and left something half-written on it? It shows
  as **Your drafts** under their name in the rail, on the same terms and named
  that way on purpose: it is your writing on their address, and theirs is still
  nobody's to read but theirs.
- **Writing one.** Both boxes - the reply under a conversation and the new
  message over the list - open on who it is going to, in a box you can change
  rather than a sentence you cannot. **Cc**, **Bcc** and **Subject** are links
  at the end of that line, each opening its own when it is wanted, and a reply's
  subject opens on what it would have said. A blind copy is its own list the
  whole way to the mail server, which is the only version of that promise worth
  making. The reply box also pops out into a window of its own for the reply
  that turns out to be a letter - the same box, moved, with nothing lost either
  way.
- **Enough formatting to write an email in.** Bold, italic, a colour, a link and
  the two kinds of list, on a strip above the words. No typefaces, no sizes, no
  alignment: those are how an email comes to look assembled rather than written,
  and half of them are rendered differently by every inbox they land in. Pasting
  brings the words and leaves the layout, the fonts and the tracking pixels
  behind.
- **Photos in the writing.** The picture button on the strip, or a pasted
  screenshot, puts a photo where the cursor is. Click it to pick Small, Medium,
  Large or Wide, drag its corner to any size between, and set it left, middle
  or right. Big phone photos are scaled down in the browser first. The photo is
  hosted in the site's storage like a product photo, and kept for good once
  the message has gone. Email only: not on notes, not on word-only channels.
- **Send it later, and chase it up.** A message written at half past eleven at
  night can be set to go out at nine in the morning - off the alarm clock under
  the box, which offers the same times, in the same words, as the clock beside Done that
  puts a conversation to sleep. It can carry a follow-up with it: once it has
  gone, the conversation goes quiet until whenever you said and comes back if
  nobody has answered. A reply cancels the chase on its own, so you only see it
  when there was nothing to see. And if the conversation moves on before it
  leaves - they write, on it or anywhere else, or a colleague answers them
  first - the message is cancelled and kept as a draft rather than sent, on
  email, chat, WhatsApp and texts alike. The conversation says so in a line
  just above whatever overtook it, with a link to what was waiting.
- **A picked time is not lost.** Choosing a time off the alarm clock and then
  clicking away, or closing the box, sets it going rather than quietly handing
  you back an ordinary draft - closing says so first, naming the time.
- **Scheduled.** What you have set going waits under **Scheduled**, its own row
  beside Drafts, soonest first - Drafts is what you have not finished, this is
  what is going out without you. Nothing is settled until it leaves: open one
  and you can correct the writing and keep the time, move it to another time,
  send it on the spot, or cancel the timer and have an ordinary draft back. Only
  there while there is something in it, and yours alone like a draft. One whose
  send was refused goes back under Drafts with the reason on it.
- **Send it and put it to bed.** **Send & snooze** sends the message and puts
  the conversation to sleep in one press, and **Send later & snooze** does both
  to a message that has not gone yet. Their reply wakes it either way, so you
  only see it again if nobody answered.
- **Getting through it.** Hand a conversation to somebody, set it to come back
  later, mark it done, and search everything you are allowed to see. Both of
  those are bets on silence - "nothing until Thursday" and "nothing more at
  all" - so anybody breaking the silence settles the bet. A reply from the
  customer, or a colleague answering them from their own phone, puts the
  conversation straight back under **Open**, whether it was asleep until
  Thursday or marked done a fortnight ago. Done matters most: a snoozed
  conversation comes back on its own eventually, and a finished one never does,
  so a reply to something you had put away used to sit unread at the top of a
  tab nobody opens. An out-of-office or a bounce is the mail system talking
  rather than a person, and leaves it where it was - which is what stops a
  mailing list dragging a finished conversation back every week. Your own reply,
  sent from here, does the same.
- **What happened to it, said in it.** Snoozed, back from a snooze (and why),
  done, opened again, binned, junked, a scheduled reply cancelled because
  somebody replied first or refused when its time came, handed on, moved,
  merged: each is a small line in the conversation between the messages it
  happened between, and one caused by a message sits directly above it. Bin and
  junk lines say whose, since those are one person's. An undo takes its line
  back out rather than adding its opposite.
- **Finding something.** Two boxes for two jobs. The one in the head of the list
  makes what is in front of you shorter. The magnifier at the top of the rail -
  **Ctrl K**, or **Cmd K** on a Mac - looks everywhere you can read at any
  status, narrowed by who it is from, who it went to, the subject, whether
  anything is attached and between two dates, and it searches the address book
  from the same box. It forgives half a word and a word spelt wrong, but never
  guesses at a number. An address, half of one, a bare domain (`acme.co.uk`)
  or just the company's name (`acme`) finds every conversation it is on, and
  so does a contact's name or a phone number typed any way at all. Pressing Search lands on a screen of its own: the box
  across the top of the results and the conversation both, every cut laid out
  underneath it to change on the spot, and a cross that puts you back on the
  list when you are done.
- **Pictures stay off** until you ask for them, and when you do they are fetched
  by the site rather than by your browser, so a sender learns nothing about you.
  Pictures the message BROUGHT WITH IT - a signature logo, a pasted screenshot -
  are shown straight away, because there is nothing to fetch and no sender to
  learn anything.
- **Settings** for how far back to go when starting out, how long to keep
  things, and what to do about attachments.
- **Sending another module's post from one of your inboxes.** Purchase Orders'
  settings and the shop's Notifications settings each carry a box asking which
  inbox that module's automatic email goes out as, so a supplier answering a
  purchase order or a customer answering an order confirmation lands with the
  people who deal with it. Contributed through core's
  `core.outbound-email-identity` point and a hosted settings panel in each of
  those tabs - neither module gains a table, a column or a line of UI of its own,
  and both go straight back to the site's usual address if this module is
  removed.

- **Contacts.** An address book, under its own tab beside the post. Everybody
  who writes in appears in it on their own; you can also add somebody yourself,
  which is the only way the haulier who never emails is ever going to be in
  there. Each card holds a first and last name, a job title, the organisation
  they work for, as many addresses and numbers as they actually use, a website,
  a postal address and a note. Organisations get a card of their own with the
  same details, and a mail domain, so the next person who writes in from that
  company joins them automatically.
- **Categories.** The labels you file contacts under - Supplier, Trade
  customer, Haulier, whatever suits. Tick them on a contact's card, or type a
  new one there and then; the row of them above the list narrows it to one in a
  press. A contact can be in several at once, because a contact often is
  several things at once. Renaming and removing them is under **Settings ->
  Unified Inbox -> People**, and removing one keeps everybody who was in it -
  they simply stop showing the label. It is not a pipeline: nothing moves
  between them on its own and nothing else on the site reads them. The one
  label anything puts on for you is **Customers**, and only where the shop is
  installed - see below.
- **Shop customers, filed for you.** Where the shop is installed too, somebody
  who places an order becomes a contact: their name, email address, phone
  number, company and billing address as they gave them at the checkout, filed
  under a **Customers** category that is made the first time it is needed.
  Somebody already here - because they emailed first, or bought before - is
  filled in rather than copied: a blank box gets the order's answer, anything
  already written stays exactly as it is, and they gain the Customers label
  without losing any other. An order waiting on a bank transfer adds its
  customer the moment it is placed rather than whenever the money lands, and a
  colleague testing the checkout from a work address is never added. On unless you switch it off, under
  **Settings -> Unified Inbox -> People**. Nothing about the shop changes; this
  module listens for the shop's own "order paid" and "order placed, awaiting
  payment" news and does the rest.
- **Bringing an address book in.** Point it at a CSV out of Outlook, Google
  Contacts, a spreadsheet or whatever the contacts are in now, and it shows you
  each column with its best guess at what it is - change any of them, leave out
  the ones you do not want, look at the first few rows as they would be saved,
  and bring them in. A category column is understood - several to a cell, split
  on commas or semicolons - and there is a box for putting everybody in the file
  in one category besides, for when what they have in common is the file rather
  than anything written in it. Somebody already here is left exactly as they are
  unless you say otherwise, an address that belongs to somebody else stays with
  them, one company named a thousand times over is one organisation rather than
  a thousand, and an import only ever adds a label - it never takes one off. The
  file is read on your own computer and never uploaded.

Live chat, contact form enquiries, calls and texts join the same screen in the
versions after this one, along with the panel of your own records beside each
conversation.

## Spelling and grammar check before an email goes

When the **AI** module is installed and has a writing provider key, pressing
Send on an email in the inbox first has the AI read it over for spelling and
grammar. It covers new messages, replies, forwards and "Send later". A small
window says it is checking, and if it finds nothing the email goes straight out
with no extra click. If it does find something, the window lists each change -
the words as written, struck through, then the suggested ones and a short
reason - with a tick box on each. Apply and send puts the ticked ones into the
email first; Send as written leaves it alone; Back to editing leaves it exactly
as it was.

- **The subject is checked too** wherever you can see and change it (a new message, or a reply once its Subject line is open); ticked corrections go into the subject as well as the writing, and are marked "Subject" in the list.
- **Forgotten attachments.** If the email talks about an attachment ("see attached", "I am enclosing") and nothing is attached, the window warns you first, even when the AI found nothing to correct: the choices are then Send anyway or Back to editing. A plain check in the inbox backs the AI up, so this works with an older AI module too. Forwards are not warned, as the original's files go along.
- **Email only.** Notes, live chat, texts, WhatsApp and conversations another
  module looks after are never checked, and neither is the signature or the
  earlier messages quoted underneath: only what you typed.
- **Switched on and off in the AI module's settings**, where the instructions it
  follows (for instance which spelling to use) can be edited too. With the AI
  module missing, or the check switched off, Send behaves exactly as it always
  did, with no window and no wait.
- **It never stops an email going.** If the check fails or takes more than about
  twenty-five seconds, the window says so in plain words and offers Send anyway
  or Back to editing. Nothing you wrote is changed unless you press Apply.
  When the failure is the sort that clears up on its own (the AI busy or down,
  too slow, the connection dropping), it has another go by itself while you
  watch - up to eight tries over about a minute and a quarter - with Send anyway
  there the whole time. If it still fails, it stops and offers Try again.

## Setting it up

1. Install the module. It needs `ENCRYPTION_KEY` set on the site, because that
   is what keeps the mailbox password safe.
2. Go to **Settings > Unified Inbox** and add your mail account. For iCloud,
   Google or Outlook you need an app password rather than the one you log in
   with.
3. Press **Test connection**. It will tell you what your folders are called.
4. Add an inbox for each address people write to, and tick one of them as the
   catch-all so nothing goes missing.

Mail is collected on a schedule rather than the moment it arrives: about once an
hour on a paid hosting plan, and once a day on the free one - unless your mail
provider can say when something has arrived (below).

### Collecting mail the moment it arrives (Zoho Mail)

Edit the mail account and tick **Check when my mail provider says new mail has
arrived, not on the hour**, then save. The account shows an address to give your
provider. In Zoho Mail, signed in as that account: Settings, Integrations,
Developer Space, Outgoing Webhooks, **Add new configuration**, paste the address
in as the webhook URL, choose Mail and set the condition to cover all mail.
**Limited Data List** is fine: the request is only a nudge, and the mail is still
read from the mailbox exactly as a scheduled check reads it.

From then on:

- the hourly job and the admin page's own timer leave that account alone, and
  it is opened when Zoho rings, or when somebody presses **Check now**;
- a check that is already running when Zoho rings goes back round the folders,
  so mail that lands mid-check is not left for later;
- as a safety net the account is still checked if nothing has opened it for six
  hours - Zoho switches a webhook off by itself if the address stops answering,
  and does not say so. The account's row shows when Zoho last rang.

Zoho signs every request. Its first one carries the signing key, which is kept
(encrypted) and every request after that must match it. Keep the address to
yourself: it is what lets a request in at all. Anything else that can POST to
an address when mail lands works the same way, held to the address alone.

## Permissions

| Key | What it allows |
|---|---|
| `unifiedinbox.view` | Read the conversations in the inboxes shared with you |
| `unifiedinbox.reply` | Reply to them, add or correct a contact, and make a category |
| `unifiedinbox.manage` | Set up mail accounts, inboxes and who can read them, import an address book, remove an organisation, rename or remove a category |

## Telling something else when the post arrives

Each inbox can notify a web address whenever a message lands - handy for setting
something else going on its own. Set them up under **Settings -> Unified Inbox**.

Either the details of the message that arrived, or a fixed message of your own
every time, for an address that expects its own wording. What the message
actually said is only included if you tick the box for it: a web address you
notify is a copy of your post going somewhere else.

If the other end expects a signing password, put it in and every note is stamped
with it, so it can tell the message really came from your site. Extra headers go
in the same place, for an address that wants a key.

Notes go out on the same schedule as the mail check rather than the instant a
message lands (on an account its provider rings for, that is the instant it
lands), and an address that does not answer is tried again a few times
over the next twelve hours before it is left alone.

## Tables

All prefixed `uin_`. Nothing outside this module is altered, and nothing here
points at another module's tables with a foreign key, so any module can be
removed without taking the inbox down with it.

`uin_provider_deleted` is the one worth knowing about: one row per conversation
from another channel that has been destroyed, holding that channel's own id for
it and the date of the newest message it held. No name, no address and not a
word anybody wrote, which is what lets it outlive an erasure without keeping the
thing that was erased.

`uin_message_deleted` is the same idea one size down: one row per single message
somebody has thrown away, holding nothing but where it came from and its own
identity. Both exist for the same reason - collecting the post is a question
asked over and over, and without a line drawn somewhere the answer keeps putting
back what somebody has just deleted.

`uin_push_subscriptions` is one row per browser that has said yes to nudges:
the address its push service gave it and the key the nudge is sealed with, so
Apple, Google or Mozilla carry a subject line they cannot read. The site's own
signing pair for those services sits in `uin_settings`, its private half
encrypted with `ENCRYPTION_KEY`. `uin_push_nudged` is a two-day ledger of which
incoming messages a nudge has already gone out about, which is what keeps one
message to one nudge when two mail checks finish at the same moment.
