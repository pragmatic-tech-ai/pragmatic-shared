import { rootCertificates } from 'node:tls'
import { readFileSync } from 'node:fs'
import { MailAddress } from './mail-address.js'

/** How the connection is secured. Plaintext SMTP is deliberately not offered. */
export enum SmtpTls
{
    /** TLS from the first byte (SMTPS, usually port 465). */
    Implicit = 'implicit',
    /** A plain connection upgraded by STARTTLS before anything else is said (usually port 587); refused when the server
     *  does not offer it. */
    StartTls = 'starttls',
}

/** The raw values, as a console reads them from its settings (the port may arrive as a string). */
export interface SmtpSettingsValues
{
    Host: string
    Port: number | string
    Tls: string
    User: string
    /** The secret file holding the SMTP password (trimmed; never the password itself). */
    PasswordFile: string
    /** `noreply@example.com` or `Display Name <noreply@example.com>`. */
    From: string
    /** Optional PEM file of the CA that signs a private relay's certificate (the system roots are always trusted). */
    CaFile?: string
}

/**
 * Generic SMTP settings: host, port, TLS mode, user and from-address from settings, the password from a secret file
 * read once here. The password is an ES private field: it never appears in toJSON, toString or util.inspect, and no
 * error this class throws carries it (nor the file's content). Validated and frozen.
 */
export class SmtpSettings
{
    private static readonly HostShape = /^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/
    private static readonly PortShape = /^[0-9]{1,5}$/
    private static readonly ControlCharacters = /[\u0000-\u001f\u007f]/
    private static readonly MaxPort = 65535
    private static readonly Utf8 = 'utf8'
    private static readonly BadHostMessage = 'SmtpSettings: Host must be a host name or IPv4 address'
    private static readonly BadPortMessage = 'SmtpSettings: Port must be an integer from 1 to 65535'
    private static readonly BadTlsMessage = 'SmtpSettings: Tls must be implicit or starttls (plaintext SMTP is not offered)'
    private static readonly BadUserMessage = 'SmtpSettings: User must be a non-empty single line'
    private static readonly BadFromMessage = 'SmtpSettings: From must be a mail address (optionally Name <address>, a plain name)'
    private static readonly NoPasswordFileMessage = 'SmtpSettings: the password file is required'
    private static readonly UnreadablePasswordMessage = 'SmtpSettings: the password file cannot be read: '
    private static readonly EmptyPasswordMessage = 'SmtpSettings: the password file is empty: '
    private static readonly UnreadableCaMessage = 'SmtpSettings: the CA file cannot be read: '
    private static readonly DescriptionPrefix = 'smtp '
    private static readonly PortSeparator = ':'
    private static readonly TlsOpen = ' ('
    private static readonly TlsClose = ')'
    private static readonly FromInfix = ' from '

    readonly #password: string

    private constructor(
        public readonly Host: string,
        public readonly Port: number,
        public readonly Tls: SmtpTls,
        public readonly User: string,
        public readonly PasswordFile: string,
        public readonly From: string,
        /** The plain address of From (the envelope sender). */
        public readonly FromAddress: string,
        /** The display name of From, when it has one. */
        public readonly FromName: string | undefined,
        /** The extra CA certificate(s) (PEM), when a CA file was given. */
        public readonly Ca: string | undefined,
        password: string,
    )
    {
        this.#password = password
        Object.freeze(this)
    }

    public static FromValues(values: SmtpSettingsValues): SmtpSettings
    {
        const K = SmtpSettings
        if (typeof values.Host !== 'string' || !K.HostShape.test(values.Host))
        {
            throw new Error(K.BadHostMessage)
        }
        const port = K.PortOf(values.Port)
        const tls = Object.values(SmtpTls).find(mode => mode === values.Tls)
        if (tls === undefined)
        {
            throw new Error(K.BadTlsMessage)
        }
        if (typeof values.User !== 'string' || values.User.trim().length === 0 || K.ControlCharacters.test(values.User))
        {
            throw new Error(K.BadUserMessage)
        }
        const sender = typeof values.From === 'string' ? MailAddress.SenderOf(values.From) : undefined
        if (sender === undefined)
        {
            throw new Error(K.BadFromMessage)
        }
        const password = K.ReadPassword(values.PasswordFile)
        const ca = values.CaFile === undefined ? undefined : K.ReadCa(values.CaFile)
        return new SmtpSettings(values.Host, port, tls, values.User, values.PasswordFile, values.From, sender.Address, sender.Name, ca, password)
    }

    /**
     * The certificate authorities a TLS connection trusts: undefined without a CA file (Node's default, the system
     * roots), otherwise the system roots plus the CA file. Node's `ca` option replaces the defaults, so the roots are
     * listed explicitly: a private relay's CA is added, never substituted for the public roots.
     */
    public TrustedCas(): readonly string[] | undefined
    {
        return this.Ca === undefined ? undefined : [...rootCertificates, this.Ca]
    }

    /** The SMTP password, for the transport's AUTH only: never log, serialise or put it in a message. */
    public RevealPassword(): string
    {
        return this.#password
    }

    /** Everything but the password (and the CA's content). */
    public toJSON(): Record<string, unknown>
    {
        return { Host: this.Host, Port: this.Port, Tls: this.Tls, User: this.User, PasswordFile: this.PasswordFile, From: this.From }
    }

    /** `smtp <host>:<port> (<tls>) from <from>`: no user, no password. */
    public toString(): string
    {
        const K = SmtpSettings
        return K.DescriptionPrefix + this.Host + K.PortSeparator + this.Port + K.TlsOpen + this.Tls + K.TlsClose + K.FromInfix + this.From
    }

    private static PortOf(raw: number | string): number
    {
        const K = SmtpSettings
        const port = typeof raw === 'string' && K.PortShape.test(raw) ? Number(raw) : raw
        if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > K.MaxPort)
        {
            throw new Error(K.BadPortMessage)
        }
        return port
    }

    private static ReadPassword(file: string): string
    {
        const K = SmtpSettings
        if (typeof file !== 'string' || file.length === 0)
        {
            throw new Error(K.NoPasswordFileMessage)
        }
        let content: string
        try
        {
            content = readFileSync(file, K.Utf8)
        }
        catch (err)
        {
            // The code only (ENOENT, EACCES): an fs message names the path, never the content, but keep it minimal.
            throw new Error(K.UnreadablePasswordMessage + file + K.TlsOpen + String((err as NodeJS.ErrnoException).code) + K.TlsClose)
        }
        const password = content.trim()
        if (password.length === 0)
        {
            throw new Error(K.EmptyPasswordMessage + file)
        }
        return password
    }

    private static ReadCa(file: string): string
    {
        const K = SmtpSettings
        try
        {
            return readFileSync(file, K.Utf8)
        }
        catch (err)
        {
            throw new Error(K.UnreadableCaMessage + file + K.TlsOpen + String((err as NodeJS.ErrnoException).code) + K.TlsClose)
        }
    }
}
