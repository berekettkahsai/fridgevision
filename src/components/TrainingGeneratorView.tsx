import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Sparkles, Wand2 } from 'lucide-react';
import {
  CLASS_BY_SLUG,
  type FridgeScenePair,
  STAPLE_CLASSES,
} from '../data/fridgeDataset';
import {
  type AugmentationConfig,
  type AugmentedSample,
  exportDatasetZip,
  loadImageElement,
  renderSampleToCanvas,
} from '../utils/datasetExport';

interface TrainingGeneratorViewProps {
  pairs: FridgeScenePair[];
  samples: AugmentedSample[];
  augConfig: AugmentationConfig;
  onChangeAugConfig: (next: AugmentationConfig) => void;
  onAddGeneratedPair: (pair: FridgeScenePair) => void;
}

const AugmentedThumb: React.FC<{ sample: AugmentedSample; showBoxes: boolean }> = ({
  sample,
  showBoxes,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let active = true;
    loadImageElement(sample.sourceUrl)
      .then((img) => {
        if (!active || !canvasRef.current) return;
        renderSampleToCanvas(canvasRef.current, sample, img, 320, 240);
      })
      .catch(() => {
        // Ignore transient unload
      });
    return () => {
      active = false;
    };
  }, [sample]);

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg overflow-hidden">
      <div className="relative aspect-[4/3] w-full bg-slate-200">
        <canvas ref={canvasRef} className="w-full h-full object-cover block" />
        {showBoxes &&
          sample.boxes.map((b) => {
            const cls = CLASS_BY_SLUG[b.slug];
            const color = cls?.color ?? '#0D9488';
            return (
              <div
                key={b.id}
                className="absolute pointer-events-none"
                style={{
                  left: `${(b.xCenter - b.width / 2) * 100}%`,
                  top: `${(b.yCenter - b.height / 2) * 100}%`,
                  width: `${b.width * 100}%`,
                  height: `${b.height * 100}%`,
                  border: `1.5px solid ${color}`,
                }}
              />
            );
          })}
      </div>
      <div className="p-2.5 text-[11px] space-y-0.5">
        <div className="flex items-center justify-between font-mono-tabular">
          <span className="font-semibold text-slate-900 truncate">{sample.filename}.jpg</span>
          <span className="text-slate-500 uppercase">{sample.split}</span>
        </div>
        <div className="text-slate-500 truncate">
          {sample.transformSummary} · {sample.boxes.length} boxes
        </div>
      </div>
    </div>
  );
};

export const TrainingGeneratorView: React.FC<TrainingGeneratorViewProps> = ({
  pairs,
  samples,
  augConfig,
  onChangeAugConfig,
  onAddGeneratedPair,
}) => {
  const [previewFilter, setPreviewFilter] = useState<'all' | 'train' | 'val' | 'test'>('all');
  const [showPreviewBoxes, setShowPreviewBoxes] = useState(true);
  const [previewOffset, setPreviewOffset] = useState(0);

  // On-demand Gemini AI fridge photo batch generator state
  const [aiAngle, setAiAngle] = useState<FridgeScenePair['cameraAngle']>('Cluttered Deep-Shelf');
  const [aiLighting, setAiLighting] = useState('Warm kitchen daylight mixed with interior fridge LED');
  const [aiConsumed, setAiConsumed] = useState<string[]>([
    'milk',
    'eggs',
    'leafy_greens',
    'strawberries',
    'chicken_breast',
    'bacon_deli',
  ]);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiGenStatus, setAiGenStatus] = useState<string | null>(null);
  const [aiGenError, setAiGenError] = useState<string | null>(null);

  // ZIP Export state
  const [isExporting, setIsExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const splitStats = useMemo(() => {
    const train = samples.filter((s) => s.split === 'train').length;
    const val = samples.filter((s) => s.split === 'val').length;
    const test = samples.filter((s) => s.split === 'test').length;
    const totalBoxes = samples.reduce((acc, s) => acc + s.boxes.length, 0);
    return { train, val, test, totalBoxes };
  }, [samples]);

  const classDistribution = useMemo(() => {
    const counts = new Map<number, number>();
    for (const c of STAPLE_CLASSES) counts.set(c.id, 0);
    for (const s of samples) {
      for (const b of s.boxes) {
        counts.set(b.classId, (counts.get(b.classId) ?? 0) + 1);
      }
    }
    const maxCount = Math.max(1, ...Array.from(counts.values()));
    return STAPLE_CLASSES.map((c) => ({
      ...c,
      count: counts.get(c.id) ?? 0,
      pct: ((counts.get(c.id) ?? 0) / maxCount) * 100,
    }));
  }, [samples]);

  const filteredSamples = useMemo(() => {
    const list =
      previewFilter === 'all' ? samples : samples.filter((s) => s.split === previewFilter);
    return list.slice(previewOffset, previewOffset + 8);
  }, [samples, previewFilter, previewOffset]);

  const toggleConsumed = (slug: string) => {
    setAiConsumed((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  };

  const handleGenerateAiPairs = async (pairCount: 1 | 2) => {
    setIsGeneratingAi(true);
    setAiGenError(null);
    const angles: FridgeScenePair['cameraAngle'][] = [
      aiAngle,
      aiAngle === 'Low-Light Glare' ? 'Steep Door-Edge' : 'Low-Light Glare',
    ];

    try {
      for (let i = 0; i < pairCount; i++) {
        setAiGenStatus(
          `Synthesizing AI fridge pair ${i + 1} of ${pairCount} (Start + End + auto-boxing)...`
        );
        const res = await fetch('/api/fridge/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cameraAngle: angles[i % angles.length],
            lightingStyle: aiLighting,
            missingSlugs: aiConsumed,
          }),
        });
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error || `Failed generating AI pair (${res.status})`);
        }

        const newPair: FridgeScenePair = {
          pairId: `pair-ai-${Date.now()}-${i}`,
          title: `AI Scene · ${body.cameraAngle}`,
          cameraAngle: body.cameraAngle,
          lighting: body.lighting,
          occlusionNote: body.summary || 'AI-generated Start/End pair with auto-detected boxes.',
          startImageUrl: body.startImageDataUrl,
          endImageUrl: body.endImageDataUrl,
          startBoxes: body.startBoxes,
          endBoxes: body.endBoxes,
          isAiGenerated: true,
        };
        onAddGeneratedPair(newPair);
      }
      setAiGenStatus(
        `Added ${pairCount} new AI fridge pair${pairCount > 1 ? 's' : ''} (${
          pairCount * 2 * augConfig.variantsPerBaseImage
        } extra augmented training images ready!).`
      );
    } catch (err) {
      setAiGenError(err instanceof Error ? err.message : 'Failed to generate AI photos.');
      setAiGenStatus(null);
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleExportZip = async () => {
    setIsExporting(true);
    setExportPct(0);
    setExportMsg('Preparing dataset export...');
    try {
      await exportDatasetZip(pairs, samples, (pct, status) => {
        setExportPct(pct);
        setExportMsg(status);
      });
    } catch (err) {
      setExportMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* On-Demand AI Photo Pair Generator (Gemini 3.1 Flash Lite Image + Gemini 4 Vision) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              AI Fridge Photo Batch Generator
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Synthesize brand-new photorealistic Start &amp; End fridge pairs and auto-label boxes into your training pool
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isGeneratingAi}
              onClick={() => void handleGenerateAiPairs(1)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isGeneratingAi ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wand2 className="w-3.5 h-3.5" />
              )}
              <span>Generate 1 AI Pair (2 Photos)</span>
            </button>
            <button
              type="button"
              disabled={isGeneratingAi}
              onClick={() => void handleGenerateAiPairs(2)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-slate-300 bg-white text-slate-900 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-600" />
              <span>Generate 2 Pairs (4 Photos)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Camera Angle &amp; Difficulty</label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    'Eye-Level',
                    'High-Angle',
                    'Angled Occlusion',
                    'Cluttered Deep-Shelf',
                    'Low-Light Glare',
                    'Steep Door-Edge',
                  ] as const
                ).map((ang) => (
                  <button
                    key={ang}
                    type="button"
                    onClick={() => setAiAngle(ang)}
                    className={`py-1.5 px-2 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap truncate ${
                      aiAngle === ang
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ang}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">Lighting Condition</label>
              <select
                value={aiLighting}
                onChange={(e) => setAiLighting(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
              >
                <option value="Warm kitchen daylight mixed with interior fridge LED">
                  Mixed kitchen daylight + interior LED
                </option>
                <option value="Bright cool 5500K refrigerator LED light">
                  Bright cool 5500K refrigerator LED
                </option>
                <option value="Dim warm night bulb with harsh interior LED glare and deep shelf shadow">
                  Hard mode: Dim night bulb + glare &amp; shadows
                </option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1.5">
              Items to Remove by End of Week
            </label>
            <div className="flex flex-wrap gap-1.5">
              {STAPLE_CLASSES.map((c) => {
                const selected = aiConsumed.includes(c.slug);
                return (
                  <button
                    key={c.slug}
                    type="button"
                    onClick={() => toggleConsumed(c.slug)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                      selected
                        ? 'bg-red-50 border-red-200 text-red-800'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {aiGenStatus && (
          <div className="mt-4 p-3 rounded-lg bg-teal-50 border border-teal-200 text-xs text-teal-900">
            {aiGenStatus}
          </div>
        )}
        {aiGenError && (
          <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {aiGenError}
          </div>
        )}
      </section>

      {/* High-Volume Training Photo Multiplier & ZIP Export */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Training Dataset Multiplier &amp; Split Workbench
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Multiplies {pairs.length * 2} base fridge scenes into{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {samples.length} labeled JPEG photos
              </span>{' '}
              with exact re-clipped YOLO &amp; COCO bounding boxes
            </p>
          </div>

          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleExportZip()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {isExporting
                ? `Packaging (${exportPct}%)`
                : `Export ${samples.length} Photos (.ZIP)`}
            </span>
          </button>
        </div>

        {exportMsg && (
          <div className="mb-4 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
            <div className="flex justify-between font-medium text-slate-800">
              <span>{exportMsg}</span>
              <span className="font-mono-tabular">{exportPct}%</span>
            </div>
            <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-600 transition-all duration-150"
                style={{ width: `${exportPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Augmentation Controls */}
          <div className="lg:col-span-5 space-y-4 bg-slate-50 rounded-lg p-4 border border-slate-200 text-xs">
            <div>
              <div className="flex items-center justify-between font-medium text-slate-800 mb-1.5">
                <span>Dataset Scale Target</span>
                <span className="font-mono-tabular font-semibold text-slate-900">
                  {samples.length} total photos
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {([10, 20, 40] as const).map((mult) => {
                  const total = pairs.length * 2 * mult;
                  return (
                    <button
                      key={mult}
                      type="button"
                      onClick={() =>
                        onChangeAugConfig({ ...augConfig, variantsPerBaseImage: mult })
                      }
                      className={`py-2 px-2 rounded-md border font-mono-tabular font-semibold transition-colors ${
                        augConfig.variantsPerBaseImage === mult
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {total} imgs ({mult}x)
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-3">
              <div className="font-medium text-slate-800">Camera &amp; Hard-Mode Augmentations</div>
              {(
                [
                  ['enableFlip', 'Horizontal Flip (mirrors box X)'],
                  ['enableCropZoom', 'Random Crop & Zoom (re-clips boxes)'],
                  ['enableLightingShift', 'Wide Low-Light & Exposure Shift'],
                  ['enableGlareReflections', 'Specular Glass Glare & Corner Vignette'],
                  ['enableNoiseBlur', 'Camera Sensor Grain & Motion Defocus'],
                  ['enableCutoutOcclusion', 'Multi-Patch Synthetic Occlusion'],
                ] as Array<[keyof AugmentationConfig, string]>
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(augConfig[key])}
                    onChange={(e) =>
                      onChangeAugConfig({ ...augConfig, [key]: e.target.checked })
                    }
                    className="rounded border-slate-300 accent-slate-900"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            {/* Split Breakdown */}
            <div className="border-t border-slate-200 pt-3 grid grid-cols-4 gap-2 font-mono-tabular text-center">
              <div className="bg-white border border-slate-200 rounded p-2">
                <span className="block text-[10px] font-sans text-slate-500">Train</span>
                <span className="font-bold text-slate-900">{splitStats.train}</span>
              </div>
              <div className="bg-white border border-slate-200 rounded p-2">
                <span className="block text-[10px] font-sans text-slate-500">Val</span>
                <span className="font-bold text-slate-900">{splitStats.val}</span>
              </div>
              <div className="bg-white border border-slate-200 rounded p-2">
                <span className="block text-[10px] font-sans text-slate-500">Test</span>
                <span className="font-bold text-slate-900">{splitStats.test}</span>
              </div>
              <div className="bg-white border border-slate-200 rounded p-2">
                <span className="block text-[10px] font-sans text-slate-500">Boxes</span>
                <span className="font-bold text-teal-700">{splitStats.totalBoxes}</span>
              </div>
            </div>
          </div>

          {/* Class Instance Balance Chart */}
          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-semibold text-slate-900">
                {STAPLE_CLASSES.length}-Class Annotation Balance Across {samples.length} Photos
              </span>
              <span className="font-mono-tabular text-slate-500">
                {splitStats.totalBoxes} total bounding boxes
              </span>
            </div>
            <div className="space-y-1.5">
              {classDistribution.map((c) => (
                <div key={c.id} className="grid grid-cols-12 items-center gap-2 text-xs">
                  <div className="col-span-4 truncate text-slate-700 font-medium">
                    <span className="font-mono-tabular text-slate-400 mr-1.5">{c.id}</span>
                    {c.label}
                  </div>
                  <div className="col-span-6 h-2.5 bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className="h-full rounded-sm transition-all duration-200"
                      style={{ width: `${c.pct}%`, backgroundColor: c.color }}
                    />
                  </div>
                  <div className="col-span-2 text-right font-mono-tabular text-slate-700">
                    {c.count}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Live Visual Preview Grid of Augmented Training Photos */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Generated Training Photo Previews
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspecting 8 of {samples.length} ready-to-train images with transformed bounding boxes
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              {(['all', 'train', 'val', 'test'] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => {
                    setPreviewFilter(sp);
                    setPreviewOffset(0);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium uppercase ${
                    previewFilter === sp
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sp}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowPreviewBoxes((v) => !v)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
            >
              {showPreviewBoxes ? 'Hide Boxes' : 'Show Boxes'}
            </button>

            <button
              type="button"
              onClick={() =>
                setPreviewOffset((prev) => (prev + 8 >= samples.length ? 0 : prev + 8))
              }
              className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800"
            >
              Next Batch
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {filteredSamples.map((s) => (
            <AugmentedThumb key={s.sampleId} sample={s} showBoxes={showPreviewBoxes} />
          ))}
        </div>
      </section>
    </div>
  );
};
