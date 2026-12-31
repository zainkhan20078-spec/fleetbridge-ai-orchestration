# Start here

For the owner or office staff opening Liveryline for the first time.

## What Liveryline does

Liveryline reads what your booking system reports: quote requests, reservations, cancellations, invoices, payments and finished shifts. It writes the letter or reminder for each one that needs it, and works out the fare from your price table. A person reads every letter and approves or rejects it. Liveryline never sends email: you send it yourself from Gmail. It also writes a daily summary of the work to Google Sheets and Slack.

## Who does what

| Step | Who | Where |
| --- | --- | --- |
| Take the booking or raise the invoice | You | Your booking system |
| Write the letter and work out the fare | Liveryline | Automatic |
| Read it, then approve or reject | A person | Liveryline, **Drafts** |
| Send it | A person | Gmail |
| Confirm the booking to the customer | A person | Gmail or telephone |

No letter Liveryline writes is a confirmation. A quote says no booking has been made. A booking request says it is not confirmed until your team writes to the customer.

## Before you start

The two ways of trying it below are run from a computer with [Node.js](https://nodejs.org/) 22 or newer and this project on it. Whoever looks after your computers can set that up once. Both use sample data only.

<!-- new page -->

## Try it with no accounts

1. Open a terminal in the project folder and run `npm ci`. You do this once.
2. Run `npm run demo`.
3. Open <http://localhost:3000> in your browser.
4. Under **Try a sample event**, choose **Deliver sample**, then **Review drafts**.

Everything is marked **Simulated**. Letters come from a built-in template, nothing leaves your computer, and the data is gone when you stop the program with **Ctrl+C**.

## Try it "connected", with pretend accounts

1. Stop the demo if it is running.
2. Run `npm run sandbox`.
3. Open <http://127.0.0.1:3000> and sign in with the console password printed in the terminal.
4. Open <http://127.0.0.1:4010> in another tab. It shows what arrived in the pretend Gmail, Sheets and Slack.

The app behaves as it would with real accounts, and the page at port 4010 has buttons that make those accounts fail, so you can see the messages before a bad day. Nothing is sent outside your computer. [Connect your accounts](../connections.md#practice-with-pretend-accounts) has the details.

> **Check:** The pretend accounts follow the published rules of Claude, Google and Slack. Liveryline has not been tested with real accounts. Set up test accounts first, and watch the first days of real use closely.

## When you are ready for real use

1. Follow [Connect your accounts](../connections.md), with test accounts first.
2. Have whoever looks after your computers follow the [deployment guide](../deployment.md).
3. Switch on cancellations (`Reservation.Cancelled`) and payments (`Invoice.Paid`) in your booking system or Zap. Without them Liveryline does not hear about either.
