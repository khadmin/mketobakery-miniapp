// សារ ដែល ម្ចាស់ហាង កែ បាន ក្នុង Admin website → ទំព័រ "Bot"
// រក្សាទុក ក្នុង Firestore៖ settings/botMessages
//   {texts: {...}, autoReplies: [{keys, reply}], emojis: [{code, char, id}]}
// {e1} ក្នុង សារ = Emoji Premium (ម្ចាស់ Bot ត្រូវ មាន Telegram Premium) · char = emoji ធម្មតា ជំនួស
// គ្មាន ឬ អាន មិនបាន → ប្រើ សារ ដើម ខាងក្រោម (Bot មិន ឈប់ ដំណើរការ ទេ)
// សារ ដើម ត្រូវ ដូច lib/bot_messages.dart ក្នុង App
import { esc, tg } from "./_tg.js";

export const DEFAULTS = {
  welcome: "សូមស្វាគមន៍មកកាន់ M Bakery 💚\nនំធម្មតា និងនំ Keto គ្មានស្ករ។ ចុចប៊ូតុងខាងក្រោម ដើម្បីមើលនំ និងកុម្ម៉ង់។\n\nមានសំណួរ? ផ្ញើសារមក Chat នេះបាន។",
  welcomeButton: "🛒 កុម្ម៉ង់នំ",
  gotMessage: "✅ ហាងបានទទួលសាររបស់អ្នកហើយ នឹងឆ្លើយឆាប់ៗ។",
  gotReceipt: "✅ ហាងបានទទួលរូបវិក្កយបត្ររបស់អ្នកហើយ។ អរគុណ! 💚",
};

const URL_ = process.env.BOT_TEXTS_URL
  || "https://firestore.googleapis.com/v1/projects/mbakery-305a1/databases/(default)/documents/settings/botMessages";
const TTL = 30000; // កែ ក្នុង Admin → Bot ប្ដូរ តាម ក្នុង ~30 វិនាទី
let cache = { at: 0, data: { texts: {}, autoReplies: [], emojis: [] } };

// ទម្រង់ Firestore REST → តម្លៃ ធម្មតា
function plain(v) {
  if (!v) return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("mapValue" in v) return fields(v.mapValue.fields);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(plain);
  return undefined;
}
function fields(f) {
  return Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, plain(v)]));
}

async function load() {
  if (Date.now() - cache.at < TTL) return cache.data;
  try {
    const r = await fetch(URL_, { signal: AbortSignal.timeout(2500) });
    if (r.status === 404) cache = { at: Date.now(), data: { texts: {}, autoReplies: [], emojis: [] } };
    else if (!r.ok) throw new Error(`HTTP ${r.status}`);
    else {
      const d = fields((await r.json()).fields);
      cache = { at: Date.now(), data: { texts: d.texts || {}, autoReplies: d.autoReplies || [], emojis: d.emojis || [] } };
    }
  } catch (e) {
    console.error("botMessages", String(e));
    cache.at = Date.now(); // ប្រើ សារ ចុងក្រោយ ដែល អាន បាន
  }
  return cache.data;
}

async function rawText(key) {
  const t = (await load()).texts[key];
  return typeof t === "string" && t.trim() ? t.trim() : DEFAULTS[key];
}

const findEmoji = (emojis, code) => (emojis || []).find((x) => x && x.code === code && x.char && /^\d+$/.test(x.id || ""));

// អក្សរ ដែល ម្ចាស់ហាង សរសេរ → HTML សម្រាប់ Telegram ({name} + {e1} Emoji Premium)
export function toHtml(text, vars, emojis) {
  return esc(text).replace(/\{(\w+)\}/g, (m, k) => {
    if (k in vars) return esc(vars[k]);
    const e = findEmoji(emojis, k);
    if (e) return `<tg-emoji emoji-id="${e.id}">${esc(e.char)}</tg-emoji>`;
    return /^e\d+$/.test(k) ? "" : m; // emoji ដែល លុប ហើយ → ទទេ
  });
}

// អក្សរ លើ ប៊ូតុង → {text, icon_custom_emoji_id?} (ប៊ូតុង មាន Emoji Premium បាន តែ ១ នៅ ខាងមុខ)
export function toButton(text, emojis) {
  let icon, char;
  const label = text.replace(/\{(e\d+)\}/g, (m, k) => {
    const e = findEmoji(emojis, k);
    if (!e) return "";
    if (icon) return e.char;
    icon = e.id; char = e.char;
    return "";
  }).trim();
  if (!icon) return { text: label || DEFAULTS.welcomeButton };
  return label ? { text: label, icon_custom_emoji_id: icon } : { text: char };
}

// ផ្ញើ HTML · Telegram មិន ទទួល (ឧ. Premium ផុត កំណត់) → ផ្ញើ ម្ដង ទៀត ដោយ emoji ធម្មតា
async function sendHtml(TOKEN, chatId, html, button) {
  const body = (h, b) => ({
    chat_id: chatId, text: h, parse_mode: "HTML",
    ...(b ? { reply_markup: { inline_keyboard: [[b]] } } : {}),
  });
  try {
    return await tg(TOKEN, "sendMessage", body(html, button));
  } catch (e) {
    if (!html.includes("<tg-emoji") && !(button && button.icon_custom_emoji_id)) throw e;
    console.error("premium emoji", String(e));
    let plainButton;
    if (button) {
      const { icon_custom_emoji_id: _, ...rest } = button;
      plainButton = rest;
    }
    return tg(TOKEN, "sendMessage", body(html.replace(/<\/?tg-emoji[^>]*>/g, ""), plainButton));
  }
}

export async function sendWelcome(TOKEN, chatId, name, url) {
  const { emojis } = await load();
  await sendHtml(TOKEN, chatId, toHtml(await rawText("welcome"), { name }, emojis),
    { ...toButton(await rawText("welcomeButton"), emojis), web_app: { url } });
}

// ឆ្លើយ អតិថិជន៖ ចម្លើយ ស្វ័យប្រវត្តិ តាម ពាក្យ ឬ សារ "ហាង បាន ទទួល"
export async function sendAnswer(TOKEN, chatId, name, { text, isReceipt }) {
  const { emojis, autoReplies } = await load();
  const reply = (text && matchReply(autoReplies, text)) || await rawText(isReceipt ? "gotReceipt" : "gotMessage");
  await sendHtml(TOKEN, chatId, toHtml(reply, { name }, emojis));
}

// ដក zero-width space (អក្សរ ខ្មែរ វាយ ពី ទូរស័ព្ទ ខ្លះ មាន) + អក្សរ តូច
const norm = (s) => String(s || "").normalize("NFC").replace(/[\u200B-\u200D\u2060\uFEFF]/g, "").toLowerCase();

export function matchReply(rules, text) {
  const t = norm(text);
  for (const r of rules || []) {
    if (!r || typeof r.reply !== "string" || !r.reply.trim()) continue;
    for (const raw of String(r.keys || "").split(/[,\n]/)) {
      const k = norm(raw).trim();
      if (k.length < 2) continue;
      // ពាក្យ អង់គ្លេស ត្រូវ ពេញ ពាក្យ ("hi" មិន ត្រូវ នឹង "this") · ខ្មែរ គ្មាន ដកឃ្លា → រក ក្នុង សារ
      const hit = /^[\x20-\x7e]+$/.test(k)
        ? new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(t)
        : t.includes(k);
      if (hit) return r.reply.trim();
    }
  }
  return null;
}
