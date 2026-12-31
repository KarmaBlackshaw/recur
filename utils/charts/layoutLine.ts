interface TLayoutLineOptions {
  values: number[];
  slots: number;   // Positions across the width; values fill them from the left and may stop short.
  width: number;
  height: number;
  inset: number;   // Room kept clear on every side, so the line and its dots aren't clipped.
  baseline?: number;
}

export interface TLinePoint {
  x: number;
  y: number;
}

export interface TGridline {
  value: number;
  y: number;
}

export interface TLineLayout {
  slotXs: number[];
  points: TLinePoint[];
  linePath: string;
  abovePath: string;   // Between the line and the baseline wherever the line is above it.
  belowPath: string;
  baselineY: number;
  gridlines: TGridline[];
}

const GRID_INTERVALS = 4;

function niceStep(rough: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / magnitude;
  if (fraction <= 1) {
    return magnitude;
  }
  if (fraction <= 2) {
    return 2 * magnitude;
  }
  if (fraction <= 5) {
    return 5 * magnitude;
  }
  return 10 * magnitude;
}

function slotX(index: number, slots: number, width: number, inset: number): number {
  const plotWidth = width - inset * 2;
  return inset + (slots > 1 ? (index / (slots - 1)) * plotWidth : plotWidth / 2);
}

// The slot nearest to `x`, for turning a touch into a value.
export function lineSlotAt(x: number, slots: number, width: number, inset: number): number {
  if (slots <= 1) {
    return 0;
  }
  const index = Math.round(((x - inset) / (width - inset * 2)) * (slots - 1));
  return Math.min(Math.max(index, 0), slots - 1);
}

function areaPath(points: TLinePoint[], baselineY: number): string {
  if (points.length < 2) {
    return "";
  }
  const edge = points.map(({ x, y }) => `L${x},${y}`).join("");
  return `M${points[0].x},${baselineY}${edge}L${points[points.length - 1].x},${baselineY}Z`;
}

export interface TEndLabel {
  x: number;
  y: number;
  anchor: "start" | "end";
}

export interface TTickPlacement {
  x: number;
  anchor: "start" | "middle" | "end";
}

interface TEndLabelOptions {
  text: string;
  points: TLinePoint[];
  width: number;
  height: number;
  topGutter: number;   // Room above the plot that the label may use.
  fontSize: number;
  gap: number;
}

interface TTickOptions {
  text: string;
  x: number;
  width: number;
  fontSize: number;
}

interface TYSpan {
  min: number;
  max: number;
}

const LABEL_CHAR_WIDTH = 0.65;   // Average glyph width as a share of the font size, for the bold label face.
const TICK_CHAR_HALF_WIDTH = 0.35;
const LABEL_DESCENT = 2;
const LINE_PAD = 3;   // The 2px stroke plus a little breathing room.
const BELOW_ASCENT = 0.8;

// The vertical span of every segment, clipped to the horizontal range [xMin, xMax].
function spansWithin(points: TLinePoint[], xMin: number, xMax: number): TYSpan[] {
  const spans: TYSpan[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const from = points[i - 1];
    const to = points[i];
    if (to.x < xMin || from.x > xMax) {
      continue;
    }
    const dx = to.x - from.x;
    const yAt = (x: number) => (dx === 0 ? from.y : from.y + ((to.y - from.y) * (x - from.x)) / dx);
    const yStart = yAt(Math.max(from.x, xMin));
    const yEnd = yAt(Math.min(to.x, xMax));
    const ys = dx === 0 ? [from.y, to.y] : [yStart, yEnd];
    spans.push({ min: Math.min(...ys), max: Math.max(...ys) });
  }
  return spans;
}

// Where to draw the end-of-line value label: right of the last dot when it fits, otherwise right-aligned to it and
// kept clear of the line itself, above or below the dot, whichever side the line isn't on.
export function placeEndLabel({ text, points, width, height, topGutter, fontSize, gap }: TEndLabelOptions): TEndLabel {
  const last = points[points.length - 1];
  const previous = points[points.length - 2];
  const textWidth = text.length * fontSize * LABEL_CHAR_WIDTH;
  if (last.x + gap + textWidth <= width) {
    return { x: last.x + gap, y: last.y + fontSize / 3, anchor: "start" };
  }

  const spans = spansWithin(points, Math.max(0, last.x - textWidth), last.x);
  const lineMinY = Math.min(last.y, ...spans.map(({ min }) => min));
  const lineMaxY = Math.max(last.y, ...spans.map(({ max }) => max));

  const overlapAmount = (y: number) =>
    spans.reduce((sum, { min, max }) => {
      const top = Math.max(y - fontSize, min - LINE_PAD);
      const bottom = Math.min(y + LABEL_DESCENT, max + LINE_PAD);
      return sum + Math.max(0, bottom - top);
    }, 0);
  const isClear = (y: number) => overlapAmount(y) === 0;
  const fitsAbove = (y: number) => y - fontSize >= -topGutter;
  const fitsBelow = (y: number) => y <= height;

  const aboveY = last.y - gap;
  const belowY = last.y + gap + fontSize * BELOW_ASCENT;
  const isAboveClear = fitsAbove(aboveY) && isClear(aboveY);
  const isBelowClear = fitsBelow(belowY) && isClear(belowY);

  const pickY = (): number => {
    if (isAboveClear && isBelowClear) {
      return previous != null && previous.y < last.y ? belowY : aboveY;
    }
    if (isAboveClear) {
      return aboveY;
    }
    if (isBelowClear) {
      return belowY;
    }
    // Both sides touch the line: push past all of it, on whichever side is nearer.
    const aboveAllY = Math.min(last.y, lineMinY) - gap;
    const belowAllY = Math.max(last.y, lineMaxY) + gap + fontSize * BELOW_ASCENT;
    const pushed = [fitsAbove(aboveAllY) ? aboveAllY : undefined, fitsBelow(belowAllY) ? belowAllY : undefined].filter(
      (y): y is number => y !== undefined
    );
    if (pushed.length > 0) {
      return pushed.reduce((best, y) => (Math.abs(y - last.y) < Math.abs(best - last.y) ? y : best));
    }
    // A spike fills the whole plot: take the side that crosses the line least.
    const open = [fitsAbove(aboveY) ? aboveY : undefined, fitsBelow(belowY) ? belowY : undefined].filter(
      (y): y is number => y !== undefined
    );
    if (open.length > 0) {
      return open.reduce((best, y) => (overlapAmount(y) < overlapAmount(best) ? y : best));
    }
    return -topGutter + fontSize;
  };

  return { x: last.x, y: pickY(), anchor: "end" };
}

// Where to draw an x-axis tick label: centred on its slot, or pinned to the edge it would otherwise spill past.
export function placeTick({ text, x, width, fontSize }: TTickOptions): TTickPlacement {
  const half = text.length * fontSize * TICK_CHAR_HALF_WIDTH;
  if (x - half < 0) {
    return { x: 0, anchor: "start" };
  }
  if (x + half > width) {
    return { x: width, anchor: "end" };
  }
  return { x, anchor: "middle" };
}

// Geometry for a straight-segment line chart of `values`, with the area on each side of `baseline` split exactly
// where the line crosses it.
export function layoutLine({ values, slots, width, height, inset, baseline = 0 }: TLayoutLineOptions): TLineLayout {
  const max = Math.max(baseline, ...values);
  const min = Math.min(baseline, ...values);
  const span = max - min || Math.abs(max) || 1;
  const step = niceStep(span / GRID_INTERVALS);
  const top = Math.max(Math.ceil(max / step) * step, max === min ? min + step : max);
  const bottom = Math.floor(min / step) * step;

  const plotHeight = height - inset * 2;
  const yAt = (value: number) => inset + ((top - value) / (top - bottom)) * plotHeight;
  const baselineY = yAt(baseline);

  const slotXs = Array.from({ length: slots }, (_, index) => slotX(index, slots, width, inset));
  const points = values.map((value, index) => ({ x: slotX(index, slots, width, inset), y: yAt(value) }));
  const linePath = points.map(({ x, y }, index) => `${index === 0 ? "M" : "L"}${x},${y}`).join("");

  const traced: TLinePoint[] = [];
  points.forEach((point, index) => {
    const previous = points[index - 1];
    if (previous && (previous.y - baselineY) * (point.y - baselineY) < 0) {
      const share = (baselineY - previous.y) / (point.y - previous.y);
      traced.push({ x: previous.x + share * (point.x - previous.x), y: baselineY });
    }
    traced.push(point);
  });

  const gridlines = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, index) => {
    const value = bottom + index * step;
    return { value, y: yAt(value) };
  });

  return {
    slotXs,
    points,
    linePath,
    abovePath: areaPath(traced.map(({ x, y }) => ({ x, y: Math.min(y, baselineY) })), baselineY),
    belowPath: areaPath(traced.map(({ x, y }) => ({ x, y: Math.max(y, baselineY) })), baselineY),
    baselineY,
    gridlines,
  };
}
