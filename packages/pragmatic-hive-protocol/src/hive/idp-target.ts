import { CanonicalJson } from '../wire/canonical-json.js'
import { DecodeReason, ProtocolDecodeError } from '../wire/protocol-decode-error.js'
import { ProtocolNames } from '../wire/protocol-names.js'
import { StrictFields } from '../wire/strict-fields.js'
import { SealedBlob, type SealedBlobJson } from '../crypto/sealed-blob.js'
import type { SealingKeyPair, SealingPublicKey } from '../crypto/sealing-key.js'
import type { Participant } from '../envelope/participant.js'

export interface IdpTargetSecretJson
{
    AdminToken: string
    Ca: string
}

/**
 * The secret half of a tenant's in-hive IdP admin target: the admin bearer token and the cluster CA (PEM). It is the
 * only thing a `TenantIdpTargetHandover` carries sealed; the non-secret target (the admin/issuer host) the platform
 * derives itself from the hive's serving label. Sealed bytes travel as this object's canonical JSON, so both the hive
 * (sealing) and the platform (opening) agree on the shape without the CA or token being carried in the clear.
 */
export class IdpTargetSecret
{
    /** A bearer token is short; this is a generous ceiling, well inside the sealed-blob plaintext limit. */
    public static readonly MaxAdminTokenChars = 8192
    /** A CA bundle (one or a short chain of PEM certificates) is a few kilobytes; this keeps the sealed JSON within the blob limit. */
    public static readonly MaxCaChars = 32768
    private static readonly Field = { AdminToken: 'AdminToken', Ca: 'Ca' } as const
    private static readonly Members: readonly string[] = Object.values(IdpTargetSecret.Field)

    public constructor(public readonly AdminToken: string, public readonly Ca: string)
    {
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): IdpTargetSecret
    {
        const S = IdpTargetSecret
        const F = S.Field
        const fields = StrictFields.Exactly(value, S.Members, path)
        return new IdpTargetSecret(
            fields.String(F.AdminToken, { Max: S.MaxAdminTokenChars }),
            fields.String(F.Ca, { Max: S.MaxCaChars }))
    }

    /** The secret from the sealed-blob plaintext bytes, strictly parsed; non-JSON or the wrong shape is refused. */
    public static FromBytes(bytes: Buffer, path: string = StrictFields.Root): IdpTargetSecret
    {
        let parsed: unknown
        try
        {
            parsed = JSON.parse(bytes.toString('utf8'))
        }
        catch
        {
            throw new ProtocolDecodeError(path, DecodeReason.NotJson)
        }
        return IdpTargetSecret.Parse(parsed, path)
    }

    /** The canonical JSON bytes to seal: the one wire form both parties agree on. */
    public ToBytes(): Buffer
    {
        return CanonicalJson.Bytes({ AdminToken: this.AdminToken, Ca: this.Ca })
    }

    public ToJson(): IdpTargetSecretJson
    {
        return { AdminToken: this.AdminToken, Ca: this.Ca }
    }
}

export interface TenantIdpTargetHandoverJson
{
    Tenant: string
    TargetReference: string
    Rotation: number
    ExpiresAt: string
    Sealed: SealedBlobJson
}

export interface TenantIdpTargetHandoverOptions
{
    Hive: Participant
    Tenant: string
    Rotation: number
    ExpiresAt: Date
    Secret: IdpTargetSecret
    SealingKey: SealingPublicKey
}

/**
 * A tenant's in-hive IdP admin target, handed to the platform sealed (`MessageKind.TenantIdpTargetHandover`, signed by
 * the serving hive's key): the admin bearer token and cluster CA sealed to the platform's X25519 sealing key, with the
 * hive, tenant, reference, rotation number and expiry as authenticated context. The platform opens it straight into
 * its sealed store under the reference and reads it back synchronously when a governed action needs the tenant's IdP
 * admin target — so the frontdoor never holds cluster-admin over the hive mesh to read it live. The edge and any log
 * on the way see only ciphertext. Each refresh hands over a new target with a higher rotation number; the platform
 * keeps the newest. Modelled on `ClusterCredentialHandover`, keyed by tenant rather than placement.
 */
export class TenantIdpTargetHandover
{
    private static readonly ReferencePrefix = 'idp-targets/'
    private static readonly Field = { Tenant: 'Tenant', TargetReference: 'TargetReference', Rotation: 'Rotation', ExpiresAt: 'ExpiresAt', Sealed: 'Sealed' } as const
    private static readonly Members: readonly string[] = Object.values(TenantIdpTargetHandover.Field)

    private constructor(
        public readonly Tenant: string,
        public readonly TargetReference: string,
        public readonly Rotation: number,
        public readonly ExpiresAt: Date,
        public readonly Sealed: SealedBlob)
    {
    }

    /** The one reference a tenant's IdP target is stored under. */
    public static ReferenceFor(tenant: string): string
    {
        return TenantIdpTargetHandover.ReferencePrefix + tenant
    }

    public static Create(options: TenantIdpTargetHandoverOptions): TenantIdpTargetHandover
    {
        const T = TenantIdpTargetHandover
        const reference = T.ReferenceFor(options.Tenant)
        const context = T.Context(options.Hive, options.Tenant, reference, options.Rotation, options.ExpiresAt)
        const sealed = SealedBlob.Seal(options.Secret.ToBytes(), options.SealingKey, context)
        return T.Parse({ Tenant: options.Tenant, TargetReference: reference, Rotation: options.Rotation, ExpiresAt: options.ExpiresAt.toISOString(), Sealed: sealed.ToJson() })
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): TenantIdpTargetHandover
    {
        const T = TenantIdpTargetHandover
        const F = T.Field
        const fields = StrictFields.Exactly(value, T.Members, path)
        const handover = new TenantIdpTargetHandover(
            fields.String(F.Tenant, { Pattern: ProtocolNames.Tenant }),
            fields.String(F.TargetReference, { Max: 128, Pattern: ProtocolNames.CredentialReference }),
            fields.Integer(F.Rotation, { Min: 1 }),
            fields.Timestamp(F.ExpiresAt),
            fields.Read(F.Sealed, (raw, at) => SealedBlob.Parse(raw, at)))
        if (handover.TargetReference !== T.ReferenceFor(handover.Tenant))
        {
            throw fields.Refuse(F.TargetReference, DecodeReason.Inconsistent)
        }
        return handover
    }

    /** The IdP target secret, for the platform's sealing key pair, when `hive` (the verified issuer) sealed it for this context. */
    public Open(sealingKey: SealingKeyPair, hive: Participant): IdpTargetSecret
    {
        const bytes = this.Sealed.Open(sealingKey, TenantIdpTargetHandover.Context(hive, this.Tenant, this.TargetReference, this.Rotation, this.ExpiresAt))
        try
        {
            return IdpTargetSecret.FromBytes(bytes)
        }
        finally
        {
            bytes.fill(0)
        }
    }

    public ToJson(): TenantIdpTargetHandoverJson
    {
        return {
            Tenant: this.Tenant,
            TargetReference: this.TargetReference,
            Rotation: this.Rotation,
            ExpiresAt: this.ExpiresAt.toISOString(),
            Sealed: this.Sealed.ToJson(),
        }
    }

    private static Context(hive: Participant, tenant: string, reference: string, rotation: number, expiresAt: Date): Buffer
    {
        return CanonicalJson.Bytes({ Hive: hive.ToJson(), Tenant: tenant, TargetReference: reference, Rotation: rotation, ExpiresAt: expiresAt.toISOString() })
    }
}
