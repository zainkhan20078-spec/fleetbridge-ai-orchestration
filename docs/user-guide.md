# User guide

For dispatchers and office staff who use the console.

- [Sign in](#sign-in)
- [Overview](#overview)
- [Read, approve and reject drafts](#read-approve-and-reject-drafts)
- [Search and filters](#search-and-filters)
- [Command menu and keyboard keys](#command-menu-and-keyboard-keys)
- [Sample events](#sample-events)
- [Overdue invoices](#overdue-invoices)
- [Events and replay](#events-and-replay)
- [Workflows and daily audit](#workflows-and-daily-audit)
- [Knowledge and restoring a version](#knowledge-and-restoring-a-version)
- [Mobile use](#mobile-use)

To follow along without a database or keys, start the demo as described in [Try it](../README.md#try-it). The pictures show sample data. The demo has no password and listens on all network interfaces; to keep it on your own computer, run `npm run demo -- -H 127.0.0.1`.

The sidebar lists what is connected. **Simulated** next to Claude, Gmail, Google Sheets or Slack means nothing is sent to that service. **Signed webhooks** shows whether incoming events must be signed.

## Sign in

Use this when the console asks for a password. It asks only when the administrator has set one.

1. Open the console. You are taken to **Sign in**.
2. Type the password in **Password**.
3. Choose **Sign in**.

![The sign-in card](media/login.png)

You arrive at the page you asked for. A session lasts 12 hours. To leave sooner, choose **Sign out** at the bottom of the sidebar.

If it goes wrong:

- **That password is not correct.** Try again. There is one password for everyone; ask whoever runs the console.
- **Too many failed sign-ins. Try again later.** Five wrong attempts from one address, or 50 from all addresses, block sign-in for up to 15 minutes. Restarting the server clears the count.
- A message about `CONSOLE_PASSWORD` means the server is in production without a password. See [deployment](deployment.md#required-secrets).

## Overview

Use this as the first page of a shift.

1. Choose **Overview** in the sidebar.
2. Look at the green area. It says how many drafts need your decision and shows up to three of them, oldest first. **Read and decide** opens one; **See all drafts** opens the rest.
3. Read the figures: **Events** and **Failed events** cover the last 24 hours, **Escalated invoices** and **Outstanding balance** are current, and **Revenue from completed shifts** covers every shift on record.
4. **Latest events** lists what arrived, and **Overdue invoices** lists up to five accounts that owe money.

A card says **Check the fare** or **Check before you approve** when its draft needs a look. A letter that states no fare says **Fare to confirm** instead of an amount.

![Overview](media/overview.png)

An amber panel headed **A connection needs attention** appears when the last call to Claude, Gmail, Google Sheets or Slack in the past 24 hours failed. Each line names the service, says what to do and since when, with **Open run**. Slack has a line for **invoice alerts** and one for the **daily audit**, because each can have its own webhook. The service reads **Problem** in the sidebar. Both clear at the next call that works.

An amber panel headed **Already approved, now out of date** appears under the green area when something has happened since you approved a letter. Each line says **Trip cancelled**, **Invoice paid** or **Balance changed**, with **Open letter**. The same label is on the row under **Drafts > Approved**. A cancelled trip stays listed until its pickup time has passed; the other two are listed for letters approved in the last 7 days. The panel is hidden when there is nothing to list.

The buttons at the top right are **Check overdue invoices** and **Run daily audit**.

If it goes wrong:

- **Nothing is waiting for you** means there is no undecided draft. On a new demo, deliver a [sample event](#sample-events).
- **This page could not load** means the console could not read its database. Choose **Try again**; if it persists, the administrator should check `/api/health`.

## Read, approve and reject drafts

Use this to check each letter before it goes to a customer.

1. Choose **Drafts**. The **Waiting** tab opens when something is waiting.
2. Choose a draft in the list. **Waiting** lists the oldest first; the other tabs list the newest first. Each booking draft is marked **Quote** or **Booking request**, and one that needs a look is marked in amber. The letter shows **To**, **Subject** and the message.
3. Under **Your decision**, read the checks. **Fare matches**, in a plain box, means the dispatch fare is within 5% of the calculated fare and nothing was flagged. An amber box lists one problem per line. It is headed **Check the fare** when only the fare is in question, and **Check before you approve** otherwise. Notes for information, such as the terms of a corporate account, are written below it and need no action. Anything further the writer noticed is listed under **Claude also noted**, in plain text; it does not mark the draft.
4. To approve, add a **Note** if you want one and choose **Approve draft**.
5. To reject, write what needs to change in **Note**, then choose **Reject draft**.

No letter is a confirmation. A quote says that no booking has been made, and a booking request says it is not confirmed until your reservations team writes to the customer. Send that confirmation yourself.

The console knows the Las Vegas valley. For an address outside it, or one it does not recognize, the letter names the vehicle but states no fare, and the draft says which address to check. It does the same for a trip charged by mileage between two different areas, because it has no distance between them.

![A draft and its decision panel](media/drafts.png)

![Rejecting a draft with a note](media/reject.gif)

The panel changes to **Approved** or **Rejected** with the time and your note, and the draft moves to that tab.

Approving records your decision. It does not send the email. Open the draft in Gmail and send it from there; **Open Gmail drafts** appears when the draft really is in a mailbox. A rejected draft stays in Gmail until you delete it. The console cannot edit a draft, so change the text in Gmail.

A letter with a fare states the one the console calculated. If dispatch quoted a different figure, settle which is right before you send.

When a trip is cancelled, its waiting letter is **Closed automatically**. If the letter was already approved, the draft says **This trip was cancelled after the letter was approved. If the letter was sent, tell the customer.** A booking that arrives for a reference already cancelled is marked for checking, and **Operations** shows it as **Cancelled earlier**.

An approved reminder can be overtaken too. It then says **This invoice was paid after the letter was approved. Do not send the letter.** or gives the new balance and says **Do not send it as it is.**

Under **Operations**, **Dispatch fare** is the figure your booking system sent, or **None sent**. Upcoming pickups are listed first, soonest first.

**How this was made** shows the delivery mode, model, references and ids, with a link to the run.

If it goes wrong:

- **Add a note saying what needs to change, then reject the draft.** The note is required for a rejection.
- **Someone else already decided on this draft.** Their decision is now on the page. A draft can be decided once. A note you typed is shown with the message until you leave the draft, so you can copy it.
- **The decision was not saved.** Check your connection and choose the button again.

## Search and filters

Use this to find one draft or event.

For drafts:

1. Choose **Drafts**.
2. Pick a tab: **Waiting**, **Approved**, **Rejected**, **Slack messages**, **Sheets rows** or **All**. Each shows a count.
3. Type a name, invoice number or other words in **Search drafts** and choose **Search**.

For events:

1. Choose **Events**.
2. Fill in **Search** (a name, id or error text), **Status** and **Type**.
3. Choose **Apply filters**. **Clear** removes them.

![Searching drafts and filtering events](media/search.gif)

The list shows only the matches, and the address bar holds the filters, so you can bookmark or share the view. Search is not case-sensitive. The draft list shows up to 200 items and the event list the newest 100.

If it goes wrong:

- **Nothing matches that search** or **No events match**: shorten the words, pick the **All** tab or choose **Clear**.

## Command menu and keyboard keys

Use this to move around without the mouse.

1. Press **Ctrl+K** (**Cmd+K** on a Mac), or choose **Search or jump to** in the sidebar.
2. Type part of a page name, action or passenger name.
3. Move with the up and down arrows and press **Enter**.

![The command menu](media/command-menu.gif)

The menu has three groups: **Go to** (every page), **Actions** (**Run daily audit**, **Check overdue invoices** and, where samples are allowed, **Deliver a sample booking**) and **Drafts waiting**. The result of an action is written at the bottom of the menu. **Check overdue invoices** warns first; press **Enter** again to continue.

| Key | Effect |
| --- | --- |
| Ctrl+K or Cmd+K | Open or close the menu |
| Up, Down | Move through the results |
| Enter | Choose |
| Escape | Close and return to where you were |
| Tab, Shift+Tab | Move between controls on any page |

If it goes wrong:

- **Nothing matches that search.** Delete a few letters.
- If Ctrl+K does nothing, click once inside the page first; the browser may have the key.

## Sample events

Use this to see the whole path without real data. Samples are available in development and demo mode only.

1. On **Overview**, find **Try a sample event**.
2. Choose a **Sample**.
3. Choose **Deliver sample**.

| Sample | What happens |
| --- | --- |
| Quote: Executive Sedan, LAS arrival | A booking draft whose fare matches |
| Reservation: Executive Sprinter, convention | A booking draft at the convention rate |
| Invoice: 52 days past due, escalate | A reminder draft and a Slack message |
| Invoice: 18 days past due, monitor | The invoice is tracked, with no draft |
| Shift: completed with incident flags | The shift is saved for the daily audit |
| Quote: Zapier envelope, variance review | A booking draft marked for checking |

A sentence under the button says what was done, with links **Review drafts** and **Open the event**.

If it goes wrong:

- The panel is missing: this server is in production without demo mode. That is deliberate, so samples cannot reach a real database.

## Overdue invoices

Use this to draft reminders for invoices past the threshold, 30 days unless the administrator changed it.

To check all of them:

1. Choose **Check overdue invoices** on **Overview**, **Operations** or **Workflows**.
2. Read **Check overdue invoices?** and choose **Check invoices**.

To draft one:

1. Choose **Operations** and find the account under **Invoices**.
2. Choose **Draft reminder**, then **Draft reminder** again to confirm.

To replace a reminder you rejected:

1. Choose **Operations** and find the invoice, or open the rejected draft.
2. Choose **Draft new reminder**, then **Draft new reminder** again to confirm.

The new letter uses the invoice's current figures and replaces any reminder still waiting. If you gave a note when rejecting, Claude is given it. A check of all invoices never drafts a second reminder by itself. A waiting reminder whose days or balance have changed is marked **Out of date** in the list. Under **Your decision** it says **This letter is out of date**, and **Draft new reminder** comes before **Approve draft**.

Reminders say how to pay only if the administrator has set the [payment instructions](configuration.md#operator-details-and-policy). Without them the letter asks the customer to call, and the draft says **No payment instructions are set, so this letter does not say how to pay.**

To record a payment:

1. Choose **Operations** and find the invoice under **Invoices**.
2. Choose **Mark as paid**, then **Mark as paid** again to confirm.

Your booking system can also report a payment, if `Invoice.Paid` is switched on there or in the Zap. The effect is the same. If it reports that money is still owed, that is a part payment: the balance changes, the invoice stays open and a waiting reminder reads **This letter is out of date**.

The status changes to **Paid**. A reminder for that invoice that is still waiting is closed: it moves to **Rejected**, headed **Closed automatically**, with a note saying why. A reminder already in Gmail stays there until you delete it. The invoice leaves **Outstanding balance** and gets no more reminders, even if dispatch reports it past due again. The console cannot undo this.

![Operations](media/operations.png)

Each reminder appears under **Drafts**, with an alert under **Slack messages**. The invoice status changes to **Escalated**, and it is not picked up again by a later check. One check handles at most ten invoices, oldest first; run it again for more.

If it goes wrong:

- **No invoice needs a new reminder.** Every invoice over the threshold already has one, or none is over it.
- **Nothing due** means the balance is zero or less. The invoice is not overdue and gets no reminder.
- **Reminder after 30 days** instead of **Draft reminder**: the invoice is not old enough yet.
- A message that some failed: open **Workflows** and read the run. A failed invoice stays eligible.
- A paid invoice still listed as overdue: mark it paid. The days shown are those from the last event received.

## Events and replay

![Events with their status and outcome](media/events.png)

Use this to see what arrived from dispatch and to retry one that failed.

1. Choose **Events**.
2. Choose an event name in the list.
3. Read the status line, **Payload as received**, **Normalized data**, **Workflow runs** and **Results**.
4. To process it again, choose **Replay event**, then confirm with **Replay event**.

Bookings, invoices and shifts arrive from your booking system. Cancellations (`Reservation.Cancelled`) and payments (`Invoice.Paid`) arrive only if they are switched on there or in the Zap. A cancelled booking shows **Cancelled** under **Operations**.

A cancellation or payment that matches no booking or invoice is listed with **No booking found** or **No invoice found**: check the reference in your booking system. When it does match, its page names the customer and links to the letter.

![An event's detail page](media/event-detail.png)

The replay is a new event with its own id, linked from the message under the button. The confirmation says what it can do: a booking can produce a second draft; an invoice that already has a reminder is not drafted again; a shift is never counted twice; a cancellation or payment drafts nothing.

If it goes wrong:

- A failed event shows the reason in red. If a field is wrong or missing, the page names it and says **Correct it in dispatch and send a new event. Replaying this one would fail the same way.** There is no replay button.
- A processing error, such as a delivery service being down, is worth replaying once the service is back.

## Workflows and daily audit

![The three workflows and their recent runs](media/workflows.png)

Use this to see how the three jobs are doing and to run the audit.

1. Choose **Workflows**. There is a panel each for **Booking letters**, **Invoice reminders** and **Daily audit**, saying when it starts, what it produces and what happens if it fails, with its last six runs.
2. Choose a run's time to see its details and output. **Started by** shows whether it came from an incoming event, the schedule or someone in the console.
3. To audit the last 24 hours, choose **Run daily audit**.
4. Scroll to **Audit history**.

![Running the daily audit](media/daily-audit.gif)

The button shows **Running audit**, then a summary. A row is added to **Audit history**, a row to **Drafts > Sheets rows** and a summary to **Drafts > Slack messages**. Trips and revenue are totals from completed shifts.

In **Written by**, **Claude** means the model wrote it, **Simulated** means no API key is set, and **Template, Claude failed** means the call did not succeed and the template was used. A template cannot read the wording of messages, so its tone score is marked **Heuristic** in the run output.

Outside the demo nothing feeds customer emails or calls into the console, so the audit reports no inquiries and does not grade response time.

If it goes wrong:

- **Daily audit failed.** A Sheets or Slack delivery failed, or the database did. Open the run for the error, fix it and run the audit again. A retry can add a second Sheets row if the first one was written before the failure.

## Knowledge and restoring a version

![The knowledge document editor](media/knowledge.png)

Use this to change what Claude is told before it writes: brand voice, fleet, airport procedure and billing rules.

1. Choose **Knowledge**.
2. Pick a document on the left.
3. Edit the text, then choose **Save new version**. **Discard changes** puts it back.
4. To return to an earlier text, find it under **Version history**, choose **View** to check it, then **Restore** and **Restore version**.

![Editing, saving and restoring a document](media/knowledge.gif)

The version number goes up with every save, including a restore, and the replaced text stays in the history. The change applies to the next draft, not to drafts already written.

Without a Claude API key the built-in template writes the drafts and does not read these documents, so an edit does not change them. Changing a document does not change prices either; those are listed under **Prices used for fare checks**. **Full instructions sent to Claude** shows the whole text.

If it goes wrong:

- **The text must be at least 40 characters.** Write more before saving.
- Leaving with unsaved changes brings up a warning. Cancel to stay.

## Mobile use

Use a phone to check and decide drafts away from the desk.

1. Open the console's address in the phone's browser.
2. Choose **Menu** to reach other pages.
3. Choose **Drafts**, then a draft. The decision is directly under the recipient and subject.
4. **Back to drafts** returns to the list.

| Overview | A draft |
| --- | --- |
| <img src="media/mobile-overview.png" width="300" alt="Overview on a phone"> | <img src="media/mobile-draft.png" width="300" alt="A draft and its decision on a phone"> |

Under **Operations**, each booking and invoice is shown as a block with its buttons underneath. Other wide tables scroll sideways inside their panel.

If it goes wrong:

- The demo on your computer is reachable from a phone only on the same network, at your computer's address. The demo has no password, so do this only on a network you trust.
