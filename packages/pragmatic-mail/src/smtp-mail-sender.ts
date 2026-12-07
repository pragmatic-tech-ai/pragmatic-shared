import { isIP } from 'node:net'
import nodemailer from 'nodemailer'
import type { MailMessage } from './mail-message.js'
import type { IMailSender } from './mail-sender.js'
import { SmtpSettings, SmtpTls } from './smtp-settings.js'

/**
 * A failed send. Its message names the failure without the server's free-text reply (which can echo recipients):
 * for a refused SMTP command the error code, the command verb and the reply code; for a local or network failure the
 * error code and the local message. Either way scrubbed of the password, the user (plain and base64, the AUTH forms),
 * the recipients and the sender, and kept to one line. The transport's error is not attached (no cause).
 */
export class SmtpSendError extends Error
{
    private static readonly ErrorName = 'SmtpSendError'

    public constructor(message: string)
    {
        super(message)
        this.name = SmtpSendError.ErrorName
    }
}

/** The bounds of one send. */
export interface SmtpTimeouts
{
    /** To establish the TCP (and, for implicit TLS, the TLS) connection. */
    ConnectionTimeoutMs: number
    /** For the server's greeting once connected. */
    GreetingTimeoutMs: number
    /** Of inactivity on an established connection (a server that stalls mid-dialogue). */
    SocketTimeoutMs: number
    /** Of the whole send, however the server paces it (a server that trickles a byte at a time). */
    SendTimeoutMs: number
}

/** The fields of a nodemailer error the sender reads; the free-text `response` and the `rejected` addresses never. */
interface TransportFailure
{
    name?: unknown
    message?: unknown
    code?: unknown
    command?: unknown
    responseCode?: unknown
}

/**
 * Sends plain-text mail over SMTP with nodemailer: implicit TLS or mandatory STARTTLS (never plaintext; a server that
 * does not offer STARTTLS fails before AUTH), certificate verification on (the system roots plus the settings' CA),
 * TLS 1.2 at least, AUTH with the user and the secret-file password, no file or URL access, no transport logging. One
 * connection per send, bounded by the timeouts (connection and greeting 10 s each, inactivity 30 s, the whole send
 * 60 s by default). A send that any recipient refuses fails (the count, never the addresses). Every failure rejects
 * as an SmtpSendError.
 */
export class SmtpMailSender implements IMailSender
{
    public static readonly DefaultTimeouts: Readonly<SmtpTimeouts> = Object.freeze({ ConnectionTimeoutMs: 10_000, GreetingTimeoutMs: 10_000, SocketTimeoutMs: 30_000, SendTimeoutMs: 60_000 })

    private static readonly MinTlsVersion = 'TLSv1.2'
    private static readonly Redacted = '[redacted]'
    private static readonly Base64 = 'base64'
    private static readonly Nul = '\u0000'
    private static readonly Space = ' '
    private static readonly LineBreaks = /[\r\n]+/g
    private static readonly RegExpSpecials = /[.*+?^${}()|[\]\\]/g
    private static readonly RegExpEscaped = '\\$&'
    private static readonly AllIgnoreCase = 'gi'
    private static readonly CodeSeparator = ': '
    private static readonly CodeListSeparator = ', '
    private static readonly CommandReply = ' answered '
    private static readonly UnknownFailure = 'Error: unknown failure'
    private static readonly TimedOutMessage = 'ETIMEDOUT: the send did not finish within '
    private static readonly MillisecondsSuffix = ' ms'
    private static readonly RejectedMessage = 'EENVELOPE: recipients refused: '
    private static readonly RejectedOf = ' of '

    // ES private fields: the transport's options hold the password, so neither may surface in util.inspect.
    readonly #transport: ReturnType<typeof nodemailer.createTransport>
    readonly #settings: SmtpSettings
    readonly #sendTimeoutMs: number

    public constructor(settings: SmtpSettings, timeouts: SmtpTimeouts = SmtpMailSender.DefaultTimeouts)
    {
        this.#settings = settings
        this.#sendTimeoutMs = timeouts.SendTimeoutMs
        // SNI only for a host name: Node refuses an IP address as a server name (DEP0123).
        const servername = isIP(settings.Host) === 0 ? settings.Host : undefined
        const tlsOptions = { minVersion: SmtpMailSender.MinTlsVersion, rejectUnauthorized: true, servername } as const
        const cas = settings.TrustedCas()
        this.#transport = nodemailer.createTransport({
            host: settings.Host,
            port: settings.Port,
            secure: settings.Tls === SmtpTls.Implicit,
            requireTLS: settings.Tls === SmtpTls.StartTls,
            ignoreTLS: false,
            auth: { user: settings.User, pass: settings.RevealPassword() },
            tls: cas === undefined ? tlsOptions : { ...tlsOptions, ca: [...cas] },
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
        const K = SmtpMailSender
        const settings = this.#settings
        const from = settings.FromName === undefined ? settings.FromAddress : { name: settings.FromName, address: settings.FromAddress }
        // The deadline aborts the send itself: nodemailer closes the connection on abort, so a server that trickles
        // its replies cannot keep a socket open past SendTimeoutMs.
        const abort = new AbortController()
        const timer = setTimeout(() => abort.abort(), this.#sendTimeoutMs)
        let info: { rejected?: unknown }
        try
        {
            info = await this.#transport.sendMail({
                from,
                envelope: { from: settings.FromAddress, to: [...message.To] },
                to: [...message.To],
                subject: message.Subject,
                text: message.Text,
                signal: abort.signal,
            }) as { rejected?: unknown }
        }
        catch (err)
        {
            if (abort.signal.aborted)
            {
                throw new SmtpSendError(K.TimedOutMessage + this.#sendTimeoutMs + K.MillisecondsSuffix)
            }
            throw new SmtpSendError(this.Scrub(K.Describe(err), message))
        }
        finally
        {
            clearTimeout(timer)
        }
        const rejected = Array.isArray(info.rejected) ? info.rejected.length : 0
        if (rejected > 0)
        {
            throw new SmtpSendError(K.RejectedMessage + rejected + K.RejectedOf + message.To.length)
        }
    }

    /** The failure without the server's free text: code, command and reply code for a refused command; code and the
     *  local message otherwise. */
    private static Describe(failure: unknown): string
    {
        const K = SmtpMailSender
        if (!(failure instanceof Error))
        {
            return K.UnknownFailure
        }
        const fields = failure as TransportFailure
        const code = typeof fields.code === 'string' ? fields.code : failure.name
        if (typeof fields.responseCode === 'number')
        {
            const command = typeof fields.command === 'string' ? fields.command.split(K.Space)[0] : ''
            return code + K.CodeSeparator + command + K.CommandReply + fields.responseCode
        }
        const detail = failure.message.length > 0 ? failure.message : K.InnerCodes(failure)
        return detail.length > 0 ? code + K.CodeSeparator + detail : code
    }

    /** The system error codes inside a failure whose own message is empty: an AggregateError's members (a refused
     *  connection to every address of a dual-stack host) or its cause. */
    private static InnerCodes(failure: Error): string
    {
        const K = SmtpMailSender
        const inner: unknown[] = []
        if (failure instanceof AggregateError)
        {
            inner.push(...failure.errors)
        }
        if (failure.cause !== undefined)
        {
            inner.push(failure.cause)
        }
        const codes = inner
            .map(e => e instanceof Error ? (e as TransportFailure).code : undefined)
            .filter((c): c is string => typeof c === 'string')
        return [...new Set(codes)].join(K.CodeListSeparator)
    }

    /** Removes the password, the user (plain, base64, AUTH PLAIN), the recipients and the sender; one line. */
    private Scrub(text: string, message: MailMessage): string
    {
        const K = SmtpMailSender
        const settings = this.#settings
        const password = settings.RevealPassword()
        const user = settings.User
        const secrets = [
            Buffer.from(K.Nul + user + K.Nul + password).toString(K.Base64),
            Buffer.from(user + K.Nul + password).toString(K.Base64),
            Buffer.from(password).toString(K.Base64),
            Buffer.from(user).toString(K.Base64),
            password,
            user,
            ...message.To,
            settings.FromAddress,
        ]
        let scrubbed = text.replace(K.LineBreaks, K.Space)
        for (const secret of secrets.filter(candidate => candidate.length > 0))
        {
            scrubbed = scrubbed.replace(new RegExp(secret.replace(K.RegExpSpecials, K.RegExpEscaped), K.AllIgnoreCase), K.Redacted)
        }
        return scrubbed
    }
}
