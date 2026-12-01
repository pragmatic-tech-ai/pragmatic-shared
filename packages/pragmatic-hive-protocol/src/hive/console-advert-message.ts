import { ProtocolNames } from '../wire/protocol-names.js'
import { StrictFields } from '../wire/strict-fields.js'

/**
 * Where a claimed email domain stands with the platform. Mirror of DomainApprovalState in pragmatic-tenant-plane (domain-verification-record.ts);
 * keep the string values in sync - a drift silently breaks the signed console-advert round-trip.
 */
export enum DomainVerificationState
{
    Approved = 'approved',
    Verified = 'verified',
    VerifiedContested = 'verified-contested',
    Revoked = 'revoked',
    Pending = 'pending',
}

/** Limits shared by the console-advert messages. */
class AdvertLimits
{
    public static readonly MaxFingerprints = 10000
    public static readonly MaxDomains = 256
    public static readonly MaxUrl = 2048
    public static readonly MaxTimestamp = 40
    public static readonly Fingerprint = /^[0-9a-f]{64}$/
    public static readonly Token = /^[A-Za-z0-9_-]{16,128}$/
    public static readonly States: readonly DomainVerificationState[] = Object.values(DomainVerificationState)
}

export interface DomainVerificationAnswerJson
{
    Domain: string
    Token: string
    Verified: boolean
    State: DomainVerificationState
    LastCheckedAt: string | null
}

/** One domain's verification as the platform answers it: the token to publish, whether its TXT record was last seen, its state. */
export class DomainVerificationAnswer
{
    private static readonly Field = { Domain: 'Domain', Token: 'Token', Verified: 'Verified', State: 'State', LastCheckedAt: 'LastCheckedAt' } as const
    private static readonly Members: readonly string[] = Object.values(DomainVerificationAnswer.Field)

    private constructor(
        public readonly Domain: string,
        public readonly Token: string,
        public readonly Verified: boolean,
        public readonly State: DomainVerificationState,
        public readonly LastCheckedAt: string | undefined)
    {
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): DomainVerificationAnswer
    {
        const F = DomainVerificationAnswer.Field
        const fields = StrictFields.Exactly(value, DomainVerificationAnswer.Members, path)
        return new DomainVerificationAnswer(
            fields.String(F.Domain, { Pattern: ProtocolNames.HostName }),
            fields.String(F.Token, { Max: 128, Pattern: AdvertLimits.Token }),
            fields.Boolean(F.Verified),
            fields.Enum(F.State, AdvertLimits.States),
            fields.NullableString(F.LastCheckedAt, { Max: AdvertLimits.MaxTimestamp }) ?? undefined)
    }

    public ToJson(): DomainVerificationAnswerJson
    {
        return { Domain: this.Domain, Token: this.Token, Verified: this.Verified, State: this.State, LastCheckedAt: this.LastCheckedAt ?? null }
    }
}

export interface ConsoleAdvertJson
{
    ConsoleUrl: string
    Fingerprints: string[]
    EmailDomains: string[]
}

/**
 * What an in-hive console tells the control plane about itself (`MessageKind.ConsoleAdvert`): where it is, the keyed
 * fingerprints of its account emails, and the email domains it claims. The body checks shape only; the URL's scheme and
 * host are the platform's to enforce.
 */
export class ConsoleAdvert
{
    private static readonly Field = { ConsoleUrl: 'ConsoleUrl', Fingerprints: 'Fingerprints', EmailDomains: 'EmailDomains' } as const
    private static readonly Members: readonly string[] = Object.values(ConsoleAdvert.Field)

    private constructor(
        public readonly ConsoleUrl: string,
        public readonly Fingerprints: readonly string[],
        public readonly EmailDomains: readonly string[])
    {
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): ConsoleAdvert
    {
        const F = ConsoleAdvert.Field
        const fields = StrictFields.Exactly(value, ConsoleAdvert.Members, path)
        return new ConsoleAdvert(
            fields.String(F.ConsoleUrl, { Max: AdvertLimits.MaxUrl }),
            fields.Array(F.Fingerprints, AdvertLimits.MaxFingerprints, (entry, at) => StrictFields.StringAt(entry, at, { Pattern: AdvertLimits.Fingerprint })),
            fields.Array(F.EmailDomains, AdvertLimits.MaxDomains, (entry, at) => StrictFields.StringAt(entry, at, { Pattern: ProtocolNames.HostName })))
    }

    public ToJson(): ConsoleAdvertJson
    {
        return { ConsoleUrl: this.ConsoleUrl, Fingerprints: [...this.Fingerprints], EmailDomains: [...this.EmailDomains] }
    }
}

export interface ConsoleAdvertAcceptedJson
{
    RefusedEmailDomains: string[]
    OwnerResetAt: string | null
    DomainVerifications: DomainVerificationAnswerJson[] | null
}

/**
 * The platform's answer to an advert (`MessageKind.ConsoleAdvertAccepted`): the domains it refused, the time of the
 * tenant's last operator Owner reset when there is one, and the verification of each accepted domain. The two optional
 * members travel as `null` when absent (the protocol's closed shapes list every member).
 */
export class ConsoleAdvertAccepted
{
    private static readonly Field = { RefusedEmailDomains: 'RefusedEmailDomains', OwnerResetAt: 'OwnerResetAt', DomainVerifications: 'DomainVerifications' } as const
    private static readonly Members: readonly string[] = Object.values(ConsoleAdvertAccepted.Field)

    private constructor(
        public readonly RefusedEmailDomains: readonly string[],
        public readonly OwnerResetAt: string | undefined,
        public readonly DomainVerifications: readonly DomainVerificationAnswer[] | undefined)
    {
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): ConsoleAdvertAccepted
    {
        const F = ConsoleAdvertAccepted.Field
        const fields = StrictFields.Exactly(value, ConsoleAdvertAccepted.Members, path)
        return new ConsoleAdvertAccepted(
            fields.Array(F.RefusedEmailDomains, AdvertLimits.MaxDomains, (entry, at) => StrictFields.StringAt(entry, at, { Pattern: ProtocolNames.HostName })),
            fields.NullableString(F.OwnerResetAt, { Max: AdvertLimits.MaxTimestamp }) ?? undefined,
            ConsoleAdvertAccepted.Verifications(value, fields))
    }

    private static Verifications(value: unknown, fields: StrictFields): readonly DomainVerificationAnswer[] | undefined
    {
        const name = ConsoleAdvertAccepted.Field.DomainVerifications
        if ((value as Record<string, unknown>)[name] === null)
        {
            return undefined
        }
        return fields.Array(name, AdvertLimits.MaxDomains, (entry, at) => DomainVerificationAnswer.Parse(entry, at))
    }

    public ToJson(): ConsoleAdvertAcceptedJson
    {
        return {
            RefusedEmailDomains: [...this.RefusedEmailDomains],
            OwnerResetAt: this.OwnerResetAt ?? null,
            DomainVerifications: this.DomainVerifications?.map(answer => answer.ToJson()) ?? null,
        }
    }
}

export interface ConsoleDomainVerifyJson
{
    Domain: string
}

/** The console asks the platform to check one claimed domain's TXT record now (`MessageKind.ConsoleDomainVerify`). */
export class ConsoleDomainVerify
{
    private static readonly Field = { Domain: 'Domain' } as const
    private static readonly Members: readonly string[] = Object.values(ConsoleDomainVerify.Field)

    private constructor(public readonly Domain: string)
    {
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): ConsoleDomainVerify
    {
        const fields = StrictFields.Exactly(value, ConsoleDomainVerify.Members, path)
        return new ConsoleDomainVerify(fields.String(ConsoleDomainVerify.Field.Domain, { Pattern: ProtocolNames.HostName }))
    }

    public ToJson(): ConsoleDomainVerifyJson
    {
        return { Domain: this.Domain }
    }
}

export interface ConsoleDomainVerifiedJson
{
    Verification: DomainVerificationAnswerJson
}

/** The platform's answer to a domain check (`MessageKind.ConsoleDomainVerified`): that domain's verification. */
export class ConsoleDomainVerified
{
    private static readonly Field = { Verification: 'Verification' } as const
    private static readonly Members: readonly string[] = Object.values(ConsoleDomainVerified.Field)

    private constructor(public readonly Verification: DomainVerificationAnswer)
    {
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): ConsoleDomainVerified
    {
        const fields = StrictFields.Exactly(value, ConsoleDomainVerified.Members, path)
        return new ConsoleDomainVerified(fields.Read(ConsoleDomainVerified.Field.Verification, (raw, at) => DomainVerificationAnswer.Parse(raw, at)))
    }

    public ToJson(): ConsoleDomainVerifiedJson
    {
        return { Verification: this.Verification.ToJson() }
    }
}
