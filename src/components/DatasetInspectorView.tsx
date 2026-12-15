import React, { useMemo, useState } from 'react';
import { Eye, EyeOff, ShoppingCart } from 'lucide-react';
import {
  type BoundingBox,
  CLASS_BY_SLUG,
  computePairDiff,
  type FridgeScenePair,
  STAPLE_CLASSES,
} from '../data/fridgeDataset';

interface DatasetInspectorViewProps {
  pairs: FridgeScenePair[];
  selectedPairId: string;
  onSelectPair: (pairId: string) => void;
  onTestPairWithAi: (pair: FridgeScenePair) => void;
}

export const DatasetInspectorView: React.FC<DatasetInspectorViewProps> = ({
  pairs,
  selectedPairId,
  onSelectPair,
  onTestPairWithAi,
}) => {
  const [showBoxes, setShowBoxes] = useState(true);
  const [filterSlug, setFilterSlug] = useState<string>('ALL');
  const [hoveredBox, setHoveredBox] = useState<BoundingBox | null>(null);

  const activePair = useMemo(
    () => pairs.find((p) => p.pairId === selectedPairId) ?? pairs[0],
    [pairs, selectedPairId]
  );

  const diff = useMemo(
    () => computePairDiff(activePair.startBoxes, activePair.endBoxes),
    [activePair]
  );

  const renderBoxOverlay = (boxes: BoundingBox[]) => {
    if (!showBoxes) return null;
    return boxes
      .filter((b) => filterSlug === 'ALL' || b.slug === filterSlug)
      .map((box) => {
        const cls = CLASS_BY_SLUG[box.slug];
        const color = cls?.color ?? '#0D9488';
        const isHovered = hoveredBox?.id === box.id;
        const leftPct = (box.xCenter - box.width / 2) * 100;
        const topPct = (box.yCenter - box.height / 2) * 100;
        const wPct = box.width * 100;
        const hPct = box.height * 100;

        return (
          <div
            key={box.id}
            onMouseEnter={() => setHoveredBox(box)}
            onMouseLeave={() => setHoveredBox(null)}
            className="absolute transition-all duration-150 cursor-pointer"
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              width: `${wPct}%`,
              height: `${hPct}%`,
              border: `2px solid ${color}`,
              backgroundColor: isHovered ? `${color}30` : `${color}12`,
              zIndex: isHovered ? 20 : 10,
            }}
          >
            <span
              className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold text-white whitespace-nowrap rounded-t-sm"
              style={{ backgroundColor: color }}
            >
              {box.classId}:{box.slug}
              {box.state !== 'full' ? ` (${box.state})` : ''}
            </span>
          </div>
        );
      });
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Scene Pair Selector & Controls */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Paired Start &amp; End-of-Week Dataset Scenes
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mixed camera angles, low light &amp; heavy occlusions · {STAPLE_CLASSES.length} staple classes · YOLO &amp; COCO aligned
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBoxes((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-800 whitespace-nowrap shrink-0"
            >
              {showBoxes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showBoxes ? 'Hide Boxes' : 'Show Boxes'}</span>
            </button>
            <button
              type="button"
              onClick={() => onTestPairWithAi(activePair)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Run Live AI Diff</span>
            </button>
          </div>
        </div>

        {/* Pair Tabs */}
        <div className="flex flex-wrap gap-2 mb-5">
          {pairs.map((p) => {
            const active = p.pairId === activePair.pairId;
            return (
              <button
                key={p.pairId}
                type="button"
                onClick={() => onSelectPair(p.pairId)}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors text-left ${
                  active
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="font-semibold">{p.title}</div>
                <div
                  className={`text-[11px] font-mono-tabular mt-0.5 ${
                    active ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {p.difficulty === 'Hard' ? 'Hard · ' : ''}
                  {p.cameraAngle} · {p.startBoxes.length} Start → {p.endBoxes.length} End boxes
                </div>
              </button>
            );
          })}
        </div>

        {/* Synchronized Side-by-Side Fridge Viewer */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                Start of Week (Monday)
              </span>
              <span className="font-mono-tabular text-slate-500">
                {activePair.startBoxes.length} annotated items
              </span>
            </div>
            <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src={activePair.startImageUrl}
                alt={`${activePair.title} start of week`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              {renderBoxOverlay(activePair.startBoxes)}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">
                End of Week (Sunday)
              </span>
              <span className="font-mono-tabular text-slate-500">
                {activePair.endBoxes.length} remaining items · {diff.missingCount} missing
              </span>
            </div>
            <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src={activePair.endImageUrl}
                alt={`${activePair.title} end of week`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              {renderBoxOverlay(activePair.endBoxes)}
            </div>
          </div>
        </div>

        {/* Coordinate Telemetry & Class Filter Strip */}
        <div className="mt-4 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilterSlug('ALL')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md border ${
                filterSlug === 'ALL'
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              All {STAPLE_CLASSES.length} Classes
            </button>
            {STAPLE_CLASSES.map((c) => (
              <button
                key={c.slug}
                type="button"
                onClick={() => setFilterSlug(filterSlug === c.slug ? 'ALL' : c.slug)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                  filterSlug === c.slug
                    ? 'text-white border-transparent'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
                style={filterSlug === c.slug ? { backgroundColor: c.color } : undefined}
              >
                {c.id}:{c.label}
              </button>
            ))}
          </div>

          <div className="text-[11px] font-mono-tabular text-slate-600">
            {hoveredBox
              ? `YOLO [${hoveredBox.classId} ${hoveredBox.xCenter.toFixed(
                  4
                )} ${hoveredBox.yCenter.toFixed(4)} ${hoveredBox.width.toFixed(
                  4
                )} ${hoveredBox.height.toFixed(4)}] · state=${hoveredBox.state}`
              : activePair.occlusionNote}
          </div>
        </div>
      </section>

      {/* Ground-Truth Before/After Diff & Expected Shopping List */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Ground-Truth Before/After Diff Labels
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Target supervision exported in diff_labels.json for training replenishment models
            </p>
          </div>
          <div className="text-xs font-mono-tabular text-slate-600">
            {diff.missingCount} Missing · {diff.lowStockCount} Partial · {diff.shoppingList.length} To Buy
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 text-left font-medium">Class</th>
                <th className="py-2 text-left font-medium">Aisle</th>
                <th className="py-2 text-right font-medium">Start Qty</th>
                <th className="py-2 text-right font-medium">End Qty</th>
                <th className="py-2 text-left font-medium pl-4">End State</th>
                <th className="py-2 text-left font-medium">Next Week Shopping List</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {diff.items.map((item) => (
                <tr key={item.slug} className="hover:bg-slate-50/70">
                  <td className="py-2.5 font-medium text-slate-900">
                    <span className="font-mono-tabular text-slate-400 mr-1.5">
                      {item.classId}
                    </span>
                    {item.label}
                  </td>
                  <td className="py-2.5 text-slate-600">{item.aisle}</td>
                  <td className="py-2.5 text-right font-mono-tabular text-slate-800">
                    {item.startCount}
                  </td>
                  <td className="py-2.5 text-right font-mono-tabular text-slate-800">
                    {item.endCount}
                  </td>
                  <td className="py-2.5 pl-4 font-mono-tabular font-semibold">
                    <span
                      className={
                        item.endState === 'missing'
                          ? 'text-red-700'
                          : item.endState === 'partial'
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                      }
                    >
                      {item.endState.toUpperCase()}
                    </span>
                  </td>
                  <td className="py-2.5 text-slate-700">
                    {item.restockAction === 'Keep' ? (
                      <span className="text-slate-400">No restock needed</span>
                    ) : (
                      <span>
                        <strong className="text-slate-900">{item.restockAction}:</strong>{' '}
                        {item.suggestedQty}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
