// Geometry only: use the installed RN Yoga engine with measured-text inputs.
#include <yoga/Yoga.h>
#include <algorithm>
#include <cmath>
#include <iostream>
#include <string>
#include <vector>
struct Measure { float width, line; int maxLines = 0; };
YGSize measure(YGNodeConstRef node, float width, YGMeasureMode mode, float, YGMeasureMode) {
  auto* t = static_cast<Measure*>(YGNodeGetContext(node));
  float actual = mode == YGMeasureModeUndefined ? t->width : std::min(t->width, width);
  float lines = std::max(1.f, std::ceil(t->width / std::max(1.f, actual) - 0.00001f));
  if (t->maxLines > 0) lines = std::min(lines, static_cast<float>(t->maxLines));
  return {actual, t->line * lines};
}
int main() {
  int scenarios; std::cin >> scenarios;
  for (int scenario=0; scenario<scenarios; ++scenario) {
    int count; float width; std::cin >> count >> width;
    auto config = YGConfigNew();
    // Test continuous geometry; pixel rounding is device-specific and belongs to native acceptance.
    YGConfigSetPointScaleFactor(config, 0);
    std::vector<YGNodeRef> nodes; std::vector<int> parents; std::vector<Measure*> contexts;
    for (int i=0;i<count;++i) {
      int parent, kind, rules; float natural, line;
      std::cin >> parent >> kind >> natural >> line >> rules;
      auto node=YGNodeNewWithConfig(config); nodes.push_back(node); parents.push_back(parent);
      if(kind==1) { auto ctx=new Measure{natural,line};contexts.push_back(ctx);YGNodeSetContext(node,ctx);YGNodeSetMeasureFunc(node,measure); }
      for(int j=0;j<rules;++j) {
        std::string key; float v; std::cin >> key >> v;
        if(key=="direction")YGNodeStyleSetFlexDirection(node,(YGFlexDirection)(int)v);
        else if(key=="wrap")YGNodeStyleSetFlexWrap(node,(YGWrap)(int)v);
        else if(key=="align")YGNodeStyleSetAlignItems(node,(YGAlign)(int)v);
        else if(key=="self")YGNodeStyleSetAlignSelf(node,(YGAlign)(int)v);
        else if(key=="lines" && kind==1)static_cast<Measure*>(YGNodeGetContext(node))->maxLines=(int)v;
        else if(key=="grow")YGNodeStyleSetFlexGrow(node,v);
        else if(key=="shrink")YGNodeStyleSetFlexShrink(node,v);
        else if(key=="basis")YGNodeStyleSetFlexBasis(node,v);
        else if(key=="width")YGNodeStyleSetWidth(node,v);
        else if(key=="height")YGNodeStyleSetHeight(node,v);
        else if(key=="maxWidth%")YGNodeStyleSetMaxWidthPercent(node,v);
        else if(key=="minWidth")YGNodeStyleSetMinWidth(node,v);
        else if(key=="minHeight")YGNodeStyleSetMinHeight(node,v);
        else if(key=="maxHeight")YGNodeStyleSetMaxHeight(node,v);
        else if(key=="maxWidth")YGNodeStyleSetMaxWidth(node,v);
        else if(key=="justify")YGNodeStyleSetJustifyContent(node,(YGJustify)(int)v);
        else if(key=="absolute")YGNodeStyleSetPositionType(node,YGPositionTypeAbsolute);
        else if(key=="top")YGNodeStyleSetPosition(node,YGEdgeTop,v);
        else if(key=="bottom")YGNodeStyleSetPosition(node,YGEdgeBottom,v);
        else if(key=="right")YGNodeStyleSetPosition(node,YGEdgeRight,v);
        else if(key=="left")YGNodeStyleSetPosition(node,YGEdgeLeft,v);
        else if(key=="gap")YGNodeStyleSetGap(node,YGGutterAll,v);
        else if(key=="columnGap")YGNodeStyleSetGap(node,YGGutterColumn,v);
        else if(key=="rowGap")YGNodeStyleSetGap(node,YGGutterRow,v);
        else if(key=="padding")YGNodeStyleSetPadding(node,YGEdgeAll,v);
        else if(key=="paddingStart")YGNodeStyleSetPadding(node,YGEdgeStart,v);
        else if(key=="paddingEnd")YGNodeStyleSetPadding(node,YGEdgeEnd,v);
        else if(key=="paddingTop")YGNodeStyleSetPadding(node,YGEdgeTop,v);
        else if(key=="paddingBottom")YGNodeStyleSetPadding(node,YGEdgeBottom,v);
        else if(key=="marginStart")YGNodeStyleSetMargin(node,YGEdgeStart,v);
        else if(key=="marginEnd")YGNodeStyleSetMargin(node,YGEdgeEnd,v);
        else if(key=="border")YGNodeStyleSetBorder(node,YGEdgeAll,v);
        else if(key=="borderTop")YGNodeStyleSetBorder(node,YGEdgeTop,v);
      }
      if(parent>=0)YGNodeInsertChild(nodes[parent],node,YGNodeGetChildCount(nodes[parent]));
    }
    YGNodeStyleSetWidth(nodes[0],width);YGNodeCalculateLayout(nodes[0],YGUndefined,YGUndefined,YGDirectionLTR);
    std::vector<float> xs,ys;
    for(int i=0;i<count;++i) {
      auto node=nodes[i]; float x=YGNodeLayoutGetLeft(node)+(parents[i]>=0?xs[parents[i]]:0);
      float y=YGNodeLayoutGetTop(node)+(parents[i]>=0?ys[parents[i]]:0);xs.push_back(x);ys.push_back(y);
      std::cout<<scenario<<" "<<i<<" "<<x<<" "<<y<<" "<<YGNodeLayoutGetWidth(node)<<" "<<YGNodeLayoutGetHeight(node)<<"\n";
    }
    YGNodeFreeRecursive(nodes[0]);for(auto ctx:contexts)delete ctx;YGConfigFree(config);
  }
}
