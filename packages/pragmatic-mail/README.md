# @pragmatic-tech-ai/pragmatic-mail

Outbound mail for the Pragmatic consoles: a generic SMTP sender and the approval mail notifier for
`pragmatic-app-host`'s approval-queued seam. Design: `dev-kit/docs/superpowers/specs/2026-12-04-agentic-identities-permission-model-design.md`
§15 (Lane F).

The dependency runs one way: this package depends on `pragmatic-app-host` (for `IApprovalNotifier` and
`ApprovalNotice`); app-host never imports it.

## SMTP settings and the secret

```ts
const settings = SmtpSettings.FromValues({
    Host: 'smtp.example.com',
    Port: 465,                 // or '465'
    Tls: 'implicit',           // or 'starttls' (usually 587)
    User: 'mailer@example.com',
    PasswordFile: '/run/secrets/smtp-password',
    From: 'Pragmatic <noreply@example.com>',
    CaFile: undefined,         // optional PEM of a private relay's CA
})
const sender = new SmtpMailSender(settings)
```

- **Any provider works**: host, port, TLS mode, user and from-address come from settings; the owner supplies the
  account.
- **The password comes only from the secret file**, read once at construction and trimmed; a missing or empty file is
  a construction error. It is an ES private field: never in `toJSON`, `toString` or `util.inspect` (of the settings or
  the sender), never logged, never in an error message.
- **No plaintext SMTP.** `Tls` is `implicit` (TLS from the first byte) or `starttls` (mandatory: a server that does not
  offer STARTTLS fails before AUTH). Certificates are verified (system roots plus `CaFile`), TLS 1.2 at least.
- Every field is validated: a host name or IPv4 address, a port 1–65535, a single-line user, a `From` that is an
  address or `Name <address>` with a plain name (no quotes, brackets, `:`, `;`, `,` or `@`), sent as a structured
  address so it is quoted correctly.
- One connection per send. Connection and greeting time out after 10 s each, an idle established connection after
  30 s, the whole send after 60 s however the server paces it (the deadline aborts the send, which closes the
  connection, well inside the host's 120 s notification deadline). File and URL access are disabled in the transport; no
  SNI is sent for an IP-address host.
- A send that any recipient refuses fails (all refused, or `recipients refused: <n> of <m>`), so a dead address is
  logged rather than silently skipped.
- A failure rejects as `SmtpSendError`. Its message never carries the server's free-text reply (which can echo
  recipients): for a refused command it is the error code, the command verb and the reply code (e.g.
  `EAUTH: AUTH answered 535`), otherwise the error code and the local message. It is one line, scrubbed of the
  password, the user (plain and base64), the recipients and the sender; the transport's error object is not attached.

`MailMessage` is plain text only (no HTML): plain recipient addresses, a one-line subject, the text. `IMailSender` is
the seam (`Send(message)`).

## Recipients

`RecipientList.Parse(raw)` takes an explicit list, comma or whitespace separated, the same list in every console and
never derived from roles. An empty list is a construction error (notifications to nobody would be a silent loose
tail); a malformed address is refused naming only its 1-based position; duplicates collapse case-insensitively.

## The approval mail notifier

```ts
const notifier = new ApprovalMailNotifier(sender, RecipientList.Parse(recipients), 'Platform Admin')
const gate = new AutomationGate(policies, approvals, clock, { Console: CatalogueConsole.Platform, Links: new AutomationLinks(consoleBase), Notifier: notifier })
```

- **Subject**: `Approval needed: <action id>`.
- **Text**: the action id, the agent (principal id), the console, submitted-at and expires-at (UTC, readable and ISO),
  and `Open: <console link>` (or "Open the console's Approvals section." without links).
- **Never the preview, method, path or body** (no request content in any channel). The link carries no authority:
  approving needs the owner's own resolver session.
- **Best-effort delivery.** The host calls the notifier after the 202 is written and never waits for it; a failed send
  is logged by the host (error name and message only) and nothing retries it. There is no outbox: the console's
  approvals badge and Approvals page stay the durable signal.
