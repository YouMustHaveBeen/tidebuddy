import { tideChartSvg } from "./chart";
import { dateKey, fetchTides, fetchWeather, type DayWeather } from "./tide";

export interface Env {
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  ALLOWED_IDS: string;
}

type Message = { chat: { id: number; type: string }; from?: { id: number }; text?: string };

type Update = { message?: Message };

async function tg(env: Env, method: string, body: unknown): Promise<Response> {
  return fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function sendPhoto(env: Env, chatId: number, png: Uint8Array): Promise<void> {
  const form = new FormData();
  form.set("chat_id", String(chatId));
  form.set("photo", new Blob([png], { type: "image/png" }), "tide.png");
  await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendPhoto`, { method: "POST", body: form });
}

async function sendMessage(env: Env, chatId: number, text: string): Promise<void> {
  await tg(env, "sendMessage", { chat_id: chatId, text });
}

// Бот отвечает только пользователям из ALLOWED_IDS (Telegram ID через запятую).
function isAllowed(env: Env, userId: number | undefined): boolean {
  if (userId === undefined || !env.ALLOWED_IDS) return false;
  return env.ALLOWED_IDS.split(",").map((s) => s.trim()).includes(String(userId));
}

async function handleMessage(env: Env, msg: Message): Promise<void> {
  if (!msg.text) return;
  const now = new Date();
  // "/tide_today" и "/tide_today@имя_бота" - одна и та же команда
  const command = msg.text.trim().split(/\s+/)[0].split("@")[0].toLowerCase();

  if (command === "/tide_today" || command === "/tide_tomorrow") {
    try {
      const day = dateKey(new Date(now.getTime() + (command === "/tide_tomorrow" ? 24 * 3600 * 1000 : 0)));
      const [events, weather] = await Promise.all([
        fetchTides(now),
        fetchWeather().catch((err) => {
          console.error("weather failed", err);
          return new Map<string, DayWeather>();
        }),
      ]);
      if (!events.some((e) => dateKey(e.time) === day)) {
        await sendMessage(env, msg.chat.id, "Нет данных. Попробуй позже.");
        return;
      }
      // render.ts подключается здесь, а не сверху: ему нужны wasm и шрифт, которых нет в тестах
      const { svgToPng } = await import("./render");
      await sendPhoto(env, msg.chat.id, await svgToPng(tideChartSvg(day, events, weather.get(day))));
    } catch (err) {
      console.error("tide failed", err);
      await sendMessage(env, msg.chat.id, "Не получилось получить данные о приливах. Попробуй чуть позже.");
    }
  }
}

async function handleUpdate(env: Env, update: Update): Promise<void> {
  const msg = update.message;
  if (!msg || msg.chat.type !== "private" || !isAllowed(env, msg.from?.id)) return;
  try {
    await handleMessage(env, msg);
  } catch (err) {
    console.error("update failed", err);
  }
}

// Одноразовая настройка: открыть в браузере https://<адрес воркера>/setup?key=<WEBHOOK_SECRET>
// Ставит webhook, список команд и кнопку "Menu" в строке ввода.
async function setup(env: Env, origin: string): Promise<Response> {
  const results = {
    webhook: await (
      await tg(env, "setWebhook", {
        url: `${origin}/webhook`,
        secret_token: env.WEBHOOK_SECRET,
        allowed_updates: ["message"],
      })
    ).json(),
    commands: await (
      await tg(env, "setMyCommands", {
        commands: [
          { command: "tide_today", description: "Tide today" },
          { command: "tide_tomorrow", description: "Tide tomorrow" },
        ],
      })
    ).json(),
    menuButton: await (await tg(env, "setChatMenuButton", { menu_button: { type: "commands" } })).json(),
  };
  return new Response(JSON.stringify(results, null, 2), {
    headers: { "content-type": "application/json" },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/setup") {
      if (!env.WEBHOOK_SECRET || url.searchParams.get("key") !== env.WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      return setup(env, url.origin);
    }

    if (url.pathname === "/webhook" && request.method === "POST") {
      if (request.headers.get("x-telegram-bot-api-secret-token") !== env.WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      const update = (await request.json()) as Update;
      ctx.waitUntil(handleUpdate(env, update));
      return new Response("ok");
    }

    return new Response("tidebuddy");
  },
};
