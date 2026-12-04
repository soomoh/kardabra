# Security

Kardabra's promise is that your statements never leave your device. A way
around that promise is the most serious kind of bug here.

## Reporting a vulnerability

Report it privately: on GitHub, open the repository's **Security** tab and
choose **Report a vulnerability**. Please don't open a public issue.

Include what you did, what happened, and the browser and version. Never
attach a real statement. If a statement triggers the problem, run it through
the anonymizer first (see [CONTRIBUTING.md](CONTRIBUTING.md)) and check its
report.

## In scope

- Anything that sends data off the device, or a way around the Content
  Security Policy (`connect-src 'none'`).
- One site (the app, the demo or the front page) reading another's data.
- Weaknesses in encrypted backups or remembered PDF passwords.
- A statement or backup file that runs code, or crashes or freezes the app.

The app has no server and no accounts, so there is no server-side scope.
