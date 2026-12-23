# Is Steam login required, and does cloud sync upload my demo?

No. Steam login is optional, and only appears when this analyzer is configured with a backend. Without that backend the analyzer works fully offline in the browser: parse the demo, draw notes, and edit playbooks with no account and no network calls.

When you do sign in, cloud sync can store notes and playbooks for your account. The raw `.dem` is never uploaded or stored on the server. Parsing stays in the browser.
