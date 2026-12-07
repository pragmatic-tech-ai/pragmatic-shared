import { createServer, type Server, type Socket } from 'node:net'
import { createServer as createTlsServer, TLSSocket } from 'node:tls'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** How the fake server receives connections: TLS from the first byte (465) or plain with STARTTLS (587). */
export enum FakeSmtpMode
{
    Implicit = 'implicit',
    StartTls = 'starttls',
    /** Plain, never advertising STARTTLS (a server a STARTTLS client must refuse to authenticate on). */
    PlainOnly = 'plain-only',
    /** Accepts the connection and never greets (a server that hangs). */
    Silent = 'silent',
    /** Plain with STARTTLS offered, but answers EHLO one byte every 100 ms, forever (a relay that trickles). */
    Trickle = 'trickle',
}

/** One message the fake server accepted: the envelope and the DATA as received (dot-unstuffed). */
export class FakeSmtpMessage
{
    public constructor(public readonly From: string, public readonly To: readonly string[], public readonly Data: string, public readonly User: string)
    {
    }
}

/** The localhost certificate (CN=localhost, SAN localhost + 127.0.0.1) the fake server presents. */
export class FakeSmtpTls
{
    public static readonly Folder = join(import.meta.dirname, '..', 'fixtures')
    public static readonly Key = readFileSync(join(FakeSmtpTls.Folder, 'localhost-test.key.pem'))
    public static readonly Cert = readFileSync(join(FakeSmtpTls.Folder, 'localhost-test.cert.pem'))
    public static readonly CertFile = join(FakeSmtpTls.Folder, 'localhost-test.cert.pem')
}

/** The state of one SMTP session. */
class FakeSmtpSession
{
    public Buffer = ''
    public InData = false
    public Data: string[] = []
    public From = ''
    public To: string[] = []
    public User = ''
    public Authenticated = false
    public Secure = false
    /** Set while an AUTH exchange waits for the client's next line. */
    public AuthStep: 'plain' | 'login-user' | 'login-pass' | undefined = undefined
    public LoginUser = ''

    public constructor(public Socket: Socket)
    {
    }
}

/**
 * An in-process SMTP server on node:net / node:tls for the sender's tests: EHLO, STARTTLS, AUTH PLAIN and LOGIN,
 * MAIL, RCPT, DATA, RSET, NOOP and QUIT, just enough of RFC 5321 for nodemailer. It records what it accepted and
 * every command line (AUTH payloads included), so a test can assert what crossed the wire.
 */
export class FakeSmtpServer
{
    private static readonly Crlf = '\r\n'
    private static readonly DataEnd = '.'
    private static readonly Host = '127.0.0.1'

    public readonly Messages: FakeSmtpMessage[] = []
    public readonly Commands: string[] = []
    /** Recipients RCPT refuses with a 550 that echoes the address (as real servers do). */
    public readonly Refused = new Set<string>()
    /** How many client connections have closed. */
    public Closed = 0
    private readonly server: Server
    private readonly sockets = new Set<Socket>()

    public constructor(private readonly mode: FakeSmtpMode, private readonly user: string, private readonly password: string)
    {
        const onConnection = (socket: Socket): void => this.Accept(socket)
        this.server = mode === FakeSmtpMode.Implicit
            ? createTlsServer({ key: FakeSmtpTls.Key, cert: FakeSmtpTls.Cert }, onConnection)
            : createServer(onConnection)
    }

    public get Port(): number
    {
        return (this.server.address() as AddressInfo).port
    }

    public async Listen(): Promise<this>
    {
        await new Promise<void>(resolve => this.server.listen(0, FakeSmtpServer.Host, resolve))
        return this
    }

    public async Close(): Promise<void>
    {
        for (const socket of this.sockets)
        {
            socket.destroy()
        }
        await new Promise<void>(resolve => this.server.close(() => resolve()))
    }

    /** A port nothing listens on (bound, then released). */
    public static async FreePort(): Promise<number>
    {
        const probe = createServer()
        await new Promise<void>(resolve => probe.listen(0, FakeSmtpServer.Host, resolve))
        const port = (probe.address() as AddressInfo).port
        await new Promise<void>(resolve => probe.close(() => resolve()))
        return port
    }

    private Accept(socket: Socket): void
    {
        this.sockets.add(socket)
        socket.on('close', () =>
        {
            this.sockets.delete(socket)
            this.Closed++
        })
        socket.on('error', () => undefined)
        if (this.mode === FakeSmtpMode.Silent)
        {
            return
        }
        const session = new FakeSmtpSession(socket)
        session.Secure = this.mode === FakeSmtpMode.Implicit
        this.Bind(session)
        this.Reply(session, '220 fake.smtp ESMTP ready')
    }

    private Bind(session: FakeSmtpSession): void
    {
        session.Socket.setEncoding('utf8')
        session.Socket.on('data', (chunk: string) =>
        {
            session.Buffer += chunk
            let at = session.Buffer.indexOf(FakeSmtpServer.Crlf)
            while (at >= 0)
            {
                const line = session.Buffer.slice(0, at)
                session.Buffer = session.Buffer.slice(at + FakeSmtpServer.Crlf.length)
                if (this.Line(session, line))
                {
                    return
                }
                at = session.Buffer.indexOf(FakeSmtpServer.Crlf)
            }
        })
    }

    /** Handles one line; true when the session's socket was replaced (STARTTLS) and reading must stop here. */
    private Line(session: FakeSmtpSession, line: string): boolean
    {
        if (session.InData)
        {
            if (line === FakeSmtpServer.DataEnd)
            {
                session.InData = false
                this.Messages.push(new FakeSmtpMessage(session.From, [...session.To], session.Data.join(FakeSmtpServer.Crlf), session.User))
                session.Data = []
                this.Reply(session, '250 2.0.0 queued')
            }
            else
            {
                session.Data.push(line.startsWith('..') ? line.slice(1) : line)
            }
            return false
        }
        this.Commands.push(line)
        if (session.AuthStep !== undefined)
        {
            this.AuthLine(session, line)
            return false
        }
        const verb = line.split(' ')[0].toUpperCase()
        const rest = line.slice(verb.length).trim()
        switch (verb)
        {
            case 'EHLO':
                if (this.mode === FakeSmtpMode.Trickle)
                {
                    const trickle = setInterval(() => session.Socket.destroyed ? clearInterval(trickle) : session.Socket.write('2'), 100)
                    session.Socket.on('close', () => clearInterval(trickle))
                    return false
                }
            case 'HELO':
            {
                const lines = ['250-fake.smtp', '250-AUTH PLAIN LOGIN', '250-8BITMIME']
                if (this.mode === FakeSmtpMode.StartTls && !session.Secure)
                {
                    lines.push('250-STARTTLS')
                }
                lines.push('250 SIZE 10485760')
                this.Reply(session, lines.join(FakeSmtpServer.Crlf))
                return false
            }
            case 'STARTTLS':
            {
                if (this.mode !== FakeSmtpMode.StartTls || session.Secure)
                {
                    this.Reply(session, '502 5.5.1 STARTTLS not offered')
                    return false
                }
                this.Reply(session, '220 2.0.0 go ahead')
                session.Socket.removeAllListeners('data')
                const secure = new TLSSocket(session.Socket, { isServer: true, key: FakeSmtpTls.Key, cert: FakeSmtpTls.Cert })
                secure.on('error', () => undefined)
                this.sockets.add(secure)
                const upgraded = new FakeSmtpSession(secure)
                upgraded.Secure = true
                this.Bind(upgraded)
                return true
            }
            case 'AUTH':
                this.Auth(session, rest)
                return false
            case 'MAIL':
                if (!session.Authenticated)
                {
                    this.Reply(session, '530 5.7.0 authentication required')
                    return false
                }
                session.From = FakeSmtpServer.Angle(rest)
                session.To = []
                this.Reply(session, '250 2.1.0 ok')
                return false
            case 'RCPT':
            {
                const recipient = FakeSmtpServer.Angle(rest)
                if (this.Refused.has(recipient))
                {
                    this.Reply(session, '550 5.1.1 <' + recipient + '>: Recipient address rejected')
                    return false
                }
                session.To.push(recipient)
                this.Reply(session, '250 2.1.5 ok')
                return false
            }
            case 'DATA':
                session.InData = true
                this.Reply(session, '354 end with <CRLF>.<CRLF>')
                return false
            case 'RSET':
            case 'NOOP':
                this.Reply(session, '250 2.0.0 ok')
                return false
            case 'QUIT':
                this.Reply(session, '221 2.0.0 bye')
                session.Socket.end()
                return false
            default:
                this.Reply(session, '502 5.5.2 not implemented')
                return false
        }
    }

    private Auth(session: FakeSmtpSession, rest: string): void
    {
        const [mechanism, initial] = rest.split(' ')
        if (mechanism.toUpperCase() === 'PLAIN')
        {
            if (initial === undefined)
            {
                session.AuthStep = 'plain'
                this.Reply(session, '334 ')
                return
            }
            this.Plain(session, initial)
            return
        }
        if (mechanism.toUpperCase() === 'LOGIN')
        {
            if (initial !== undefined)
            {
                session.LoginUser = FakeSmtpServer.Decode(initial)
                session.AuthStep = 'login-pass'
                this.Reply(session, '334 ' + Buffer.from('Password:').toString('base64'))
                return
            }
            session.AuthStep = 'login-user'
            this.Reply(session, '334 ' + Buffer.from('Username:').toString('base64'))
            return
        }
        this.Reply(session, '504 5.5.4 mechanism not supported')
    }

    private AuthLine(session: FakeSmtpSession, line: string): void
    {
        const step = session.AuthStep
        session.AuthStep = undefined
        if (step === 'plain')
        {
            this.Plain(session, line)
        }
        else if (step === 'login-user')
        {
            session.LoginUser = FakeSmtpServer.Decode(line)
            session.AuthStep = 'login-pass'
            this.Reply(session, '334 ' + Buffer.from('Password:').toString('base64'))
        }
        else
        {
            this.Verdict(session, session.LoginUser, FakeSmtpServer.Decode(line))
        }
    }

    private Plain(session: FakeSmtpSession, payload: string): void
    {
        const parts = FakeSmtpServer.Decode(payload).split('\u0000')
        this.Verdict(session, parts[1] ?? '', parts[2] ?? '')
    }

    private Verdict(session: FakeSmtpSession, user: string, password: string): void
    {
        if (user === this.user && password === this.password)
        {
            session.Authenticated = true
            session.User = user
            this.Reply(session, '235 2.7.0 authenticated')
            return
        }
        this.Reply(session, '535 5.7.8 authentication failed for ' + user + ' with ' + password)
    }

    private Reply(session: FakeSmtpSession, text: string): void
    {
        session.Socket.write(text + FakeSmtpServer.Crlf)
    }

    private static Angle(text: string): string
    {
        const match = /<([^>]*)>/.exec(text)
        return match === null ? '' : match[1]
    }

    private static Decode(base64: string): string
    {
        return Buffer.from(base64, 'base64').toString('utf8')
    }
}
