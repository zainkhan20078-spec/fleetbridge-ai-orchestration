# When something goes wrong

For office staff who have a message on the screen and want to know what it means.

Find the words you see. Parts shown as … change from case to case. `npm run check:connections` tests every connection and writes nothing; run it first when Claude, Google or Slack misbehaves.

## Who to call for what

| Who | For |
| --- | --- |
| The person on duty | A letter that is wrong, a fare to settle, a customer to tell |
| The office manager | The console password, payment instructions, Slack channels, the Google Sheet |
| Whoever looks after your computers | The server, Docker, the database, keys and `.env` settings |
| Your Google Workspace administrator | Mailbox licences and delegation |
| Whoever supplies your booking system | Events that do not arrive or arrive wrong |

> **Check:** Never send a password, key or webhook address by chat or email, even when asking for help.

## Signing in

| What you see | What it means | What to do |
| --- | --- | --- |
| Enter the console password. | The box was empty. | Type the password. |
| That password is not correct. | Wrong password. | Ask the office manager. There is one password for everyone. |
| Too many failed sign-ins. Try again later. | Too many wrong tries. | Wait up to 15 minutes. Restarting the server also clears it. |
| Set CONSOLE_PASSWORD to … | The server has no password set. | Whoever looks after the server sets it and restarts. |
| Your session ended. Reload the page and sign in again. | You were signed in for 12 hours. | Reload and sign in. |
| No response from the server. Check your connection and try again. | The browser cannot reach the console. | Check your network, then ask whether the server is running. |
| A connection needs attention, and **Problem** in the sidebar | The last call to Claude, Gmail, Google Sheets or Slack failed. Slack has a line each for invoice alerts and the daily audit. | Read each line, then find its words below. **Open run** shows more. It clears at the next call that works, or after 24 hours. |
| This page could not load | The console cannot read its database. | Choose **Try again**. If it stays, call whoever looks after the server. |

## Bookings and drafts

| What you see | What it means | What to do |
| --- | --- | --- |
| Must include a pickup time. | Dispatch sent a date with no time. | Correct it in dispatch and send it again. Replay would fail the same way. |
| Must be a valid email address. / Required. | A field is wrong or missing. | The same. The page names the field. |
| No booking found | A cancellation matched nothing. | Check the reference in your booking system, and cancel by hand if needed. |
| Someone else already decided on this draft. | A colleague got there first. | Read their decision. Your note is shown so you can copy it. |
| The decision was not saved. Check your connection and try again. | It did not reach the server. | Try again. |
| Add a note saying what needs to change, then reject the draft. | A rejection needs a note. | Write one. |

## Invoices

| What you see | What it means | What to do |
| --- | --- | --- |
| This invoice already has a reminder waiting or approved. Open Drafts to see it. | A second reminder was not written. | Open the one in **Drafts**. |
| This invoice is already marked as paid. | No reminder is needed. | Nothing. |
| No invoice found | A payment matched nothing. | Check the number, and mark the right invoice paid by hand. |
| More than one invoice is numbered …, so none was marked as paid. | The number is not unique. | Mark the right one paid on **Operations**. |
| Nothing due | The balance is zero or less. | Nothing. |
| Slack alert failed | The reminder was written; the alert was not posted. | Read the Slack rows below. |
| This letter is out of date. | Days or balance changed since it was written. | Choose **Draft new reminder**. |

## Claude

When Claude cannot be used, the built-in template writes the letter and the run says **Template, Claude failed**. Open **Workflows**, choose the run and read the message.

| What you see | What it means | What to do |
| --- | --- | --- |
| Claude refused the API key (401). | The key is wrong or deleted. | Check `ANTHROPIC_API_KEY`, then restart. |
| The Anthropic account cannot be billed or is out of credit. | Payment problem. | Add credit or fix payment in the Claude Console. |
| The Anthropic spend cap is reached. | Your monthly limit is used up. | Raise the limit, or wait for it to reset. |
| Claude does not offer the model "…" (404). | The model was retired or misspelled. | Do what the message says about `ANTHROPIC_MODEL`, then restart. |
| Claude's rate limit is reached (429). | Too many requests at once. | Wait a minute and run it again. |
| Claude is overloaded (529). / Claude had a server error | A problem at Claude. | Try again in a few minutes. |
| Claude did not answer within … seconds. | Too slow. | Try again. |
| Could not reach the Claude API. | The server cannot get out to the internet. | Check its connection and firewall. |
| Claude declined to write this (safety refusal). | Something in the booking text stopped it. | Read the event's text for anything unusual. |
| Claude's answer was cut off … | The answer was too long for its limit. | Do what the message says, or call whoever looks after the server. |
| Claude's draft failed a check: … | The letter broke one of your rules and was not used. | Read the template letter carefully. |

## Google

| What you see | What it means | What to do |
| --- | --- | --- |
| Gmail draft creation failed. | The letter did not reach Gmail. The text after it says why. | Fix the cause, then replay the event. |
| Google Sheets append failed. | The audit row was not written. | Fix the cause, then run the audit again. |
| Domain-wide delegation is not authorised. | Google has not allowed the service account. | The Workspace administrator adds it; it can take 24 hours. |
| GOOGLE_PRIVATE_KEY is not a usable key. / Google rejected the key. | The key was copied wrongly or removed. | Copy it again from the key file. |
| Google does not know the mailbox. | The mailbox address is wrong. | Use a real Workspace user, not a group. |
| … cannot use Gmail. | That user has no Gmail licence. | The administrator gives one. |
| In the Google Cloud project … enable the … API | The API is switched off. | Enable it and wait a few minutes. |
| Share the spreadsheet with … as Editor. | The sheet is not shared. | Share it. |
| The spreadsheet has no tab named "…". | The tab was renamed. | Name it back. |
| No spreadsheet has that id. | Wrong sheet address. | Copy the address again. |
| The file is not in Google Sheets format | It is an uploaded Excel file. | Use **File > Save as Google Sheets** and use the new one. |
| Google rejected the sign-in time. | The computer's clock is wrong. | Set it to update automatically. |
| Google did not answer in time. / temporary problem | A passing fault. | Look whether the draft or row arrived before trying again. |

## Slack

| What you see | What it means | What to do |
| --- | --- | --- |
| Slack delivery to … failed. | The message was not posted. The text after it says why. | Fix the cause below. |
| Slack no longer accepts this webhook address (…). | The webhook was deleted or revoked. | Make a new one and update the setting it names. |
| The Slack channel behind … is archived or gone. | The channel was closed. | Make a webhook for another channel. |
| Slack did not allow the post (…). | A Slack rule blocks the app. | Ask your Slack administrator. |
| Slack says there have been too many messages. | Too many at once. | Wait a minute. |
| Slack did not answer. The message may have been posted | Unknown. | Look in the channel before trying again. |
| Could not reach Slack. | No connection. | Check the internet. |

## Connection check

| What you see | What it means | What to do |
| --- | --- | --- |
| Works | That connection answers. | Nothing. |
| Not set up | No settings for it; it stays simulated. | Fill in the named settings if you want it. |
| Database: Problem: nothing answers there. | The database is not running. | Start it. |
| Database: Problem: the database has no tables yet. | It is new. | Run `npm run db:migrate`. |
| Database: Problem: wrong user name or password … | Wrong database address. | Correct `DATABASE_URL`. |

## Server and Docker

| What you see | What it means | What to do |
| --- | --- | --- |
| set POSTGRES_PASSWORD in .env | Docker will not start without it. | Set it in `.env`. |
| The app never shows `healthy` in `docker compose ps` | It cannot reach the database. | Read `docker compose logs app`. |
| The app's port is already in use | Another program, perhaps the demo, has port 3000. | Stop it, then start again. |
| Sign-in does nothing on the live server | It is served over plain HTTP. | Put HTTPS in front; see the [deployment guide](../deployment.md). |
| Set LIMO_ANYWHERE_WEBHOOK_SECRET to accept webhooks. / Set CRON_SECRET … | A required secret is missing. | Set it and restart. |
| HMAC signature verification failed. | Your booking system signs with a different secret. | Make the two match. |
