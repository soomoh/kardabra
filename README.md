<p align="center">
  <img src="public/icons/icon-192.png" alt="" width="96" height="96">
</p>

<h1 align="center">Kardabra</h1>

<p align="center">
  <strong>Track your credit card dues. Keep your data.</strong><br>
  Drop in your statement PDFs and see what you owe, when it's due, and where
  the money went. Read in your browser, never uploaded.
</p>

<p align="center">
  <a href="https://my.kardabra.app"><strong>Open Kardabra</strong></a> ·
  <a href="https://demo.kardabra.app">Try the demo</a> ·
  <a href="https://kardabra.app">Website</a>
</p>

<p align="center">
  <img src="docs/images/dashboard.png" alt="The Kardabra dashboard: the total to pay, a badge saying the next payment is in 8 days, a card with its bill and a Mark paid button, and six months of spend as rounded bars, the unpaid month striped.">
</p>

No account, no app store, no bank login. Kardabra works in any modern
browser on your computer or phone, and after your first visit it works
offline too.

## Features

- **Every card at a glance.** Each card shows its bill, its due date, and
  whether you've paid it. Cards due soon come first.
- **Spending that adds up.** Bill payments, refunds and cashback are told
  apart from what you actually spent, so the totals match your statements.
- **Insights.** Where your money went, your subscriptions, what each card
  costs you in fees, GST and interest, how much of your credit limit you
  use, and charges that look like duplicates. Rename a merchant once if the
  bank spells it oddly.
- **Annual fee checks.** Mark a card as lifetime free or first year free,
  and Kardabra tells you if the bank charges a fee anyway.
- **Locked PDFs are fine.** Kardabra asks for your name and date of birth
  once, tries the password patterns banks use, and can remember a password
  for each card.
- **Backups you control.** Save everything to one encrypted file, protected
  by a passphrase Kardabra makes for you. Restore it on this device or a new
  one.
- **Export.** Take every transaction out as one CSV file, with clean
  merchant names, for a spreadsheet or your budgeting app
  ([format](docs/export.md)).
- **Install it, use it offline.** Add Kardabra to your home screen or
  desktop from the browser.

<p align="center">
  <img src="docs/images/insights.png" alt="The Insights page: total spent after refunds, top merchants with their purchase counts, amounts and share bars, the largest purchases, and subscriptions." width="49%">
  <img src="docs/images/card.png" alt="A card's page in the dark theme: the bill to pay, the annual fee setting, and six monthly statements, each marked as covered by the next one or not." width="49%">
</p>

<p align="center">
  <img src="docs/images/phone-dashboard.png" alt="The dashboard on a phone, in the dark theme: the next payment badge, the total to pay, the card's bill, and six months of spend as rounded bars, the unpaid month striped." width="30%">
  &nbsp;
  <img src="docs/images/phone-insights.png" alt="Insights on a phone: total spent and the top merchants." width="30%">
  &nbsp;
  <img src="docs/images/phone-data.png" alt="The Your data page on a phone, in the dark theme: what is stored on this device, export to CSV, saved PDF passwords, and erase everything." width="30%">
</p>

## How to use it

1. Open [my.kardabra.app](https://my.kardabra.app), or
   [try the demo](https://demo.kardabra.app) first with made-up data.
2. Go to **Import** and drop in the PDF statements your bank emails you.
   Several months and several cards at once is fine.
3. Check the review and press **Import**. Your cards appear on the
   dashboard.

Each month, drop in the new statements. Make a backup now and then from
**Your data**.

## Statements it reads

PDF statements from Indian credit cards, as your bank emails them or lets
you download them. Kardabra works out each file's layout from its contents,
so a bank it hasn't seen before often works too.

If a statement isn't read, the Import page explains why. You can help get
it supported without sharing anything private: see
[Contributing](#contributing).

## Your privacy

- **Your statements never leave your device.** Kardabra reads them in your
  browser and stores them there. There's no server and no tracking.
- **It can't send anything, even by mistake.** The app is published with a
  browser rule that blocks every network connection it might try to make.
- **What it doesn't do:** your stored data isn't encrypted on the device, so
  anyone using your browser can see it. Treat it like the rest of your
  browser's data on a shared computer. Remembered PDF passwords are
  encrypted. They go into your backup, inside its encryption, and never
  into an export.
- **Erase anytime.** The **Your data** page removes everything Kardabra
  stored.

Your data lives in the browser at the address you use. Use the same browser
and address each time, and make a backup before you switch.

## Run it yourself

You need [Node.js](https://nodejs.org) 22.18+ or 24+.

```bash
git clone https://github.com/soomoh/kardabra.git
cd kardabra
npm install
npm run build
npm run preview
```

Open the address it prints and go to **Import**.

## Contributing

Bug reports, statement formats and code are all welcome. Please never post
a real statement: to share a layout, use the anonymizer described in
[CONTRIBUTING.md](CONTRIBUTING.md#never-commit-a-real-statement), which
also covers setup, tests and how the code is laid out. To report a security
problem, see [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
