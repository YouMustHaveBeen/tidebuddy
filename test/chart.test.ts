import { describe, expect, it } from "vitest";
import { tideChartSvg } from "../src/chart";
import { parseTides, type DayWeather } from "../src/tide";

// Реальные данные Marine Institute, станция Howth, 21-22 ноября 2026
const events = parseTides({
  table: {
    columnNames: ["time", "tide_time_category", "Water_Level_ODMalin"],
    rows: [
      ["2026-11-21T02:05:00Z", "LOW", -1.392],
      ["2026-11-21T08:40:00Z", "HIGH", 1.292],
      ["2026-11-21T14:20:00Z", "LOW", -1.191],
      ["2026-11-21T20:45:00Z", "HIGH", 1.498],
      ["2026-11-22T02:45:00Z", "LOW", -1.558],
      ["2026-11-22T09:25:00Z", "HIGH", 1.463],
    ],
  },
});

const weather = (rain: number): DayWeather => ({
  rain: new Array(25).fill(rain),
  temp: new Array(25).fill(7),
  wind: Array.from({ length: 25 }, (_, h) => h),
  cloud: new Array(25).fill(0),
});

describe("tide chart", () => {
  const svg = tideChartSvg("2026-11-21", events, weather(0));

  it("заголовок — только дата", () => {
    expect(svg).toContain(">Sat, Nov 21<");
  });

  it("время приливов и отливов дня на кривой", () => {
    expect(svg.match(/class="high"/g)).toHaveLength(2);
    expect(svg.match(/class="low"/g)).toHaveLength(2);
    for (const t of ["02:05", "08:40", "14:20", "20:45"]) expect(svg).toContain(`>${t}<`);
    expect(svg).not.toContain(">02:45<");
  });

  it("ночь и день, восход и закат подписаны", () => {
    expect(svg.match(/id="night"/g)).toHaveLength(2);
    expect(svg.match(/id="day"/g)).toHaveLength(1);
    expect(svg).toContain(">08:00<");
    expect(svg).toContain(">16:20<");
  });

  it("температура каждые два часа, цифр ветра нет", () => {
    expect(svg).not.toContain('class="wind"><');
    expect(svg).not.toMatch(/<text class="wind"/);
    expect(svg.match(/class="temp"/g)).toHaveLength(13);
  });

  it("серые линии ветра: до 11 км/ч нет, 12-19 одна, 20-28 две, от 29 три", () => {
    const lines = (ms: number) => {
      const w: DayWeather = { rain: new Array(25).fill(0), temp: new Array(25).fill(7), wind: new Array(25).fill(ms / 3.6), cloud: new Array(25).fill(0) };
      return (tideChartSvg("2026-11-21", events, w).match(/class="wind"/g) ?? []).length;
    };
    expect(lines(11)).toBe(0);
    expect(lines(15)).toBe(1);
    expect(lines(25)).toBe(2);
    expect(lines(35)).toBe(3);
  });

  it("число линий дождя растет с вероятностью, без дождя линий нет", () => {
    const lines = (p: number) => (tideChartSvg("2026-11-21", events, weather(p)).match(/class="rain"/g) ?? []).length;
    expect(lines(0)).toBe(0);
    expect(lines(40)).toBe(1);
    expect(lines(60)).toBe(2);
    expect(lines(90)).toBe(3);
  });

  it("линии рвутся там, где вероятность ниже порога", () => {
    const w = weather(0);
    w.rain = w.rain.map((_, h) => ((h >= 2 && h <= 4) || (h >= 14 && h <= 16) ? 40 : 0));
    expect(tideChartSvg("2026-11-21", events, w).match(/class="rain"/g)).toHaveLength(2);
  });

  it("облако: ясно нет, пасмурно одно сплошное, переменная облачность кусками, ночью нет", () => {
    const clouds = (cloud: number[]) => {
      const w = { ...weather(0), cloud };
      return (tideChartSvg("2026-11-21", events, w).match(/class="cloud"/g) ?? []).length;
    };
    expect(clouds(new Array(25).fill(10))).toBe(0);
    expect(clouds(new Array(25).fill(100))).toBe(1);
    expect(clouds(Array.from({ length: 25 }, (_, h) => ((h >= 9 && h <= 10) || (h >= 14 && h <= 15) ? 90 : 10)))).toBe(2);
    expect(clouds(Array.from({ length: 25 }, (_, h) => (h < 7 || h > 17 ? 100 : 0)))).toBe(0);
  });

  it("без данных о погоде рисуется без ветра, температуры и дождя", () => {
    const bare = tideChartSvg("2026-11-21", events);
    expect(bare).not.toContain('class="wind"');
    expect(bare).not.toContain('class="temp"');
    expect(bare).not.toContain('class="rain"');
    expect(bare).toContain(">08:40<");
  });
});
