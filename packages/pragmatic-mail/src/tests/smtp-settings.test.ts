import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inspect } from 'node:util'
import { rootCertificates } from 'node:tls'
import { SmtpSettings, SmtpTls } from '../smtp-settings.js'
import type { SmtpSettingsValues } from '../smtp-settings.js'

class SettingsKit
{
    public static readonly Password = 'S3cret-Pa55word!'
    public static Folder = ''

    public static Values(overrides: Partial<SmtpSettingsValues> = {}): SmtpSettingsValues
    {
        return { Host: 'smtp.example.com', Port: 465, Tls: SmtpTls.Implicit, User: 'mailer@example.com', PasswordFile: join(SettingsKit.Folder, 'password'), From: 'Pragmatic <noreply@example.com>', ...overrides }
    }
}

describe('SmtpSettings', () =>
{
    before(async () =>
    {
        SettingsKit.Folder = await mkdtemp(join(tmpdir(), 'pragmatic-mail-settings-'))
        await writeFile(join(SettingsKit.Folder, 'password'), '  ' + SettingsKit.Password + '\n')
        await writeFile(join(SettingsKit.Folder, 'empty'), ' \n')
        await writeFile(join(SettingsKit.Folder, 'ca.pem'), '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n')
    })

    after(async () => await rm(SettingsKit.Folder, { recursive: true, force: true }))

    it('reads the password file (trimmed) and keeps every value', () =>
    {
        const settings = SmtpSettings.FromValues(SettingsKit.Values())
        assert.equal(settings.Host, 'smtp.example.com')
        assert.equal(settings.Port, 465)
        assert.equal(settings.Tls, SmtpTls.Implicit)
        assert.equal(settings.User, 'mailer@example.com')
        assert.equal(settings.From, 'Pragmatic <noreply@example.com>')
        assert.equal(settings.RevealPassword(), SettingsKit.Password)
        assert.equal(settings.FromName, 'Pragmatic')
        assert.equal(settings.FromAddress, 'noreply@example.com')
        assert.equal(settings.Ca, undefined)
    })

    it('accepts a numeric port string, STARTTLS and a CA file', () =>
    {
        const settings = SmtpSettings.FromValues(SettingsKit.Values({ Port: '587', Tls: 'starttls', CaFile: join(SettingsKit.Folder, 'ca.pem'), From: 'noreply@example.com' }))
        assert.equal(settings.Port, 587)
        assert.equal(settings.Tls, SmtpTls.StartTls)
        assert.ok(settings.Ca?.includes('BEGIN CERTIFICATE'))
    })

    it('never shows the password in JSON, String() or inspect', () =>
    {
        const settings = SmtpSettings.FromValues(SettingsKit.Values())
        for (const text of [JSON.stringify(settings), String(settings), `${settings}`, inspect(settings, { showHidden: true, depth: 5 })])
        {
            assert.ok(!text.includes(SettingsKit.Password), text)
        }
        assert.deepEqual(JSON.parse(JSON.stringify(settings)), { Host: 'smtp.example.com', Port: 465, Tls: 'implicit', User: 'mailer@example.com', PasswordFile: join(SettingsKit.Folder, 'password'), From: 'Pragmatic <noreply@example.com>' })
        assert.equal(String(settings), 'smtp smtp.example.com:465 (implicit) from Pragmatic <noreply@example.com>')
    })

    it('refuses plaintext and every other TLS mode', () =>
    {
        for (const tls of ['none', 'plain', 'off', '', 'IMPLICIT'])
        {
            assert.throws(() => SmtpSettings.FromValues(SettingsKit.Values({ Tls: tls })), /Tls/, tls)
        }
    })

    it('refuses a bad host, port, user or from address', () =>
    {
        const bad: Partial<SmtpSettingsValues>[] = [
            { Host: '' }, { Host: 'smtp example.com' }, { Host: 'smtp.example.com\r\nX' }, { Host: 'http://smtp.example.com' },
            { Port: 0 }, { Port: 65536 }, { Port: 25.5 }, { Port: '58x' }, { Port: '' },
            { User: '' }, { User: 'a\nb' },
            { From: '' }, { From: 'not-an-address' }, { From: 'a@b' }, { From: 'x@example.com\r\nBcc: y@example.com' }, { From: 'Name <bad>' }, { From: 'Ops: team <a@example.com>' }, { From: 'x@evil.example <a@example.com>' }, { From: 'a, b <a@example.com>' }, { From: 'a; b <a@example.com>' },
        ]
        for (const overrides of bad)
        {
            assert.throws(() => SmtpSettings.FromValues(SettingsKit.Values(overrides)), Error, JSON.stringify(overrides))
        }
    })

    it('refuses a missing or empty password file without echoing any content', () =>
    {
        assert.throws(() => SmtpSettings.FromValues(SettingsKit.Values({ PasswordFile: join(SettingsKit.Folder, 'missing') })), /password file/)
        assert.throws(() => SmtpSettings.FromValues(SettingsKit.Values({ PasswordFile: join(SettingsKit.Folder, 'empty') })), /empty/)
        assert.throws(() => SmtpSettings.FromValues(SettingsKit.Values({ PasswordFile: '' })), /password file/)
    })

    it('trusts the system roots plus the CA file, never the CA file alone', async () =>
    {
        const caFile = join(SettingsKit.Folder, 'ca-roots.pem')
        const caPem = await readFile(new URL('./fixtures/localhost-test.cert.pem', import.meta.url), 'utf8')
        await writeFile(caFile, caPem)
        const withCa = SmtpSettings.FromValues(SettingsKit.Values({ CaFile: caFile }))
        const trusted = withCa.TrustedCas()
        assert.ok(trusted !== undefined)
        assert.equal(trusted.length, rootCertificates.length + 1)
        assert.ok(rootCertificates.every(root => trusted.includes(root)), 'every system root stays trusted')
        assert.equal(trusted[trusted.length - 1], caPem)
        assert.equal(SmtpSettings.FromValues(SettingsKit.Values({})).TrustedCas(), undefined)
    })
})
