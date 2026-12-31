import { SigningPublicKey } from '../crypto/signing-key.js'
import { DecodeReason } from '../wire/protocol-decode-error.js'
import { ProtocolNames } from '../wire/protocol-names.js'
import { StrictFields } from '../wire/strict-fields.js'

/** What an intent asks the hive to bring about. */
export enum IntentActionKind
{
    ComponentAtVersion = 'component-at-version',
    CreateEnvironment = 'create-environment',
    UpdateEnvironment = 'update-environment',
    DeleteEnvironment = 'delete-environment',
    CreateGraph = 'create-graph',
    DeployTemplate = 'deploy-template',
    UndeployTemplate = 'undeploy-template',
    Rotate = 'rotate',
    Repair = 'repair',
}

/** What a rotate intent renews. */
export enum RotationSubject
{
    /** The hive's identity key: the agent generates a new pair and enrols its public half under the same hive id. */
    HiveKey = 'hive-key',
    /** The console's ingress certificate. */
    IngressCertificate = 'ingress-certificate',
    /** The platform's trust root: the new key is in the intent, signed by the current one. */
    TrustRoot = 'trust-root',
}

/** What a repair intent compares and restores (desired against observed state). */
export enum RepairScope
{
    Engine = 'engine',
    Component = 'component',
    Environment = 'environment',
}

/** What a created environment is for: development (a blank workspace) or runtime (an application with its database). */
export enum EnvironmentPurpose
{
    Development = 'development',
    Runtime = 'runtime',
}

/** The configuration version a component runs with (pragmatic-configuration: realm and version of its scope). */
export class ConfigurationReference
{
    private static readonly Field = { Realm: 'Realm', Version: 'Version' } as const
    private static readonly Members: readonly string[] = Object.values(ConfigurationReference.Field)

    public constructor(public readonly Realm: string, public readonly Version: number)
    {
    }

    public static Parse(value: unknown, path: string): ConfigurationReference
    {
        const F = ConfigurationReference.Field
        const fields = StrictFields.Exactly(value, ConfigurationReference.Members, path)
        return new ConfigurationReference(fields.String(F.Realm, { Max: 63, Pattern: ProtocolNames.Label }), fields.Integer(F.Version, { Min: 1 }))
    }

    public ToJson(): { Realm: string, Version: number }
    {
        return { Realm: this.Realm, Version: this.Version }
    }
}

/** The members every action shares. */
export class IntentActionFields
{
    public static readonly Kind = 'Kind'
    public static readonly Environment = 'Environment'
    public static readonly Version = 'Version'

    public static ReadEnvironment(fields: StrictFields): string
    {
        return fields.String(IntentActionFields.Environment, { Max: 63, Pattern: ProtocolNames.Label })
    }
}

/** One intent action: its kind and its own closed members. */
export interface IIntentAction
{
    readonly Kind: IntentActionKind
    ToJson(): Record<string, unknown>
}

/** "Component X at version V": the release image by digest, its component descriptor's digest, its configuration. */
export class ComponentAtVersion implements IIntentAction
{
    public readonly Kind = IntentActionKind.ComponentAtVersion
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, 'Component', 'Version', 'ImageDigest', 'DescriptorDigest', 'Configuration']

    public constructor(
        public readonly Component: string,
        public readonly Version: string,
        public readonly ImageDigest: string,
        public readonly DescriptorDigest: string,
        public readonly Configuration: ConfigurationReference | null)
    {
    }

    public static Read(fields: StrictFields): ComponentAtVersion
    {
        const [, component, version, image, descriptor, configuration] = ComponentAtVersion.Members as [string, string, string, string, string, string]
        return new ComponentAtVersion(
            fields.String(component, { Pattern: ProtocolNames.Component }),
            fields.String(version, { Pattern: ProtocolNames.Version }),
            fields.String(image, { Pattern: ProtocolNames.Digest }),
            fields.String(descriptor, { Pattern: ProtocolNames.Digest }),
            fields.NullableRead(configuration, (raw, at) => ConfigurationReference.Parse(raw, at)))
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Component: this.Component, Version: this.Version, ImageDigest: this.ImageDigest, DescriptorDigest: this.DescriptorDigest, Configuration: this.Configuration?.ToJson() ?? null }
    }
}

/** "Create environment E" for a purpose, at the engine's version (null) or a stated one the hive must run. */
export class CreateEnvironment implements IIntentAction
{
    public readonly Kind = IntentActionKind.CreateEnvironment
    public static readonly PurposeField = 'Purpose'
    public static readonly Purposes: readonly EnvironmentPurpose[] = Object.values(EnvironmentPurpose)
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, IntentActionFields.Environment, CreateEnvironment.PurposeField, IntentActionFields.Version]

    public constructor(public readonly Environment: string, public readonly Purpose: EnvironmentPurpose, public readonly Version: string | null)
    {
    }

    public static Read(fields: StrictFields): CreateEnvironment
    {
        return new CreateEnvironment(
            IntentActionFields.ReadEnvironment(fields),
            fields.Enum(CreateEnvironment.PurposeField, CreateEnvironment.Purposes),
            fields.NullableString(IntentActionFields.Version, { Pattern: ProtocolNames.Version }))
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Environment: this.Environment, Purpose: this.Purpose, Version: this.Version }
    }
}

/** "Environment E at version V". */
export class UpdateEnvironment implements IIntentAction
{
    public readonly Kind = IntentActionKind.UpdateEnvironment
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, IntentActionFields.Environment, IntentActionFields.Version]

    public constructor(public readonly Environment: string, public readonly Version: string)
    {
    }

    public static Read(fields: StrictFields): UpdateEnvironment
    {
        return new UpdateEnvironment(IntentActionFields.ReadEnvironment(fields), fields.String(IntentActionFields.Version, { Pattern: ProtocolNames.Version }))
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Environment: this.Environment, Version: this.Version }
    }
}

/** "Delete environment E". */
export class DeleteEnvironment implements IIntentAction
{
    public readonly Kind = IntentActionKind.DeleteEnvironment
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, IntentActionFields.Environment]

    public constructor(public readonly Environment: string)
    {
    }

    public static Read(fields: StrictFields): DeleteEnvironment
    {
        return new DeleteEnvironment(IntentActionFields.ReadEnvironment(fields))
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Environment: this.Environment }
    }
}

/** "Create graph G in environment E" with a description: the console the hive forwards it to creates it in that
 *  environment's graph store (the environment's own Owner; the control plane never is), as its tenant API's create does. */
export class CreateGraph implements IIntentAction
{
    public readonly Kind = IntentActionKind.CreateGraph
    public static readonly NameField = 'Name'
    public static readonly DescriptionField = 'Description'
    public static readonly NameMax = 63
    public static readonly DescriptionMax = 256
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, IntentActionFields.Environment, CreateGraph.NameField, CreateGraph.DescriptionField]

    public constructor(public readonly Environment: string, public readonly Name: string, public readonly Description: string)
    {
    }

    public static Read(fields: StrictFields): CreateGraph
    {
        return new CreateGraph(
            IntentActionFields.ReadEnvironment(fields),
            fields.String(CreateGraph.NameField, { Max: CreateGraph.NameMax, Pattern: ProtocolNames.Label }),
            fields.String(CreateGraph.DescriptionField, { Min: 0, Max: CreateGraph.DescriptionMax }))
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Environment: this.Environment, Name: this.Name, Description: this.Description }
    }
}

/** One component of a deployed template: its name, the composed chart reference the agent installs, and an optional
 *  pinned image/chart digest. */
export class DeployComponent
{
    private static readonly Field = { Name: 'Name', Chart: 'Chart', Digest: 'Digest' } as const
    private static readonly Members: readonly string[] = Object.values(DeployComponent.Field)
    public static readonly ChartMax = 255

    public constructor(public readonly Name: string, public readonly Chart: string, public readonly Digest: string | null)
    {
    }

    public static Parse(value: unknown, path: string): DeployComponent
    {
        const F = DeployComponent.Field
        const fields = StrictFields.Exactly(value, DeployComponent.Members, path)
        return new DeployComponent(
            fields.String(F.Name, { Pattern: ProtocolNames.Component }),
            fields.String(F.Chart, { Max: DeployComponent.ChartMax, Pattern: ProtocolNames.Subject }),
            fields.NullableString(F.Digest, { Pattern: ProtocolNames.Digest }))
    }

    public ToJson(): { Name: string, Chart: string, Digest: string | null }
    {
        return { Name: this.Name, Chart: this.Chart, Digest: this.Digest }
    }
}

/** One rendered parameter value for a template deploy: a name (the template's parameter name, which may be dotted, e.g.
 *  `console.host`) and its stringified value (the schema's values are string / number / boolean / enum). */
export class DeployParameter
{
    private static readonly Field = { Name: 'Name', Value: 'Value' } as const
    private static readonly Members: readonly string[] = Object.values(DeployParameter.Field)
    public static readonly NameMax = 255
    public static readonly ValueMax = 2048

    public constructor(public readonly Name: string, public readonly Value: string)
    {
    }

    public static Parse(value: unknown, path: string): DeployParameter
    {
        const F = DeployParameter.Field
        const fields = StrictFields.Exactly(value, DeployParameter.Members, path)
        return new DeployParameter(
            fields.String(F.Name, { Max: DeployParameter.NameMax, Pattern: ProtocolNames.Subject }),
            fields.String(F.Value, { Min: 0, Max: DeployParameter.ValueMax }))
    }

    public ToJson(): { Name: string, Value: string }
    {
        return { Name: this.Name, Value: this.Value }
    }
}

/** "Deploy template T as environment E": install the template's component chart(s) with the rendered parameter values
 *  into the running hive's cluster. The generalised workload deploy — the engine environment stays on CreateEnvironment;
 *  every other template arrives here. The agent installs each component; the parameters are the chart values. */
export class DeployTemplate implements IIntentAction
{
    public readonly Kind = IntentActionKind.DeployTemplate
    public static readonly TemplateField = 'Template'
    public static readonly ComponentsField = 'Components'
    public static readonly ParametersField = 'Parameters'
    public static readonly TemplateMax = 63
    public static readonly MaxComponents = 16
    public static readonly MaxParameters = 64
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, DeployTemplate.TemplateField, IntentActionFields.Environment, DeployTemplate.ComponentsField, DeployTemplate.ParametersField]

    public constructor(
        public readonly Template: string,
        public readonly Environment: string,
        public readonly Components: readonly DeployComponent[],
        public readonly Parameters: readonly DeployParameter[])
    {
    }

    public static Read(fields: StrictFields): DeployTemplate
    {
        return new DeployTemplate(
            fields.String(DeployTemplate.TemplateField, { Max: DeployTemplate.TemplateMax, Pattern: ProtocolNames.Label }),
            IntentActionFields.ReadEnvironment(fields),
            fields.UniqueArray(DeployTemplate.ComponentsField, DeployTemplate.MaxComponents, (raw, at) => DeployComponent.Parse(raw, at), component => component.Name),
            fields.UniqueArray(DeployTemplate.ParametersField, DeployTemplate.MaxParameters, (raw, at) => DeployParameter.Parse(raw, at), parameter => parameter.Name))
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Template: this.Template, Environment: this.Environment, Components: this.Components.map(component => component.ToJson()), Parameters: this.Parameters.map(parameter => parameter.ToJson()) }
    }
}

/** "Undeploy the template instance that runs as environment E": uninstall the named component releases that the
 *  matching DeployTemplate installed into the running hive's cluster (each `<environment>-<component>`). The inverse
 *  of DeployTemplate — the generalised workload teardown. The engine environment stays on DeleteEnvironment
 *  (console-carved); every other template instance is torn down here, by the agent. Components names the releases to
 *  remove (the admin fills them from the catalogue template); an empty list is refused, so a teardown always names what
 *  it removes. */
export class UndeployTemplate implements IIntentAction
{
    public readonly Kind = IntentActionKind.UndeployTemplate
    public static readonly ComponentsField = 'Components'
    public static readonly MaxComponents = DeployTemplate.MaxComponents
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, IntentActionFields.Environment, UndeployTemplate.ComponentsField]

    public constructor(
        public readonly Environment: string,
        public readonly Components: readonly string[])
    {
    }

    public static Read(fields: StrictFields): UndeployTemplate
    {
        const components = fields.UniqueArray(
            UndeployTemplate.ComponentsField,
            UndeployTemplate.MaxComponents,
            (entry, at) => StrictFields.StringAt(entry, at, { Pattern: ProtocolNames.Component }),
            name => name)
        if (components.length === 0)
        {
            throw fields.Refuse(UndeployTemplate.ComponentsField, DecodeReason.Inconsistent)
        }
        return new UndeployTemplate(IntentActionFields.ReadEnvironment(fields), components)
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Environment: this.Environment, Components: [...this.Components] }
    }
}

/** "Rotate S"; a trust-root rotation carries the new platform key (and only it does). */
export class Rotate implements IIntentAction
{
    public readonly Kind = IntentActionKind.Rotate
    public static readonly Subjects: readonly RotationSubject[] = Object.values(RotationSubject)
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, 'Subject', 'NewTrustRoot']

    public constructor(public readonly Subject: RotationSubject, public readonly NewTrustRoot: SigningPublicKey | null)
    {
    }

    public static Read(fields: StrictFields): Rotate
    {
        const [, subjectField, rootField] = Rotate.Members as [string, string, string]
        const subject = fields.Enum(subjectField, Rotate.Subjects)
        const root = fields.NullableRead(rootField, (raw, at) => SigningPublicKey.Parse(raw, at))
        if ((root !== null) !== (subject === RotationSubject.TrustRoot))
        {
            throw fields.Refuse(rootField, DecodeReason.Inconsistent)
        }
        return new Rotate(subject, root)
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Subject: this.Subject, NewTrustRoot: this.NewTrustRoot?.ToJson() ?? null }
    }
}

/** "Repair": compare desired with observed state and restore it, for the engine, one component or one environment. */
export class Repair implements IIntentAction
{
    public readonly Kind = IntentActionKind.Repair
    public static readonly Scopes: readonly RepairScope[] = Object.values(RepairScope)
    public static readonly Members: readonly string[] = [IntentActionFields.Kind, 'Scope', 'Name']

    public constructor(public readonly Scope: RepairScope, public readonly Name: string | null)
    {
    }

    public static Read(fields: StrictFields): Repair
    {
        const [, scopeField, nameField] = Repair.Members as [string, string, string]
        const scope = fields.Enum(scopeField, Repair.Scopes)
        const pattern = scope === RepairScope.Component ? ProtocolNames.Component : ProtocolNames.Label
        const name = fields.NullableString(nameField, { Max: 63, Pattern: pattern })
        if ((name === null) !== (scope === RepairScope.Engine))
        {
            throw fields.Refuse(nameField, DecodeReason.Inconsistent)
        }
        return new Repair(scope, name)
    }

    public ToJson(): Record<string, unknown>
    {
        return { Kind: this.Kind, Scope: this.Scope, Name: this.Name }
    }
}

export type IntentAction = ComponentAtVersion | CreateEnvironment | UpdateEnvironment | DeleteEnvironment | CreateGraph | DeployTemplate | UndeployTemplate | Rotate | Repair

/** The action union's strict decoder: the `Kind` member picks the closed shape. */
export class IntentActions
{
    public static readonly Kinds: readonly IntentActionKind[] = Object.values(IntentActionKind)

    public static Parse(value: unknown, path: string): IntentAction
    {
        const kind = StrictFields.Of(value, path).Enum(IntentActionFields.Kind, IntentActions.Kinds)
        switch (kind)
        {
            case IntentActionKind.ComponentAtVersion:
                return ComponentAtVersion.Read(StrictFields.Exactly(value, ComponentAtVersion.Members, path))
            case IntentActionKind.CreateEnvironment:
                return CreateEnvironment.Read(StrictFields.Exactly(value, CreateEnvironment.Members, path))
            case IntentActionKind.UpdateEnvironment:
                return UpdateEnvironment.Read(StrictFields.Exactly(value, UpdateEnvironment.Members, path))
            case IntentActionKind.DeleteEnvironment:
                return DeleteEnvironment.Read(StrictFields.Exactly(value, DeleteEnvironment.Members, path))
            case IntentActionKind.CreateGraph:
                return CreateGraph.Read(StrictFields.Exactly(value, CreateGraph.Members, path))
            case IntentActionKind.DeployTemplate:
                return DeployTemplate.Read(StrictFields.Exactly(value, DeployTemplate.Members, path))
            case IntentActionKind.UndeployTemplate:
                return UndeployTemplate.Read(StrictFields.Exactly(value, UndeployTemplate.Members, path))
            case IntentActionKind.Rotate:
                return Rotate.Read(StrictFields.Exactly(value, Rotate.Members, path))
            case IntentActionKind.Repair:
                return Repair.Read(StrictFields.Exactly(value, Repair.Members, path))
        }
    }
}
