# Your day

For the person handling drafts and invoices during the day.

Each situation says what you see, what you do and what happens next.

## 1. You start a shift

**You see** the **Overview** page. The green area says how many drafts need your decision and shows the three oldest. On a phone, amber panels come first.

<!-- crop: 0.17 0 0.83 0.54 -->
![The Overview page with the drafts waiting for a decision](../media/overview.png)

*Look at the green area first. An amber label on a card means that letter needs a check.*

**You do:**

1. If there is an amber panel headed **A connection needs attention**, do what its line says, or call whoever looks after your computers.
2. If there is an amber panel headed **Already approved, now out of date**, open each letter in it. Do not send one that is cancelled or paid. If you already sent it, tell the customer.
3. Look at **Failed events**. If the number is not zero, open **Events**, set **Status** to failed and read each one.
4. Choose **Read and decide** on the oldest card.

**What happens next:** you work through **Drafts > Waiting**, oldest first.

An amber panel like this one means a connected account has stopped working. It says which one and what to do:

<!-- crop: 0 0 0.67 1 -->
![The amber panel saying the Google Sheet is not shared](../media/connection-warning.png)

*The bold word is the account; the sentence after it is what to do.*

## 2. A booking arrives

**You see** a new draft under **Drafts**, marked **Quote** or **Booking request**, with the fare.

<!-- crop: 0.19 0.2 0.585 0.603 -->
![A quote draft in the waiting list with the letter beside it](../media/drafts.png)

*The list is on the left; the letter shows who it is to, the subject and the message.*

**You do:**

1. Read the whole letter: name, date, time, both addresses, vehicle and fare.
2. Settle anything in the amber box (see the next section).
3. Choose **Approve draft**, or write what is wrong in **Note** and choose **Reject draft**.
4. After approving, open the draft in Gmail and send it. **Open Gmail drafts** appears when the draft is really in a mailbox.

**What happens next:** approving records your decision only. The customer receives nothing until you send it. The booking is confirmed only when you write to confirm it.

## 3. Yellow means check

**You see** an amber box headed **Check the fare** or **Check before you approve**, with one problem on each line.

<!-- crop: 0.775 0.21 0.21 0.69 -->
![The decision panel with an amber box asking to check the fare](../media/drafts.png)

*Each line in the amber box is one thing to settle before you approve.*

| The box says | What it asks of you |
| --- | --- |
| Dispatch quoted $…, but the calculated fare is $…. Check which is right. | The letter states the calculated fare. If dispatch's figure is right, correct the draft in Gmail before you send it. |
| Limo Anywhere sent no fare. Check the estimate before you send it. | Read the fare as a new price and agree it. |
| The console does not know "…", so it cannot price this trip. | The letter states no fare. Work it out and tell the customer. |
| The console has no distance between … and …, so it cannot price this trip. | The same: set the fare yourself. |
| There is no rate for "…". | Choose the vehicle and set the fare yourself. |
| … passengers will not fit the … seats of …. | Offer a larger vehicle, or two. |
| Flight number not supplied. | Ask the passenger for it, so the chauffeur can meet them. |
| A cancellation for this booking reference arrived earlier. | Check the trip is still wanted before you send anything. |

Text below the box, such as **Corporate account … terms apply**, is information and needs no action. Remarks under **Claude also noted** are worth reading but do not mark the draft. **Fare matches** in a plain box means nothing was flagged; still read the letter.

## 4. No fare is given

**You see** **Fare to confirm** in place of an amount, and a letter saying you will write with the fare.

<!-- crop: 0.775 0.21 0.21 0.55 -->
![A draft whose fare was withheld because the address is unknown](../media/fare-withheld.png)

*The amber box names the address; the line under it gives the figure dispatch quoted.*

**You do:**

1. Read the amber box. It names the address, distance or vehicle the console could not price.
2. Approve and send the letter if everything else is right. It promises no price.
3. Work out the fare and send it to the customer yourself.

**What happens next:** nothing automatic. The console does not remind you to send the fare, so note it on your own list.

## 5. A customer cancels before you approve

**You see** the draft gone from **Waiting**. Under **Rejected** it is headed **Closed automatically**, and **Operations** shows the booking as **Cancelled**.

**You do:** nothing with the letter. If a copy is in Gmail Drafts, delete it so nobody sends it.

**What happens next:** nothing is sent. This works only if `Reservation.Cancelled` is switched on in your booking system. A cancellation listed with **No booking found** matched nothing: check the reference.

## 6. A customer cancels after you approved

**You see** **Trip cancelled** in the amber panel on **Overview**, and on the draft: **This trip was cancelled after the letter was approved. If the letter was sent, tell the customer.**

<!-- crop: 0.775 0.21 0.21 0.22 -->
![An approved letter marked as belonging to a cancelled trip](../media/cancelled-after-approval.png)

*The warning stands where the decision was.*

**You do:**

1. Open the letter.
2. If you have not sent it, delete it from Gmail.
3. If you have sent it, tell the customer the trip is cancelled, and stand down the chauffeur.

**What happens next:** the line stays in the panel until the pickup time has passed.

## 7. An invoice is overdue

**You see** a reminder draft, an alert in Slack, and the invoice marked **Escalated**. This happens when it is more than 30 days past due.

<!-- crop: 0.17 0.44 0.83 0.43 -->
![The invoices list on the Operations page](../media/operations.png)

*The Status column says which invoices already have a reminder.*

**You do:**

1. Check in your accounts that the money is still owed.
2. Read the reminder under **Drafts**, then approve or reject it.
3. Send it from Gmail.

To draft one that has not been drafted, choose **Operations**, then **Draft reminder** on its line, or **Check overdue invoices** for all of them.

**What happens next:** that invoice is not drafted again by a later check.

> **Check:** If the draft says **No payment instructions are set**, the letter does not tell the customer how to pay. Ask whoever runs the system to set them.

They are one line in the `.env` file, for example `PAYMENT_INSTRUCTIONS=Pay by bank transfer to the account shown on your invoice, quoting the invoice number.`

## 8. The customer pays

**In full.** If your booking system reports it, the invoice changes to **Paid** by itself and a waiting reminder is closed. If not:

1. Choose **Operations** and find the invoice.
2. Choose **Mark as paid**, and **Mark as paid** again.

**In part.** Your booking system reports what is still owed. The balance changes, and a waiting reminder is marked **Out of date**:

1. Open it and choose **Draft new reminder**.
2. Approve and send the new one.

If the reminder was already approved, the panel on **Overview** says **Invoice paid** or **Balance changed**. Do not send the old letter.

**What happens next:** a paid invoice gets no more reminders. Marking as paid cannot be undone in the console. There is no button for a part payment.

## 9. A reminder was rejected or is out of date

**You see** **Rejected** with your note, or **This letter is out of date** with the old and new figures.

<!-- crop: 0.775 0.21 0.21 0.56 -->
![A waiting reminder marked out of date with a button to draft a new one](../media/reminder-out-of-date.png)

*The button to draft a new reminder now comes before the one to approve.*

**You do:**

1. Choose **Draft new reminder**, on the draft or on **Operations**, and confirm.
2. Read the new letter carefully.

**What happens next:** the new letter uses today's figures and replaces any waiting one. Claude is given your note. The built-in template cannot act on a note and says so: edit the letter in Gmail before sending.

## 10. End of day

**You see** the drafts still waiting, and on **Workflows** whether each job succeeded.

<!-- crop: 0.17 0 0.83 0.62 -->
![The Workflows page with its recent runs](../media/workflows.png)

*Workflows shows whether each job succeeded. Audit history is further down the same page.*

**You do:**

1. Look at **Drafts > Waiting**. Decide what you can.
2. Open **Sent** in Gmail and check that what you approved has gone.
3. Choose **Run daily audit** on **Overview**, unless it runs on a schedule.

**What happens next:** a row is added to the Google Sheet and a summary to Slack. It names what needs following up. If it says it failed, see [When something goes wrong](5-when-something-goes-wrong.md).
