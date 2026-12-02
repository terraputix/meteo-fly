import { METRIC_UNITS, temperature, formatAltitude, type UnitPreferences } from '#lib/utils/units.js';
import { BELOW_GROUND_OPACITY, CHART_COLORS as colors } from '#lib/charts/chartColors.js';
import {
  windColorScale,
  windMarkerStrokeWidth,
  CALM_WIND_THRESHOLD,
  CALM_WIND_RADIUS,
  WIND_MARKER_OUTLINE_WIDTH,
} from '#lib/charts/scales.js';
import { metersToHPaExact } from '#lib/meteo/pressureLevels.js';
import { fmtTime, formatTimeZone } from '#lib/helpers.js';
import {
  curveControls,
  rainDropCount,
  windRotation,
  DAYLIGHT_CONTEXT_TOP,
  RAIN_TOP,
  RAIN_HEIGHT_PX,
  TEMP_TOP,
  TEMP_HEIGHT_PX,
  WIND_ARROW_POINTS,
  type ChartPoint,
  type PreparedWindChart,
  type WindChartLayout,
} from '#lib/charts/windChartLayout.js';

function line(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  width = 1,
  dash: number[] = []
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  align: CanvasTextAlign = 'left',
  color = '#666',
  size = 11,
  bold = false
) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y);
}

function traceSmoothSegment(
  ctx: CanvasRenderingContext2D,
  points: ChartPoint[],
  start = 0,
  end = points.length,
  connect = false
) {
  if (connect) ctx.lineTo(...points[start]);
  else ctx.moveTo(...points[start]);
  for (let i = start; i < end - 1; i++) {
    const [a, b] = curveControls(
      points[Math.max(start, i - 1)],
      points[i],
      points[i + 1],
      points[Math.min(end - 1, i + 2)]
    );
    ctx.bezierCurveTo(...a, ...b, ...points[i + 1]);
  }
}

export function drawSmoothLine(
  ctx: CanvasRenderingContext2D,
  points: ChartPoint[],
  color: string,
  dash: number[] = []
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.setLineDash(dash);
  ctx.beginPath();
  let start = 0;
  while (start < points.length) {
    if (!points[start].every(Number.isFinite)) {
      start++;
      continue;
    }
    let end = start + 1;
    while (end < points.length && points[end].every(Number.isFinite)) end++;
    traceSmoothSegment(ctx, points, start, end);
    start = end;
  }
  ctx.stroke();
}

function clipPanel(ctx: CanvasRenderingContext2D, layout: WindChartLayout, panel: number, draw: () => void) {
  const bounds = layout.panels[panel];
  ctx.save();
  ctx.beginPath();
  ctx.rect(layout.left, bounds.top, layout.plotWidth, bounds.height);
  ctx.clip();
  draw();
  ctx.restore();
}

function daylightMarker(ctx: CanvasRenderingContext2D, x: number, y: number, sunrise: boolean) {
  ctx.save();
  ctx.translate(x - 6.5, y - 6.5);
  ctx.scale(13 / 24, 13 / 24);
  ctx.strokeStyle = colors.daylightMarker;
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(2, 22);
  ctx.lineTo(22, 22);
  ctx.moveTo(8, 18);
  ctx.arc(12, 18, 4, Math.PI, 0);
  ctx.moveTo(2, 18);
  ctx.lineTo(4, 18);
  ctx.moveTo(20, 18);
  ctx.lineTo(22, 18);
  ctx.moveTo(5, 11);
  ctx.lineTo(6.4, 12.4);
  ctx.moveTo(19, 11);
  ctx.lineTo(17.6, 12.4);
  ctx.moveTo(12, 2);
  ctx.lineTo(12, 10);
  ctx.moveTo(8, 6);
  ctx.lineTo(12, sunrise ? 2 : 10);
  ctx.lineTo(16, 6);
  ctx.stroke();
  ctx.restore();
}

export type WindAxisUnit = 'm' | 'hPa';

export function renderWindChart(
  ctx: CanvasRenderingContext2D,
  data: PreparedWindChart,
  layout: WindChartLayout,
  axisUnit: WindAxisUnit = 'm',
  cloudImage: CanvasImageSource | null = null,
  units: UnitPreferences = METRIC_UNITS
) {
  const { left, right, x, pressureY, temperatureY, humidityY } = layout;
  ctx.save();
  ctx.clearRect(0, 0, layout.width, layout.height);
  if (layout.plotWidth <= 0) {
    ctx.restore();
    return;
  }
  const temperatureData = data.temperatureChartData;

  clipPanel(ctx, layout, 0, () => {
    ctx.fillStyle = colors.sunriseFill;
    for (const [start, end] of temperatureData.daylightIntervals) {
      ctx.fillRect(x(start), TEMP_TOP, x(end) - x(start), TEMP_HEIGHT_PX);
    }
    for (let t = layout.tempMin; t <= layout.tempMax; t += 5)
      line(ctx, left, temperatureY(t), right, temperatureY(t), colors.gridLine);
    drawSmoothLine(
      ctx,
      temperatureData.temperatureData.map((d) => [x(+d.time), temperatureY(d.value)]),
      colors.temperature
    );
    drawSmoothLine(
      ctx,
      temperatureData.dewpointData.map((d) => [x(+d.time), temperatureY(d.value)]),
      colors.dewpoint
    );
    drawSmoothLine(
      ctx,
      temperatureData.humidityData.map((d) => [x(+d.time), humidityY(d.value)]),
      colors.humidity,
      [5, 3]
    );
  });
  for (let t = layout.tempMin; t <= layout.tempMax; t += 5)
    text(ctx, `${Math.round(temperature(t, units))}`, left - 18, temperatureY(t), 'right');
  for (let h = 0; h <= 100; h += 25) text(ctx, `${h}`, right + 3, humidityY(h));
  text(ctx, units.temperature, left - 10, TEMP_TOP - 5);
  text(ctx, '%', right - 3, TEMP_TOP, 'right');
  for (const [time, sunrise] of [
    [temperatureData.sunrise, true],
    [temperatureData.sunset, false],
  ] as const) {
    if (!time) continue;
    const px = x(+time);
    if (!Number.isFinite(px) || px < left || px > right) continue;
    daylightMarker(ctx, px + (sunrise ? -7 : 7), DAYLIGHT_CONTEXT_TOP + 15, sunrise);
    text(
      ctx,
      fmtTime(time, data.timezone),
      px + (sunrise ? 4 : -4),
      DAYLIGHT_CONTEXT_TOP + 19,
      sunrise ? 'left' : 'right',
      colors.daylightMarker,
      10,
      true
    );
  }

  clipPanel(ctx, layout, 1, () => {
    for (let i = 0; i < 3; i++)
      line(ctx, left, RAIN_TOP + (i * RAIN_HEIGHT_PX) / 3, right, RAIN_TOP + (i * RAIN_HEIGHT_PX) / 3, colors.gridLine);
    const cloudRects = data.rainCloudChartData.cloudRects;
    const denseCloudTimesByBand = new Map<number, Set<number>>();
    for (const band of new Set(cloudRects.map((rect) => rect.y1))) {
      const denseCloudTimes = new Set<number>();
      denseCloudTimesByBand.set(band, denseCloudTimes);
      const samples = cloudRects.filter((rect) => rect.y1 === band).sort((a, b) => +a.x1 - +b.x1);
      let start = 0;
      while (start < samples.length) {
        if (!Number.isFinite(samples[start].cloudCover)) {
          start++;
          continue;
        }
        let end = start + 1;
        while (
          end < samples.length &&
          Number.isFinite(samples[end].cloudCover) &&
          +samples[end].x1 <= +samples[end - 1].x2
        )
          end++;
        const first = samples[start];
        const last = samples[end - 1];
        const from = +first.x1;
        const to = +last.x2;
        if (to > from) {
          const bandHeight = (first.y2 - first.y1) * RAIN_HEIGHT_PX;
          const center = RAIN_TOP + (1 - (first.y1 + first.y2) / 2) * RAIN_HEIGHT_PX;
          const points: ChartPoint[] = [];
          const fill = ctx.createLinearGradient(x(from), 0, x(to), 0);
          for (let i = start; i < end; i++) {
            const sample = samples[i];
            const time = (+sample.x1 + +sample.x2) / 2;
            const cover = Math.max(0, Math.min(100, sample.cloudCover));
            if (cover >= 90) denseCloudTimes.add(time);
            points.push([x(time), center - ((cover / 100) * bandHeight) / 2]);
            fill.addColorStop((time - from) / (to - from), `${colors.cloudRect}${cover / 100})`);
          }
          points.unshift([x(from), points[0][1]]);
          points.push([x(to), points[points.length - 1][1]]);
          const lowerPoints = points.map<ChartPoint>(([px, py]) => [px, 2 * center - py]).reverse();
          ctx.beginPath();
          traceSmoothSegment(ctx, points);
          traceSmoothSegment(ctx, lowerPoints, 0, lowerPoints.length, true);
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
        }
        start = end;
      }
    }
    const snowflake = '❄︎';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const { actualBoundingBoxAscent, actualBoundingBoxDescent } = ctx.measureText(snowflake);
    const snowflakeBaselineOffset = (actualBoundingBoxAscent - actualBoundingBoxDescent) / 2;
    const hourWidth = x(+data.xDomain[0] + 3600000) - left;
    const pairedScale = Math.min(1, hourWidth / 30);
    const pairedMarkerOffset = 7 * pairedScale;
    for (const { time, rain, snow } of data.rainCloudChartData.precipitation) {
      const px = x(+time);
      const rainCount = rainDropCount(rain);
      const snowCount = rainDropCount(snow);
      for (let i = 0; i < rainCount; i++) {
        const paired = i < snowCount;
        const scale = 0.8 * (paired ? pairedScale : 1);
        ctx.save();
        ctx.fillStyle = colors.rain;
        ctx.translate(px - (paired ? pairedMarkerOffset : 0), RAIN_TOP + (1 - (i + 0.5) / 3) * RAIN_HEIGHT_PX);
        ctx.scale(scale, scale);
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.bezierCurveTo(3.5, -3.5, 5, 0.5, 5, 3);
        ctx.arc(0, 3, 5, 0, Math.PI);
        ctx.bezierCurveTo(-5, 0.5, -3.5, -3.5, 0, -7);
        ctx.fill();
        ctx.restore();
      }
      for (let i = 0; i < snowCount; i++) {
        const paired = i < rainCount;
        const scale = paired ? pairedScale : 1;
        const py = RAIN_TOP + (1 - (i + 0.5) / 3) * RAIN_HEIGHT_PX;
        ctx.font = `${16 * scale}px sans-serif`;
        ctx.fillStyle = denseCloudTimesByBand.get(i / 3)?.has(+time) ? '#fff' : colors.snow;
        ctx.fillText(snowflake, px + (paired ? pairedMarkerOffset : 0), py + snowflakeBaselineOffset * scale);
      }
    }
  });
  ['High ☁️', 'Mid ☁️', 'Low ☁️'].forEach((label, i) =>
    text(ctx, label, left - 10, RAIN_TOP + ((i + 0.5) * RAIN_HEIGHT_PX) / 3, 'right', '#999', 10)
  );

  clipPanel(ctx, layout, 2, () => {
    const windPanel = layout.panels[2];
    const cutoffPressure = metersToHPaExact(
      data.modelGridElevation != null && Number.isFinite(data.modelGridElevation)
        ? data.modelGridElevation
        : data.elevation
    );
    if (axisUnit === 'm') {
      for (let altitude = 0; altitude <= layout.maxAltitude; altitude += 500) {
        const y = pressureY(metersToHPaExact(altitude));
        line(ctx, left, y, right, y, colors.gridLine);
      }
    }
    if (axisUnit === 'hPa') {
      for (const level of layout.nativeLevels) {
        const y = pressureY(level.hPa);
        line(ctx, left, y, right, y, 'rgba(160,160,160,0.35)', 0.8, [4, 3]);
      }
    }
    const raster = data.cloudRaster;
    if (cloudImage && raster) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        left,
        windPanel.top,
        layout.plotWidth,
        Math.max(0, Math.min(windPanel.height, pressureY(cutoffPressure) - windPanel.top))
      );
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const top = pressureY(raster.pressureTop);
      const start = x(+data.xDomain[0]);
      const cloudWidth = x(+data.xDomain[1]) - start;
      const cloudHeight = pressureY(raster.pressureBottom) - top;
      ctx.drawImage(cloudImage, start, top, cloudWidth, cloudHeight);
      ctx.restore();
    }
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const wind of data.windData) {
      if (![+wind.time, wind.pressure, wind.speed, wind.direction].every(Number.isFinite)) continue;
      const arrowX = x(+wind.time);
      const arrowY = pressureY(wind.pressure);
      ctx.save();
      ctx.translate(arrowX, arrowY);
      ctx.rotate(windRotation(wind.direction));
      const color = windColorScale(wind.speed);
      const strokeWidth = windMarkerStrokeWidth(wind.speed);
      ctx.globalAlpha =
        (wind.source === 'interpolated' ? 0.65 : 1) * (wind.pressure > cutoffPressure ? BELOW_GROUND_OPACITY : 1);
      ctx.beginPath();
      if (wind.speed < CALM_WIND_THRESHOLD) {
        ctx.arc(0, 0, CALM_WIND_RADIUS, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = 'rgba(30,41,59,0.35)';
        ctx.lineWidth = WIND_MARKER_OUTLINE_WIDTH;
        ctx.stroke();
      } else {
        ctx.moveTo(...WIND_ARROW_POINTS[0]);
        for (let i = 1; i < WIND_ARROW_POINTS.length; i++) ctx.lineTo(...WIND_ARROW_POINTS[i]);
        ctx.strokeStyle = 'rgba(30,41,59,0.35)';
        ctx.lineWidth = strokeWidth + WIND_MARKER_OUTLINE_WIDTH;
        ctx.stroke();
        ctx.strokeStyle = color;
        ctx.lineWidth = strokeWidth;
        ctx.stroke();
      }
      ctx.restore();
    }
    drawSmoothLine(ctx, layout.lclPoints, colors.lcl);
    const labelHeight = 12;
    const labelGap = 2;
    const labelOffset = labelHeight / 2 + labelGap;
    const labelSeparation = labelHeight + labelGap;
    const minLabelY = windPanel.top + labelHeight / 2;
    const maxLabelY = windPanel.top + windPanel.height - labelHeight / 2;
    ctx.font = '9px sans-serif';
    const annotations = [
      { value: data.elevation, label: 'DEM', color: colors.elevation, dash: [6, 4], alignRight: false },
      {
        value: data.modelGridElevation,
        label: 'Model grid',
        color: colors.modelGridElevation,
        dash: [2, 3],
        alignRight: true,
      },
    ].flatMap((annotation) => {
      if (annotation.value == null || !Number.isFinite(annotation.value)) return [];
      const y = pressureY(metersToHPaExact(annotation.value));
      if (y < windPanel.top || y > windPanel.top + windPanel.height) return [];
      const label = `${annotation.label} ${formatAltitude(annotation.value, units)}`;
      const width = ctx.measureText(label).width;
      return [
        {
          ...annotation,
          label,
          y,
          labelY: Math.min(maxLabelY, y - labelOffset < minLabelY ? y + labelOffset : y - labelOffset),
          x: annotation.alignRight ? right - 3 - width : left + 3,
        },
      ];
    });
    const [dem, modelGrid] = annotations;
    if (
      dem &&
      modelGrid &&
      (Math.abs(dem.y - modelGrid.y) < labelSeparation || Math.abs(dem.labelY - modelGrid.labelY) < labelSeparation)
    ) {
      const [upper, lower] = dem.y <= modelGrid.y ? [dem, modelGrid] : [modelGrid, dem];
      upper.labelY = upper.y - labelOffset;
      lower.labelY = lower.y + labelOffset;
      if (upper.labelY < minLabelY) {
        upper.labelY = lower.y + labelOffset;
        lower.labelY = upper.labelY + labelSeparation;
      } else if (lower.labelY > maxLabelY) {
        lower.labelY = upper.y - labelOffset;
        upper.labelY = lower.labelY - labelSeparation;
      }
    }
    for (const annotation of annotations) {
      line(ctx, left, annotation.y, right, annotation.y, annotation.color, 2, annotation.dash);
    }
    for (const annotation of annotations) {
      if (annotation.labelY !== annotation.y - labelOffset) {
        const anchorX = annotation.alignRight ? right - 1 : left + 1;
        line(ctx, anchorX, annotation.y, anchorX, annotation.labelY, annotation.color);
      }
      text(ctx, annotation.label, annotation.x, annotation.labelY, 'left', annotation.color, 9);
    }
  });
  if (axisUnit === 'm') {
    for (let altitude = 0; altitude < layout.maxAltitude; altitude += 500)
      text(ctx, formatAltitude(altitude, units), left - 8, pressureY(metersToHPaExact(altitude)), 'right', '#666', 10);
  } else {
    for (const level of layout.nativeLevels)
      text(ctx, `${level.hPa}hPa`, left - 8, pressureY(level.hPa), 'right', '#666', 9);
  }
  const wind = layout.panels[2];
  const windBottom = wind.top + wind.height;
  line(ctx, left, wind.top, left, windBottom, colors.axisLine);
  line(ctx, right, wind.top, right, windBottom, colors.axisLine);
  for (const [index, panel] of layout.panels.entries()) {
    const bottom = index === 2 ? windBottom : panel.top + panel.height;
    line(ctx, left, bottom, right, bottom, colors.axisLine);
  }
  for (const time of layout.timeTicks) {
    const y = windBottom;
    line(ctx, x(time), y, x(time), y + 5, colors.axisLine);
    text(ctx, fmtTime(new Date(time), data.timezone), x(time), y + 14, 'center');
  }
  const zones = [
    ...new Set(data.temperatureChartData.temperatureData.map(({ time }) => formatTimeZone(time, data.timezone))),
  ];
  text(ctx, `Time [${zones.join(' / ')}]`, (left + right) / 2, windBottom + 32, 'center');
  ctx.restore();
}

export function renderWindChartOverlay(
  ctx: CanvasRenderingContext2D,
  layout: WindChartLayout,
  time: number,
  panel: number,
  y: number
) {
  ctx.save();
  ctx.clearRect(0, 0, layout.width, layout.height);
  for (const bounds of layout.panels)
    line(ctx, layout.x(time), bounds.top, layout.x(time), bounds.top + bounds.height, '#999', 1, [4, 3]);
  const bounds = layout.panels[panel];
  if (y >= bounds.top && y <= bounds.top + bounds.height) line(ctx, layout.left, y, layout.right, y, '#999', 1, [4, 3]);
  ctx.restore();
}
