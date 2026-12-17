import { JsonFields } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ClientKinds } from '@pragmatic-tech-ai/pragmatic-entitlements-contract'

/** `register-tenant`: the operator console opens a tenant's commercial record under an existing client. The call is
 *  idempotent per client and assigns no plan — a plan is granted or subscribed separately, so none is in the request. */
export class RegisterTenantRequest
{
    private static readonly Field = { ClientId: 'ClientId', TenantId: 'TenantId', Name: 'Name' } as const
    private static readonly Members: readonly string[] = Object.values(RegisterTenantRequest.Field)

    public constructor(public readonly ClientId: string, public readonly TenantId: string, public readonly Name: string)
    {
    }

    public static Parse(value: unknown): RegisterTenantRequest
    {
        const F = RegisterTenantRequest.Field
        const fields = JsonFields.Of(value).OnlyKnown(RegisterTenantRequest.Members)
        return new RegisterTenantRequest(
            fields.String(F.ClientId, { Pattern: ClientKinds.IdPattern }),
            fields.String(F.TenantId, { Pattern: ClientKinds.IdPattern }),
            fields.String(F.Name, { Max: ClientKinds.MaxNameLength }))
    }

    public ToJson(): { ClientId: string, TenantId: string, Name: string }
    {
        return { ClientId: this.ClientId, TenantId: this.TenantId, Name: this.Name }
    }
}

export interface TenantViewJson
{
    TenantId: string
    ClientId: string
    Name: string
}

/** The console's view of a registered tenant: its id, the client that owns it and its display name. A plan and an
 *  entitlement follow separately, so neither appears here. */
export class TenantView
{
    private static readonly Field = { TenantId: 'TenantId', ClientId: 'ClientId', Name: 'Name' } as const
    private static readonly Members: readonly string[] = Object.values(TenantView.Field)

    public constructor(public readonly TenantId: string, public readonly ClientId: string, public readonly Name: string)
    {
    }

    public static Parse(value: unknown, path?: string): TenantView
    {
        const F = TenantView.Field
        const fields = JsonFields.Of(value, path).OnlyKnown(TenantView.Members)
        return new TenantView(
            fields.String(F.TenantId, { Pattern: ClientKinds.IdPattern }),
            fields.String(F.ClientId, { Pattern: ClientKinds.IdPattern }),
            fields.String(F.Name, { Max: ClientKinds.MaxNameLength }))
    }

    public ToJson(): TenantViewJson
    {
        return { TenantId: this.TenantId, ClientId: this.ClientId, Name: this.Name }
    }
}
