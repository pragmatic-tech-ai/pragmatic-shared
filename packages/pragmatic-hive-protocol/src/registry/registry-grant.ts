import { StrictFields } from '../wire/strict-fields.js'
import { ProtocolNames } from '../wire/protocol-names.js'

/** The members the registry grant messages share. */
class RegistryGrantFields
{
    public static readonly HiveId = 'HiveId'
    public static readonly Registry = 'Registry'
    public static readonly IssuedAt = 'IssuedAt'
    public static readonly ExpiresAt = 'ExpiresAt'
    public static readonly RegistryPattern = /^registry\.pragmatic-tech\.ai$/
}

/**
 * A hive asking the platform for a pull grant for the image proxy (`MessageKind.RegistryGrantRequest`, signed by the
 * hive). The body is empty: the signed issuer already names the hive.
 */
export class RegistryGrantRequest
{
    private static readonly Members: readonly string[] = []

    private constructor()
    {
    }

    public static Create(): RegistryGrantRequest
    {
        return RegistryGrantRequest.Parse({})
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): RegistryGrantRequest
    {
        StrictFields.Exactly(value, RegistryGrantRequest.Members, path)
        return new RegistryGrantRequest()
    }

    public ToJson(): Record<string, never>
    {
        return {}
    }
}

export interface RegistryGrantJson
{
    HiveId: string
    Registry: string
    IssuedAt: string
    ExpiresAt: string
}

/**
 * The platform's pull grant (`MessageKind.RegistryGrant`, signed by the trust root, addressed to the hive): the hive
 * may pull release images from `Registry` between `IssuedAt` and `ExpiresAt`. It travels to the proxy as the password
 * of the hive's imagePullSecret (`RegistryGrantToken`), and the proxy checks it with the trust root's public key only.
 */
export class RegistryGrant
{
    /** The image proxy's host name. */
    public static readonly RegistryHost = 'registry.pragmatic-tech.ai'
    /** A grant is valid for a day; the agent renews it every twelve hours. */
    public static readonly LifetimeMs = 86_400_000
    private static readonly Members: readonly string[] = [RegistryGrantFields.HiveId, RegistryGrantFields.Registry, RegistryGrantFields.IssuedAt, RegistryGrantFields.ExpiresAt]

    private constructor(public readonly HiveId: string, public readonly Registry: string, public readonly IssuedAt: Date, public readonly ExpiresAt: Date)
    {
    }

    /** A grant for `hiveId` valid from `issuedAt` for the standard lifetime. */
    public static Issue(hiveId: string, issuedAt: Date): RegistryGrant
    {
        return RegistryGrant.Parse({
            HiveId: hiveId,
            Registry: RegistryGrant.RegistryHost,
            IssuedAt: issuedAt.toISOString(),
            ExpiresAt: new Date(issuedAt.getTime() + RegistryGrant.LifetimeMs).toISOString(),
        })
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): RegistryGrant
    {
        const F = RegistryGrantFields
        const fields = StrictFields.Exactly(value, RegistryGrant.Members, path)
        return new RegistryGrant(
            fields.String(F.HiveId, { Pattern: ProtocolNames.Label }),
            fields.String(F.Registry, { Pattern: F.RegistryPattern }),
            fields.Timestamp(F.IssuedAt),
            fields.Timestamp(F.ExpiresAt))
    }

    public ToJson(): RegistryGrantJson
    {
        return { HiveId: this.HiveId, Registry: this.Registry, IssuedAt: this.IssuedAt.toISOString(), ExpiresAt: this.ExpiresAt.toISOString() }
    }
}
