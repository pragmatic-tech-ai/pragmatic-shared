// graph-viewer.resources.mu — view resources for the read-only graph viewer.
// Merged app-global by the host application (`merge GraphViewerResources`).
//
// The content host presents a GraphViewerDocument through the canvas template
// below. It mirrors the editable board canvas (board.resources.mu — the
// `[DataType = BoardDocument]` template) but with every editing affordance
// removed: no Mutator, no DropReceiver, no context menu, and selection resize /
// connector interactions / alignment guides / rulers all OFF. CameraEnabled stays
// on so the graph can be panned and zoomed. The Board is resolved by EXACT type
// (GraphViewerDocument), so the editable BoardDocument template never applies here.
//
// Positions are seeded into the document's node-visual store by GraphProjection (from the IGraphLayout) before
// the document opens; the shared @BoardCanvasPanel (a PaginatedCanvas, merged
// app-global by board.resources.mu) places each node by that geometry.

import GraphViewerDocument from "./graph-viewer-document.js"
import GraphNodeVM from "./graph-node-vm.js"
import NodeDetailSurface from "./services/node-detail-surface.js"
import GenericNodeDetail from "./generic-node-detail.js"
import GenericDetailEntry from "./generic-detail-entry.js"

resources GraphViewerResources {
    // ── Read-only canvas + header ─────────────────────────────────────────
    // A header strip (Refresh) docks above the canvas. Refresh re-pulls the whole
    // graph and re-projects — this is also how "Live" stays current, since the env
    // Inspect relay exposes no graph-change push to the renderer (no auto-subscribe).
    DataTemplate [DataType = GraphViewerDocument] {
        DockPanel [ LastChildFill = true ] {
            StackPanel
                [ DockPanel.Dock   = Top,
                  Orientation       = Horizontal,
                  HorizontalAlignment = Right,
                  Margin            = (8,6,8,6) ] {
                Button [ Variant = Text, Command = $RefreshCommand ] {
                    TextBlock [ Text = "Refresh" ]
                }
            }
            Board x:name="canvas"
                [ ItemsSource                  = $Nodes,
                  Connectors                   = $Connectors,
                  ItemsPanel                   = @BoardCanvasPanel,
                  CameraEnabled                = true,
                  SelectionResizeEnabled       = false,
                  ConnectorInteractionsEnabled = false,
                  AlignmentGuidesEnabled       = false,
                  RulersVisible                = false ]
        }
    }

    // ── Read-only node tile ───────────────────────────────────────────────
    // A compact generic tile: a label over its concept caption and the one key field. No icon, no inline title editor, no
    // context menu — the viewer never mutates a node. Theme-adaptive ink (@Fg1 /
    // @Fg2) so it reads on the canvas surface in light and dark. MeasurementFidelity
    // = Exact matches the arch node tile so a long label wraps without shearing.
    DataTemplate [DataType = GraphNodeVM] {
        StackPanel [ Orientation = Vertical, HorizontalAlignment = Center ] {
            TextBlock
                [ Text                = $Label,
                  Style               = @BodySm,
                  Foreground          = @Fg1,
                  TextWrapping        = Wrap,
                  MaxWidth            = 140,
                  TextAlignment       = Center,
                  MeasurementFidelity = Exact,
                  HorizontalAlignment = Center ]
            TextBlock
                [ Text                = $Concept,
                  Foreground          = @Fg2,
                  TextAlignment       = Center,
                  HorizontalAlignment = Center,
                  Margin              = (0,2,0,0) ]
            TextBlock
                [ Text                = $KeyField,
                  Visibility          = $KeyFieldVisibility,
                  Style               = @BodySm,
                  Foreground          = @Fg1,
                  TextAlignment       = Center,
                  HorizontalAlignment = Center,
                  Margin              = (0,2,0,0) ]
        }
    }

    // ── Generic property sheet (detail fallback) ──────────────────────────
    // Shown for a node whose concept has no package form: label, concept, then
    // one name/value row per property. Read-only.
    DataTemplate [DataType = GenericNodeDetail] {
        StackPanel [ Orientation = Vertical, Margin = (8,8,8,8) ] {
            TextBlock [ Text = $Label, Style = @BodySm, Foreground = @Fg1 ]
            TextBlock [ Text = $Concept, Foreground = @Fg2, Margin = (0,2,0,8) ]
            ItemsControl [ ItemsSource = $Entries ]
        }
    }

    // ── Detail host ───────────────────────────────────────────────────────
    // Presents the surface's current Content through the surface's current Template (the package
    // form for a known concept, the generic property sheet otherwise).
    DataTemplate [DataType = NodeDetailSurface] {
        StackPanel {
            TextBlock [ Text = "Loading...", Visibility = $LoadingVisibility, Style = @BodySm, Foreground = @Fg2 ]
            TextBlock [ Text = $Error, Visibility = $ErrorVisibility, Style = @BodySm, Foreground = @Fg1 ]
            ContentPresenter [ Content = $Content, ContentTemplate = $Template ]
        }
    }

    DataTemplate [DataType = GenericDetailEntry] {
        StackPanel [ Orientation = Horizontal ] {
            TextBlock [ Text = $Name, Foreground = @Fg2, Margin = (0,0,8,0) ]
            TextBlock [ Text = $Value, Foreground = @Fg1 ]
        }
    }
}
