import { StrictFields } from '../wire/strict-fields.js'
import { TunnelNames } from '../tunnel/tunnel.js'

/** The members the three DNS-01 messages share. */
class DnsChallengeFields
{
    public static readonly Name = 'Name'
    public static readonly Value = 'Value'
    /** An ACME DNS-01 TXT value: the SHA-256 key authorisation digest, base64url without padding. */
    public static readonly ValuePattern = /^[A-Za-z0-9_-]{43}$/
}

/**
 * A hive asking the platform to publish the DNS-01 challenge for one of its own names (`MessageKind.DnsChallengeRequest`,
 * signed by the hive): the platform writes TXT `_acme-challenge.<Name>` with `Value` and answers `DnsChallengeReady`
 * once the record is visible. The name is one label under the hive domain; whether it is the hive's own is the
 * platform's check.
 */
export class DnsChallengeRequest
{
    private static readonly Members: readonly string[] = [DnsChallengeFields.Name, DnsChallengeFields.Value]

    private constructor(public readonly Name: string, public readonly Value: string)
    {
    }

    public static Create(name: string, value: string): DnsChallengeRequest
    {
        return DnsChallengeRequest.Parse({ Name: name, Value: value })
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): DnsChallengeRequest
    {
        const fields = StrictFields.Exactly(value, DnsChallengeRequest.Members, path)
        return new DnsChallengeRequest(
            fields.Read(DnsChallengeFields.Name, (raw, at) => TunnelNames.One(raw, at)),
            fields.String(DnsChallengeFields.Value, { Pattern: DnsChallengeFields.ValuePattern }))
    }

    public ToJson(): { Name: string, Value: string }
    {
        return { Name: this.Name, Value: this.Value }
    }
}

/** The platform's answer to a request (`MessageKind.DnsChallengeReady`): the TXT record for `Name` is published. */
export class DnsChallengeReady
{
    private static readonly Members: readonly string[] = [DnsChallengeFields.Name]

    private constructor(public readonly Name: string)
    {
    }

    public static Create(name: string): DnsChallengeReady
    {
        return DnsChallengeReady.Parse({ Name: name })
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): DnsChallengeReady
    {
        const fields = StrictFields.Exactly(value, DnsChallengeReady.Members, path)
        return new DnsChallengeReady(fields.Read(DnsChallengeFields.Name, (raw, at) => TunnelNames.One(raw, at)))
    }

    public ToJson(): { Name: string }
    {
        return { Name: this.Name }
    }
}

/** The hive telling the platform the challenge for `Name` is done (`MessageKind.DnsChallengeClear`): remove the TXT record. */
export class DnsChallengeClear
{
    private static readonly Members: readonly string[] = [DnsChallengeFields.Name]

    private constructor(public readonly Name: string)
    {
    }

    public static Create(name: string): DnsChallengeClear
    {
        return DnsChallengeClear.Parse({ Name: name })
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): DnsChallengeClear
    {
        const fields = StrictFields.Exactly(value, DnsChallengeClear.Members, path)
        return new DnsChallengeClear(fields.Read(DnsChallengeFields.Name, (raw, at) => TunnelNames.One(raw, at)))
    }

    public ToJson(): { Name: string }
    {
        return { Name: this.Name }
    }
}
