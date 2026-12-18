import { JsonFields } from '@pragmatic-tech-ai/pragmatic-app-host'
import { CustomerApiError, CustomerErrorCode } from '../errors/customer-api-error.js'
import { CustomerIds } from './customer-ids.js'

/**
 * The cloud identity providers an org can attach to its parent realm ("connect your corporate IdP", T-B4). The string
 * values are the realm source kinds the IdP configures (`RealmSourceKind` in pragmatic-tenant-idp), so the platform
 * admin maps a provider to a source kind directly.
 */
export enum IdpProvider
{
    Google = 'google',
    Entra = 'entra',
    Oidc = 'oidc',
}

/**
 * `connect-idp`: attach the org's cloud IdP (Google Workspace, Microsoft Entra, or a generic OIDC provider) to its
 * parent realm. Client-scoped (the org is `ClientId`); the credentials are the OAuth client the org registered for
 * Pragmatic at its provider. Google needs `ProviderClientId` + `ProviderClientSecret` (and an optional `HostedDomain`);
 * Entra needs those plus `DirectoryTenantId`; OIDC needs those plus `Issuer` (and optional `DiscoveryUrl`, `Scopes`,
 * `GroupsClaim`). A field that does not belong to the chosen provider, or a malformed one, is `invalid-request`.
 */
export class ConnectIdpRequest
{
    private static readonly Field = {
        ClientId: CustomerIds.ClientIdField,
        Provider: 'Provider',
        ProviderClientId: 'ProviderClientId',
        ProviderClientSecret: 'ProviderClientSecret',
        Issuer: 'Issuer',
        DiscoveryUrl: 'DiscoveryUrl',
        DirectoryTenantId: 'DirectoryTenantId',
        HostedDomain: 'HostedDomain',
        Scopes: 'Scopes',
        GroupsClaim: 'GroupsClaim',
    } as const

    private static readonly Members: readonly string[] = Object.values(ConnectIdpRequest.Field)
    private static readonly Providers: readonly IdpProvider[] = Object.values(IdpProvider)
    private static readonly MaxClientId = 512
    private static readonly MaxSecret = 4096
    private static readonly MaxUrl = 512
    private static readonly MaxDomain = 253
    private static readonly MaxDirectoryTenantId = 128
    private static readonly MaxGroupsClaim = 128
    private static readonly MaxScopes = 20
    private static readonly MaxScope = 128
    /** A scope is one non-whitespace token (the realm asks for a space-separated list). */
    private static readonly ScopePattern = /^\S+$/

    public constructor(
        public readonly ClientId: string,
        public readonly Provider: IdpProvider,
        public readonly ProviderClientId: string,
        public readonly ProviderClientSecret: string,
        public readonly Issuer: string | null,
        public readonly DiscoveryUrl: string | null,
        public readonly DirectoryTenantId: string | null,
        public readonly HostedDomain: string | null,
        public readonly Scopes: readonly string[] | null,
        public readonly GroupsClaim: string | null)
    {
    }

    public static Parse(value: unknown): ConnectIdpRequest
    {
        const F = ConnectIdpRequest.Field
        const R = ConnectIdpRequest
        const fields = JsonFields.Of(value).OnlyKnown(R.Members)
        const provider = fields.Enum(F.Provider, R.Providers)
        const request = new ConnectIdpRequest(
            CustomerIds.ClientId(fields),
            provider,
            fields.String(F.ProviderClientId, { Max: R.MaxClientId }),
            fields.String(F.ProviderClientSecret, { Max: R.MaxSecret }),
            R.OptionalHttpsUrl(fields, F.Issuer, R.MaxUrl),
            R.OptionalHttpsUrl(fields, F.DiscoveryUrl, R.MaxUrl),
            fields.NullableString(F.DirectoryTenantId, { Max: R.MaxDirectoryTenantId }),
            fields.NullableString(F.HostedDomain, { Max: R.MaxDomain }),
            R.OptionalScopes(fields, F.Scopes),
            fields.NullableString(F.GroupsClaim, { Max: R.MaxGroupsClaim }))
        R.RequireForProvider(request)
        return request
    }

    public ToJson(): ConnectIdpRequestJson
    {
        const F = ConnectIdpRequest.Field
        const json: Record<string, unknown> = { [F.ClientId]: this.ClientId, [F.Provider]: this.Provider, [F.ProviderClientId]: this.ProviderClientId, [F.ProviderClientSecret]: this.ProviderClientSecret }
        ConnectIdpRequest.PutIf(json, F.Issuer, this.Issuer)
        ConnectIdpRequest.PutIf(json, F.DiscoveryUrl, this.DiscoveryUrl)
        ConnectIdpRequest.PutIf(json, F.DirectoryTenantId, this.DirectoryTenantId)
        ConnectIdpRequest.PutIf(json, F.HostedDomain, this.HostedDomain)
        ConnectIdpRequest.PutIf(json, F.GroupsClaim, this.GroupsClaim)
        if (this.Scopes !== null)
        {
            json[F.Scopes] = [...this.Scopes]
        }
        return json as ConnectIdpRequestJson
    }

    /** Each provider's required fields, so a request that could not configure the source is refused before it is sent. */
    private static RequireForProvider(request: ConnectIdpRequest): void
    {
        if (request.Provider === IdpProvider.Entra && request.DirectoryTenantId === null)
        {
            throw new CustomerApiError(CustomerErrorCode.InvalidRequest)
        }
        if (request.Provider === IdpProvider.Oidc && request.Issuer === null)
        {
            throw new CustomerApiError(CustomerErrorCode.InvalidRequest)
        }
    }

    private static OptionalScopes(fields: JsonFields, name: string): readonly string[] | null
    {
        const R = ConnectIdpRequest
        return fields.Has(name) ? fields.Array(name, R.MaxScopes, (entry, path) => JsonFields.StringAt(entry, path, { Max: R.MaxScope, Pattern: R.ScopePattern })) : null
    }

    private static OptionalHttpsUrl(fields: JsonFields, name: string, max: number): string | null
    {
        const value = fields.NullableString(name, { Max: max })
        if (value !== null && !ConnectIdpRequest.IsHttpsUrl(value))
        {
            throw new CustomerApiError(CustomerErrorCode.InvalidRequest)
        }
        return value
    }

    /** An absolute https URL; the realm's upstream issuer/discovery must be reachable over TLS. */
    private static IsHttpsUrl(value: string): boolean
    {
        let url: URL
        try
        {
            url = new URL(value)
        }
        catch
        {
            return false
        }
        return url.protocol === 'https:'
    }

    private static PutIf(json: Record<string, unknown>, field: string, value: string | null): void
    {
        if (value !== null)
        {
            json[field] = value
        }
    }
}

export interface ConnectIdpRequestJson
{
    ClientId: string
    Provider: IdpProvider
    ProviderClientId: string
    ProviderClientSecret: string
    Issuer?: string
    DiscoveryUrl?: string
    DirectoryTenantId?: string
    HostedDomain?: string
    Scopes?: string[]
    GroupsClaim?: string
}

export interface IdpConnectionJson
{
    ClientId: string
    Provider: IdpProvider
    RealmId: string
    CallbackUrl: string
}

/**
 * What the org admin must do at their provider to finish the connection: register `CallbackUrl` as the OAuth redirect
 * URI for the Pragmatic client. `RealmId` is the org's parent realm the provider was attached to.
 */
export class IdpConnection
{
    private static readonly Field = { ClientId: CustomerIds.ClientIdField, Provider: 'Provider', RealmId: 'RealmId', CallbackUrl: 'CallbackUrl' } as const
    private static readonly Members: readonly string[] = Object.values(IdpConnection.Field)
    private static readonly Providers: readonly IdpProvider[] = Object.values(IdpProvider)
    private static readonly MaxRealmId = 512
    private static readonly MaxCallbackUrl = 512

    public constructor(
        public readonly ClientId: string,
        public readonly Provider: IdpProvider,
        public readonly RealmId: string,
        public readonly CallbackUrl: string)
    {
    }

    public static Parse(value: unknown): IdpConnection
    {
        const F = IdpConnection.Field
        const fields = JsonFields.Of(value).OnlyKnown(IdpConnection.Members)
        return new IdpConnection(
            CustomerIds.ClientId(fields),
            fields.Enum(F.Provider, IdpConnection.Providers),
            fields.String(F.RealmId, { Max: IdpConnection.MaxRealmId }),
            fields.String(F.CallbackUrl, { Max: IdpConnection.MaxCallbackUrl }))
    }

    public ToJson(): IdpConnectionJson
    {
        const F = IdpConnection.Field
        return { [F.ClientId]: this.ClientId, [F.Provider]: this.Provider, [F.RealmId]: this.RealmId, [F.CallbackUrl]: this.CallbackUrl } as IdpConnectionJson
    }
}
