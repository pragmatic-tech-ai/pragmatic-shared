import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { DataTemplate } from '@pragmatic-tech-ai/mural/basic'
import type { ReflectedEntity } from '@pragmatic-tech-ai/todl'
import type { GraphData, GraphNodeData, GraphTarget, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts'
import { GraphNodeVM } from '../../graph-node-vm.js'
import { GenericNodeDetail } from '../../generic-node-detail.js'
import { ConceptPresentationRegistry, type IConceptPresentation } from '../concept-presentation-registry.js'
import { NodeDetailSurface } from '../node-detail-surface.js'

// The product VM mirrors the real contoso one: it reads entity.id and entity.Snapshot().
class ProductVm
{
    public readonly Id: string
    public readonly Sku: unknown
    public readonly MadeBy: readonly string[]

    public constructor(entity: ReflectedEntity)
    {
        this.Id = entity.id
        this.Sku = entity.Snapshot()['sku']
        this.MadeBy = []
    }
}

class ProductPresentation implements IConceptPresentation
{
    public readonly Concept = 'contoso.Product'
    public readonly FormTemplate = {} as DataTemplate

    public CreateVm(entity: ReflectedEntity): object
    {
        return new ProductVm(entity)
    }
}

class FakeSource implements IGraphSource
{
    public readonly EntityCalls: string[] = []
    public Fail: Error | undefined
    public Gate: Promise<void> | undefined
    public Result: GraphData | undefined

    public LoadGraph(_t: GraphTarget): Promise<GraphData> { return Promise.resolve({ Nodes: [], Edges: [] }) }
    public LoadRoots(_t: GraphTarget): Promise<GraphData> { return Promise.resolve({ Nodes: [], Edges: [] }) }
    public LoadAdjacency(_t: GraphTarget, _id: string, _r?: string): Promise<GraphData> { return Promise.resolve({ Nodes: [], Edges: [] }) }
    public RunQuery(_t: GraphTarget, _c: string): Promise<GraphData> { return Promise.resolve({ Nodes: [], Edges: [] }) }

    public async LoadEntity(_t: GraphTarget, nodeId: string): Promise<GraphData>
    {
        this.EntityCalls.push(nodeId)
        if (this.Gate !== undefined)
        {
            await this.Gate
        }
        if (this.Fail !== undefined)
        {
            throw this.Fail
        }
        if (this.Result !== undefined)
        {
            return this.Result
        }
        return { Nodes: [Fixtures.FullProduct], Edges: [{ From: 'p1', Type: 'madeBy', To: 'v1' }] }
    }
}

class Fixtures
{
    public static readonly Target: GraphTarget = { Name: 'env', Source: 'test' }
    public static readonly LossyProduct: GraphNodeData = { Id: 'p1', Concept: 'contoso.Product', Label: 'Widget', Properties: {} }
    public static readonly FullProduct: GraphNodeData = { Id: 'p1', Concept: 'contoso.Product', Label: 'Widget', Properties: { sku: 'W-1', price: 9 } }
    public static readonly GenericTemplate = {} as DataTemplate
    public static readonly NullConcept: GraphNodeData = { Id: 'n1', Concept: null, Label: 'Nothing', Properties: {} }
    public static readonly Unknown: GraphNodeData = { Id: 'u1', Concept: 'other.Thing', Label: 'Thing', Properties: { colour: 'red' } }

    public static Make(source: FakeSource): { surface: NodeDetailSurface; presentation: ProductPresentation }
    {
        const registry = new ConceptPresentationRegistry()
        const presentation = new ProductPresentation()
        registry.Register(presentation)
        return { surface: new NodeDetailSurface(registry, source, Fixtures.Target, Fixtures.GenericTemplate), presentation }
    }
}

describe('GraphNodeVM tile', () =>
{
    it('tile_shows_label_concept_keyfield', () =>
    {
        const vm = new GraphNodeVM()
        vm.Label = 'Widget'
        vm.Concept = 'contoso.Product'
        vm.KeyField = 'W-1'
        assert.equal(vm.Label, 'Widget')
        assert.equal(vm.Concept, 'contoso.Product')
        assert.equal(vm.KeyField, 'W-1')
    })
})

describe('NodeDetailSurface', () =>
{
    it('detail_renders_package_form_for_known_concept', async () =>
    {
        const source = new FakeSource()
        const { surface, presentation } = Fixtures.Make(source)
        await surface.ShowFor(Fixtures.LossyProduct)
        assert.ok(surface.Content instanceof ProductVm)
        const vm = surface.Content as ProductVm
        assert.equal(vm.Id, 'p1')
        assert.equal(vm.Sku, 'W-1')
        assert.equal(surface.Template, presentation.FormTemplate)
        assert.equal(surface.Error, undefined)
        assert.equal(surface.IsLoading, false)
    })

    it('detail_falls_back_to_generic_for_unknown_concept', async () =>
    {
        const source = new FakeSource()
        const { surface } = Fixtures.Make(source)
        await surface.ShowFor(Fixtures.Unknown)
        assert.deepEqual(source.EntityCalls, [])
        assert.ok(surface.Content instanceof GenericNodeDetail)
        const detail = surface.Content as GenericNodeDetail
        assert.equal(detail.Label, 'Thing')
        assert.equal(detail.Concept, 'other.Thing')
        assert.deepEqual([...detail.Entries].map(e => [e.Name, e.Value]), [['colour', 'red']])
        assert.equal(surface.Template, Fixtures.GenericTemplate)
        assert.equal(surface.IsLoading, false)
    })

    it('detail_fetches_by_id_when_cell_lossy', async () =>
    {
        const source = new FakeSource()
        let release!: () => void
        source.Gate = new Promise<void>(resolve => { release = resolve })
        const { surface } = Fixtures.Make(source)
        const pending = surface.ShowFor(Fixtures.LossyProduct)
        assert.equal(surface.IsLoading, true)
        release()
        await pending
        assert.deepEqual(source.EntityCalls, ['p1'])
        assert.equal(surface.IsLoading, false)
    })

    it('detail_load_failure_sets_error_and_no_half_form', async () =>
    {
        const source = new FakeSource()
        source.Fail = new Error('boom')
        const { surface, presentation } = Fixtures.Make(source)
        await surface.ShowFor(Fixtures.LossyProduct)
        assert.equal(surface.Error, 'boom')
        assert.equal(surface.IsLoading, false)
        assert.ok(!(surface.Content instanceof ProductVm))
        assert.equal(surface.Template, Fixtures.GenericTemplate)
    })

    it('detail_loading_and_error_drive_visibility', async () =>
    {
        const source = new FakeSource()
        source.Fail = new Error('boom')
        let release!: () => void
        source.Gate = new Promise<void>(resolve => { release = resolve })
        const { surface } = Fixtures.Make(source)
        assert.equal(surface.LoadingVisibility, 'Collapsed')
        assert.equal(surface.ErrorVisibility, 'Collapsed')
        const pending = surface.ShowFor(Fixtures.LossyProduct)
        assert.equal(surface.LoadingVisibility, 'Visible')
        release()
        await pending
        assert.equal(surface.LoadingVisibility, 'Collapsed')
        assert.equal(surface.ErrorVisibility, 'Visible')
    })

    it('detail_empty_load_result_is_not_found_not_half_form', async () =>
    {
        const source = new FakeSource()
        source.Result = { Nodes: [], Edges: [] }
        const { surface } = Fixtures.Make(source)
        await surface.ShowFor(Fixtures.LossyProduct)
        assert.equal(surface.Error, 'Node not found')
        assert.ok(!(surface.Content instanceof ProductVm))
        assert.equal(surface.Template, Fixtures.GenericTemplate)
        assert.equal(surface.IsLoading, false)
    })

    it('detail_null_concept_is_generic_without_fetch', async () =>
    {
        const source = new FakeSource()
        const { surface } = Fixtures.Make(source)
        await surface.ShowFor(Fixtures.NullConcept)
        assert.deepEqual(source.EntityCalls, [])
        assert.ok(surface.Content instanceof GenericNodeDetail)
        assert.equal(surface.Template, Fixtures.GenericTemplate)
    })

    it('detail_stale_resolution_does_not_clobber_newer_show', async () =>
    {
        const slow = new FakeSource()
        let release!: () => void
        slow.Gate = new Promise<void>(resolve => { release = resolve })
        const { surface } = Fixtures.Make(slow)
        const first = surface.ShowFor(Fixtures.LossyProduct)
        await surface.ShowFor(Fixtures.Unknown)
        const generic = surface.Content
        release()
        await first
        assert.equal(surface.Content, generic)
        assert.equal(surface.IsLoading, false)
    })

    it('detail_stale_rejection_does_not_clobber_newer_show', async () =>
    {
        const slow = new FakeSource()
        let release!: () => void
        slow.Gate = new Promise<void>(resolve => { release = resolve })
        slow.Fail = new Error('late')
        const { surface } = Fixtures.Make(slow)
        const first = surface.ShowFor(Fixtures.LossyProduct)
        await surface.ShowFor(Fixtures.Unknown)
        release()
        await first
        assert.equal(surface.Error, undefined)
        assert.ok(surface.Content instanceof GenericNodeDetail)
    })

    it('detail_exposes_no_write_path', async () =>
    {
        const source = new FakeSource()
        const { surface } = Fixtures.Make(source)
        await surface.ShowFor(Fixtures.LossyProduct)
        const writeLike = /^(save|commit|write|apply|update|set|submit|persist|towriteop|delete|remove)/i
        for (const target of [surface, surface.Content])
        {
            const names = new Set<string>()
            for (let o: object | null = target; o !== null && o !== Object.prototype; o = Object.getPrototypeOf(o))
            {
                Object.getOwnPropertyNames(o).filter(n => typeof (target as Record<string, unknown>)[n] === 'function').forEach(n => names.add(n))
            }
            assert.deepEqual([...names].filter(n => writeLike.test(n)), [])
        }
        // Only reads were issued: a single by-id fetch, nothing else touched the source.
        assert.deepEqual(source.EntityCalls, ['p1'])
    })
})
