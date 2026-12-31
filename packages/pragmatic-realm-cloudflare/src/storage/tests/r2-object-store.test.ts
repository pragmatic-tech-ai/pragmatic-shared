import { R2ObjectStore } from '../r2-object-store.js'
import { FakeR2Bucket } from '../../testing/fake-r2-bucket.js'
import { IStorageConformance } from '../../testing/istorage-conformance.js'

class FakeR2Conformance
{
    private static readonly Descriptor = 'object://bucket'

    public static Register(): void
    {
        IStorageConformance.Run(() => new R2ObjectStore(new FakeR2Bucket(), FakeR2Conformance.Descriptor), {
            AssertCapabilityOmission: true,
            ExpectedRoot: FakeR2Conformance.Descriptor,
            Skip: false
        })
    }
}

FakeR2Conformance.Register()
