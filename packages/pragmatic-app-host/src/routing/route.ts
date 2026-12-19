import type { WebSocket } from 'ws'
import type { HttpMethod } from '../http/http-method.js'
import type { AutomationCeiling } from '../automation/automation-ceiling.js'
import type { ActionVariant } from '../automation/action-variant.js'
import type { ObjectTagGovernance } from '../automation/object-tag.js'
import type { RequestContext } from './request-context.js'
import type { SocketContext } from './socket-context.js'
import type { IncomingMessage } from 'node:http'
import type { UpgradeRefusal } from './upgrade-refusal.js'

/** Whether a route needs a signed-in session. */
export enum RouteAuth
{
    /** No session needed (sign-in, health of the API, public reads). The Origin guard still applies to mutations. */
    Public = 'public',
    /** A live session; the route's Role and AppRole are then checked against the session's role claims. */
    Session = 'session',
}

/** The request body a route accepts. */
export enum RouteBody
{
    /** application/json (the default): read with ReadJson / ReadJsonObject. */
    Json = 'json',
    /** application/x-www-form-urlencoded (the OAuth token and revocation endpoints, RFC 6749 §3.2 / RFC 7009): read
     *  with ReadForm. */
    Form = 'form',
}

/** One declared API route. */
export interface RouteDefinition
{
    Method: HttpMethod
    /** See RoutePattern: literals, `:name` parameters, a trailing `*`. */
    Pattern: string
    Auth: RouteAuth
    /** The tenant role (or any one of the tenant roles) the session must hold; ClaimsAuthorizer.AnySignedIn opens a
     *  mutation to every signed-in subject. A Session mutation that names neither Role nor AppRole is denied. */
    Role?: string | readonly string[]
    /** This application's role (or any one of its roles, by bare name) that admits the session as well; any one role
     *  named in Role or AppRole suffices. */
    AppRole?: string | readonly string[]
    /** Default: audited when it is a mutation that reached its handler with a session. */
    Audited?: boolean
    /** The stable action id (`<console>.<area>.<verb>`) under which this route appears in the automation catalogue.
     *  Required on every mutating route that is not `Reads`; the completeness test fails the build otherwise. */
    ActionId?: string
    /** The automation ceiling for this route's action — the reviewed security artifact. Required alongside ActionId. */
    Ceiling?: AutomationCeiling
    /** Governs this action by its target object's tags: the gate folds the tag profile (ObjectTags.GrantFor) for the
     *  declared impact into the effective level, clamped by the code ceiling. The target object is named by a path
     *  parameter. Absent: the object's tags do not affect this route. */
    TagGovernance?: ObjectTagGovernance
    /** Discriminated actions on this route, tried in order against the request's params and body: the first whose
     *  Applies is true supplies the action id and ceiling. The route's own ActionId/Ceiling is the fallback and must
     *  be the most restrictive. */
    Variants?: readonly ActionVariant[]
    /** Top-level body field names that are redacted in an approval preview. */
    Sensitive?: readonly string[]
    /** Marks a mutating-method route (e.g. a POST search/query) that performs no state change, exempting it from the
     *  action catalogue. Use sparingly: a genuine mutation hidden behind this flag silently escapes governance. */
    Reads?: boolean
    /** Body limit in bytes (default: the host's DefaultBodyLimit). */
    BodyLimit?: number
    /** The body type the route accepts (default Json); a body of any other type is 415 before the route runs. */
    Body?: RouteBody
    Handler: (context: RequestContext) => Promise<void>
}

/** The catalogue metadata a self-registering endpoint (sign-in, ws-ticket) forwards onto the route it adds, so the
 *  composing console can catalogue or exempt it without owning the definition. Metadata only — no pipeline behaviour. */
export type RouteCatalogueTag = Pick<RouteDefinition, 'ActionId' | 'Ceiling' | 'Reads'>

/** One declared WebSocket upgrade route. A Session socket authenticates with a single-use ticket in its subprotocol. */
export interface SocketRouteDefinition
{
    Pattern: string
    Auth: RouteAuth
    Role?: string | readonly string[]
    AppRole?: string | readonly string[]
    /** The stable action id under which this socket upgrade appears in the automation catalogue, if catalogued. */
    ActionId?: string
    /** The automation ceiling for this socket upgrade's action, if catalogued. */
    Ceiling?: AutomationCeiling
    /** The route's own admission, asked after the Host and Origin checks and before the ticket is redeemed: an
     *  UpgradeRefusal is written as plain HTTP before any handshake (the handler never runs); null lets the upgrade
     *  proceed. Throwing destroys the socket. */
    Admit?: (req: IncomingMessage) => Promise<UpgradeRefusal | null>
    Handler: (socket: WebSocket, context: SocketContext) => void
}
