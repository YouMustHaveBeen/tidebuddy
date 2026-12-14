// График приливов на день: SVG. Бежевый фон, ночь серым, день светлым, кривая прилива с точками и временем,
// линии дождя под кривой и серые линии ветра над ней (число линий растет с вероятностью и силой), температура сверху, часы внизу.
// Превращение SVG в PNG — в src/render.ts (там wasm и шрифт, в тестах они не нужны).

import { CLOUD_PNG } from "./cloud";
import { dateKey, dayTitle, localHourInstant, sunTimes, type TideEvent } from "./tide";

const TZ = "Europe/Dublin";

const W = 680;
const H = 300;
const L = 22;
const R = 658;
const TOP = 64;
const BOT = 262;
const HIGH_Y = 132;
const LOW_Y = 202;

const PAGE = "#fcfbf7";
const NIGHT = "#e4e6e6";
const DAY = "#fbf6e6";
const INK = "#1f2d3d";
const CURVE = "#14a3a3";
const SUN_LINE = "#b8862b";
const SUN_TEXT = "#8a5a00";
const RAIN_COLOR = "#4a90d9";
const WIND_COLOR = "#8a8f94";
const CLOUD_HEIGHT = 15;
// Облако вверху светлой части дня: час облачный, если закрыто не меньше 60% неба.
const CLOUD_MIN = 60;
const CLOUD_OVERCAST = 85;
const CLOUD_BASE = TOP + 23;

// Линии дождя (по коду владельца): число линий растет с вероятностью осадков, линия идет там, где вероятность выше порога.
// Порог, смещение от кривой в пикселях (дождь рисуется под кривой, ветер над ней), толщина в пикселях, прозрачность.
const RAIN_LINES: [number, number, number, number][] = [
  [33, 6.3, 2.36, 0.95],
  [50, 11.7, 2.15, 0.85],
  [75, 17.1, 2.01, 0.75],
];

// Ветер серыми линиями над кривой: порог в км/ч (до 11 не показываем, 12 легкий, 20 средний, 29 сильный и очень сильный).
const WIND_LINES: [number, number, number, number][] = [
  [12, 6.3, 2.36, 0.95],
  [20, 11.7, 2.15, 0.85],
  [29, 17.1, 2.01, 0.75],
];

// Погода по часам одного дня: 25 значений на часы 0..24 (последнее — следующая полночь).
export type DayWeather = { rain: number[]; temp: number[]; wind: number[]; cloud?: number[] };

function clock(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

const xOf = (h: number) => L + ((R - L) * h) / 24;
const yOf = (lv: number) => LOW_Y + (HIGH_Y - LOW_Y) * lv;

// Высота кривой от 0 (отлив) до 1 (прилив): косинус между соседними событиями.
function level(events: TideEvent[], t: number): number {
  let i = events.findIndex((e) => e.time.getTime() > t);
  if (i <= 0) i = i < 0 ? events.length - 1 : 1;
  const a = events[i - 1];
  const b = events[i];
  const from = a.kind === "HIGH" ? 1 : 0;
  const to = b.kind === "HIGH" ? 1 : 0;
  const k = (t - a.time.getTime()) / (b.time.getTime() - a.time.getTime());
  return from + (to - from) * ((1 - Math.cos(Math.PI * k)) / 2);
}

// Значение по часам, линейно между соседними часами.
function at(values: number[], h: number): number {
  const i = Math.min(Math.floor(h), values.length - 1);
  const j = Math.min(i + 1, values.length - 1);
  return values[i] + (values[j] - values[i]) * (h - i);
}

export function tideChartSvg(day: string, events: TideEvent[], weather?: DayWeather): string {
  const sorted = [...events].sort((a, b) => a.time.getTime() - b.time.getTime());
  const dayStart = localHourInstant(day, "00:00").getTime();
  const hrs = (d: Date) => (d.getTime() - dayStart) / 3600000;
  const sun = sunTimes(day);
  const rise = Math.min(24, Math.max(0, hrs(sun.sunrise)));
  const set = Math.min(24, Math.max(0, hrs(sun.sunset)));
  const bandAt = (h: number) => (h >= rise && h <= set ? DAY : NIGHT);
  const pt = (h: number): [number, number] => [xOf(h), yOf(level(sorted, dayStart + h * 3600000))];

  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Liberation Sans">`);
  out.push(`<rect width="${W}" height="${H}" fill="${PAGE}"/>`);
  out.push(`<text x="${L}" y="30" font-size="22" fill="${INK}">${dayTitle(new Date(dayStart + 12 * 3600000))}</text>`);

  if (weather) {
    for (let h = 0; h <= 24; h += 2) {
      out.push(`<text class="temp" x="${xOf(h)}" y="54" font-size="14" text-anchor="middle" fill="#777">${Math.round(weather.temp[h])}°</text>`);
    }
  }

  out.push(`<rect id="night" x="${xOf(0)}" y="${TOP}" width="${xOf(rise) - xOf(0)}" height="${BOT - TOP}" fill="${NIGHT}"/>`);
  out.push(`<rect id="day" x="${xOf(rise)}" y="${TOP}" width="${xOf(set) - xOf(rise)}" height="${BOT - TOP}" fill="${DAY}"/>`);
  out.push(`<rect id="night" x="${xOf(set)}" y="${TOP}" width="${xOf(24) - xOf(set)}" height="${BOT - TOP}" fill="${NIGHT}"/>`);
  for (let h = 2; h < 24; h += 2) {
    out.push(`<line x1="${xOf(h)}" x2="${xOf(h)}" y1="${TOP}" y2="${BOT}" stroke="#000" stroke-opacity="0.07"/>`);
  }
  for (const [h, t, right] of [
    [rise, sun.sunrise, true],
    [set, sun.sunset, false],
  ] as [number, Date, boolean][]) {
    out.push(`<line x1="${xOf(h)}" x2="${xOf(h)}" y1="${TOP}" y2="${BOT}" stroke="${SUN_LINE}" stroke-dasharray="3 3"/>`);
    out.push(
      `<text x="${xOf(h) + (right ? 6 : -6)}" y="${BOT - 10}" font-size="16" text-anchor="${right ? "start" : "end"}" fill="${SUN_TEXT}">${clock(t)}</text>`,
    );
  }

  if (weather?.cloud) {
    // каждому облачному часу (закрыто не меньше 60% неба) — одно облачко шириной два часа с центром в этом часе;
    // соседние часы дают облачка внахлест, получается сплошное облако при пасмурном дне и куски при переменной облачности
    const cloud = weather.cloud;
    const first = Math.ceil(rise);
    const last = Math.floor(set);
    // облако Elena (картинка из src/cloud.ts): по облачному часу одно с центром в этом часе;
    // переменная облачность (60–84%) — шириной час, облака встык; пасмурно (от 85%) — шириной два часа, облака внахлест
    const hourW = (R - L) / 24;
    let hours: number[] = [];
    const flush = () => {
      if (hours.length === 0) return;
      out.push('<g class="cloud">');
      for (const h of hours) {
        const w = cloud[h] >= CLOUD_OVERCAST ? 2 * hourW : hourW;
        const x = Math.min(xOf(set) - w, Math.max(xOf(rise), xOf(h) - w / 2));
        out.push(
          `<image x="${x.toFixed(1)}" y="${CLOUD_BASE - CLOUD_HEIGHT}" width="${w.toFixed(1)}" height="${CLOUD_HEIGHT}" preserveAspectRatio="none" href="${CLOUD_PNG}"/>`,
        );
      }
      out.push("</g>");
      hours = [];
    };
    for (let h = first; h <= last; h++) {
      if (cloud[h] >= CLOUD_MIN) hours.push(h);
      else flush();
    }
    flush();
  }

  const curve: string[] = [];
  for (let m = 0; m <= 1440; m += 10) curve.push(pt(m / 60).map((v) => v.toFixed(1)).join(","));

  if (weather) {
    // ветер приходит в м/с, шкала в км/ч
    const kmh = weather.wind.map((v) => Math.round(v * 3.6));
    const layers: [string, number[], [number, number, number, number][], string, number][] = [
      ["rain", weather.rain, RAIN_LINES, RAIN_COLOR, 1],
      ["wind", kmh, WIND_LINES, WIND_COLOR, -1],
    ];
    for (const [cls, values, lines, color, side] of layers) {
      for (const [threshold, offset, width, alpha] of lines) {
        let run: string[] = [];
        const flush = () => {
          if (run.length > 1) {
            out.push(
              `<polyline class="${cls}" points="${run.join(" ")}" fill="none" stroke="${color}" stroke-opacity="${alpha}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`,
            );
          }
          run = [];
        };
        for (let i = 0; i <= 1600; i++) {
          const h = (24 * i) / 1600;
          if (at(values, h) > (cls === "wind" ? threshold - 0.5 : threshold)) {
            const [px, py] = pt(h);
            run.push(`${px.toFixed(1)},${(py + side * offset).toFixed(1)}`);
          } else flush();
        }
        flush();
      }
    }
  }
  out.push(`<polyline points="${curve.join(" ")}" fill="none" stroke="${CURVE}" stroke-width="3"/>`);

  for (const e of sorted) {
    const h = hrs(e.time);
    if (dateKey(e.time) !== day) continue;
    const high = e.kind === "HIGH";
    const [px, py] = pt(h);
    const ly = high ? py - 26 : py + 34;
    out.push(
      `<circle class="${high ? "high" : "low"}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2.9" fill="${CURVE}" stroke="#fff" stroke-width="1.4"/>`,
      `<text x="${px.toFixed(1)}" y="${ly.toFixed(1)}" font-size="16" text-anchor="middle" fill="${CURVE}" stroke="${bandAt(h)}" stroke-width="4" paint-order="stroke">${clock(e.time)}</text>`,
    );
  }

  out.push(`<line x1="${L}" x2="${R}" y1="${BOT}" y2="${BOT}" stroke="#888" stroke-width="3"/>`);
  for (let h = 0; h <= 24; h += 2) {
    out.push(`<text x="${xOf(h)}" y="${BOT + 24}" font-size="15" text-anchor="middle" fill="#555">${String(h).padStart(2, "0")}</text>`);
  }
  out.push("</svg>");
  return out.join("\n");
}
