import { Observable } from '@pragmatic-tech-ai/mural/runtime'
import type { DataTemplate } from '@pragmatic-tech-ai/mural/basic'
import { ReflectedEntity, type EntityHost } from '@pragmatic-tech-ai/todl'
import type { GraphData, GraphNodeData, GraphTarget, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GenericNodeDetail } from '../generic-node-detail.js'
import type { ConceptPresentationRegistry } from './concept-presentation-registry.js'
import { GraphNodeEntityReader } from './graph-node-entity-reader.js'

// The detail surface for one selected node. A known concept shows its package form: the full node is
// fetched by id (the board cell may be lossy), wrapped as a ReflectedEntity, and handed to the
// package's VM factory. An unknown concept never fetches and shows the generic property sheet. A
// failed fetch sets Error and shows an empty generic state, never a half-populated form.
// Read-only: nothing here writes back (editing belongs to a later project).
export class NodeDetailSurface extends Observable
{
    private static readonly ContentProperty = 'Content'
    private static readonly TemplateProperty = 'Template'
    private static readonly IsLoadingProperty = 'IsLoading'
    private static readonly ErrorProperty = 'Error'
    private static readonly NodeNotFound = 'Node not found'
    private static readonly UnknownError = 'Failed to load the node'
    private static readonly LoadingVisibilityProperty = 'LoadingVisibility'
    private static readonly ErrorVisibilityProperty = 'ErrorVisibility'
    private static readonly CollapsedValue = 'Collapsed'
    private static readonly VisibleValue = 'Visible'

    // Refs are not followed from the detail form; a graph-backed host is a later enhancement.
    private static readonly NoHost: EntityHost = { entity: () => undefined }

    private content: object = {}
    private template: DataTemplate
    private isLoading = false
    private error: string | undefined
    private requestId = 0

    public constructor(
        private readonly registry: ConceptPresentationRegistry,
        private readonly source: IGraphSource,
        private readonly target: GraphTarget,
        private readonly genericTemplate: DataTemplate)
    {
        super()
        this.template = genericTemplate
    }

    public get Content(): object
    {
        return this.content
    }

    public get Template(): DataTemplate
    {
        return this.template
    }

    public get IsLoading(): boolean
    {
        return this.isLoading
    }

    public get Error(): string | undefined
    {
        return this.error
    }

    // Visibility enum values by name, so the host template collapses the loading/error rows.
    public get LoadingVisibility(): string
    {
        return this.isLoading ? NodeDetailSurface.VisibleValue : NodeDetailSurface.CollapsedValue
    }

    public get ErrorVisibility(): string
    {
        return this.error === undefined || this.error === '' ? NodeDetailSurface.CollapsedValue : NodeDetailSurface.VisibleValue
    }

    public async ShowFor(node: GraphNodeData): Promise<void>
    {
        const request = ++this.requestId
        const presentation = this.registry.Resolve(node.Concept)
        if (presentation === undefined)
        {
            this.Present(new GenericNodeDetail(node), this.genericTemplate, false, undefined)
            return
        }
        this.ChangeLoading(true)
        this.ChangeError(undefined)
        let data: GraphData
        try
        {
            data = await this.source.LoadEntity(this.target, node.Id)
        }
        catch (error)
        {
            if (request === this.requestId)
            {
                this.Present(new GenericNodeDetail(node, false), this.genericTemplate, false, error instanceof Error ? error.message : NodeDetailSurface.UnknownError)
            }
            return
        }
        if (request !== this.requestId)
        {
            return
        }
        const full = data.Nodes.find(candidate => candidate.Id === node.Id)
        if (full === undefined)
        {
            // Deleted / not found: never build a package form from the lossy working-set node.
            this.Present(new GenericNodeDetail(node, false), this.genericTemplate, false, NodeDetailSurface.NodeNotFound)
            return
        }
        const entity = new ReflectedEntity(NodeDetailSurface.NoHost, new GraphNodeEntityReader(full, data.Edges))
        this.Present(presentation.CreateVm(entity), presentation.FormTemplate, false, undefined)
    }

    private Present(content: object, template: DataTemplate, isLoading: boolean, error: string | undefined): void
    {
        const oldContent = this.content
        const oldTemplate = this.template
        this.content = content
        this.template = template
        this.RaisePropertyChanged(NodeDetailSurface.ContentProperty, oldContent, content)
        if (oldTemplate !== template)
        {
            this.RaisePropertyChanged(NodeDetailSurface.TemplateProperty, oldTemplate, template)
        }
        this.ChangeError(error)
        this.ChangeLoading(isLoading)
    }

    private ChangeLoading(value: boolean): void
    {
        const old = this.isLoading
        this.isLoading = value
        if (old !== value)
        {
            this.RaisePropertyChanged(NodeDetailSurface.IsLoadingProperty, old, value)
            this.RaisePropertyChanged(NodeDetailSurface.LoadingVisibilityProperty, undefined, this.LoadingVisibility)
        }
    }

    private ChangeError(value: string | undefined): void
    {
        const old = this.error
        this.error = value
        if (old !== value)
        {
            this.RaisePropertyChanged(NodeDetailSurface.ErrorProperty, old, value)
            this.RaisePropertyChanged(NodeDetailSurface.ErrorVisibilityProperty, undefined, this.ErrorVisibility)
        }
    }
}
