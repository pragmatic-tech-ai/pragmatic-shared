import { SigningPublicKey } from '../crypto/signing-key.js'
import { KeyDirectory, EnvelopeVerifier } from '../envelope/envelope-verifier.js'
import { MessageKind } from '../envelope/message-kind.js'
import type { INonceLedger } from '../envelope/nonce-ledger.js'
import { Participant, ParticipantRole } from '../envelope/participant.js'
import type { IProtocolClock } from '../envelope/protocol-clock.js'
import { ProtocolVerificationError, VerificationFailure } from '../envelope/protocol-verification-error.js'
import { SignedEnvelope } from '../envelope/signed-envelope.js'
import { ProtocolDecodeError } from '../wire/protocol-decode-error.js'
import { RegistryGrant } from './registry-grant.js'

/**
 * A grant is presented again on every request, so its nonce is never claimed: freshness and the signature are the
 * checks, and revocation is the platform's answer, not the grant's.
 */
class ReusableNonces implements INonceLedger
{
    public Claim(): Promise<boolean>
    {
        return Promise.resolve(true)
    }
}

/**
 * The compact wire form of a signed `RegistryGrant` envelope: its canonical JSON as base64url, short enough (at most
 * 1 KiB) to be the password of an imagePullSecret. `Parse` reads the text; `Verify` checks it with the trust root's
 * public key alone: kind, issuer (the platform), signature, freshness, and that the body names the hive the envelope
 * is addressed to.
 */
export class RegistryGrantToken
{
    /** The longest token text accepted or produced. */
    public static readonly MaxChars = 1024
    private static readonly Encoding = 'base64url'
    private static readonly Utf8 = 'utf8'
    private static readonly TextPattern = /^[A-Za-z0-9_-]+$/

    private constructor(public readonly Text: string, private readonly envelope: SignedEnvelope)
    {
    }

    /** The token of a signed grant envelope (refused when it would not fit the password limit). */
    public static Of(envelope: SignedEnvelope): RegistryGrantToken
    {
        const text = Buffer.from(envelope.Encode(), RegistryGrantToken.Utf8).toString(RegistryGrantToken.Encoding)
        if (text.length > RegistryGrantToken.MaxChars)
        {
            throw new ProtocolVerificationError(VerificationFailure.Malformed)
        }
        return new RegistryGrantToken(text, envelope)
    }

    /** Token text off the wire; any shape fault is `VerificationFailure.Malformed`. */
    public static Parse(text: string): RegistryGrantToken
    {
        if (text.length === 0 || text.length > RegistryGrantToken.MaxChars || !RegistryGrantToken.TextPattern.test(text))
        {
            throw new ProtocolVerificationError(VerificationFailure.Malformed)
        }
        try
        {
            const json = Buffer.from(text, RegistryGrantToken.Encoding).toString(RegistryGrantToken.Utf8)
            return new RegistryGrantToken(text, SignedEnvelope.Decode(json))
        }
        catch (error)
        {
            throw new ProtocolVerificationError(VerificationFailure.Malformed, error instanceof ProtocolDecodeError ? error : null)
        }
    }

    /** The hive the grant is addressed to (not yet verified). */
    public get Audience(): Participant
    {
        return this.envelope.Audience
    }

    /** The grant, when it is the trust root's, fresh, and names the hive it is addressed to; otherwise throws `ProtocolVerificationError`. */
    public async Verify(trustRoot: SigningPublicKey, clock: IProtocolClock): Promise<RegistryGrant>
    {
        if (this.envelope.Audience.Role !== ParticipantRole.Hive)
        {
            throw new ProtocolVerificationError(VerificationFailure.WrongAudience)
        }
        const verifier = new EnvelopeVerifier({
            Self: this.envelope.Audience,
            Keys: new KeyDirectory().Add(Participant.Platform, trustRoot),
            Nonces: new ReusableNonces(),
            Clock: clock,
        })
        const verified = await verifier.Verify(this.envelope, MessageKind.RegistryGrant, RegistryGrant)
        if (verified.Body.HiveId !== this.envelope.Audience.Id)
        {
            throw new ProtocolVerificationError(VerificationFailure.WrongAudience)
        }
        return verified.Body
    }
}
