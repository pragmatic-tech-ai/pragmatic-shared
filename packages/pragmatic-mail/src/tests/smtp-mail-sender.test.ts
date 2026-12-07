import { describe, it, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { MailMessage } from '../mail-message.js'
import { SmtpMailSender, SmtpSendError } from '../smtp-mail-sender.js'
import { SmtpSettings, SmtpTls } from '../smtp-settings.js'
import { FakeSmtpMode, FakeSmtpServer, FakeSmtpTls } from './support/fake-smtp-server.js'

class SenderKit
{
    public static readonly User = 'mailer@example.com'
    public static readonly Password = 'Corr3ct-H0rse-Battery'
    public static Folder = ''
    public static Server: FakeSmtpServer | undefined

    public static async Start(mode: FakeSmtpMode, password: string = SenderKit.Password): Promise<FakeSmtpServer>
    {
        SenderKit.Server = await new FakeSmtpServer(mode, SenderKit.User, password).Listen()
        return SenderKit.Server
    }

    public static Settings(port: number, tls: SmtpTls, ca: boolean = true): SmtpSettings
    {
        return SmtpSettings.FromValues({
            Host: 'localhost', Port: port, Tls: tls, User: SenderKit.User, PasswordFile: join(SenderKit.Folder, 'password'),
            From: 'Pragmatic <noreply@example.com>', CaFile: ca ? FakeSmtpTls.CertFile : undefined,
        })
    }

    public static Message(): MailMessage
    {
        return new MailMessage(['owner@example.com', 'ops@example.com'], 'Approval needed: platform.tenant.create', 'Action: platform.tenant.create\nOpen: https://admin.example.com/?approval=ap-1\n.\nend')
    }

    /** The error's every visible rendering: the password, the user and their base64 forms must appear in none. */
    public static AssertScrubbed(err: unknown): void
    {
        assert.ok(err instanceof SmtpSendError, String(err))
        const texts = [err.message, String(err), JSON.stringify(err), err.stack ?? '']
        const secrets = [
            SenderKit.Password, SenderKit.User,
            Buffer.from(SenderKit.Password).toString('base64'), Buffer.from(SenderKit.User).toString('base64'),
            Buffer.from('\u0000' + SenderKit.User + '\u0000' + SenderKit.Password).toString('base64'),
        ]
        for (const text of texts)
        {
            for (const secret of secrets)
            {
                assert.ok(!text.includes(secret), text)
            }
        }
        assert.equal((err as Error & { cause?: unknown }).cause, undefined)
    }
}

describe('SmtpMailSender', () =>
{
    before(async () =>
    {
        SenderKit.Folder = await mkdtemp(join(tmpdir(), 'pragmatic-mail-sender-'))
        await writeFile(join(SenderKit.Folder, 'password'), SenderKit.Password + '\n')
    })

    after(async () => await rm(SenderKit.Folder, { recursive: true, force: true }))

    afterEach(async () =>
    {
        await SenderKit.Server?.Close()
        SenderKit.Server = undefined
    })

    for (const [mode, tls] of [[FakeSmtpMode.Implicit, SmtpTls.Implicit], [FakeSmtpMode.StartTls, SmtpTls.StartTls]] as const)
    {
        it(`sends over ${tls}: authenticated envelope and a plain-text message`, async () =>
        {
            const server = await SenderKit.Start(mode)
            await new SmtpMailSender(SenderKit.Settings(server.Port, tls)).Send(SenderKit.Message())
            assert.equal(server.Messages.length, 1)
            const sent = server.Messages[0]
            assert.equal(sent.User, SenderKit.User)
            assert.equal(sent.From, 'noreply@example.com')
            assert.deepEqual(sent.To, ['owner@example.com', 'ops@example.com'])
            assert.match(sent.Data, /^Subject: Approval needed: platform\.tenant\.create$/m)
            assert.match(sent.Data, /^From: Pragmatic <noreply@example\.com>$/m)
            assert.match(sent.Data, /^To: owner@example\.com, ops@example\.com$/m)
            assert.match(sent.Data, /^Content-Type: text\/plain; charset=utf-8$/m)
            assert.ok(!/text\/html/i.test(sent.Data))
            assert.ok(sent.Data.includes('Open: https://admin.example.com/?approval=ap-1'))
            assert.ok(sent.Data.includes('\r\n.\r\nend'), 'a lone dot line survives dot-stuffing')
            if (tls === SmtpTls.StartTls)
            {
                assert.ok(server.Commands.includes('STARTTLS'), 'upgraded before AUTH')
                assert.ok(server.Commands.indexOf('STARTTLS') < server.Commands.findIndex(c => c.startsWith('AUTH')))
            }
        })
    }

    it('never authenticates in the clear: STARTTLS against a server that does not offer it fails before AUTH', async () =>
    {
        const server = await SenderKit.Start(FakeSmtpMode.PlainOnly)
        const err = await new SmtpMailSender(SenderKit.Settings(server.Port, SmtpTls.StartTls)).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        assert.equal(server.Commands.some(c => c.toUpperCase().startsWith('AUTH')), false)
        assert.equal(server.Messages.length, 0)
    })

    it('rejects an untrusted certificate (no CA given for the self-signed test server)', async () =>
    {
        const server = await SenderKit.Start(FakeSmtpMode.Implicit)
        const err = await new SmtpMailSender(SenderKit.Settings(server.Port, SmtpTls.Implicit, false)).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        assert.equal(server.Messages.length, 0)
    })

    it('throws SmtpSendError without the password or user when authentication fails (the server echoes them)', async () =>
    {
        const server = await SenderKit.Start(FakeSmtpMode.Implicit, 'a-different-password')
        const err = await new SmtpMailSender(SenderKit.Settings(server.Port, SmtpTls.Implicit)).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        assert.ok((err as Error).message.includes('535'), (err as Error).message)
        assert.ok(server.Commands.some(c => c.startsWith('AUTH')), 'the server did see an AUTH attempt')
        assert.equal(server.Messages.length, 0)
    })

    it('throws SmtpSendError when the connection is refused', async () =>
    {
        const port = await FakeSmtpServer.FreePort()
        const err = await new SmtpMailSender(SenderKit.Settings(port, SmtpTls.Implicit)).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        assert.match((err as Error).message, /ECONNREFUSED|connect/i)
    })

    it('gives up on a server that never greets (bounded by the greeting timeout)', async () =>
    {
        const server = await SenderKit.Start(FakeSmtpMode.Silent)
        const started = Date.now()
        const err = await new SmtpMailSender(SenderKit.Settings(server.Port, SmtpTls.StartTls), { ConnectionTimeoutMs: 300, GreetingTimeoutMs: 300, SocketTimeoutMs: 300, SendTimeoutMs: 5_000 }).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        assert.ok(Date.now() - started < 5_000)
    })

    it('never shows the password when the sender itself is logged', () =>
    {
        const sender = new SmtpMailSender(SenderKit.Settings(2525, SmtpTls.StartTls))
        for (const text of [inspect(sender, { showHidden: true, depth: 10 }), JSON.stringify(sender), String(sender)])
        {
            assert.ok(!text.includes(SenderKit.Password), text)
        }
    })

    it('bounds the whole send by its deadline, whatever the connection timeouts', async () =>
    {
        const server = await SenderKit.Start(FakeSmtpMode.Silent)
        const started = Date.now()
        const err = await new SmtpMailSender(SenderKit.Settings(server.Port, SmtpTls.StartTls), { ConnectionTimeoutMs: 10_000, GreetingTimeoutMs: 10_000, SocketTimeoutMs: 10_000, SendTimeoutMs: 300 }).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        assert.match((err as Error).message, /ETIMEDOUT: the send did not finish within 300 ms/)
        assert.ok(Date.now() - started < 3_000)
    })

    it('aborts a send to a relay that trickles its replies at the deadline, closing the connection', async () =>
    {
        const server = await SenderKit.Start(FakeSmtpMode.Trickle)
        const started = Date.now()
        const err = await new SmtpMailSender(SenderKit.Settings(server.Port, SmtpTls.StartTls), { ConnectionTimeoutMs: 10_000, GreetingTimeoutMs: 10_000, SocketTimeoutMs: 10_000, SendTimeoutMs: 500 }).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        assert.match((err as Error).message, /ETIMEDOUT: the send did not finish within 500 ms/)
        assert.ok(Date.now() - started < 3_000)
        const closedBy = Date.now() + 2_000
        while (server.Closed === 0 && Date.now() < closedBy)
        {
            await new Promise<void>(resolve => setTimeout(resolve, 20))
        }
        assert.equal(server.Closed, 1, 'the client closed its connection when the deadline aborted the send')
    })

    it('fails when every recipient is refused, without the addresses or the server reply in the error', async () =>
    {
        const server = await SenderKit.Start(FakeSmtpMode.Implicit)
        server.Refused.add('owner@example.com')
        server.Refused.add('ops@example.com')
        const err = await new SmtpMailSender(SenderKit.Settings(server.Port, SmtpTls.Implicit)).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        const text = (err as Error).message
        for (const absent of ['owner@example.com', 'ops@example.com', 'noreply@example.com', 'Recipient address rejected', String.fromCharCode(13), String.fromCharCode(10)])
        {
            assert.ok(!text.includes(absent), text)
        }
        assert.match(text, /^EENVELOPE: RCPT answered 550$/)
        assert.equal(server.Messages.length, 0)
    })

    it('fails when some recipients are refused, naming only the count', async () =>
    {
        const server = await SenderKit.Start(FakeSmtpMode.Implicit)
        server.Refused.add('ops@example.com')
        const err = await new SmtpMailSender(SenderKit.Settings(server.Port, SmtpTls.Implicit)).Send(SenderKit.Message()).then(() => undefined, (e: unknown) => e)
        SenderKit.AssertScrubbed(err)
        assert.equal((err as Error).message, 'EENVELOPE: recipients refused: 1 of 2')
        assert.deepEqual(server.Messages.map(m => m.To), [['owner@example.com']])
    })

    it('sends to an IP-address host without a server name (no SNI deprecation warning)', async () =>
    {
        const warnings: string[] = []
        const onWarning = (warning: Error & { code?: string }): void => { warnings.push(String(warning.code)) }
        process.on('warning', onWarning)
        try
        {
            const server = await SenderKit.Start(FakeSmtpMode.Implicit)
            const settings = SmtpSettings.FromValues({ Host: '127.0.0.1', Port: server.Port, Tls: SmtpTls.Implicit, User: SenderKit.User, PasswordFile: join(SenderKit.Folder, 'password'), From: 'noreply@example.com', CaFile: FakeSmtpTls.CertFile })
            await new SmtpMailSender(settings).Send(SenderKit.Message())
            await new Promise<void>(resolve => setImmediate(resolve))
            assert.equal(server.Messages.length, 1)
            assert.ok(!warnings.includes('DEP0123'), warnings.join(','))
        }
        finally
        {
            process.off('warning', onWarning)
        }
    })

    it('defaults its connection and greeting timeouts to 10 s and the whole send to 60 s', () =>
    {
        assert.equal(SmtpMailSender.DefaultTimeouts.ConnectionTimeoutMs, 10_000)
        assert.equal(SmtpMailSender.DefaultTimeouts.GreetingTimeoutMs, 10_000)
        assert.equal(SmtpMailSender.DefaultTimeouts.SendTimeoutMs, 60_000)
    })
})
