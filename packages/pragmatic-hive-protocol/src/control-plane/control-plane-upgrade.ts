import { randomBytes } from 'node:crypto'
import { ProtocolNames } from '../wire/protocol-names.js'
import { StrictFields } from '../wire/strict-fields.js'

/** The members a control-plane upgrade intent carries. */
class ControlPlaneUpgradeFields
{
    public static readonly Component = 'Component'
    public static readonly TargetDigest = 'TargetDigest'
    public static readonly TargetVersion = 'TargetVersion'
    public static readonly DumpBeforeRoll = 'DumpBeforeRoll'
    public static readonly IssuedAt = 'IssuedAt'
    public static readonly Nonce = 'Nonce'
}

export interface ControlPlaneUpgradeJson
{
    Component: string
    TargetDigest: string
    TargetVersion: string
    DumpBeforeRoll: boolean
    IssuedAt: string
    Nonce: string
}

/** What the platform asks the host executor to roll: the component, the image it must end on, and whether to dump first. */
export interface ControlPlaneUpgradeOptions
{
    /** The control-plane component to roll (a quadlet/service name under the host executor), e.g. `platform-admin`. */
    Component: string
    /** The exact image the component must end on (`sha256:…`): the executor pins to the digest, never the tag. */
    TargetDigest: string
    /** The semantic version the digest publishes as, for the executor's record and the roll-back it keeps. */
    TargetVersion: string
    /** Whether the executor takes a state dump of the component before it rolls, so a bad roll can be undone. */
    DumpBeforeRoll: boolean
}

/**
 * The platform's signed order to roll one control-plane component to a pinned image
 * (`MessageKind.ControlPlaneUpgrade`, signed by the trust root, addressed to the host executor that runs the control
 * plane). It names the `Component`, the `TargetDigest` the component must end on and the `TargetVersion` that digest
 * publishes as, and whether the executor dumps the component's state before it rolls (`DumpBeforeRoll`). It carries its
 * own `IssuedAt` and a fresh `Nonce` so a verified intent is a self-contained, replay-proof record the executor can
 * store and act on apart from the envelope that delivered it. The host executor verifies it with the same envelope
 * verifier the host agent already uses: the trust-root signature and the audience bind the order to this host; the
 * digest makes the roll exact; the envelope's freshness and the nonce ledger keep a captured order from being replayed.
 */
export class ControlPlaneUpgrade
{
    /** A fresh body nonce: 16 random bytes, base64url (22 characters), within `ProtocolNames.Nonce`. */
    private static readonly NonceBytes = 16
    private static readonly Base64Url = 'base64url'
    private static readonly Members: readonly string[] = [
        ControlPlaneUpgradeFields.Component,
        ControlPlaneUpgradeFields.TargetDigest,
        ControlPlaneUpgradeFields.TargetVersion,
        ControlPlaneUpgradeFields.DumpBeforeRoll,
        ControlPlaneUpgradeFields.IssuedAt,
        ControlPlaneUpgradeFields.Nonce,
    ]

    private constructor(
        public readonly Component: string,
        public readonly TargetDigest: string,
        public readonly TargetVersion: string,
        public readonly DumpBeforeRoll: boolean,
        public readonly IssuedAt: Date,
        public readonly Nonce: string)
    {
    }

    /** An upgrade order from `options`, issued at `issuedAt`, with a fresh nonce the issuer mints. */
    public static Create(options: ControlPlaneUpgradeOptions, issuedAt: Date): ControlPlaneUpgrade
    {
        const C = ControlPlaneUpgrade
        return C.Parse({
            Component: options.Component,
            TargetDigest: options.TargetDigest,
            TargetVersion: options.TargetVersion,
            DumpBeforeRoll: options.DumpBeforeRoll,
            IssuedAt: issuedAt.toISOString(),
            Nonce: randomBytes(C.NonceBytes).toString(C.Base64Url),
        })
    }

    public static Parse(value: unknown, path: string = StrictFields.Root): ControlPlaneUpgrade
    {
        const F = ControlPlaneUpgradeFields
        const fields = StrictFields.Exactly(value, ControlPlaneUpgrade.Members, path)
        return new ControlPlaneUpgrade(
            fields.String(F.Component, { Pattern: ProtocolNames.Component }),
            fields.String(F.TargetDigest, { Pattern: ProtocolNames.Digest }),
            fields.String(F.TargetVersion, { Pattern: ProtocolNames.Version }),
            fields.Boolean(F.DumpBeforeRoll),
            fields.Timestamp(F.IssuedAt),
            fields.String(F.Nonce, { Pattern: ProtocolNames.Nonce }))
    }

    public ToJson(): ControlPlaneUpgradeJson
    {
        return {
            Component: this.Component,
            TargetDigest: this.TargetDigest,
            TargetVersion: this.TargetVersion,
            DumpBeforeRoll: this.DumpBeforeRoll,
            IssuedAt: this.IssuedAt.toISOString(),
            Nonce: this.Nonce,
        }
    }
}
