import { StrictFields } from '../wire/strict-fields.js'
import { DecodeReason } from '../wire/protocol-decode-error.js'
import { ProtocolNames } from '../wire/protocol-names.js'

/** The members the parent-link grant messages share, and the shapes of the ones the request does not carry. */
class ParentLinkGrantFields
{
    public static readonly HiveId = 'HiveId'
    public static readonly Issuer = 'Issuer'
    public static readonly ClientId = 'ClientId'
    public static readonly ClientSecret = 'ClientSecret'
    public static readonly Groups = 'Groups'
    public static readonly GroupsClaim = 'GroupsClaim'
    public static readonly IssuedAt = 'IssuedAt'
    public static readonly ExpiresAt = 'ExpiresAt'
    /** The broker client secret: base64url, as the provisioner mints it (`randomBytes(32).base64url`), bounded. */
    public static readonly SecretPattern = /^[A-Za-z0-9_-]{16,256}$/
    /** A group name or a groups-claim name: printable ASCII, no spaces (a Keycloak-style `/parent/child` path fits). */
    public static readonly NamePattern = ProtocolNames.Subject
    /** A tenant realm maps at least its org-admin group, and in the two-tier model its own per-tenant group too; a handful of groups is ample. */
    public static readonly MaxGroups = 16
}

/**
 * A hive asking the platform for its tenant realm's parent link (`MessageKind.ParentLinkRequest`, signed by the hive).
 * The body is empty: the signed issuer already names the hive, and the hive hosts exactly one tenant realm.
 */
export class ParentLinkRequest
{
    private static readonly Members: readonly string[] = []

    private constructor()
    {
    }

    public static Create(): ParentLinkRequest
    {
        return ParentLinkRequest.Parse({})
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): ParentLinkRequest
    {
        StrictFields.Exactly(value, ParentLinkRequest.Members, path)
        return new ParentLinkRequest()
    }

    public ToJson(): Record<string, never>
    {
        return {}
    }
}

export interface ParentLinkGrantJson
{
    HiveId: string
    Issuer: string
    ClientId: string
    ClientSecret: string
    Groups: string[]
    GroupsClaim: string | null
    IssuedAt: string
    ExpiresAt: string
}

/**
 * The platform's parent link for a hive's tenant realm (`MessageKind.ParentLinkGrant`, signed by the trust root,
 * addressed to the hive): the org parent's OIDC `Issuer` the tenant realm delegates human sign-in to, the broker
 * `ClientId`/`ClientSecret` registered for this tenant at that parent, the operator `Groups` that map to the tenant
 * `admin` role (the org-admin group every tenant maps, plus this tenant's own per-tenant admin group — two-tier), and the
 * optional `GroupsClaim` when the parent does not use the default. The hive writes these into the
 * `pragmatic-parent-link` Secret the enrolment seeder reads. Confidentiality in flight is the enrolled TLS channel's
 * (as the registry grant's is); authenticity and the bind to this hive are the trust-root signature plus the re-check
 * that `HiveId` equals the envelope audience.
 */
export class ParentLinkGrant
{
    /** A grant is valid for a day; the agent renews it every twelve hours, picking up a rotated secret. */
    public static readonly LifetimeMs = 86_400_000
    private static readonly Members: readonly string[] = [
        ParentLinkGrantFields.HiveId,
        ParentLinkGrantFields.Issuer,
        ParentLinkGrantFields.ClientId,
        ParentLinkGrantFields.ClientSecret,
        ParentLinkGrantFields.Groups,
        ParentLinkGrantFields.GroupsClaim,
        ParentLinkGrantFields.IssuedAt,
        ParentLinkGrantFields.ExpiresAt,
    ]

    private constructor(
        public readonly HiveId: string,
        public readonly Issuer: string,
        public readonly ClientId: string,
        public readonly ClientSecret: string,
        public readonly Groups: readonly string[],
        public readonly GroupsClaim: string | null,
        public readonly IssuedAt: Date,
        public readonly ExpiresAt: Date)
    {
    }

    /** A grant for `hiveId` carrying `link`, valid from `issuedAt` for the standard lifetime. */
    public static Issue(hiveId: string, link: ParentLinkMaterial, issuedAt: Date): ParentLinkGrant
    {
        return ParentLinkGrant.Parse({
            HiveId: hiveId,
            Issuer: link.Issuer,
            ClientId: link.ClientId,
            ClientSecret: link.ClientSecret,
            Groups: [...link.Groups],
            GroupsClaim: link.GroupsClaim ?? null,
            IssuedAt: issuedAt.toISOString(),
            ExpiresAt: new Date(issuedAt.getTime() + ParentLinkGrant.LifetimeMs).toISOString(),
        })
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): ParentLinkGrant
    {
        const F = ParentLinkGrantFields
        const fields = StrictFields.Exactly(value, ParentLinkGrant.Members, path)
        const groups = fields.Array(F.Groups, F.MaxGroups, (entry, at) => StrictFields.StringAt(entry, at, { Pattern: F.NamePattern }))
        if (groups.length === 0)
        {
            // A grant maps at least the org-admin group; an empty set would wire a parent link that grants nothing.
            throw fields.Refuse(F.Groups, DecodeReason.OutOfRange)
        }
        return new ParentLinkGrant(
            fields.String(F.HiveId, { Pattern: ProtocolNames.Label }),
            fields.String(F.Issuer, { Pattern: ProtocolNames.HttpsUrl, Max: 2048 }),
            fields.String(F.ClientId, { Pattern: ProtocolNames.Label }),
            fields.String(F.ClientSecret, { Pattern: F.SecretPattern }),
            groups,
            fields.NullableString(F.GroupsClaim, { Pattern: F.NamePattern }),
            fields.Timestamp(F.IssuedAt),
            fields.Timestamp(F.ExpiresAt))
    }

    public ToJson(): ParentLinkGrantJson
    {
        return {
            HiveId: this.HiveId,
            Issuer: this.Issuer,
            ClientId: this.ClientId,
            ClientSecret: this.ClientSecret,
            Groups: [...this.Groups],
            GroupsClaim: this.GroupsClaim,
            IssuedAt: this.IssuedAt.toISOString(),
            ExpiresAt: this.ExpiresAt.toISOString(),
        }
    }
}

/** The parent-link material the platform holds for a tenant and stamps into a grant (the non-timestamp payload). */
export interface ParentLinkMaterial
{
    Issuer: string
    ClientId: string
    ClientSecret: string
    /** The parent operator groups that map to the tenant `admin` role: the org-admin group plus this tenant's own per-tenant admin group (two-tier). At least one. */
    Groups: readonly string[]
    GroupsClaim: string | undefined
}
