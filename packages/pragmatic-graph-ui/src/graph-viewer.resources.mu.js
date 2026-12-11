import { GenericDetailEntry } from "./generic-detail-entry.js";
import { GenericNodeDetail } from "./generic-node-detail.js";
import { GraphNodeVM } from "./graph-node-vm.js";
import { GraphViewerDocument } from "./graph-viewer-document.js";
import { NodeDetailSurface } from "./services/node-detail-surface.js";
import { ContentPresenter, DataTemplate, Dock, DockPanel, MeasurementFidelity, Orientation, StackPanel, TextAlignment, TextBlock, TextWrapping } from "@pragmatic-tech-ai/mural/basic";
import { ItemsControl } from "@pragmatic-tech-ai/mural/framework/base/items-control.js";
import { Board } from "@pragmatic-tech-ai/mural/framework/board/board.js";
import { Button, ButtonVariant } from "@pragmatic-tech-ai/mural/framework/buttons/button.js";
import { DataContextBinding, DynamicResource, HorizontalAlignment, ResourceDictionary, Thickness } from "@pragmatic-tech-ai/mural/runtime";


const _gate_GraphViewerResources = Symbol("GraphViewerResources.ctor");
export class GraphViewerResources extends ResourceDictionary {
    constructor(_g) {
        super();
        if (_g !== _gate_GraphViewerResources) {
            throw new Error("GraphViewerResources is private — use GraphViewerResources.Clone()");
        }
    }
    static Clone() {
        const t = new GraphViewerResources(_gate_GraphViewerResources);
        const _tmpl0 = new DataTemplate((_data) => {
            let _board1;
            const _dockPanel2 = new DockPanel();
            _dockPanel2.set_property_value(DockPanel.LastChildFillKey, true);
            const _stackPanel3 = new StackPanel();
            _stackPanel3.set_property_value(DockPanel.DockKey, Dock.Top);
            _stackPanel3.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            _stackPanel3.set_property_value(StackPanel.HorizontalAlignmentKey, HorizontalAlignment.Right);
            _stackPanel3.set_property_value(StackPanel.MarginKey, new Thickness(8, 6, 8, 6));
            const _button4 = new Button();
            _button4.set_property_value(Button.VariantKey, ButtonVariant.Text);
            _button4.set_property_value(Button.CommandKey, DataContextBinding(_button4, "RefreshCommand"));
            const _textBlock5 = new TextBlock();
            _textBlock5.set_property_value(TextBlock.TextKey, "Refresh");
            _button4.Content = _textBlock5;
            _stackPanel3.AddChild(_button4);
            _dockPanel2.AddChild(_stackPanel3);
            _board1 = new Board();
            _board1.Name = "canvas";
            _board1.set_property_value(Board.ItemsSourceKey, DataContextBinding(_board1, "Nodes"));
            _board1.set_property_value(Board.ConnectorsKey, DataContextBinding(_board1, "Connectors"));
            _board1.set_property_value(Board.ItemsPanelKey, DynamicResource(_board1, "BoardCanvasPanel"));
            _board1.set_property_value(Board.CameraEnabledKey, true);
            _board1.set_property_value(Board.SelectionResizeEnabledKey, false);
            _board1.set_property_value(Board.ConnectorInteractionsEnabledKey, false);
            _board1.set_property_value(Board.AlignmentGuidesEnabledKey, false);
            _board1.set_property_value(Board.RulersVisibleKey, false);
            _dockPanel2.AddChild(_board1);
            return _dockPanel2;
        }, GraphViewerDocument);
        t.Set(GraphViewerDocument, _tmpl0);
        const _tmpl6 = new DataTemplate((_data) => {
            const _stackPanel7 = new StackPanel();
            _stackPanel7.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel7.set_property_value(StackPanel.HorizontalAlignmentKey, HorizontalAlignment.Center);
            const _textBlock8 = new TextBlock();
            _textBlock8.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock8, "Label"));
            _textBlock8.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock8, "BodySm"));
            _textBlock8.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock8, "Fg1"));
            _textBlock8.set_property_value(TextBlock.TextWrappingKey, TextWrapping.Wrap);
            _textBlock8.set_property_value(TextBlock.MaxWidthKey, 140);
            _textBlock8.set_property_value(TextBlock.TextAlignmentKey, TextAlignment.Center);
            _textBlock8.set_property_value(TextBlock.MeasurementFidelityKey, MeasurementFidelity.Exact);
            _textBlock8.set_property_value(TextBlock.HorizontalAlignmentKey, HorizontalAlignment.Center);
            _stackPanel7.AddChild(_textBlock8);
            const _textBlock9 = new TextBlock();
            _textBlock9.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock9, "Concept"));
            _textBlock9.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock9, "Fg2"));
            _textBlock9.set_property_value(TextBlock.TextAlignmentKey, TextAlignment.Center);
            _textBlock9.set_property_value(TextBlock.HorizontalAlignmentKey, HorizontalAlignment.Center);
            _textBlock9.set_property_value(TextBlock.MarginKey, new Thickness(0, 2, 0, 0));
            _stackPanel7.AddChild(_textBlock9);
            const _textBlock10 = new TextBlock();
            _textBlock10.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock10, "KeyField"));
            _textBlock10.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock10, "KeyFieldVisibility"));
            _textBlock10.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock10, "BodySm"));
            _textBlock10.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock10, "Fg1"));
            _textBlock10.set_property_value(TextBlock.TextAlignmentKey, TextAlignment.Center);
            _textBlock10.set_property_value(TextBlock.HorizontalAlignmentKey, HorizontalAlignment.Center);
            _textBlock10.set_property_value(TextBlock.MarginKey, new Thickness(0, 2, 0, 0));
            _stackPanel7.AddChild(_textBlock10);
            return _stackPanel7;
        }, GraphNodeVM);
        t.Set(GraphNodeVM, _tmpl6);
        const _tmpl11 = new DataTemplate((_data) => {
            const _stackPanel12 = new StackPanel();
            _stackPanel12.set_property_value(StackPanel.OrientationKey, Orientation.Vertical);
            _stackPanel12.set_property_value(StackPanel.MarginKey, new Thickness(8, 8, 8, 8));
            const _textBlock13 = new TextBlock();
            _textBlock13.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock13, "Label"));
            _textBlock13.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock13, "BodySm"));
            _textBlock13.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock13, "Fg1"));
            _stackPanel12.AddChild(_textBlock13);
            const _textBlock14 = new TextBlock();
            _textBlock14.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock14, "Concept"));
            _textBlock14.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock14, "Fg2"));
            _textBlock14.set_property_value(TextBlock.MarginKey, new Thickness(0, 2, 0, 8));
            _stackPanel12.AddChild(_textBlock14);
            const _itemsControl15 = new ItemsControl();
            _itemsControl15.set_property_value(ItemsControl.ItemsSourceKey, DataContextBinding(_itemsControl15, "Entries"));
            _stackPanel12.AddChild(_itemsControl15);
            return _stackPanel12;
        }, GenericNodeDetail);
        t.Set(GenericNodeDetail, _tmpl11);
        const _tmpl16 = new DataTemplate((_data) => {
            const _stackPanel17 = new StackPanel();
            const _textBlock18 = new TextBlock();
            _textBlock18.set_property_value(TextBlock.TextKey, "Loading...");
            _textBlock18.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock18, "LoadingVisibility"));
            _textBlock18.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock18, "BodySm"));
            _textBlock18.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock18, "Fg2"));
            _stackPanel17.AddChild(_textBlock18);
            const _textBlock19 = new TextBlock();
            _textBlock19.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock19, "Error"));
            _textBlock19.set_property_value(TextBlock.VisibilityKey, DataContextBinding(_textBlock19, "ErrorVisibility"));
            _textBlock19.set_property_value(TextBlock.StyleKey, DynamicResource(_textBlock19, "BodySm"));
            _textBlock19.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock19, "Fg1"));
            _stackPanel17.AddChild(_textBlock19);
            const _contentPresenter20 = new ContentPresenter();
            _contentPresenter20.set_property_value(ContentPresenter.ContentKey, DataContextBinding(_contentPresenter20, "Content"));
            _contentPresenter20.set_property_value(ContentPresenter.ContentTemplateKey, DataContextBinding(_contentPresenter20, "Template"));
            _stackPanel17.AddChild(_contentPresenter20);
            return _stackPanel17;
        }, NodeDetailSurface);
        t.Set(NodeDetailSurface, _tmpl16);
        const _tmpl21 = new DataTemplate((_data) => {
            const _stackPanel22 = new StackPanel();
            _stackPanel22.set_property_value(StackPanel.OrientationKey, Orientation.Horizontal);
            const _textBlock23 = new TextBlock();
            _textBlock23.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock23, "Name"));
            _textBlock23.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock23, "Fg2"));
            _textBlock23.set_property_value(TextBlock.MarginKey, new Thickness(0, 0, 8, 0));
            _stackPanel22.AddChild(_textBlock23);
            const _textBlock24 = new TextBlock();
            _textBlock24.set_property_value(TextBlock.TextKey, DataContextBinding(_textBlock24, "Value"));
            _textBlock24.set_property_value(TextBlock.ForegroundKey, DynamicResource(_textBlock24, "Fg1"));
            _stackPanel22.AddChild(_textBlock24);
            return _stackPanel22;
        }, GenericDetailEntry);
        t.Set(GenericDetailEntry, _tmpl21);
        return t;
    }
}
