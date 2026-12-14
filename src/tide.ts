// Приливы и отливы для пляжа Портмарнок (Дублин).
// Источник: Marine Institute (Ирландия), ERDDAP, станция Howth (около 6 км от пляжа).

export const TIDE_URL = "https://erddap.marine.ie/erddap/tabledap/IMI_TidePrediction_HighLow.json";
const STATION = "Howth";
const TZ = "Europe/Dublin";

export type TideEvent = { time: Date; kind: "HIGH" | "LOW" };

type ErddapJson = {
  table: { columnNames: string[]; rows: (string | number | null)[][] };
};

function isoNoMs(d: Date): string {
  return d.toISOString().slice(0, 19) + "Z";
}

// Окно запроса: от вчера до послезавтра (UTC), чтобы точно покрыть сегодняшний день по Дублину.
export function buildUrl(now: Date): string {
  const from = isoNoMs(new Date(now.getTime() - 24 * 3600 * 1000));
  const to = isoNoMs(new Date(now.getTime() + 48 * 3600 * 1000));
  return (
    `${TIDE_URL}?time,tide_time_category,Water_Level_ODMalin` +
    `&stationID=%22${STATION}%22&time%3E=${from}&time%3C=${to}`
  );
}

export function parseTides(json: ErddapJson): TideEvent[] {
  const names = json.table.columnNames;
  const iTime = names.indexOf("time");
  const iKind = names.indexOf("tide_time_category");
  if (iTime < 0 || iKind < 0) throw new Error("Unexpected ERDDAP columns");
  const events: TideEvent[] = [];
  for (const row of json.table.rows) {
    const kind = row[iKind];
    const time = new Date(String(row[iTime]));
    if ((kind === "HIGH" || kind === "LOW") && !Number.isNaN(time.getTime())) {
      events.push({ time, kind });
    }
  }
  return events.sort((a, b) => a.time.getTime() - b.time.getTime());
}

export async function fetchTides(now: Date): Promise<TideEvent[]> {
  const res = await fetch(buildUrl(now));
  if (!res.ok) throw new Error(`ERDDAP HTTP ${res.status}`);
  return parseTides((await res.json()) as ErddapJson);
}

export function dateKey(d: Date): string {
  // en-CA даёт формат ГГГГ-ММ-ДД
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
}

function clock(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function dayTitle(d: Date): string {
  // например "Sat, Nov 21"
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
}

// Широта и долгота пляжа Портмарнок.
const LAT = 53.4247;
const LON = -6.1325;

const RAD = Math.PI / 180;

// Восход и закат солнца в Портмарноке для календарного дня ГГГГ-ММ-ДД (по Дублину).
export function sunTimes(day: string): { sunrise: Date; sunset: Date } {
  const [y, m, d] = day.split("-").map(Number);
  const jd = Date.UTC(y, m - 1, d, 12) / 86400000 + 2440587.5;
  const n = Math.round(jd - 2451545.0);
  const jStar = n - LON / 360;
  const mean = (357.5291 + 0.98560028 * jStar) % 360;
  const center =
    1.9148 * Math.sin(mean * RAD) + 0.02 * Math.sin(2 * mean * RAD) + 0.0003 * Math.sin(3 * mean * RAD);
  const lambda = (mean + center + 180 + 102.9372) % 360;
  const transit =
    2451545.0 + jStar + 0.0053 * Math.sin(mean * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
  const sinDec = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosHour = (Math.sin(-0.833 * RAD) - Math.sin(LAT * RAD) * sinDec) / (Math.cos(LAT * RAD) * cosDec);
  const hour = Math.acos(cosHour) / RAD;
  const toDate = (j: number) => new Date((j - 2440587.5) * 86400000);
  return { sunrise: toDate(transit - hour / 360), sunset: toDate(transit + hour / 360) };
}

// Почасовой прогноз Open-Meteo: вероятность осадков в Портмарноке, время по Дублину.
export const RAIN_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
  "&hourly=precipitation_probability&timezone=Europe%2FDublin&forecast_days=2";

const RAIN_THRESHOLD = 50;

type RainJson = { hourly: { time: string[]; precipitation_probability: (number | null)[] } };

// Дождливые промежутки по дням: ключ ГГГГ-ММ-ДД, значение — строки вида "14:00–16:00".
// Дождливый час — вероятность осадков больше порога; подряд идущие часы объединяются.
export function parseRain(json: RainJson): Map<string, string[]> {
  const { time, precipitation_probability: prob } = json.hourly;
  const byDay = new Map<string, string[]>();
  let start = -1;
  const close = (end: number) => {
    const day = time[start].slice(0, 10);
    const list = byDay.get(day) ?? [];
    list.push(`${time[start].slice(11, 16)}–${String(end + 1).padStart(2, "0")}:00`);
    byDay.set(day, list);
    start = -1;
  };
  for (let i = 0; i < time.length; i++) {
    const rainy = (prob[i] ?? 0) > RAIN_THRESHOLD;
    const sameDay = i > 0 && time[i].slice(0, 10) === time[i - 1].slice(0, 10);
    if (start >= 0 && (!rainy || !sameDay)) close(Number(time[i - 1].slice(11, 13)));
    if (rainy && start < 0) start = i;
  }
  if (start >= 0) close(Number(time[time.length - 1].slice(11, 13)));
  return byDay;
}

// Почасовая погода Open-Meteo для картинки: вероятность осадков, температура, ветер (м/с), время по Дублину, три дня.
export const WEATHER_URL =
  `https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}` +
  "&hourly=precipitation_probability,temperature_2m,wind_speed_10m,cloud_cover&wind_speed_unit=ms&timezone=Europe%2FDublin&forecast_days=3";

type WeatherJson = {
  hourly: {
    time: string[];
    precipitation_probability: (number | null)[];
    temperature_2m: (number | null)[];
    wind_speed_10m: (number | null)[];
    cloud_cover: (number | null)[];
  };
};

export type DayWeather = { rain: number[]; temp: number[]; wind: number[]; cloud: number[] };

// Погода по дням: ключ ГГГГ-ММ-ДД, по 25 значений на часы 0..24 (25-е — следующая полночь, а если ее нет, то последний час).
export function parseWeather(json: WeatherJson): Map<string, DayWeather> {
  const { time, precipitation_probability: rain, temperature_2m: temp, wind_speed_10m: wind, cloud_cover: cloud } = json.hourly;
  const byDay = new Map<string, DayWeather>();
  for (let i = 0; i < time.length; i++) {
    const day = time[i].slice(0, 10);
    const d = byDay.get(day) ?? { rain: new Array(25).fill(0), temp: new Array(25).fill(0), wind: new Array(25).fill(0), cloud: new Array(25).fill(0) };
    const h = Number(time[i].slice(11, 13));
    d.rain[h] = rain[i] ?? 0;
    d.temp[h] = temp[i] ?? 0;
    d.wind[h] = wind[i] ?? 0;
    d.cloud[h] = cloud[i] ?? 0;
    byDay.set(day, d);
  }
  const days = [...byDay.keys()].sort();
  days.forEach((day, i) => {
    const d = byDay.get(day)!;
    const next = byDay.get(days[i + 1]);
    for (const k of ["rain", "temp", "wind", "cloud"] as const) d[k][24] = next ? next[k][0] : d[k][23];
  });
  return byDay;
}

export async function fetchWeather(): Promise<Map<string, DayWeather>> {
  const res = await fetch(WEATHER_URL);
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  return parseWeather((await res.json()) as WeatherJson);
}

export async function fetchRain(): Promise<Map<string, string[]>> {
  const res = await fetch(RAIN_URL);
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  return parseRain((await res.json()) as RainJson);
}

// Момент начала часа HH:00 календарного дня ГГГГ-ММ-ДД по Дублину; в день перевода часов берется первое вхождение.
export function localHourInstant(day: string, hhmm: string): Date {
  const base = Date.parse(`${day}T00:00:00Z`) - 2 * 3600 * 1000;
  for (let i = 0; i < 30; i++) {
    const d = new Date(base + i * 3600 * 1000);
    if (dateKey(d) === day && clock(d) === hhmm) return d;
  }
  throw new Error(`No local time ${hhmm} on ${day}`);
}

// Сегодня и завтра (по времени Ирландии): отлив 💛, прилив 🐟, восход ☀️, закат 🌙, дождь 🌧️, только время.
export function formatTides(events: TideEvent[], now: Date, rain: Map<string, string[]> = new Map()): string {
  const today = dateKey(now);
  const byDay = new Map<string, TideEvent[]>();
  for (const e of events) {
    const key = dateKey(e.time);
    if (key < today) continue;
    const list = byDay.get(key) ?? [];
    list.push(e);
    byDay.set(key, list);
  }
  const days = [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, 2);
  if (days.length === 0) return "Нет данных. Попробуй позже.";
  return days
    .map(([key, list]) => {
      const sun = sunTimes(key);
      const items = [
        ...list.map((e) => ({ at: e.time, text: `${e.kind === "LOW" ? "💛" : "🐟"} ${clock(e.time)}` })),
        { at: sun.sunrise, text: `☀️ ${clock(sun.sunrise)}` },
        { at: sun.sunset, text: `🌙 ${clock(sun.sunset)}` },
        ...(rain.get(key) ?? []).map((period) => ({ at: localHourInstant(key, period.slice(0, 5)), text: `🌧️ ${period}` })),
      ].sort((a, b) => a.at.getTime() - b.at.getTime());
      const lines = items.map((e) => e.text);
      return `${dayTitle(list[0].time)}\n\n${lines.join("\n")}`;
    })
    .join("\n\n");
}
