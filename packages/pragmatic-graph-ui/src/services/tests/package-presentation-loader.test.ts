import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import type { DataTemplate } from '@pragmatic-tech-ai/mural/basic'
import type { ReflectedEntity } from '@pragmatic-tech-ai/todl'
import { ConceptPresentationRegistry } from '../concept-presentation-registry.js'
import {
    PackagePresentationLoader,
    type CompiledPackageViews,
    type IConceptViews,
    type ILoadablePackage,
    type PackagePresentationFailure,
    type IPackagePresentationProvider
} from '../package-presentation-loader.js'

class FakeVm
{
    public constructor(public readonly Source: ReflectedEntity)
    {
    }
}

class ProductVm extends FakeVm
{
    public static readonly Concept = 'contoso.Product';

    public static FromEntity(entity: ReflectedEntity): object
    {
        return new ProductVm(entity);
    }
}

class OrderVm extends FakeVm
{
    public static readonly Concept = 'contoso.Order';

    public static FromEntity(entity: ReflectedEntity): object
    {
        return new OrderVm(entity);
    }
}

class FakePackage implements ILoadablePackage
{
    public constructor(public readonly Id: string, private readonly views: () => CompiledPackageViews)
    {
    }

    public LoadCompiledViews(): Promise<CompiledPackageViews>
    {
        try
        {
            return Promise.resolve(this.views());
        }
        catch (e)
        {
            return Promise.reject(e);
        }
    }
}

class FakeProvider implements IPackagePresentationProvider
{
    public constructor(private readonly packages: readonly ILoadablePackage[])
    {
    }

    public InstalledPackages(): Promise<readonly ILoadablePackage[]>
    {
        return Promise.resolve(this.packages);
    }
}

class Fixture
{
    public readonly Registry = new ConceptPresentationRegistry();

    public async Load(...packages: ILoadablePackage[]): Promise<void>
    {
        await new PackagePresentationLoader(this.Registry, new FakeProvider(packages)).LoadAll();
    }

    public static Views(...concepts: IConceptViews[]): CompiledPackageViews
    {
        return { Concepts: concepts };
    }
}

describe('PackagePresentationLoader', () =>
{
    it('loads_product_registers_concept', async () =>
    {
        const form = {} as DataTemplate;
        const list = {} as DataTemplate;
        const fx = new Fixture();
        await fx.Load(new FakePackage('contoso', () => Fixture.Views({ FormTemplate: form, ListTemplate: list, Vm: ProductVm })));

        const presentation = fx.Registry.Resolve('contoso.Product');
        assert.ok(presentation);
        assert.equal(presentation.Concept, 'contoso.Product');
        assert.equal(presentation.FormTemplate, form);
        assert.equal(presentation.ListTemplate, list);
        const entity = { Id: 'p1' } as unknown as ReflectedEntity;
        const vm = presentation.CreateVm(entity);
        assert.ok(vm instanceof ProductVm);
        assert.equal((vm as ProductVm).Source, entity);
    })

    it('package_eval_failure_skips_only_that_package', async () =>
    {
        const fx = new Fixture();
        const bad = new FakePackage('broken', () =>
        {
            throw new Error('eval failed');
        });
        const good = new FakePackage('contoso', () => Fixture.Views({ FormTemplate: {} as DataTemplate, Vm: ProductVm }));
        await assert.doesNotReject(fx.Load(bad, good));
        assert.ok(fx.Registry.Resolve('contoso.Product'));

        const fx2 = new Fixture();
        await fx2.Load(good, bad);
        assert.ok(fx2.Registry.Resolve('contoso.Product'));
    })

    it('concept_without_template_is_skipped', async () =>
    {
        const fx = new Fixture();
        await fx.Load(new FakePackage('contoso', () => Fixture.Views(
            { Vm: OrderVm },
            { FormTemplate: {} as DataTemplate, Vm: ProductVm })));
        assert.equal(fx.Registry.Resolve('contoso.Order'), undefined);
        assert.ok(fx.Registry.Resolve('contoso.Product'));
    })

    it('concept_without_concept_id_is_skipped', async () =>
    {
        const noId = { FormTemplate: {} as DataTemplate, Vm: { FromEntity: () => ({}) } } as unknown as IConceptViews;
        const fx = new Fixture();
        const loader = new PackagePresentationLoader(fx.Registry, new FakeProvider([
            new FakePackage('contoso', () => Fixture.Views(noId, { FormTemplate: {} as DataTemplate, Vm: ProductVm }))]));
        const failures: PackagePresentationFailure[] = [];
        loader.LoadFailed.subscribe(f => { failures.push(f) });
        await loader.LoadAll();
        assert.ok(fx.Registry.Resolve('contoso.Product'));
        assert.equal(failures.length, 1);
        assert.equal(failures[0].PackageId, 'contoso');
    })

    it('load_failure_is_signalled', async () =>
    {
        const boom = new Error('eval failed');
        const fx = new Fixture();
        const loader = new PackagePresentationLoader(fx.Registry, new FakeProvider([
            new FakePackage('broken', () => { throw boom }),
            new FakePackage('contoso', () => Fixture.Views({ FormTemplate: {} as DataTemplate, Vm: ProductVm }))]));
        const failures: PackagePresentationFailure[] = [];
        loader.LoadFailed.subscribe(f => { failures.push(f) });
        await assert.doesNotReject(loader.LoadAll());
        assert.equal(failures.length, 1);
        assert.equal(failures[0].PackageId, 'broken');
        assert.equal(failures[0].Error, boom);
        assert.ok(fx.Registry.Resolve('contoso.Product'));
    })

    it('throwing_concept_entry_is_skipped', async () =>
    {
        const throwing = {
            FormTemplate: {} as DataTemplate,
            get Vm(): never
            {
                throw new Error('boom');
            }
        } as unknown as IConceptViews;
        const fx = new Fixture();
        await fx.Load(new FakePackage('contoso', () => Fixture.Views(throwing, { FormTemplate: {} as DataTemplate, Vm: OrderVm })));
        assert.ok(fx.Registry.Resolve('contoso.Order'));
    })
})
