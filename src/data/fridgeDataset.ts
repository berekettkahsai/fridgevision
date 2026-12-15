export type ItemState = 'full' | 'partial' | 'occluded';

export interface StapleClass {
  id: number;
  slug: string;
  label: string;
  aisle: 'Dairy & Eggs' | 'Produce' | 'Protein' | 'Bakery' | 'Beverages' | 'Condiments';
  weeklyPar: string;
  color: string;
}

export const STAPLE_CLASSES: StapleClass[] = [
  { id: 0, slug: 'milk', label: 'Milk', aisle: 'Dairy & Eggs', weeklyPar: '1 gallon / carton', color: '#2563EB' },
  { id: 1, slug: 'eggs', label: 'Eggs', aisle: 'Dairy & Eggs', weeklyPar: '1 dozen carton', color: '#D97706' },
  { id: 2, slug: 'cheddar_cheese', label: 'Cheddar Cheese', aisle: 'Dairy & Eggs', weeklyPar: '1 block (250g)', color: '#EAB308' },
  { id: 3, slug: 'yogurt', label: 'Yogurt', aisle: 'Dairy & Eggs', weeklyPar: '1 large tub', color: '#0891B2' },
  { id: 4, slug: 'butter', label: 'Butter', aisle: 'Dairy & Eggs', weeklyPar: '1 stick / tub', color: '#CA8A04' },
  { id: 5, slug: 'leafy_greens', label: 'Leafy Greens', aisle: 'Produce', weeklyPar: '1 clamshell', color: '#16A34A' },
  { id: 6, slug: 'tomatoes', label: 'Tomatoes', aisle: 'Produce', weeklyPar: '4–5 vine tomatoes', color: '#DC2626' },
  { id: 7, slug: 'apples', label: 'Apples', aisle: 'Produce', weeklyPar: '5–6 apples', color: '#E11D48' },
  { id: 8, slug: 'orange_juice', label: 'Orange Juice', aisle: 'Beverages', weeklyPar: '1 bottle (1.5L)', color: '#EA580C' },
  { id: 9, slug: 'chicken_breast', label: 'Chicken Breast', aisle: 'Protein', weeklyPar: '1 pack (500g)', color: '#9333EA' },
  { id: 10, slug: 'bread_loaf', label: 'Bread Loaf', aisle: 'Bakery', weeklyPar: '1 sliced loaf', color: '#78350F' },
  { id: 11, slug: 'carrots', label: 'Carrots', aisle: 'Produce', weeklyPar: '1 bunch / bag', color: '#F97316' },
  { id: 12, slug: 'strawberries', label: 'Strawberries', aisle: 'Produce', weeklyPar: '1 clamshell (450g)', color: '#FB7185' },
  { id: 13, slug: 'bell_peppers', label: 'Bell Peppers', aisle: 'Produce', weeklyPar: '3 mixed peppers', color: '#10B981' },
  { id: 14, slug: 'bacon_deli', label: 'Bacon / Deli Pack', aisle: 'Protein', weeklyPar: '1 pack (250g)', color: '#BE123C' },
  { id: 15, slug: 'ketchup_condiment', label: 'Ketchup Bottle', aisle: 'Condiments', weeklyPar: '1 squeeze bottle', color: '#B91C1C' },
];

export const CLASS_BY_SLUG: Record<string, StapleClass> = Object.fromEntries(
  STAPLE_CLASSES.map((c) => [c.slug, c])
);

export interface BoundingBox {
  id: string;
  classId: number;
  slug: string;
  label: string;
  xCenter: number; // 0..1 normalized
  yCenter: number; // 0..1 normalized
  width: number;   // 0..1 normalized
  height: number;  // 0..1 normalized
  state: ItemState;
  confidence?: number;
}

export interface FridgeScenePair {
  pairId: string;
  title: string;
  cameraAngle:
    | 'Eye-Level'
    | 'High-Angle'
    | 'Angled Occlusion'
    | 'Cluttered Deep-Shelf'
    | 'Low-Light Glare'
    | 'Steep Door-Edge';
  difficulty?: 'Standard' | 'Hard';
  lighting: string;
  occlusionNote: string;
  startImageUrl: string;
  endImageUrl: string;
  startBoxes: BoundingBox[];
  endBoxes: BoundingBox[];
  isAiGenerated?: boolean;
}

export interface DiffItemSummary {
  classId: number;
  slug: string;
  label: string;
  aisle: StapleClass['aisle'];
  startCount: number;
  endCount: number;
  endState: 'missing' | 'partial' | 'full';
  restockAction: 'Buy Full' | 'Top Up' | 'Keep';
  suggestedQty: string;
  reason: string;
}

export interface ShoppingListItem {
  id: string;
  classId: number;
  slug: string;
  name: string;
  aisle: string;
  qty: string;
  priority: 'Missing' | 'Running Low';
  reason: string;
  checked: boolean;
}

export function computePairDiff(
  startBoxes: BoundingBox[],
  endBoxes: BoundingBox[]
): {
  items: DiffItemSummary[];
  missingCount: number;
  lowStockCount: number;
  shoppingList: ShoppingListItem[];
} {
  const startByClass = new Map<number, BoundingBox[]>();
  const endByClass = new Map<number, BoundingBox[]>();

  for (const b of startBoxes) {
    const arr = startByClass.get(b.classId) ?? [];
    arr.push(b);
    startByClass.set(b.classId, arr);
  }
  for (const b of endBoxes) {
    const arr = endByClass.get(b.classId) ?? [];
    arr.push(b);
    endByClass.set(b.classId, arr);
  }

  const items: DiffItemSummary[] = [];
  const shoppingList: ShoppingListItem[] = [];

  for (const cls of STAPLE_CLASSES) {
    const sList = startByClass.get(cls.id) ?? [];
    const eList = endByClass.get(cls.id) ?? [];
    if (sList.length === 0 && eList.length === 0) continue;

    const startCount = sList.length;
    const endCount = eList.length;
    const hasPartial = eList.some((b) => b.state === 'partial');

    let endState: DiffItemSummary['endState'] = 'full';
    let restockAction: DiffItemSummary['restockAction'] = 'Keep';
    let reason = 'Stock sufficient for next week';

    if (startCount > 0 && endCount === 0) {
      endState = 'missing';
      restockAction = 'Buy Full';
      reason = 'Present at start of week; completely consumed';
    } else if (endCount < startCount || hasPartial) {
      endState = 'partial';
      restockAction = 'Top Up';
      reason = hasPartial
        ? 'Partially depleted at end of week'
        : `Count dropped from ${startCount} to ${endCount}`;
    }

    items.push({
      classId: cls.id,
      slug: cls.slug,
      label: cls.label,
      aisle: cls.aisle,
      startCount,
      endCount,
      endState,
      restockAction,
      suggestedQty: cls.weeklyPar,
      reason,
    });

    if (restockAction !== 'Keep') {
      shoppingList.push({
        id: `shop-${cls.slug}`,
        classId: cls.id,
        slug: cls.slug,
        name: cls.label,
        aisle: cls.aisle,
        qty: cls.weeklyPar,
        priority: endState === 'missing' ? 'Missing' : 'Running Low',
        reason,
        checked: false,
      });
    }
  }

  return {
    items,
    missingCount: items.filter((i) => i.endState === 'missing').length,
    lowStockCount: items.filter((i) => i.endState === 'partial').length,
    shoppingList,
  };
}

function makeBox(
  id: string,
  slug: string,
  xCenter: number,
  yCenter: number,
  width: number,
  height: number,
  state: ItemState = 'full'
): BoundingBox {
  const cls = CLASS_BY_SLUG[slug];
  return {
    id,
    classId: cls.id,
    slug: cls.slug,
    label: cls.label,
    xCenter,
    yCenter,
    width,
    height,
    state,
  };
}

export const BASE_FRIDGE_PAIRS: FridgeScenePair[] = [
  {
    pairId: 'pair-eye-01',
    title: 'Scene 01 · Eye-Level Straight Shelf View',
    cameraAngle: 'Eye-Level',
    difficulty: 'Standard',
    lighting: 'Cool interior LED (5000K)',
    occlusionNote: 'Clear frontal separation across 3 glass shelves; partial leftover states on End.',
    startImageUrl: '/src/assets/images/fridge_eye_start_1797348326076.jpg',
    endImageUrl: '/src/assets/images/fridge_eye_end_1797348326973.jpg',
    startBoxes: [
      makeBox('e-s-1', 'milk', 0.273, 0.283, 0.122, 0.258, 'full'),
      makeBox('e-s-2', 'eggs', 0.443, 0.340, 0.205, 0.128, 'full'),
      makeBox('e-s-3', 'cheddar_cheese', 0.602, 0.371, 0.088, 0.072, 'full'),
      makeBox('e-s-4', 'yogurt', 0.690, 0.341, 0.086, 0.126, 'full'),
      makeBox('e-s-5', 'leafy_greens', 0.310, 0.548, 0.214, 0.184, 'full'),
      makeBox('e-s-6', 'tomatoes', 0.502, 0.588, 0.160, 0.095, 'full'),
      makeBox('e-s-7', 'apples', 0.665, 0.562, 0.180, 0.145, 'full'),
      makeBox('e-s-8', 'orange_juice', 0.276, 0.785, 0.086, 0.250, 'full'),
      makeBox('e-s-9', 'chicken_breast', 0.427, 0.840, 0.175, 0.130, 'full'),
      makeBox('e-s-10', 'bread_loaf', 0.590, 0.802, 0.126, 0.205, 'full'),
      makeBox('e-s-11', 'carrots', 0.698, 0.835, 0.105, 0.145, 'full'),
    ],
    endBoxes: [
      makeBox('e-e-1', 'eggs', 0.490, 0.196, 0.184, 0.072, 'partial'),
      makeBox('e-e-2', 'cheddar_cheese', 0.735, 0.202, 0.095, 0.068, 'partial'),
      makeBox('e-e-3', 'leafy_greens', 0.285, 0.432, 0.155, 0.118, 'partial'),
      makeBox('e-e-4', 'apples', 0.686, 0.453, 0.138, 0.075, 'partial'),
      makeBox('e-e-5', 'orange_juice', 0.280, 0.628, 0.078, 0.228, 'partial'),
      makeBox('e-e-6', 'carrots', 0.624, 0.715, 0.068, 0.062, 'partial'),
      makeBox('e-e-7', 'bread_loaf', 0.706, 0.678, 0.135, 0.142, 'partial'),
    ],
  },
  {
    pairId: 'pair-high-02',
    title: 'Scene 02 · High-Angle Downward Perspective',
    cameraAngle: 'High-Angle',
    difficulty: 'Standard',
    lighting: 'Bright overhead fridge LED + glass reflection',
    occlusionNote: 'All 12 base staples stocked on Monday; tomatoes partially occlude apples inside bowl.',
    startImageUrl: '/src/assets/images/fridge_high_start_1797348325300.jpg',
    endImageUrl: '/src/assets/images/fridge_high_end_1797348329343.jpg',
    startBoxes: [
      makeBox('h-s-1', 'milk', 0.273, 0.258, 0.098, 0.270, 'full'),
      makeBox('h-s-2', 'eggs', 0.440, 0.308, 0.164, 0.168, 'full'),
      makeBox('h-s-3', 'butter', 0.598, 0.340, 0.098, 0.105, 'full'),
      makeBox('h-s-4', 'cheddar_cheese', 0.715, 0.340, 0.105, 0.100, 'full'),
      makeBox('h-s-5', 'yogurt', 0.302, 0.525, 0.088, 0.175, 'full'),
      makeBox('h-s-6', 'leafy_greens', 0.470, 0.530, 0.168, 0.190, 'full'),
      makeBox('h-s-7', 'tomatoes', 0.648, 0.532, 0.132, 0.125, 'full'),
      makeBox('h-s-8', 'apples', 0.712, 0.502, 0.095, 0.128, 'occluded'),
      makeBox('h-s-9', 'orange_juice', 0.276, 0.785, 0.095, 0.235, 'full'),
      makeBox('h-s-10', 'chicken_breast', 0.417, 0.818, 0.155, 0.175, 'full'),
      makeBox('h-s-11', 'bread_loaf', 0.578, 0.812, 0.135, 0.265, 'full'),
      makeBox('h-s-12', 'carrots', 0.706, 0.818, 0.125, 0.245, 'full'),
    ],
    endBoxes: [
      makeBox('h-e-1', 'butter', 0.305, 0.502, 0.096, 0.118, 'partial'),
      makeBox('h-e-2', 'cheddar_cheese', 0.405, 0.476, 0.102, 0.098, 'partial'),
      makeBox('h-e-3', 'yogurt', 0.526, 0.448, 0.068, 0.118, 'partial'),
      makeBox('h-e-4', 'carrots', 0.350, 0.725, 0.215, 0.095, 'partial'),
      makeBox('h-e-5', 'apples', 0.464, 0.676, 0.056, 0.072, 'partial'),
    ],
  },
  {
    pairId: 'pair-angled-03',
    title: 'Scene 03 · Three-Quarter Side & Partial Occlusion',
    cameraAngle: 'Angled Occlusion',
    difficulty: 'Standard',
    lighting: 'Warm kitchen daylight + warm interior bulb',
    occlusionNote: 'Front containers partially overlap yogurt, apples, and tomatoes; door trim crops edge.',
    startImageUrl: '/src/assets/images/fridge_angled_start_1797348328200.jpg',
    endImageUrl: '/src/assets/images/fridge_angled_end_1797348330167.jpg',
    startBoxes: [
      makeBox('a-s-1', 'milk', 0.281, 0.145, 0.150, 0.288, 'full'),
      makeBox('a-s-2', 'eggs', 0.451, 0.244, 0.188, 0.092, 'full'),
      makeBox('a-s-3', 'yogurt', 0.510, 0.188, 0.100, 0.140, 'occluded'),
      makeBox('a-s-4', 'butter', 0.625, 0.251, 0.130, 0.088, 'full'),
      makeBox('a-s-5', 'leafy_greens', 0.275, 0.548, 0.188, 0.190, 'full'),
      makeBox('a-s-6', 'orange_juice', 0.415, 0.478, 0.110, 0.290, 'full'),
      makeBox('a-s-7', 'apples', 0.550, 0.405, 0.165, 0.112, 'occluded'),
      makeBox('a-s-8', 'tomatoes', 0.540, 0.548, 0.155, 0.130, 'occluded'),
      makeBox('a-s-9', 'cheddar_cheese', 0.406, 0.726, 0.162, 0.110, 'full'),
      makeBox('a-s-10', 'chicken_breast', 0.588, 0.680, 0.220, 0.125, 'full'),
      makeBox('a-s-11', 'bread_loaf', 0.410, 0.870, 0.150, 0.135, 'full'),
      makeBox('a-s-12', 'carrots', 0.588, 0.840, 0.185, 0.125, 'full'),
    ],
    endBoxes: [
      makeBox('a-e-1', 'milk', 0.446, 0.246, 0.112, 0.205, 'partial'),
      makeBox('a-e-2', 'butter', 0.312, 0.456, 0.140, 0.068, 'partial'),
      makeBox('a-e-3', 'cheddar_cheese', 0.470, 0.448, 0.088, 0.072, 'partial'),
      makeBox('a-e-4', 'tomatoes', 0.290, 0.635, 0.110, 0.070, 'partial'),
      makeBox('a-e-5', 'carrots', 0.452, 0.618, 0.190, 0.132, 'partial'),
    ],
  },
  {
    pairId: 'pair-hard-clutter-04',
    title: 'Scene 04 · Hard Clutter & Deep Shelf Overlap',
    cameraAngle: 'Cluttered Deep-Shelf',
    difficulty: 'Hard',
    lighting: 'Dense shelf shadows + leftover foil/container distraction',
    occlusionNote: 'Hard mode: bottles, leftovers, and mesh bags heavily overlap back staples (milk, greens, carrots).',
    startImageUrl: '/src/assets/images/fridge_hard_clutter_start_1797348853664.jpg',
    endImageUrl: '/src/assets/images/fridge_hard_clutter_end_1797348854793.jpg',
    startBoxes: [
      makeBox('hc-s-1', 'orange_juice', 0.048, 0.240, 0.095, 0.310, 'occluded'),
      makeBox('hc-s-2', 'orange_juice', 0.088, 0.720, 0.175, 0.420, 'occluded'),
      makeBox('hc-s-3', 'yogurt', 0.245, 0.130, 0.220, 0.200, 'full'),
      makeBox('hc-s-4', 'yogurt', 0.705, 0.450, 0.095, 0.190, 'occluded'),
      makeBox('hc-s-5', 'eggs', 0.476, 0.176, 0.292, 0.120, 'full'),
      makeBox('hc-s-6', 'butter', 0.658, 0.165, 0.105, 0.115, 'occluded'),
      makeBox('hc-s-7', 'ketchup_condiment', 0.200, 0.488, 0.115, 0.290, 'full'),
      makeBox('hc-s-8', 'bread_loaf', 0.326, 0.542, 0.180, 0.260, 'occluded'),
      makeBox('hc-s-9', 'milk', 0.398, 0.400, 0.135, 0.285, 'occluded'),
      makeBox('hc-s-10', 'bacon_deli', 0.558, 0.400, 0.155, 0.110, 'occluded'),
      makeBox('hc-s-11', 'strawberries', 0.515, 0.512, 0.128, 0.158, 'full'),
      makeBox('hc-s-12', 'cheddar_cheese', 0.630, 0.525, 0.135, 0.155, 'occluded'),
      makeBox('hc-s-13', 'chicken_breast', 0.290, 0.768, 0.195, 0.185, 'full'),
      makeBox('hc-s-14', 'bell_peppers', 0.460, 0.808, 0.155, 0.220, 'occluded'),
      makeBox('hc-s-15', 'leafy_greens', 0.552, 0.695, 0.185, 0.200, 'occluded'),
      makeBox('hc-s-16', 'carrots', 0.585, 0.815, 0.115, 0.175, 'occluded'),
      makeBox('hc-s-17', 'apples', 0.680, 0.770, 0.145, 0.195, 'occluded'),
    ],
    endBoxes: [
      makeBox('hc-e-1', 'cheddar_cheese', 0.474, 0.240, 0.108, 0.122, 'partial'),
      makeBox('hc-e-2', 'ketchup_condiment', 0.495, 0.495, 0.082, 0.320, 'partial'),
      makeBox('hc-e-3', 'bell_peppers', 0.605, 0.376, 0.095, 0.098, 'partial'),
      makeBox('hc-e-4', 'bell_peppers', 0.685, 0.422, 0.092, 0.110, 'partial'),
      makeBox('hc-e-5', 'butter', 0.676, 0.605, 0.102, 0.105, 'partial'),
      makeBox('hc-e-6', 'bread_loaf', 0.770, 0.550, 0.155, 0.215, 'occluded'),
      makeBox('hc-e-7', 'carrots', 0.618, 0.715, 0.150, 0.072, 'occluded'),
    ],
  },
  {
    pairId: 'pair-hard-lowlight-05',
    title: 'Scene 05 · Hard Low-Light Nighttime & Glare',
    cameraAngle: 'Low-Light Glare',
    difficulty: 'Hard',
    lighting: 'Dim amber nighttime bulb + dark shadows & glass specular glare',
    occlusionNote: 'Hard mode: low dynamic range, warm color cast, and door-shelf rim occlusion.',
    startImageUrl: '/src/assets/images/fridge_hard_lowlight_start_1797348853816.jpg',
    endImageUrl: '/src/assets/images/fridge_hard_lowlight_end_1797348854268.jpg',
    startBoxes: [
      makeBox('hl-s-1', 'milk', 0.374, 0.295, 0.080, 0.175, 'full'),
      makeBox('hl-s-2', 'eggs', 0.496, 0.340, 0.165, 0.085, 'full'),
      makeBox('hl-s-3', 'butter', 0.630, 0.362, 0.072, 0.048, 'full'),
      makeBox('hl-s-4', 'cheddar_cheese', 0.370, 0.466, 0.078, 0.072, 'full'),
      makeBox('hl-s-5', 'yogurt', 0.442, 0.462, 0.056, 0.080, 'full'),
      makeBox('hl-s-6', 'strawberries', 0.524, 0.460, 0.090, 0.088, 'full'),
      makeBox('hl-s-7', 'leafy_greens', 0.625, 0.458, 0.128, 0.092, 'full'),
      makeBox('hl-s-8', 'bell_peppers', 0.382, 0.578, 0.112, 0.102, 'full'),
      makeBox('hl-s-9', 'tomatoes', 0.506, 0.578, 0.115, 0.105, 'full'),
      makeBox('hl-s-10', 'apples', 0.615, 0.574, 0.108, 0.112, 'full'),
      makeBox('hl-s-11', 'bacon_deli', 0.356, 0.742, 0.088, 0.078, 'full'),
      makeBox('hl-s-12', 'chicken_breast', 0.465, 0.740, 0.128, 0.082, 'full'),
      makeBox('hl-s-13', 'bread_loaf', 0.562, 0.712, 0.075, 0.130, 'full'),
      makeBox('hl-s-14', 'carrots', 0.635, 0.728, 0.072, 0.115, 'full'),
      makeBox('hl-s-15', 'orange_juice', 0.778, 0.638, 0.112, 0.190, 'occluded'),
      makeBox('hl-s-16', 'ketchup_condiment', 0.905, 0.720, 0.115, 0.275, 'occluded'),
    ],
    endBoxes: [
      makeBox('hl-e-1', 'ketchup_condiment', 0.376, 0.585, 0.220, 0.125, 'partial'),
      makeBox('hl-e-2', 'eggs', 0.514, 0.525, 0.238, 0.195, 'partial'),
      makeBox('hl-e-3', 'yogurt', 0.665, 0.542, 0.072, 0.128, 'partial'),
      makeBox('hl-e-4', 'bell_peppers', 0.728, 0.585, 0.088, 0.092, 'partial'),
      makeBox('hl-e-5', 'bacon_deli', 0.402, 0.800, 0.258, 0.125, 'partial'),
      makeBox('hl-e-6', 'carrots', 0.654, 0.812, 0.145, 0.105, 'partial'),
    ],
  },
  {
    pairId: 'pair-hard-door-06',
    title: 'Scene 06 · Hard Steep Door-Edge Framing',
    cameraAngle: 'Steep Door-Edge',
    difficulty: 'Hard',
    lighting: 'Uneven kitchen ambient + recessed drawer & door shadow',
    occlusionNote: 'Hard mode: steep side perspective with door bottles looming in foreground & bottom drawer crop.',
    startImageUrl: '/src/assets/images/fridge_hard_door_start_1797348856799.jpg',
    endImageUrl: '/src/assets/images/fridge_hard_door_end_1797348856037.jpg',
    startBoxes: [
      makeBox('hd-s-1', 'ketchup_condiment', 0.132, 0.790, 0.230, 0.375, 'occluded'),
      makeBox('hd-s-2', 'milk', 0.275, 0.668, 0.210, 0.440, 'occluded'),
      makeBox('hd-s-3', 'orange_juice', 0.388, 0.635, 0.145, 0.405, 'occluded'),
      makeBox('hd-s-4', 'yogurt', 0.602, 0.195, 0.085, 0.165, 'full'),
      makeBox('hd-s-5', 'yogurt', 0.880, 0.478, 0.065, 0.115, 'occluded'),
      makeBox('hd-s-6', 'strawberries', 0.692, 0.245, 0.118, 0.095, 'full'),
      makeBox('hd-s-7', 'leafy_greens', 0.812, 0.185, 0.130, 0.215, 'occluded'),
      makeBox('hd-s-8', 'bell_peppers', 0.850, 0.275, 0.135, 0.115, 'occluded'),
      makeBox('hd-s-9', 'eggs', 0.594, 0.435, 0.145, 0.135, 'full'),
      makeBox('hd-s-10', 'cheddar_cheese', 0.698, 0.460, 0.105, 0.088, 'full'),
      makeBox('hd-s-11', 'butter', 0.795, 0.465, 0.105, 0.092, 'full'),
      makeBox('hd-s-12', 'bacon_deli', 0.592, 0.718, 0.138, 0.105, 'full'),
      makeBox('hd-s-13', 'chicken_breast', 0.714, 0.720, 0.150, 0.115, 'full'),
      makeBox('hd-s-14', 'bread_loaf', 0.825, 0.695, 0.075, 0.220, 'occluded'),
      makeBox('hd-s-15', 'carrots', 0.642, 0.922, 0.175, 0.140, 'occluded'),
      makeBox('hd-s-16', 'apples', 0.735, 0.935, 0.095, 0.115, 'occluded'),
    ],
    endBoxes: [
      makeBox('hd-e-1', 'butter', 0.264, 0.258, 0.132, 0.110, 'partial'),
      makeBox('hd-e-2', 'bread_loaf', 0.405, 0.215, 0.105, 0.155, 'occluded'),
      makeBox('hd-e-3', 'apples', 0.260, 0.518, 0.062, 0.085, 'partial'),
      makeBox('hd-e-4', 'apples', 0.350, 0.475, 0.060, 0.078, 'partial'),
      makeBox('hd-e-5', 'bell_peppers', 0.438, 0.485, 0.065, 0.092, 'partial'),
      makeBox('hd-e-6', 'ketchup_condiment', 0.506, 0.580, 0.080, 0.270, 'occluded'),
      makeBox('hd-e-7', 'milk', 0.568, 0.645, 0.118, 0.285, 'occluded'),
    ],
  },
];
