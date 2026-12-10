import { ServiceKey } from '@pragmatic-tech-ai/mural/runtime'
import type { IGraphLayout, IGraphSource } from '@pragmatic-tech-ai/pragmatic-graph-contracts'

// The service keys of the graph subsystem's seams. The interfaces live in pragmatic-graph-contracts
// (mural-free); the keys live here because a ServiceKey is a mural type.
export const GraphSourceKey = new ServiceKey<IGraphSource>('GraphSource')
export const GraphLayoutKey = new ServiceKey<IGraphLayout>('GraphLayout')
