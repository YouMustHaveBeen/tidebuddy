import { describe, expect, it } from "vitest";
import { buildUrl, formatTides, parseRain, parseWeather, parseTides, sunTimes } from "../src/tide";

// Реальные данные Marine Institute, станция Howth, 21-22 ноября 2026
const sample = {
  table: {
    columnNames: ["time", "tide_time_category", "Water_Level_ODMalin"],
    rows: [
      ["2026-11-21T02:05:00Z", "LOW", -1.392],
      ["2026-11-21T08:40:00Z", "HIGH", 1.292],
      ["2026-11-21T14:20:00Z", "LOW", -1.191],
      ["2026-11-21T20:45:00Z", "HIGH", 1.498],
      ["2026-11-22T02:45:00Z", "LOW", -1.558],
      ["2026-11-22T09:25:00Z", "HIGH", 1.463],
      ["2026-11-22T15:05:00Z", "LOW", -1.407],
      ["2026-11-22T21:30:00Z", "HIGH", 1.637],
    ],
  },
};

describe("tide", () => {
  it("разбирает ответ ERDDAP", () => {
    const events = parseTides(sample);
    expect(events).toHaveLength(8);
    expect(events[1].kind).toBe("HIGH");
  });

  it("показывает сегодня и завтра в нужном формате", () => {
    const now = new Date("2026-11-21T22:30:00Z");
    const text = formatTides(parseTides(sample), now);
    expect(text).toBe(
      [
        "Sat, Nov 21",
        "",
        "💛 02:05",
        "☀️ 08:00",
        "🐟 08:40",
        "💛 14:20",
        "🌙 16:20",
        "🐟 20:45",
        "",
        "Sun, Nov 22",
        "",
        "💛 02:45",
        "☀️ 08:02",
        "🐟 09:25",
        "💛 15:05",
        "🌙 16:19",
        "🐟 21:30",
      ].join("\n"),
    );
  });

  it("не показывает третий день", () => {
    const more = {
      table: {
        columnNames: sample.table.columnNames,
        rows: [...sample.table.rows, ["2026-11-23T03:10:00Z", "LOW", -1.5]],
      },
    };
    const text = formatTides(parseTides(more), new Date("2026-11-21T10:00:00Z"));
    expect(text).not.toContain("Nov 23");
  });

  it("летом переводит время в местное (UTC+1)", () => {
    const summer = {
      table: { columnNames: sample.table.columnNames, rows: [["2026-07-01T08:40:00Z", "HIGH", 1.2]] },
    };
    const text = formatTides(parseTides(summer), new Date("2026-07-01T06:00:00Z"));
    expect(text).toContain("🐟 09:40");
  });

  it("считает восход и закат в Портмарноке, летом со сдвигом на местное время", () => {
    const winter = sunTimes("2026-12-21");
    expect(winter.sunrise.toISOString().slice(0, 16)).toBe("2026-12-21T08:38");
    expect(winter.sunset.toISOString().slice(0, 16)).toBe("2026-12-21T16:06");
    const summer = formatTides(
      parseTides({ table: { columnNames: sample.table.columnNames, rows: [["2026-07-01T08:40:00Z", "HIGH", 1.2]] } }),
      new Date("2026-07-01T06:00:00Z"),
    );
    expect(summer).toContain("☀️ 05:00");
    expect(summer).toContain("🌙 21:56");
  });

  it("объединяет подряд идущие часы с вероятностью дождя больше 50% в промежутки", () => {
    const time = ["2026-11-22T12:00", "2026-11-22T13:00", "2026-11-22T14:00", "2026-11-22T15:00", "2026-11-22T16:00", "2026-11-22T22:00", "2026-11-22T23:00", "2026-11-23T00:00", "2026-11-23T01:00"];
    const precipitation_probability = [50, 51, 90, 60, 50, 70, 80, 80, null];
    const rain = parseRain({ hourly: { time, precipitation_probability } });
    expect(rain.get("2026-11-22")).toEqual(["13:00–16:00", "22:00–24:00"]);
    expect(rain.get("2026-11-23")).toEqual(["00:00–01:00"]);
  });

  it("добавляет дождь среди приливов по порядку времени", () => {
    const rain = new Map([["2026-11-22", ["09:00–10:00"]]]);
    const text = formatTides(parseTides(sample), new Date("2026-11-21T22:30:00Z"), rain);
    const lines = text.split("\n\n").slice(-1)[0].split("\n");
    expect(lines).toEqual(["💛 02:45", "☀️ 08:02", "🌧️ 09:00–10:00", "🐟 09:25", "💛 15:05", "🌙 16:19", "🐟 21:30"]);
  });

  it("в ночь перевода часов сохраняет хронологический порядок", () => {
    const night = {
      table: {
        columnNames: sample.table.columnNames,
        rows: [
          ["2026-10-25T00:30:00Z", "HIGH", 1.2],
          ["2026-10-25T01:15:00Z", "LOW", -1.2],
        ],
      },
    };
    const text = formatTides(parseTides(night), new Date("2026-10-24T20:00:00Z"));
    expect(text.indexOf("🐟 01:30")).toBeLessThan(text.indexOf("💛 01:15"));
  });

  it("строит правильный адрес запроса", () => {
    const url = buildUrl(new Date("2026-11-21T10:00:00Z"));
    expect(url).toContain("stationID=%22Howth%22");
    expect(url).toContain("time%3E=2026-11-20T10:00:00Z");
  });
});

describe("погода по часам", () => {
  it("раскладывает почасовые значения по дням, 25-е значение — следующая полночь", () => {
    const m = parseWeather({
      hourly: {
        time: ["2026-11-21T00:00", "2026-11-21T01:00", "2026-11-22T00:00"],
        precipitation_probability: [10, null, 80],
        temperature_2m: [6.4, 5.5, 3],
        wind_speed_10m: [7, 8, 9],
        cloud_cover: [100, null, 20],
      },
    });
    const d = m.get("2026-11-21")!;
    expect(d.rain[0]).toBe(10);
    expect(d.rain[1]).toBe(0);
    expect(d.temp[1]).toBe(5.5);
    expect(d.wind[24]).toBe(9);
    expect(d.cloud[0]).toBe(100);
    expect(d.cloud[1]).toBe(0);
    expect(d.cloud[24]).toBe(20);
    expect(d.rain).toHaveLength(25);
    const last = m.get("2026-11-22")!;
    expect(last.wind[24]).toBe(last.wind[23]);
  });
});
