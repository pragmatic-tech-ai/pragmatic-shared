import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SigningKeyPair } from '../../crypto/signing-key.js'
import { ProtocolDecodeError } from '../../wire/protocol-decode-error.js'
import { HiveLevel } from '../../hive/hive-level.js'
import {
    ComponentAtVersion, ConfigurationReference, CreateEnvironment, CreateGraph, DeleteEnvironment, DeployComponent, DeployParameter, DeployTemplate, EnvironmentPurpose, IntentActionKind, IntentActions, Repair, RepairScope, Rotate,
    RotationSubject, UndeployTemplate, UpdateEnvironment,
} from '../intent-action.js'
import { Intent, IntentAdmission, IntentApplyMode, IntentNotAcceptedError } from '../intent.js'
import { RealmSubject } from '../intent-decision.js'
import { Pull, PullBatch } from '../pull.js'

class Samples
{
    public static readonly Digest = 'sha256:' + 'a'.repeat(64)
    public static readonly Descriptor = 'sha256:' + 'b'.repeat(64)

    public static Component(): ComponentAtVersion
    {
        return new ComponentAtVersion('tenant-admin', '0.10.0', Samples.Digest, Samples.Descriptor, new ConfigurationReference('acme', 3))
    }
}

describe('IntentActions', () =>
{
    it('round-trips every action kind through its closed shape', () =>
    {
        const actions = [
            Samples.Component(),
            new ComponentAtVersion('pragmatic-postgres', '16.4.0', Samples.Digest, Samples.Descriptor, null),
            new CreateEnvironment('staging', EnvironmentPurpose.Development, null),
            new CreateEnvironment('prod', EnvironmentPurpose.Runtime, '1.2.0'),
            new UpdateEnvironment('prod', '1.3.0'),
            new DeleteEnvironment('staging'),
            new CreateGraph('staging', 'sales', 'the sales graph'),
            new CreateGraph('staging', 'ops', ''),
            new DeployTemplate('pragmatic-env', 'staging', [new DeployComponent('engine', 'oci://ghcr.io/pragmatic-tech-ai/charts/pragmatic-engine', null)], []),
            new DeployTemplate('acme-web', 'prod', [new DeployComponent('web', 'oci://ghcr.io/acme/charts/web', Samples.Digest), new DeployComponent('db', 'docker.io/library/postgres:16', null)], [new DeployParameter('console.host', 'acme.example.com'), new DeployParameter('replicas', '3')]),
            new UndeployTemplate('prod', ['web', 'db']),
            new Rotate(RotationSubject.HiveKey, null),
            new Rotate(RotationSubject.TrustRoot, SigningKeyPair.Generate().PublicKey),
            new Repair(RepairScope.Engine, null),
            new Repair(RepairScope.Environment, 'prod'),
        ]
        for (const action of actions)
        {
            const json = JSON.parse(JSON.stringify(action.ToJson()))
            assert.deepEqual(IntentActions.Parse(json, 'action').ToJson(), json)
        }
        assert.deepEqual(new Set(actions.map(action => action.Kind)), new Set(IntentActions.Kinds))
    })

    it('refuses members of another kind, unknown kinds and broken digests', () =>
    {
        const component = Samples.Component().ToJson()
        assert.throws(() => IntentActions.Parse({ ...component, Environment: 'prod' }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ ...component, Kind: 'run-shell' }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ ...component, ImageDigest: 'latest' }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ ...component, Configuration: { Realm: 'acme', Version: 0 } }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ Kind: IntentActionKind.UpdateEnvironment, Environment: 'prod', Version: null }, 'action'), ProtocolDecodeError)
    })

    it('ties a rotation\'s new trust root and a repair\'s name to their subject and scope', () =>
    {
        const key = SigningKeyPair.Generate().PublicKey.Raw
        assert.throws(() => IntentActions.Parse({ Kind: 'rotate', Subject: 'trust-root', NewTrustRoot: null }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ Kind: 'rotate', Subject: 'hive-key', NewTrustRoot: key }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ Kind: 'repair', Scope: 'engine', Name: 'x' }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ Kind: 'repair', Scope: 'component', Name: null }, 'action'), ProtocolDecodeError)
    })

    it('refuses a deploy-template with a duplicate component, a bad template id or a missing member', () =>
    {
        const base = new DeployTemplate('acme-web', 'prod', [new DeployComponent('web', 'oci://ghcr.io/acme/charts/web', null)], [new DeployParameter('console.host', 'acme.example.com')]).ToJson()
        // A well-formed deploy parses; its closed shape round-trips.
        assert.deepEqual(IntentActions.Parse(JSON.parse(JSON.stringify(base)), 'action').ToJson(), JSON.parse(JSON.stringify(base)))
        // Two components with the same name are refused (the components are a unique-keyed array).
        assert.throws(() => IntentActions.Parse({ ...base, Components: [{ Name: 'web', Chart: 'oci://a/b', Digest: null }, { Name: 'web', Chart: 'oci://a/c', Digest: null }] }, 'action'), ProtocolDecodeError)
        // A template id that is not a label, a chart with a space, and a missing member are each refused.
        assert.throws(() => IntentActions.Parse({ ...base, Template: 'Acme_Web' }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ ...base, Components: [{ Name: 'web', Chart: 'oci://a b', Digest: null }] }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ Kind: IntentActionKind.DeployTemplate, Template: 'acme-web', Environment: 'prod', Components: [] }, 'action'), ProtocolDecodeError)
    })

    it('refuses an undeploy-template with no components, a duplicate, a bad component name or a missing member', () =>
    {
        const base = new UndeployTemplate('prod', ['web', 'db']).ToJson()
        // A well-formed undeploy parses; its closed shape round-trips.
        assert.deepEqual(IntentActions.Parse(JSON.parse(JSON.stringify(base)), 'action').ToJson(), JSON.parse(JSON.stringify(base)))
        // An empty component list is refused — a teardown always names what it removes.
        assert.throws(() => IntentActions.Parse({ ...base, Components: [] }, 'action'), ProtocolDecodeError)
        // Two components with the same name are refused (unique-keyed array).
        assert.throws(() => IntentActions.Parse({ ...base, Components: ['web', 'web'] }, 'action'), ProtocolDecodeError)
        // A component name that is not a component label, and a non-label environment, are each refused.
        assert.throws(() => IntentActions.Parse({ ...base, Components: ['Web'] }, 'action'), ProtocolDecodeError)
        assert.throws(() => IntentActions.Parse({ ...base, Environment: 'Prod' }, 'action'), ProtocolDecodeError)
        // A missing member is refused (the shape is closed).
        assert.throws(() => IntentActions.Parse({ Kind: IntentActionKind.UndeployTemplate, Environment: 'prod' }, 'action'), ProtocolDecodeError)
    })
})

describe('Intent', () =>
{
    it('is issued under any enrolling level; only Enrolled requires approval', () =>
    {
        assert.equal(Intent.Create('i-1', HiveLevel.Enrolled, Samples.Component()).RequiresApproval, true)
        assert.equal(Intent.Create('i-1', HiveLevel.Delegated, Samples.Component()).RequiresApproval, false)
        assert.equal(Intent.Create('i-1', HiveLevel.Hosted, Samples.Component()).RequiresApproval, false)
        assert.throws(() => Intent.Create('i-1', HiveLevel.Standalone, Samples.Component()), ProtocolDecodeError)
    })
})

describe('IntentAdmission', () =>
{
    it('awaits approval when the hive or the intent is Enrolled; Delegated and Hosted apply directly', () =>
    {
        const delegated = Intent.Create('i-1', HiveLevel.Delegated, Samples.Component())
        const enrolled = Intent.Create('i-2', HiveLevel.Enrolled, Samples.Component())
        const hosted = Intent.Create('i-3', HiveLevel.Hosted, Samples.Component())
        assert.equal(new IntentAdmission(HiveLevel.Delegated).ModeFor(delegated), IntentApplyMode.ApplyDirectly)
        assert.equal(new IntentAdmission(HiveLevel.Delegated).ModeFor(enrolled), IntentApplyMode.AwaitApproval)
        assert.equal(new IntentAdmission(HiveLevel.Enrolled).ModeFor(delegated), IntentApplyMode.AwaitApproval)
        assert.equal(new IntentAdmission(HiveLevel.Enrolled).ModeFor(enrolled), IntentApplyMode.AwaitApproval)
        assert.equal(new IntentAdmission(HiveLevel.Hosted).ModeFor(hosted), IntentApplyMode.ApplyDirectly)
    })

    it('takes no intents at Standalone', () =>
    {
        const intent = Intent.Create('i-1', HiveLevel.Delegated, Samples.Component())
        assert.throws(() => new IntentAdmission(HiveLevel.Standalone).ModeFor(intent), IntentNotAcceptedError)
    })
})

describe('RealmSubject', () =>
{
    it('is a realm id and a subject, never a name with spaces', () =>
    {
        assert.equal(RealmSubject.Of('acme', 'u-123|google').Subject, 'u-123|google')
        assert.throws(() => RealmSubject.Of('acme', 'Jane Doe'), ProtocolDecodeError)
        assert.throws(() => RealmSubject.Parse({ Realm: 'acme', Subject: 'u1', Email: 'jane@acme.com' }), ProtocolDecodeError)
    })
})

describe('Pull and PullBatch', () =>
{
    it('bound the cursor and the batch size', () =>
    {
        assert.equal(Pull.Create(5).Max, Pull.MaxItems)
        assert.throws(() => Pull.Create(-1), ProtocolDecodeError)
        assert.throws(() => Pull.Create(0, Pull.MaxItems + 1), ProtocolDecodeError)
        assert.deepEqual(PullBatch.Parse({ Items: [], Cursor: 0 }).Items, [])
        assert.throws(() => PullBatch.Parse({ Items: [{}], Cursor: 0 }), ProtocolDecodeError)
    })
})
