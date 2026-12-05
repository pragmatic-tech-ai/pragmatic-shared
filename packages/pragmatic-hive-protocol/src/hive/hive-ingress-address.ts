import { DecodeReason } from '../wire/protocol-decode-error.js'
import { ProtocolNames } from '../wire/protocol-names.js'
import { StrictFields } from '../wire/strict-fields.js'

/**
 * A direct hive-subdomain hive telling the platform the ingress address its console is currently reachable at
 * (`MessageKind.HiveIngressAddress`, signed by the hive): the platform re-points the hive's DNS record at it. An IP
 * address or a host name, at most 253 characters.
 */
export class HiveIngressAddress
{
    private static readonly AddressField = 'Address'
    private static readonly MaxAddressLength = 253
    private static readonly Members: readonly string[] = [HiveIngressAddress.AddressField]

    private constructor(public readonly Address: string)
    {
    }

    public static Create(address: string): HiveIngressAddress
    {
        return HiveIngressAddress.Parse({ Address: address })
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): HiveIngressAddress
    {
        const fields = StrictFields.Exactly(value, HiveIngressAddress.Members, path)
        const address = fields.String(HiveIngressAddress.AddressField, { Max: HiveIngressAddress.MaxAddressLength })
        if (!ProtocolNames.IsAddress(address))
        {
            throw fields.Refuse(HiveIngressAddress.AddressField, DecodeReason.BadFormat)
        }
        return new HiveIngressAddress(address)
    }

    public ToJson(): { Address: string }
    {
        return { Address: this.Address }
    }
}
