import { Signal } from '@pragmatic-tech-ai/mural/runtime'
import type { DataTemplate } from '@pragmatic-tech-ai/mural/basic'
import type { ReflectedEntity } from '@pragmatic-tech-ai/todl'
import type { ConceptPresentationRegistry, IConceptPresentation } from './concept-presentation-registry.js'

// A concept view-model factory as a package compiles it (a class used for its static members): it names the concept it presents and
// builds the VM the templates bind to from a reflected entity.
export interface IConceptVmFactory
{
    readonly Concept: string;
    FromEntity(entity: ReflectedEntity): object;
}

// One concept's compiled views inside a package. The form template is typed optional because a
// package may ship a malformed concept; the loader skips such an entry.
export interface IConceptViews
{
    readonly FormTemplate?: DataTemplate;
    readonly ListTemplate?: DataTemplate;
    readonly Vm: IConceptVmFactory;
}

// Everything one installed package contributes: the views of each concept it presents.
export interface CompiledPackageViews
{
    readonly Concepts: readonly IConceptViews[];
}

export interface ILoadablePackage
{
    readonly Id: string;
    LoadCompiledViews(): Promise<CompiledPackageViews>;
}

// Supplied by the host: which packages are installed and how to evaluate their compiled views.
export interface IPackagePresentationProvider
{
    InstalledPackages(): Promise<readonly ILoadablePackage[]>;
}

// A swallowed load failure, raised so the host can surface it. PackageId/Concept are set where known.
export interface PackagePresentationFailure
{
    readonly PackageId?: string;
    readonly Concept?: string;
    readonly Error: unknown;
}

// Populates the concept registry from installed packages. Failures degrade locally: a package
// whose views fail to load is skipped, and a malformed concept is skipped within its package, so
// the rest still registers and unresolved concepts fall back to the generic presentation.
export class PackagePresentationLoader
{
    private static readonly MissingFormTemplate = 'Concept view has no form template';
    private static readonly MissingConcept = 'Concept view model has no Concept id';

    // Raised for every failure the loader degrades past; degradation itself stays silent.
    public readonly LoadFailed = new Signal<PackagePresentationFailure>();

    public constructor(
        private readonly registry: ConceptPresentationRegistry,
        private readonly provider: IPackagePresentationProvider)
    {
    }

    public async LoadAll(): Promise<void>
    {
        let packages: readonly ILoadablePackage[];
        try
        {
            packages = await this.provider.InstalledPackages();
        }
        catch (error)
        {
            this.LoadFailed.emit({ Error: error });
            return;
        }
        // Packages load sequentially; a later registration for the same concept wins (registry last-wins).
        for (const pkg of packages)
        {
            await this.LoadPackage(pkg);
        }
    }

    private async LoadPackage(pkg: ILoadablePackage): Promise<void>
    {
        let concepts: readonly IConceptViews[];
        try
        {
            concepts = Array.from((await pkg.LoadCompiledViews()).Concepts);
        }
        catch (error)
        {
            this.LoadFailed.emit({ PackageId: pkg.Id, Error: error });
            return;
        }
        for (const views of concepts)
        {
            try
            {
                this.registry.Register(PackagePresentationLoader.Build(views));
            }
            catch (error)
            {
                // skip only this concept
                this.LoadFailed.emit({ PackageId: pkg.Id, Concept: PackagePresentationLoader.ConceptOf(views), Error: error });
            }
        }
    }

    private static ConceptOf(views: IConceptViews): string | undefined
    {
        try
        {
            return views.Vm.Concept || undefined;
        }
        catch
        {
            return undefined;
        }
    }

    private static Build(views: IConceptViews): IConceptPresentation
    {
        const vm = views.Vm;
        const concept = vm.Concept;
        const form = views.FormTemplate;
        const list = views.ListTemplate;
        if (!concept)
        {
            throw new Error(PackagePresentationLoader.MissingConcept);
        }
        if (!form)
        {
            throw new Error(PackagePresentationLoader.MissingFormTemplate);
        }
        return {
            Concept: concept,
            FormTemplate: form,
            ListTemplate: list,
            CreateVm: (entity: ReflectedEntity): object => vm.FromEntity(entity)
        };
    }
}
