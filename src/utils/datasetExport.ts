import JSZip from 'jszip';
import {
  type BoundingBox,
  computePairDiff,
  type FridgeScenePair,
  STAPLE_CLASSES,
} from '../data/fridgeDataset';

export interface AugmentationConfig {
  variantsPerBaseImage: 10 | 20 | 40; // 12 base images * 10 = 120, *20 = 240, *40 = 480
  trainPct: number;
  valPct: number;
  enableFlip: boolean;
  enableCropZoom: boolean;
  enableLightingShift: boolean;
  enableNoiseBlur: boolean;
  enableCutoutOcclusion: boolean;
  enableGlareReflections: boolean;
}

export const DEFAULT_AUG_CONFIG: AugmentationConfig = {
  variantsPerBaseImage: 20, // 240 photos default across 12 base photos
  trainPct: 70,
  valPct: 20,
  enableFlip: true,
  enableCropZoom: true,
  enableLightingShift: true,
  enableNoiseBlur: true,
  enableCutoutOcclusion: true,
  enableGlareReflections: true,
};

export interface SampleTransforms {
  isOriginal: boolean;
  flipX: boolean;
  cropX: number;
  cropY: number;
  cropScale: number;
  brightness: number;
  contrast: number;
  saturate: number;
  blurPx: number;
  noiseAlpha: number;
  vignetteAlpha: number;
  glare: { pos: number; width: number; alpha: number } | null;
  cutouts: Array<{ x: number; y: number; w: number; h: number }>;
}

export interface AugmentedSample {
  sampleId: string;
  filename: string;
  pairId: string;
  pairTitle: string;
  cameraAngle: FridgeScenePair['cameraAngle'];
  weekPhase: 'start' | 'end';
  sourceUrl: string;
  split: 'train' | 'val' | 'test';
  transforms: SampleTransforms;
  boxes: BoundingBox[];
  transformSummary: string;
}

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function transformBoxes(
  boxes: BoundingBox[],
  transforms: SampleTransforms
): BoundingBox[] {
  const out: BoundingBox[] = [];
  for (const b of boxes) {
    let x1 = b.xCenter - b.width / 2;
    let x2 = b.xCenter + b.width / 2;
    let y1 = b.yCenter - b.height / 2;
    let y2 = b.yCenter + b.height / 2;

    if (transforms.flipX) {
      const fx1 = 1 - x2;
      const fx2 = 1 - x1;
      x1 = fx1;
      x2 = fx2;
    }

    const origArea = Math.max(1e-6, (x2 - x1) * (y2 - y1));

    // Apply crop window
    const scale = transforms.cropScale;
    const cx1 = Math.max(0, Math.min(1, (x1 - transforms.cropX) / scale));
    const cx2 = Math.max(0, Math.min(1, (x2 - transforms.cropX) / scale));
    const cy1 = Math.max(0, Math.min(1, (y1 - transforms.cropY) / scale));
    const cy2 = Math.max(0, Math.min(1, (y2 - transforms.cropY) / scale));

    const nw = cx2 - cx1;
    const nh = cy2 - cy1;
    if (nw < 0.025 || nh < 0.025) continue;

    // Visibility check against original uncropped area scaled by 1/scale^2
    const expectedFullArea = origArea / (scale * scale);
    if ((nw * nh) / expectedFullArea < 0.3) continue;

    out.push({
      ...b,
      id: `${b.id}-aug`,
      xCenter: Number(((cx1 + cx2) / 2).toFixed(5)),
      yCenter: Number(((cy1 + cy2) / 2).toFixed(5)),
      width: Number(nw.toFixed(5)),
      height: Number(nh.toFixed(5)),
    });
  }
  return out;
}

export function buildTrainingPool(
  pairs: FridgeScenePair[],
  config: AugmentationConfig
): AugmentedSample[] {
  const samples: AugmentedSample[] = [];
  const totalPerImage = config.variantsPerBaseImage;

  pairs.forEach((pair, pairIdx) => {
    const phases: Array<{ phase: 'start' | 'end'; url: string; boxes: BoundingBox[] }> = [
      { phase: 'start', url: pair.startImageUrl, boxes: pair.startBoxes },
      { phase: 'end', url: pair.endImageUrl, boxes: pair.endBoxes },
    ];

    phases.forEach((p, phaseIdx) => {
      for (let v = 0; v < totalPerImage; v++) {
        const seed = (pairIdx + 1) * 10000 + (phaseIdx + 1) * 500 + v * 37;
        const rand = mulberry32(seed);
        const isOriginal = v === 0;

        const flipX = !isOriginal && config.enableFlip && rand() > 0.48;
        const cropScale =
          !isOriginal && config.enableCropZoom ? 0.76 + rand() * 0.22 : 1.0;
        const maxOffset = Math.max(0, 1 - cropScale);
        const cropX = !isOriginal && config.enableCropZoom ? rand() * maxOffset : 0;
        const cropY = !isOriginal && config.enableCropZoom ? rand() * maxOffset : 0;

        const brightness =
          !isOriginal && config.enableLightingShift ? 0.58 + rand() * 0.76 : 1.0;
        const contrast =
          !isOriginal && config.enableLightingShift ? 0.82 + rand() * 0.52 : 1.0;
        const saturate =
          !isOriginal && config.enableLightingShift ? 0.74 + rand() * 0.62 : 1.0;

        const blurPx =
          !isOriginal && config.enableNoiseBlur && rand() > 0.55 ? 0.6 + rand() * 1.2 : 0;
        const noiseAlpha =
          !isOriginal && config.enableNoiseBlur && rand() > 0.35 ? 0.04 + rand() * 0.05 : 0;

        const vignetteAlpha =
          !isOriginal && config.enableGlareReflections && rand() > 0.45 ? 0.22 + rand() * 0.32 : 0;
        const glare =
          !isOriginal && config.enableGlareReflections && rand() > 0.5
            ? {
                pos: 0.15 + rand() * 0.7,
                width: 0.12 + rand() * 0.16,
                alpha: 0.18 + rand() * 0.22,
              }
            : null;

        const cutouts: Array<{ x: number; y: number; w: number; h: number }> = [];
        if (!isOriginal && config.enableCutoutOcclusion && rand() > 0.45) {
          const patchCount = rand() > 0.55 ? 2 : 1;
          for (let c = 0; c < patchCount; c++) {
            cutouts.push({
              x: 0.12 + rand() * 0.65,
              y: 0.14 + rand() * 0.65,
              w: 0.07 + rand() * 0.1,
              h: 0.07 + rand() * 0.11,
            });
          }
        }

        const transforms: SampleTransforms = {
          isOriginal,
          flipX,
          cropX,
          cropY,
          cropScale,
          brightness,
          contrast,
          saturate,
          blurPx,
          noiseAlpha,
          vignetteAlpha,
          glare,
          cutouts,
        };

        // Deterministic split assignment balanced per variant index
        const splitRoll = (v * 11 + pairIdx * 7 + phaseIdx * 3) % 100;
        let split: AugmentedSample['split'] = 'train';
        if (v === 0) {
          split = pairIdx % 3 === 0 ? 'val' : 'train';
        } else if (splitRoll >= config.trainPct + config.valPct) {
          split = 'test';
        } else if (splitRoll >= config.trainPct) {
          split = 'val';
        }

        const tags: string[] = [];
        if (isOriginal) tags.push('Original');
        if (flipX) tags.push('H-Flip');
        if (cropScale < 0.99) tags.push(`Zoom ${Math.round((1 / cropScale) * 100)}%`);
        if (Math.abs(brightness - 1) > 0.12) tags.push(brightness < 1 ? 'Low-Light' : 'Overexposed');
        if (glare) tags.push('Glass Glare');
        if (vignetteAlpha > 0) tags.push('Vignette');
        if (blurPx > 0 || noiseAlpha > 0) tags.push('Defocus/Grain');
        if (cutouts.length > 0) tags.push(`${cutouts.length}x Occlusion`);

        const paddedIdx = String(v).padStart(3, '0');
        const filename = `${pair.pairId}_${p.phase}_v${paddedIdx}`;

        samples.push({
          sampleId: `${pair.pairId}-${p.phase}-${v}`,
          filename,
          pairId: pair.pairId,
          pairTitle: pair.title,
          cameraAngle: pair.cameraAngle,
          weekPhase: p.phase,
          sourceUrl: p.url,
          split,
          transforms,
          boxes: transformBoxes(p.boxes, transforms),
          transformSummary: tags.join(' · ') || 'Base Frame',
        });
      }
    });
  });

  return samples;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

export function renderSampleToCanvas(
  canvas: HTMLCanvasElement,
  sample: AugmentedSample,
  img: HTMLImageElement,
  outW: number,
  outH: number
) {
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const t = sample.transforms;
  ctx.save();
  ctx.filter = `brightness(${t.brightness.toFixed(2)}) contrast(${t.contrast.toFixed(
    2
  )}) saturate(${t.saturate.toFixed(2)}) ${t.blurPx > 0 ? `blur(${t.blurPx.toFixed(1)}px)` : ''}`;

  if (t.flipX) {
    ctx.translate(outW, 0);
    ctx.scale(-1, 1);
  }

  const sx = t.cropX * img.naturalWidth;
  const sy = t.cropY * img.naturalHeight;
  const sw = t.cropScale * img.naturalWidth;
  const sh = t.cropScale * img.naturalHeight;

  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  ctx.restore();

  // Optional specular glass / plastic fridge-light glare streak
  if (t.glare) {
    ctx.save();
    const cx = t.glare.pos * outW;
    const span = t.glare.width * outW;
    const grad = ctx.createLinearGradient(cx - span, 0, cx + span, outH);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, `rgba(255,255,255,${t.glare.alpha})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  // Optional low-light vignette falloff simulating dim peripheral fridge corners
  if (t.vignetteAlpha > 0) {
    ctx.save();
    const rad = ctx.createRadialGradient(
      outW * 0.5,
      outH * 0.5,
      outW * 0.2,
      outW * 0.5,
      outH * 0.5,
      outW * 0.72
    );
    rad.addColorStop(0, 'rgba(0,0,0,0)');
    rad.addColorStop(1, `rgba(5,8,16,${t.vignetteAlpha})`);
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  // Optional synthetic occlusion patches simulating blocking containers/hand/door edge
  if (t.cutouts.length > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(24, 30, 40, 0.86)';
    for (const c of t.cutouts) {
      ctx.fillRect(c.x * outW, c.y * outH, c.w * outW, c.h * outH);
    }
    ctx.restore();
  }

  // Optional subtle sensor grain
  if (t.noiseAlpha > 0) {
    ctx.save();
    const grainStep = 4;
    for (let y = 0; y < outH; y += grainStep) {
      for (let x = 0; x < outW; x += grainStep) {
        if (((x * 37 + y * 17) % 11) < 3) {
          ctx.fillStyle =
            (x + y) % 2 === 0
              ? `rgba(255,255,255,${t.noiseAlpha})`
              : `rgba(0,0,0,${t.noiseAlpha})`;
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }
    ctx.restore();
  }
}

export async function exportDatasetZip(
  pairs: FridgeScenePair[],
  samples: AugmentedSample[],
  onProgress: (pct: number, status: string) => void
): Promise<void> {
  const zip = new JSZip();
  const outW = 800;
  const outH = 600;

  onProgress(5, 'Loading base fridge imagery...');
  const uniqueUrls = Array.from(new Set(samples.map((s) => s.sourceUrl)));
  const imgMap = new Map<string, HTMLImageElement>();
  for (const url of uniqueUrls) {
    imgMap.set(url, await loadImageElement(url));
  }

  const canvas = document.createElement('canvas');
  const cocoImages: Array<{
    id: number;
    file_name: string;
    width: number;
    height: number;
    split: string;
    camera_angle: string;
    week_phase: string;
  }> = [];
  const cocoAnnotations: Array<{
    id: number;
    image_id: number;
    category_id: number;
    bbox: [number, number, number, number];
    area: number;
    iscrowd: 0;
    state: string;
  }> = [];

  let annId = 1;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const img = imgMap.get(s.sourceUrl)!;
    renderSampleToCanvas(canvas, s, img, outW, outH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88)
    );
    if (blob) {
      zip.file(`images/${s.split}/${s.filename}.jpg`, blob);
    }

    const yoloLines = s.boxes
      .map(
        (b) =>
          `${b.classId} ${b.xCenter.toFixed(6)} ${b.yCenter.toFixed(6)} ${b.width.toFixed(
            6
          )} ${b.height.toFixed(6)}`
      )
      .join('\n');
    zip.file(`labels/${s.split}/${s.filename}.txt`, yoloLines);

    const imageId = i + 1;
    cocoImages.push({
      id: imageId,
      file_name: `images/${s.split}/${s.filename}.jpg`,
      width: outW,
      height: outH,
      split: s.split,
      camera_angle: s.cameraAngle,
      week_phase: s.weekPhase,
    });

    for (const b of s.boxes) {
      const pxW = Number((b.width * outW).toFixed(2));
      const pxH = Number((b.height * outH).toFixed(2));
      const pxX = Number(((b.xCenter - b.width / 2) * outW).toFixed(2));
      const pxY = Number(((b.yCenter - b.height / 2) * outH).toFixed(2));
      cocoAnnotations.push({
        id: annId++,
        image_id: imageId,
        category_id: b.classId,
        bbox: [pxX, pxY, pxW, pxH],
        area: Number((pxW * pxH).toFixed(2)),
        iscrowd: 0,
        state: b.state,
      });
    }

    if (i % 6 === 0 || i === samples.length - 1) {
      const pct = 10 + Math.round(((i + 1) / samples.length) * 80);
      onProgress(pct, `Rendering training photo ${i + 1} of ${samples.length}...`);
      // Yield to UI thread so progress bar stays responsive
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  onProgress(92, 'Writing COCO, YOLO data.yaml, and Diff labels...');

  const cocoJson = {
    info: {
      description: 'FridgeVision Start/End-of-Week Grocery Staples Dataset',
      version: '1.0',
      year: 2026,
      total_images: cocoImages.length,
    },
    categories: STAPLE_CLASSES.map((c) => ({
      id: c.id,
      name: c.slug,
      supercategory: c.aisle,
    })),
    images: cocoImages,
    annotations: cocoAnnotations,
  };
  zip.file('coco_annotations.json', JSON.stringify(cocoJson, null, 2));

  const diffLabels = pairs.map((p) => {
    const diff = computePairDiff(p.startBoxes, p.endBoxes);
    return {
      pair_id: p.pairId,
      title: p.title,
      camera_angle: p.cameraAngle,
      start_items: diff.items.map((i) => ({
        class: i.slug,
        start_count: i.startCount,
        end_count: i.endCount,
        end_state: i.endState,
        restock_action: i.restockAction,
      })),
      missing_classes: diff.items.filter((i) => i.endState === 'missing').map((i) => i.slug),
      low_stock_classes: diff.items.filter((i) => i.endState === 'partial').map((i) => i.slug),
      shopping_list: diff.shoppingList.map((s) => ({
        item: s.name,
        slug: s.slug,
        aisle: s.aisle,
        qty: s.qty,
        priority: s.priority,
      })),
    };
  });
  zip.file('diff_labels.json', JSON.stringify(diffLabels, null, 2));

  const dataYaml = [
    '# FridgeVision YOLOv8 Dataset Configuration',
    'path: .',
    'train: images/train',
    'val: images/val',
    'test: images/test',
    '',
    `nc: ${STAPLE_CLASSES.length}`,
    'names:',
    ...STAPLE_CLASSES.map((c) => `  ${c.id}: ${c.slug}`),
  ].join('\n');
  zip.file('data.yaml', dataYaml);

  const starterPy = `\"\"\"
FridgeVision — YOLOv8 Training & Start/End Shopping List Pipeline
Install: pip install ultralytics
Train:   python train_fridge_yolo.py
\"\"\"
from collections import Counter
from ultralytics import YOLO

STAPLE_NAMES = {
${STAPLE_CLASSES.map((c) => `    ${c.id}: "${c.label}",`).join('\n')}
}

def train_model():
    model = YOLO("yolov8n.pt")
    model.train(data="data.yaml", epochs=50, imgsz=640, batch=16, project="fridge_runs")
    return model

def generate_shopping_list(model, start_img: str, end_img: str, conf: float = 0.35):
    start_res = model.predict(start_img, conf=conf)[0]
    end_res = model.predict(end_img, conf=conf)[0]

    start_counts = Counter(int(c) for c in start_res.boxes.cls.tolist())
    end_counts = Counter(int(c) for c in end_res.boxes.cls.tolist())

    shopping_list = []
    for cls_id, s_qty in start_counts.items():
        e_qty = end_counts.get(cls_id, 0)
        if e_qty < s_qty:
            shopping_list.append({
                "item": STAPLE_NAMES[cls_id],
                "start_qty": s_qty,
                "end_qty": e_qty,
                "to_buy": s_qty - e_qty,
            })
    return shopping_list

if __name__ == "__main__":
    train_model()
`;
  zip.file('train_fridge_yolo.py', starterPy);

  onProgress(96, 'Compressing ZIP archive...');
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fridgevision_dataset_${samples.length}imgs.zip`;
  a.click();
  URL.revokeObjectURL(url);
  onProgress(100, `Exported ${samples.length} labeled images!`);
}
