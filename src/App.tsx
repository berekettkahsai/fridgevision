import React, { useMemo, useState } from 'react';
import {
  Camera,
  Database,
  Download,
  Layers,
  ShoppingCart,
} from 'lucide-react';
import {
  BASE_FRIDGE_PAIRS,
  type FridgeScenePair,
  STAPLE_CLASSES,
} from './data/fridgeDataset';
import {
  type AugmentationConfig,
  buildTrainingPool,
  DEFAULT_AUG_CONFIG,
  exportDatasetZip,
} from './utils/datasetExport';
import { DatasetInspectorView } from './components/DatasetInspectorView';
import { LiveDiffTesterView } from './components/LiveDiffTesterView';
import { TrainingGeneratorView } from './components/TrainingGeneratorView';

type StudioTab = 'inspector' | 'generator' | 'tester';

export function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('inspector');
  const [pairs, setPairs] = useState<FridgeScenePair[]>(BASE_FRIDGE_PAIRS);
  const [selectedPairId, setSelectedPairId] = useState<string>(BASE_FRIDGE_PAIRS[0].pairId);
  const [augConfig, setAugConfig] = useState<AugmentationConfig>(DEFAULT_AUG_CONFIG);
  const [testerInitialPair, setTesterInitialPair] = useState<FridgeScenePair | null>(null);
  const [quickExporting, setQuickExporting] = useState(false);

  const trainingSamples = useMemo(
    () => buildTrainingPool(pairs, augConfig),
    [pairs, augConfig]
  );

  const handleAddGeneratedPair = (pair: FridgeScenePair) => {
    setPairs((prev) => [...prev, pair]);
    setSelectedPairId(pair.pairId);
  };

  const handleTestPairWithAi = (pair: FridgeScenePair) => {
    setTesterInitialPair(pair);
    setActiveTab('tester');
  };

  const handleQuickExport = async () => {
    setQuickExporting(true);
    try {
      await exportDatasetZip(pairs, trainingSamples, () => {
        // Handled cleanly in quick button state
      });
    } finally {
      setQuickExporting(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#F6F8FA] text-slate-900">
      {/* Clean 3-Zone Top Navigation Bar */}
      <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
        <span className="text-base font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0">
          FridgeVision
        </span>

        <nav className="flex items-center gap-6 text-xs font-medium text-slate-600 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('inspector')}
            className={`inline-flex items-center gap-1.5 py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'inspector'
                ? 'border-slate-900 text-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Dataset Inspector</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('generator')}
            className={`inline-flex items-center gap-1.5 py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'generator'
                ? 'border-slate-900 text-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Photo Generator ({trainingSamples.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('tester')}
            className={`inline-flex items-center gap-1.5 py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'tester'
                ? 'border-slate-900 text-slate-900 font-semibold'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Before/After AI Tester</span>
          </button>
        </nav>

        <button
          type="button"
          disabled={quickExporting}
          onClick={() => void handleQuickExport()}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span>
            {quickExporting ? 'Packaging...' : `Export Dataset (${trainingSamples.length})`}
          </span>
        </button>
      </header>

      {/* Workspace Summary Strip */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-2">
          <Database className="w-3.5 h-3.5 text-teal-700" />
          <span className="font-medium text-slate-800">
            {pairs.length} Fridge Scene Pairs ({pairs.length * 2} Base Photos)
          </span>
          <span aria-hidden="true">·</span>
          <span>{STAPLE_CLASSES.length} Grocery Staple Classes</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">YOLO + COCO + Diff JSON + PyTorch Starter</span>
        </div>
        <div className="font-mono-tabular text-slate-600">
          Training Pool: <strong className="text-slate-900">{trainingSamples.length}</strong> labeled JPEGs
        </div>
      </div>

      {/* Main Scrollable Studio Viewport */}
      <main className="flex-1 overflow-y-auto px-5 sm:px-8 pt-6 max-w-7xl w-full mx-auto">
        {activeTab === 'inspector' && (
          <DatasetInspectorView
            pairs={pairs}
            selectedPairId={selectedPairId}
            onSelectPair={setSelectedPairId}
            onTestPairWithAi={handleTestPairWithAi}
          />
        )}

        {activeTab === 'generator' && (
          <TrainingGeneratorView
            pairs={pairs}
            samples={trainingSamples}
            augConfig={augConfig}
            onChangeAugConfig={setAugConfig}
            onAddGeneratedPair={handleAddGeneratedPair}
          />
        )}

        {activeTab === 'tester' && (
          <LiveDiffTesterView
            pairs={pairs}
            initialPair={testerInitialPair}
            onConsumeInitialPair={() => setTesterInitialPair(null)}
          />
        )}
      </main>
    </div>
  );
}

export default App;
