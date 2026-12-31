import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DependencyRewriter, IManifestReader } from '../publishing/dependency-rewriter.js';
import { IPackageManifestData, PackageManifest } from '../publishing/package-manifest.js';

/** Reads a sibling's real manifest when present (local workspace), else a stand-in at a release version (CI). */
class SiblingReader implements IManifestReader
{
    public Read(directory: string): PackageManifest
    {
        try
        {
            return PackageManifest.Read(directory);
        }
        catch
        {
            const name = Object.entries(Workspace.Singletons).find(([, link]) => directory.endsWith(path.basename(link)))?.[0] ?? '';
            return new PackageManifest(directory, { name, version: '1.0.0' });
        }
    }
}

/** The TypeScript sources of a package (tests included), the files a test helper import can sit in. */
class TestHelperUsers
{
    /** An import of the SQL test helpers (SqlTestSessions, behind pg-mem). */
    public static readonly ImportsHelpers = /from ['"]@pragmatic-tech-ai\/pragmatic-realm-adapters\/testing['"]/;
    private static readonly SourceExtension = '.ts';
    private static readonly SkippedFolders: readonly string[] = ['node_modules', 'dist'];

    public static Sources(directory: string): string[]
    {
        if (!fs.existsSync(directory))
        {
            return [];
        }
        const files: string[] = [];
        for (const entry of fs.readdirSync(directory, { withFileTypes: true }))
        {
            const full = path.join(directory, entry.name);
            if (entry.isDirectory() && !TestHelperUsers.SkippedFolders.includes(entry.name))
            {
                files.push(...TestHelperUsers.Sources(full));
            }
            else if (entry.isFile() && entry.name.endsWith(TestHelperUsers.SourceExtension))
            {
                files.push(full);
            }
        }
        return files;
    }
}

/** The workspace's package manifests, read from the root package.json's `workspaces`. */
class Workspace
{
    public static readonly Root = path.resolve(__dirname, '..', '..');
    public static readonly Scope = '@pragmatic-tech-ai/';
    public static readonly License = 'Apache-2.0';
    /** The packages the container split lifted out of pragmatic-server (dev-kit A3 plan, Tasks 3 and 4). */
    public static readonly LiftedPackages: readonly string[] = ['pragmatic-release-toolkit', 'pragmatic-kube', 'pragmatic-platform-link', 'pragmatic-observability', 'pragmatic-env-cluster'];
    /** Packages a consumer must hold exactly one copy of: an object from one copy fails `instanceof` against the other. */
    public static readonly Singletons: Record<string, string> = {
        '@pragmatic-tech-ai/todl': '../../../TODL',
        '@pragmatic-tech-ai/todl-runtime': '../../../todl-runtime',
        '@pragmatic-tech-ai/mural': '../../../Mural',
    };

    public static Packages(): PackageManifest[]
    {
        const root = PackageManifest.Read(Workspace.Root).Data as IPackageManifestData & { workspaces: string[] };
        return root.workspaces.map(workspace => PackageManifest.Read(path.join(Workspace.Root, workspace)));
    }

    /** The package directory names in the order the root `build` script builds them. */
    public static BuildOrder(): string[]
    {
        const root = PackageManifest.Read(Workspace.Root).Data as IPackageManifestData & { scripts: Record<string, string> };
        return [...root.scripts[Workspace.BuildScript].matchAll(Workspace.BuildStep)].map(match => match[1]);
    }

    /** The package the platform edge installs for its link to the platform admin console (no TODL, no legacy-peer-deps). */
    public static readonly EdgeLink = 'pragmatic-platform-link';
    private static readonly BuildScript = 'build';
    private static readonly BuildStep = /npm run build -w packages\/([a-z0-9-]+)/g;
}

describe('workspace manifests', () =>
{
    const packages = Workspace.Packages();

    it('lists the thirty-three packages', () =>
    {
        assert.equal(packages.length, 33);
    });

    it('lists the six packages lifted out of pragmatic-server with Apache-2.0 and the workspace version', () =>
    {
        const version = packages[0].Version;
        for (const name of Workspace.LiftedPackages)
        {
            const manifest = packages.find(candidate => candidate.Name === Workspace.Scope + name);
            assert.ok(manifest !== undefined, name);
            assert.equal(manifest.Data.license, Workspace.License, name);
            assert.equal(manifest.Version, version, name);
        }
    });

    it('takes todl, todl-runtime and mural as peer dependencies linked to the sibling checkout, never as dependencies', () =>
    {
        for (const manifest of packages)
        {
            for (const [singleton, link] of Object.entries(Workspace.Singletons))
            {
                assert.equal(manifest.Data.dependencies?.[singleton], undefined, `${manifest.Name}: ${singleton} is a dependency (consumers would get a nested second copy)`);
                // A dev entry would flag the link dev, and the images' `npm ci --omit=dev` would drop it.
                assert.equal(manifest.Data.devDependencies?.[singleton], undefined, `${manifest.Name}: ${singleton} is a devDependency`);
                const peer = manifest.Data.peerDependencies?.[singleton];
                if (peer !== undefined) assert.equal(peer, 'file:' + link, `${manifest.Name}: peer ${singleton}`);
            }
        }
    });

    it('publishes each singleton peer as a caret range of the sibling version', () =>
    {
        const rewriter = new DependencyRewriter(new SiblingReader());
        for (const manifest of packages)
        {
            const published = rewriter.Rewrite(manifest).Manifest;
            // the sibling-checkout singletons only: a third-party peer (the OpenTelemetry API) keeps the range its SDK accepts
            for (const [singleton, spec] of Object.entries(published.peerDependencies ?? {}).filter(([name]) => name in Workspace.Singletons))
            {
                assert.match(spec, /^\^\d+\.\d+\.\d+$/, `${manifest.Name}: published peer ${singleton}`);
            }
        }
    });

    it('declares every singleton a package imports as a required peer, and no optional peer', () =>
    {
        const expected: Record<string, string[]> = {
            'pragmatic-identity': ['@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-component': [],
            'pragmatic-hive-protocol': [],
            'pragmatic-identity-store': ['@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-realm-adapters': ['@pragmatic-tech-ai/todl', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-realm-custom': ['@pragmatic-tech-ai/todl', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-realm-gcp': ['@pragmatic-tech-ai/todl', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-realm-aws': ['@pragmatic-tech-ai/todl', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-realm-azure': ['@pragmatic-tech-ai/todl', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-configuration-runtime': [],
            'pragmatic-configuration': ['@pragmatic-tech-ai/todl', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-app-host': ['@pragmatic-tech-ai/todl', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-mail': [],
            'pragmatic-entitlements-contract': [],
            'pragmatic-ledger-contract': [],
            'pragmatic-customer-api-contract': [],
            'pragmatic-app-shell': ['@pragmatic-tech-ai/mural', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-identity-source-identity-platform': [],
            'pragmatic-identity-source-pragmatic': [],
            'pragmatic-observability': [],
            'pragmatic-kube': [],
            'pragmatic-release-toolkit': [],
            'pragmatic-platform-link': [],
            'pragmatic-graph-contracts': [],
            'pragmatic-graph-connection': [],
            // todl-runtime has no direct import here: mural requires it as its runtime singleton, so a package peering on mural co-declares it (file: peer) to keep the host on ONE instance, as pragmatic-app-shell does. Do not drop it.
            'pragmatic-graph-ui': ['@pragmatic-tech-ai/mural', '@pragmatic-tech-ai/todl', '@pragmatic-tech-ai/todl-runtime'],
            'pragmatic-env-cluster': ['@opentelemetry/api'],
        };
        for (const [name, singletons] of Object.entries(expected))
        {
            const manifest = packages.find(candidate => candidate.Name === Workspace.Scope + name);
            assert.ok(manifest !== undefined, name);
            // GitHub Packages drops `peerDependenciesMeta` from the registry metadata, so an optional peer installs as a
            // required one in every consumer's lock: a test-only dependency (pg-mem behind the ./testing entry) stays a
            // devDependency, and the consumer that runs those helpers installs it itself.
            assert.equal(manifest.Data.peerDependenciesMeta, undefined, name);
            const peers = Object.keys(manifest.Data.peerDependencies ?? {});
            assert.deepEqual(peers.sort(), singletons, name);
        }
    });

    it('declares pg-mem as a devDependency of every package whose sources import the SQL test helpers', () =>
    {
        for (const manifest of packages)
        {
            const sources = TestHelperUsers.Sources(path.join(manifest.Directory, 'src'));
            if (sources.some(file => TestHelperUsers.ImportsHelpers.test(fs.readFileSync(file, 'utf8'))))
            {
                assert.ok(manifest.Data.devDependencies?.['pg-mem'] !== undefined, manifest.Name + ' imports pragmatic-realm-adapters/testing without pg-mem');
            }
        }
    });

    it('carries one version, pinned by every workspace dependency on a sibling package', () =>
    {
        const version = packages[0].Version;
        const names = new Set(packages.map(manifest => manifest.Name));
        for (const manifest of packages)
        {
            assert.equal(manifest.Version, version, manifest.Name);
            for (const section of PackageManifest.Sections())
            {
                for (const [name, spec] of Object.entries(manifest.Data[section] ?? {}))
                {
                    if (names.has(name)) assert.equal(spec, version, `${manifest.Name}: ${section}/${name}`);
                }
            }
        }
    });

    it('builds every package once, after the workspace packages it depends on', () =>
    {
        const order = Workspace.BuildOrder();
        assert.equal(new Set(order).size, order.length);
        assert.equal(order.length, packages.length);
        for (const manifest of packages)
        {
            const position = order.indexOf(manifest.Name.slice(Workspace.Scope.length));
            assert.ok(position >= 0, manifest.Name);
            for (const section of ['dependencies', 'peerDependencies'] as const)
            {
                for (const name of Object.keys(manifest.Data[section] ?? {}))
                {
                    const dependency = order.indexOf(name.slice(Workspace.Scope.length));
                    if (name.startsWith(Workspace.Scope) && dependency >= 0) assert.ok(dependency < position, `${manifest.Name} builds before ${name}`);
                }
            }
        }
    });

    it('typechecks every package, its tests included (tsconfig.json holds src, the build config leaves the tests out)', () =>
    {
        for (const manifest of packages)
        {
            const scripts = (manifest.Data as IPackageManifestData & { scripts?: Record<string, string> }).scripts ?? {};
            assert.equal(scripts.typecheck, 'tsc --noEmit', manifest.Name);
            const config = JSON.parse(fs.readFileSync(path.join(manifest.Directory, 'tsconfig.json'), 'utf8')) as { include?: string[] };
            assert.deepEqual(config.include, ['src'], manifest.Name);
        }
    });

    it('keeps the platform edge link peer-free: pragmatic-platform-link and every workspace package it reaches declare no peer', () =>
    {
        const byName = new Map(packages.map(manifest => [manifest.Name, manifest]));
        const reached: string[] = [];
        const queue = [Workspace.Scope + Workspace.EdgeLink];
        while (queue.length > 0)
        {
            const name = queue.shift() as string;
            const manifest = byName.get(name);
            if (manifest === undefined || reached.includes(name))
            {
                continue;
            }
            reached.push(name);
            queue.push(...Object.keys((manifest.Data as { dependencies?: Record<string, string> }).dependencies ?? {}));
        }
        assert.deepEqual(reached, [Workspace.Scope + Workspace.EdgeLink, Workspace.Scope + 'pragmatic-component']);
        for (const name of reached)
        {
            const data = (byName.get(name) as PackageManifest).Data as { peerDependencies?: Record<string, string> };
            assert.deepEqual(Object.keys(data.peerDependencies ?? {}), [], name);
        }
    });

    it('keeps mail above the host: pragmatic-mail depends on pragmatic-app-host, never the other way', () =>
    {
        const host = packages.find(candidate => candidate.Name === Workspace.Scope + 'pragmatic-app-host') as PackageManifest;
        const mail = packages.find(candidate => candidate.Name === Workspace.Scope + 'pragmatic-mail') as PackageManifest;
        assert.ok(mail.Data.dependencies?.[host.Name] !== undefined);
        for (const section of PackageManifest.Sections())
        {
            assert.equal(host.Data[section]?.[mail.Name], undefined, section);
        }
        for (const file of TestHelperUsers.Sources(path.join(host.Directory, 'src')))
        {
            assert.ok(!fs.readFileSync(file, 'utf8').includes(mail.Name), file + ' references ' + mail.Name);
        }
    });

    it('declares the Apache-2.0 license on every package', () =>
    {
        for (const manifest of packages)
        {
            assert.equal(manifest.Data.license, Workspace.License, manifest.Name);
        }
    });
});
