/** The narrow subset of a Cloudflare R2 bucket the R2 object store needs. Injected so the store is
 *  unit-testable against a fake and integration-tested against MinIO or a real R2 bucket over the S3 API.
 *  Keys are full object names (already prefixed); byte payloads are raw. */
export interface IR2Bucket
{
    Save(key: string, bytes: Uint8Array): Promise<void>
    Download(key: string): Promise<Uint8Array | undefined>
    Delete(key: string): Promise<void>
    ListKeys(): Promise<readonly string[]>
}
