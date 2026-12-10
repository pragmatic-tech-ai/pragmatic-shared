// The neutral identity of the environment whose graph is read: the minimal structural shape an
// app's own target reference satisfies, so the graph subsystem needs no app type. `Source`
// names where the environment was discovered; the transport resolves it.
export interface GraphTarget
{
    readonly Name: string;
    readonly Source: string;
}
