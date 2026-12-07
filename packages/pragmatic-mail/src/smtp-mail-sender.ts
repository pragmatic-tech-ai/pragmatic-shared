import nodemailer from 'nodemailer'
import type { MailMessage } from './mail-message.js'
import type { IMailSender } from './mail-sender.js'
import { SmtpSettings, SmtpTls } from './smtp-settings.js'

/** A failed send: `<name>: <message>` of the transport's error, scrubbed of the password and the user (plain and
 *  base64, the AUTH forms). The transport's error is not attached (no cause): its fields can hold the server's reply. */
export class SmtpSendError extends Error
{
    private static readonly ErrorName = 'SmtpSendError'

    public constructor(message: string)
    {
        super(message)
        this.name = SmtpSendError.ErrorName
    }
}

/** The connection bounds of one send. */
export interface SmtpTimeouts
{
    /** To establish the TCP (and, for implicit TLS, the TLS) connection. */
    ConnectionTimeoutMs: number
    /** For the server's greeting once connected. */
    GreetingTimeoutMs: number
    /** Of inactivity on an established connection (a server that stalls mid-dialogue). */
    SocketTimeoutMs: number
}

/**
 * Sends plain-text mail over SMTP with nodemailer: implicit TLS or mandatory STARTTLS (never plaintext; a server that
 * does not offer STARTTLS fails before AUTH), certificate verification on (the system roots plus the settings' CA),
 * TLS 1.2 at least, AUTH with the user and the secret-file password, no file or URL access, no transport logging. One
 * connection per send, bounded by the timeouts (connection and greeting 10 s each by default). Every failure rejects
 * as an SmtpSendError that carries neither the password nor the user.
 */
export class SmtpMailSender implements IMailSender
{
    public static readonly DefaultTimeouts: Readonly<SmtpTimeouts> = Object.freeze({ ConnectionTimeoutMs: 10_000, GreetingTimeoutMs: 10_000, SocketTimeoutMs: 30_000 })

    private static readonly MinTlsVersion = 'TLSv1.2'
    private static readonly Redacted = '[redacted]'
    private static readonly Base64 = 'base64'
    private static readonly Nul = '\u0000'
    private static readonly NameSeparator = ': '
    private static readonly UnknownFailure = 'unknown failure'

    // ES private fields: the transport's options hold the password, so neither may surface in util.inspect.
    readonly #transport: ReturnType<typeof nodemailer.createTransport>
    readonly #settings: SmtpSettings

    public constructor(settings: SmtpSettings, timeouts: SmtpTimeouts = SmtpMailSender.DefaultTimeouts)
    {
        this.#settings = settings
        const tlsOptions = { minVersion: SmtpMailSender.MinTlsVersion, rejectUnauthorized: true, servername: settings.Host } as const
        this.#transport = nodemailer.createTransport({
            host: settings.Host,
            port: settings.Port,
            secure: settings.Tls === SmtpTls.Implicit,
            requireTLS: settings.Tls === SmtpTls.StartTls,
            ignoreTLS: false,
            auth: { user: settings.User, pass: settings.RevealPassword() },
            tls: settings.Ca === undefined ? tlsOptions : { ...tlsOptions, ca: settings.Ca },
            connectionTimeout: timeouts.ConnectionTimeoutMs,
            greetingTimeout: timeouts.GreetingTimeoutMs,
            socketTimeout: timeouts.SocketTimeoutMs,
            disableFileAccess: true,
            disableUrlAccess: true,
            logger: false,
            debug: false,
        })
    }

    public async Send(message: MailMessage): Promise<void>
    {
        try
        {
            await this.#transport.sendMail({
                from: this.#settings.From,
                envelope: { from: this.#settings.FromAddress, to: [...message.To] },
                to: [...message.To],
                subject: message.Subject,
                text: message.Text,
            })
        }
        catch (err)
        {
            throw new SmtpSendError(this.Scrub(SmtpMailSender.Describe(err)))
        }
    }

    private static Describe(failure: unknown): string
    {
        if (failure instanceof Error)
        {
            return failure.name + SmtpMailSender.NameSeparator + failure.message
        }
        return SmtpMailSender.UnknownFailure
    }

    /** Removes the password and the user, in the forms an SMTP dialogue carries them (plain, base64, AUTH PLAIN). */
    private Scrub(text: string): string
    {
        const K = SmtpMailSender
        const password = this.#settings.RevealPassword()
        const user = this.#settings.User
        const secrets = [
            Buffer.from(K.Nul + user + K.Nul + password).toString(K.Base64),
            Buffer.from(user + K.Nul + password).toString(K.Base64),
            Buffer.from(password).toString(K.Base64),
            Buffer.from(user).toString(K.Base64),
            password,
            user,
        ]
        let scrubbed = text
        for (const secret of secrets)
        {
            scrubbed = scrubbed.split(secret).join(K.Redacted)
        }
        return scrubbed
    }
}
