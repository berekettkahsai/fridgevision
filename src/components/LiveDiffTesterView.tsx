import React, { useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Plus,
  ShoppingCart,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  type BoundingBox,
  CLASS_BY_SLUG,
  type FridgeScenePair,
  type ShoppingListItem,
} from '../data/fridgeDataset';

interface LiveDiffTesterViewProps {
  pairs: FridgeScenePair[];
  initialPair: FridgeScenePair | null;
  onConsumeInitialPair: () => void;
}

interface PhotoSlot {
  previewUrl: string;
  base64: string;
  mimeType: string;
  label: string;
}

async function urlToBase64Slot(url: string, label: string): Promise<PhotoSlot> {
  if (url.startsWith('data:')) {
    const [header, b64] = url.split(',');
    const mimeMatch = header.match(/data:([^;]+)/);
    return {
      previewUrl: url,
      base64: b64,
      mimeType: mimeMatch?.[1] ?? 'image/jpeg',
      label,
    };
  }
  const res = await fetch(url);
  const blob = await res.blob();
  const dataUrl = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+)/);
  return {
    previewUrl: url,
    base64: b64,
    mimeType: mimeMatch?.[1] ?? 'image/jpeg',
    label,
  };
}

function fileToSlot(file: File): Promise<PhotoSlot> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const [, b64] = dataUrl.split(',');
      resolve({
        previewUrl: dataUrl,
        base64: b64,
        mimeType: file.type || 'image/jpeg',
        label: file.name,
      });
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const LiveDiffTesterView: React.FC<LiveDiffTesterViewProps> = ({
  pairs,
  initialPair,
  onConsumeInitialPair,
}) => {
  const [startSlot, setStartSlot] = useState<PhotoSlot | null>(null);
  const [endSlot, setEndSlot] = useState<PhotoSlot | null>(null);
  const [startBoxes, setStartBoxes] = useState<BoundingBox[]>([]);
  const [endBoxes, setEndBoxes] = useState<BoundingBox[]>([]);
  const [shoppingList, setShoppingList] = useState<ShoppingListItem[]>([]);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customItemName, setCustomItemName] = useState('');
  const [copied, setCopied] = useState(false);

  const runAnalysis = async (s: PhotoSlot, e: PhotoSlot) => {
    setIsAnalyzing(true);
    setError(null);
    try {
      const res = await fetch('/api/fridge/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startImageBase64: s.base64,
          startMimeType: s.mimeType,
          endImageBase64: e.base64,
          endMimeType: e.mimeType,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(body.error || `Vision API error (${res.status})`);
      }

      setStartBoxes(body.startBoxes || []);
      setEndBoxes(body.endBoxes || []);
      setShoppingList(body.diff?.shoppingList || []);
      setAiSummary(body.summary || 'Analysis completed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const loadSamplePair = async (pair: FridgeScenePair, autoRun = false) => {
    setError(null);
    try {
      const [s, e] = await Promise.all([
        urlToBase64Slot(pair.startImageUrl, `${pair.title} (Start)`),
        urlToBase64Slot(pair.endImageUrl, `${pair.title} (End)`),
      ]);
      setStartSlot(s);
      setEndSlot(e);
      setStartBoxes([]);
      setEndBoxes([]);
      setShoppingList([]);
      setAiSummary(null);
      if (autoRun) {
        await runAnalysis(s, e);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed loading sample pair.');
    }
  };

  React.useEffect(() => {
    if (initialPair) {
      const pair = initialPair;
      onConsumeInitialPair();
      void loadSamplePair(pair, true);
    }
  }, [initialPair]);

  const handleFileChange = async (
    which: 'start' | 'end',
    files: FileList | null
  ) => {
    if (!files || !files[0]) return;
    try {
      const slot = await fileToSlot(files[0]);
      if (which === 'start') {
        setStartSlot(slot);
        setStartBoxes([]);
      } else {
        setEndSlot(slot);
        setEndBoxes([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed reading uploaded image.');
    }
  };

  const addCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customItemName.trim();
    if (!trimmed) return;
    setShoppingList((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        classId: -1,
        slug: 'custom',
        name: trimmed,
        aisle: 'Custom Item',
        qty: '1 unit',
        priority: 'Missing',
        reason: 'Manually added',
        checked: false,
      },
    ]);
    setCustomItemName('');
  };

  const copyListMarkdown = () => {
    const md = [
      '# Next Week Fridge Shopping List',
      ...shoppingList.map(
        (item) => `- [${item.checked ? 'x' : ' '}] **${item.name}** (${item.qty}) — ${item.aisle}`
      ),
    ].join('\n');
    void navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const renderDetections = (boxes: BoundingBox[]) =>
    boxes.map((b) => {
      const color = CLASS_BY_SLUG[b.slug]?.color ?? '#0D9488';
      return (
        <div
          key={b.id}
          className="absolute pointer-events-none"
          style={{
            left: `${(b.xCenter - b.width / 2) * 100}%`,
            top: `${(b.yCenter - b.height / 2) * 100}%`,
            width: `${b.width * 100}%`,
            height: `${b.height * 100}%`,
            border: `2px solid ${color}`,
            backgroundColor: `${color}15`,
          }}
        >
          <span
            className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-mono-tabular font-semibold text-white whitespace-nowrap rounded-t-sm"
            style={{ backgroundColor: color }}
          >
            {b.label} {b.confidence ? `${Math.round(b.confidence * 100)}%` : ''}
          </span>
        </div>
      );
    });

  return (
    <div className="space-y-6 pb-10">
      {/* Input & Sample Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Start vs. End-of-Week Missing Item Detector
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload your own fridge photos or load a dataset scene to detect missing staples and build next week&apos;s shopping list
            </p>
          </div>

          <button
            type="button"
            disabled={!startSlot || !endSlot || isAnalyzing}
            onClick={() => startSlot && endSlot && void runAnalysis(startSlot, endSlot)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isAnalyzing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4 text-teal-400" />
            )}
            <span>{isAnalyzing ? 'Analyzing Fridge Photos...' : 'Detect Missing & Build List'}</span>
          </button>
        </div>

        {/* Quick Sample Loaders */}
        <div className="flex flex-wrap items-center gap-2 mb-5">
          <span className="text-xs text-slate-500 font-medium">Load dataset pair:</span>
          {pairs.map((p) => (
            <button
              key={p.pairId}
              type="button"
              onClick={() => void loadSamplePair(p, false)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md bg-slate-50 hover:bg-slate-100 text-slate-700"
            >
              {p.title}
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}

        {/* Dual Upload / Prediction Canvases */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Start Photo Slot */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">1. Start of Week Photo</span>
              <label className="inline-flex items-center gap-1 text-blue-700 hover:underline cursor-pointer font-medium">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleFileChange('start', e.target.files)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center">
              {startSlot ? (
                <>
                  <img
                    src={startSlot.previewUrl}
                    alt="Start of week fridge"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {renderDetections(startBoxes)}
                </>
              ) : (
                <label className="flex flex-col items-center gap-2 text-xs text-slate-500 cursor-pointer p-6 text-center">
                  <Upload className="w-6 h-6 text-slate-400" />
                  <span>Click to upload Monday fridge photo or pick a sample above</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleFileChange('start', e.target.files)}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          {/* End Photo Slot */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">2. End of Week Photo</span>
              <label className="inline-flex items-center gap-1 text-blue-700 hover:underline cursor-pointer font-medium">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleFileChange('end', e.target.files)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-50 flex items-center justify-center">
              {endSlot ? (
                <>
                  <img
                    src={endSlot.previewUrl}
                    alt="End of week fridge"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {renderDetections(endBoxes)}
                </>
              ) : (
                <label className="flex flex-col items-center gap-2 text-xs text-slate-500 cursor-pointer p-6 text-center">
                  <Upload className="w-6 h-6 text-slate-400" />
                  <span>Click to upload Sunday fridge photo or pick a sample above</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleFileChange('end', e.target.files)}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>
        </div>

        {aiSummary && (
          <div className="mt-4 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800">
            <span className="font-semibold text-slate-900">Model Assessment: </span>
            {aiSummary}
          </div>
        )}
      </section>

      {/* Generated Shopping List for Next Week */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <ShoppingCart className="w-4 h-4 text-teal-700" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Next Week&apos;s Shopping List ({shoppingList.length} items)
              </h3>
              <p className="text-xs text-slate-500">
                Computed from Start-vs-End staple depletion and missing detections
              </p>
            </div>
          </div>

          {shoppingList.length > 0 && (
            <button
              type="button"
              onClick={copyListMarkdown}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-800"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied Markdown' : 'Copy Shopping List'}</span>
            </button>
          )}
        </div>

        {shoppingList.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
            Load or upload a Start and End fridge pair above and click{' '}
            <strong>Detect Missing &amp; Build List</strong> to generate your shopping list.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {shoppingList.map((item) => (
              <div
                key={item.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={() =>
                      setShoppingList((prev) =>
                        prev.map((x) =>
                          x.id === item.id ? { ...x, checked: !x.checked } : x
                        )
                      )
                    }
                    className="rounded border-slate-300 accent-teal-700"
                  />
                  <div>
                    <div
                      className={`font-semibold ${
                        item.checked ? 'line-through text-slate-400' : 'text-slate-900'
                      }`}
                    >
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.aisle} · {item.reason}
                    </div>
                  </div>
                </label>

                <div className="flex items-center gap-3">
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold ${
                      item.priority === 'Missing' ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {item.priority}
                  </span>
                  <input
                    type="text"
                    value={item.qty}
                    onChange={(e) =>
                      setShoppingList((prev) =>
                        prev.map((x) =>
                          x.id === item.id ? { ...x, qty: e.target.value } : x
                        )
                      )
                    }
                    className="w-32 px-2 py-1 text-xs border border-slate-200 rounded font-mono-tabular text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setShoppingList((prev) => prev.filter((x) => x.id !== item.id))
                    }
                    className="p-1 text-slate-400 hover:text-red-600"
                    aria-label={`Remove ${item.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={addCustomItem} className="mt-4 pt-4 border-t border-slate-200 flex gap-2">
          <input
            type="text"
            value={customItemName}
            onChange={(e) => setCustomItemName(e.target.value)}
            placeholder="Add extra item to next week's list..."
            className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:border-teal-700"
          />
          <button
            type="submit"
            disabled={!customItemName.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Item</span>
          </button>
        </form>
      </section>
    </div>
  );
};
