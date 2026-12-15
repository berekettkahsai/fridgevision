import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  type BoundingBox,
  CLASS_BY_SLUG,
  computePairDiff,
  type ItemState,
  STAPLE_CLASSES,
} from './src/data/fridgeDataset.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface RawDetection {
  slug: string;
  state: ItemState;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  confidence?: number;
}

function normalizeDetections(rawList: RawDetection[], prefix: string): BoundingBox[] {
  const result: BoundingBox[] = [];
  rawList.forEach((d, idx) => {
    const cleanSlug = d.slug?.toLowerCase().trim();
    const cls = CLASS_BY_SLUG[cleanSlug];
    if (!cls) return;

    const ymin = Math.max(0, Math.min(1000, Number(d.ymin ?? 0)));
    const xmin = Math.max(0, Math.min(1000, Number(d.xmin ?? 0)));
    const ymax = Math.max(ymin + 10, Math.min(1000, Number(d.ymax ?? 100)));
    const xmax = Math.max(xmin + 10, Math.min(1000, Number(d.xmax ?? 100)));

    const xCenter = (xmin + xmax) / 2000;
    const yCenter = (ymin + ymax) / 2000;
    const width = (xmax - xmin) / 1000;
    const height = (ymax - ymin) / 1000;

    const validState: ItemState =
      d.state === 'partial' || d.state === 'occluded' ? d.state : 'full';

    result.push({
      id: `${prefix}-${idx}-${cls.slug}`,
      classId: cls.id,
      slug: cls.slug,
      label: cls.label,
      xCenter,
      yCenter,
      width,
      height,
      state: validState,
      confidence: typeof d.confidence === 'number' ? d.confidence : 0.92,
    });
  });
  return result;
}

async function detectPairWithGemini(
  startImageBase64: string,
  startMimeType: string,
  endImageBase64: string,
  endMimeType: string
) {
  const validSlugs = STAPLE_CLASSES.map((c) => c.slug).join(', ');
  const classCount = STAPLE_CLASSES.length;
  const systemInstruction = `
You are a computer-vision refrigerator inventory detector.
Detect all visible grocery staples in BOTH the Start-of-Week photo (Image 1) and End-of-Week photo (Image 2), even under low light, glare, or heavy partial occlusion.
Only detect items matching these exact ${classCount} class slugs:
${validSlugs}

For each detected item, return:
- slug: exact class slug from the ${classCount} allowed slugs
- state: "full" (normal full package/bunch), "partial" (visibly opened, half-empty, or few remaining), or "occluded" (partially blocked behind another item or shelf edge)
- ymin, xmin, ymax, xmax: integer bounding box coordinates normalized to 0..1000 (where 0,0 is top-left and 1000,1000 is bottom-right)
- confidence: number between 0.5 and 1.0

Also provide a short 1-2 sentence summary comparing Start vs End stock.
`.trim();

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction: systemInstruction,
    input: [
      { type: 'text', text: 'Image 1 — Start of Week Fridge Photo:' },
      { type: 'image', mime_type: startMimeType, data: startImageBase64 },
      { type: 'text', text: 'Image 2 — End of Week Fridge Photo:' },
      { type: 'image', mime_type: endMimeType, data: endImageBase64 },
      {
        type: 'text',
        text: `Detect all visible items from the ${classCount} staple classes in both images with accurate 0..1000 bounding boxes.`,
      },
    ],
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          startDetections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                slug: { type: 'string' },
                state: { type: 'string' },
                ymin: { type: 'number' },
                xmin: { type: 'number' },
                ymax: { type: 'number' },
                xmax: { type: 'number' },
                confidence: { type: 'number' },
              },
              required: ['slug', 'state', 'ymin', 'xmin', 'ymax', 'xmax'],
            },
          },
          endDetections: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                slug: { type: 'string' },
                state: { type: 'string' },
                ymin: { type: 'number' },
                xmin: { type: 'number' },
                ymax: { type: 'number' },
                xmax: { type: 'number' },
                confidence: { type: 'number' },
              },
              required: ['slug', 'state', 'ymin', 'xmin', 'ymax', 'xmax'],
            },
          },
        },
        required: ['summary', 'startDetections', 'endDetections'],
      },
    },
    store: false,
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('Gemini returned empty detection output.');
  }

  const parsed = JSON.parse(raw) as {
    summary: string;
    startDetections: RawDetection[];
    endDetections: RawDetection[];
  };

  const startBoxes = normalizeDetections(parsed.startDetections || [], 'ai-s');
  const endBoxes = normalizeDetections(parsed.endDetections || [], 'ai-e');
  const diff = computePairDiff(startBoxes, endBoxes);

  return {
    summary: parsed.summary,
    startBoxes,
    endBoxes,
    diff,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  app.post('/api/fridge/analyze', async (req, res) => {
    try {
      const { startImageBase64, startMimeType, endImageBase64, endMimeType } = req.body as {
        startImageBase64?: string;
        startMimeType?: string;
        endImageBase64?: string;
        endMimeType?: string;
      };

      if (!startImageBase64 || !endImageBase64) {
        return res.status(400).json({
          error: 'Both Start-of-Week and End-of-Week fridge photos are required.',
        });
      }
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        });
      }

      const result = await detectPairWithGemini(
        startImageBase64,
        startMimeType || 'image/jpeg',
        endImageBase64,
        endMimeType || 'image/jpeg'
      );

      return res.json(result);
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      console.error('Error in /api/fridge/analyze:', err);
      const status = errorObj?.status && errorObj.status >= 400 ? errorObj.status : 500;
      return res.status(status).json({
        error: errorObj?.message || 'Failed to analyze fridge image pair.',
      });
    }
  });

  app.post('/api/fridge/generate', async (req, res) => {
    try {
      const { cameraAngle, lightingStyle, missingSlugs } = req.body as {
        cameraAngle?:
          | 'Eye-Level'
          | 'High-Angle'
          | 'Angled Occlusion'
          | 'Cluttered Deep-Shelf'
          | 'Low-Light Glare'
          | 'Steep Door-Edge';
        lightingStyle?: string;
        missingSlugs?: string[];
      };

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        });
      }

      const angle = cameraAngle || 'Cluttered Deep-Shelf';
      const lighting = lightingStyle || 'Natural kitchen daylight mixed with interior fridge LED';
      const toConsume =
        missingSlugs && missingSlugs.length > 0
          ? missingSlugs
          : ['milk', 'eggs', 'leafy_greens', 'strawberries', 'chicken_breast', 'bacon_deli'];

      const anglePhrase =
        angle === 'High-Angle'
          ? 'High-angle 35-degree downward perspective looking into an open residential refrigerator'
          : angle === 'Angled Occlusion'
          ? 'Three-quarter side-angle photograph looking into an open refrigerator with realistic partial occlusion where front containers slightly overlap back items'
          : angle === 'Cluttered Deep-Shelf'
          ? 'Crowded deeply packed residential refrigerator photograph where jars, foil leftover bowls, and front bottles heavily occlude staples behind them on deep glass shelves'
          : angle === 'Low-Light Glare'
          ? 'Challenging dim nighttime smartphone photograph into an open refrigerator with warm dim bulb shadows and specular glass glare reflections'
          : angle === 'Steep Door-Edge'
          ? 'Steep oblique perspective from the hinge/door side of an open refrigerator where tall door bottles partially block the inner shelves'
          : 'Straight-on eye-level photograph looking directly into an open modern refrigerator';

      const startPrompt = `${anglePhrase}, stocked for the start of the week across glass shelves. Include realistic grocery staples: milk jug, egg carton, cheddar cheese block, yogurt tub, butter dish, leafy salad greens container, red tomatoes, apples, orange juice bottle, chicken breast tray, sliced bread loaf, bunch of orange carrots, red strawberries clamshell, colorful bell peppers, sliced bacon pack, and red ketchup squeeze bottle. ${lighting}. Realistic documentary kitchen photo, no text overlays.`;

      const startInteraction = await ai.interactions.create({
        model: 'gemini-3.1-flash-lite-image',
        input: startPrompt,
        response_format: {
          type: 'image',
          aspect_ratio: '4:3',
        },
        store: false,
      });

      const startImg = startInteraction.output_image;
      if (!startImg?.data) {
        return res.status(502).json({
          error: 'Image generator returned no Start-of-Week image.',
        });
      }
      const startMime = startImg.mime_type || 'image/jpeg';

      const endPrompt = `Edit this exact open refrigerator photograph to show the same refrigerator at the end of the week after cooking. Completely remove these items leaving realistic empty shelf spots: ${toConsume.join(
        ', '
      )}. Make the remaining items look partially used or half-empty while keeping the exact same refrigerator shelves, angle, and lighting. No text overlays.`;

      const endInteraction = await ai.interactions.create({
        model: 'gemini-3.1-flash-lite-image',
        input: [
          {
            type: 'image',
            data: startImg.data,
            mime_type: startMime,
          },
          {
            type: 'text',
            text: endPrompt,
          },
        ],
        response_format: {
          type: 'image',
          aspect_ratio: '4:3',
        },
        store: false,
      });

      const endImg = endInteraction.output_image;
      if (!endImg?.data) {
        return res.status(502).json({
          error: 'Image generator returned no End-of-Week image.',
        });
      }
      const endMime = endImg.mime_type || 'image/jpeg';

      // Auto-annotate the newly generated pair with gemini-4-hydrogen
      const labeled = await detectPairWithGemini(
        startImg.data,
        startMime,
        endImg.data,
        endMime
      );

      return res.json({
        startImageDataUrl: `data:${startMime};base64,${startImg.data}`,
        endImageDataUrl: `data:${endMime};base64,${endImg.data}`,
        cameraAngle: angle,
        lighting,
        startBoxes: labeled.startBoxes,
        endBoxes: labeled.endBoxes,
        summary: labeled.summary,
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      console.error('Error in /api/fridge/generate:', err);
      const status = errorObj?.status && errorObj.status >= 400 ? errorObj.status : 500;
      return res.status(status).json({
        error: errorObj?.message || 'Failed to generate synthetic fridge photo pair.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`FridgeVision server running on http://0.0.0.0:${port}`);
  });
}

startServer();
