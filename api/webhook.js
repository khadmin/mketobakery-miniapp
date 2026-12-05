// POST /api/webhook — Telegram ផ្ញើ សារ ដែល អតិថិជន ផ្ញើ មក Bot មកទីនេះ
//
// • អតិថិជន ផ្ញើ រូប វិក្កយបត្រ KHQR ឬ សារ មក Bot  → Bot បញ្ជូន ចូល Group ហាង
// • បុគ្គលិក ហាង Reply លើ សារ នោះ ក្នុង Group      → Bot ផ្ញើ ចម្លើយ ទៅ អតិថិជន វិញ
// • អតិថិជន ចុច /start                              → Bot ស្វាគមន៍ និង បង្ហាញ ប៊ូតុង កុម្ម៉ង់
// • ហាង Post ក្នុង Channel @mbakeryshop              → Bot បន្ថែម អាសយដ្ឋាន + លេខទូរស័ព្ទ ខាងក្រោម

import { tg, webhookSecret, esc } from "./_tg.js";

const ID_RE = /ID:\s*(\d+)/;

// ហាងថ្មី (Mini App ពិត) — អាចប្ដូរ ដោយ Environment Variable APP_URL នៅ Vercel
const SHOP_URL = process.env.APP_URL || "https://mbakerykh.com";

// សារ ដែល អតិថិជន សរសេរ/ផ្ញើ ពិតប្រាកដ (មិនមែន សារ ប្រព័ន្ធ ដូចជា write_access_allowed
// ដែល Telegram ផ្ញើ ពេល អតិថិជន បើក Mini App លើកដំបូង)
const CONTENT_KEYS = ["text", "photo", "document", "video", "voice", "audio", "sticker",
  "animation", "video_note", "contact", "location", "venue"];
const hasContent = (msg) => CONTENT_KEYS.some((k) => msg[k] !== undefined);

// ===== Channel: បន្ថែម ព័ត៌មាន ហាង ខាងក្រោម Post ដោយ ស្វ័យប្រវត្តិ =====
// Bot ត្រូវ ជា Admin ក្នុង Channel មាន សិទ្ធិ "Edit messages of others"
const CHANNEL = (process.env.CHANNEL_USERNAME || "mbakeryshop").replace(/^@/, "").toLowerCase();
// អក្សរ ខាងក្រោម Post — ប្ដូរ នៅទីនេះ (ឬ ដាក់ Environment Variable SHOP_FOOTER នៅ Vercel)
const SHOP_FOOTER = process.env.SHOP_FOOTER || [
  "📞098888222",
  "📞089360036",
  "🛒តេលេក្រាមកម្ម៉ង https://t.me/mketobakerybot?startapp",
  "🛒គ្រុបអីវ៉ាន់ថ្មីៗ https://t.me/mbakeryshop",
  "🏠ផ្លូវ105B លំនៅដ្ឋាន អិល បឹងត្របែក២ ខណ្ឌចំការមន ជិតផ្សារបឹងត្របែក",
  "📍ផែនទីហាង https://www.google.com/maps?q=11.5371472,104.919696",
  "🛵ភ្នំពេញប្រើ Grab និង 🚚 ផ្ញើជូន24 ខេត្តក្រុង",
].join("\n");
const FOOTER_MARK = "━━━━━━━━━━";
const SKIP_TAG = "#noinfo";

// Emoji Premium (មានចលនា) សម្រាប់ footer — ID តាម លំដាប់ emoji ក្នុង footer (ពីលើ ចុះក្រោម)
// យក ID ដោយ ផ្ញើ /emojiid + footer (មាន emoji Premium) ទៅ Bot ក្នុង Chat ឯកជន
const FOOTER_EMOJI_IDS = [
  "5213179235996294999", // 📞
  "5213179235996294999", // 📞
  "5312361253610475399", // 🛒 តេលេក្រាមកម្ម៉ង
  "5400090058030075645", // 🛒 គ្រុបអីវ៉ាន់ថ្មីៗ
  "5416041192905265756", // 🏠
  "5391032818111363540", // 📍
  // 🛵 🚚 — Emoji ធម្មតា
];
const EMOJI_RE = /\p{Extended_Pictographic}\uFE0F?/gu;

function channelFooter() {
  return `${FOOTER_MARK}\n${SHOP_FOOTER}`;
}

// បង្កើត custom_emoji entities សម្រាប់ footer (offset គិតជា UTF-16 = String.length ក្នុង JS)
function footerEntities(base) {
  const footer = channelFooter();
  const out = [];
  let k = 0;
  for (const m of footer.matchAll(EMOJI_RE)) {
    const id = FOOTER_EMOJI_IDS[k++];
    if (id) out.push({ type: "custom_emoji", offset: base + m.index, length: m[0].length, custom_emoji_id: String(id) });
  }
  return out;
}

// /emojiid 📞🛒 → Bot ប្រាប់ ID នៃ emoji Premium នីមួយៗ (ចម្លង អក្សរ នេះ ទៅ អ្នកសរសេរកូដ)
async function replyEmojiIds(TOKEN, msg) {
  const text = msg.text || "";
  const lines = (msg.entities || [])
    .filter((e) => e.type === "custom_emoji")
    .map((e) => `${text.substr(e.offset, e.length)} = ${e.custom_emoji_id}`);
  await tg(TOKEN, "sendMessage", {
    chat_id: msg.chat.id,
    text: lines.length ? `Emoji Premium ID:\n${lines.join("\n")}` : "មិនឃើញ Emoji Premium ទេ។ សូមវាយ /emojiid រួច ដាក់ Emoji Premium នៅ ពីក្រោយ។",
  });
}

async function handleChannelPost(TOKEN, post) {
  const uname = (post.chat.username || "").toLowerCase();
  if (uname !== CHANNEL) return;

  const isText = typeof post.text === "string";
  const body = isText ? post.text : post.caption || "";
  if (body.includes(SKIP_TAG) || body.includes(FOOTER_MARK)) return;
  // Album (រូប ច្រើន) — បន្ថែម តែ លើ រូប ដែល មាន អក្សរ ប៉ុណ្ណោះ
  if (post.media_group_id && !post.caption) return;

  const canCaption = ["photo", "video", "document", "animation", "audio"].some((k) => post[k]);
  if (!isText && !canCaption) return; // Sticker, Poll ... មិនអាច មាន អក្សរ

  const footer = channelFooter();
  const prefix = body ? `${body}\n\n` : "";
  const next = prefix + footer;
  const extra = footerEntities(prefix.length);
  if (next.length > (isText ? 4096 : 1024)) return; // វែង ពេក — មិន កាត់ អក្សរ របស់ ហាង

  // រក្សា អក្សរ ដិត / Emoji Premium ដើម (entities) — footer នៅ ខាងចុង ដូច្នេះ ទីតាំង មិន ប្ដូរ
  if (isText) {
    await tg(TOKEN, "editMessageText", {
      chat_id: post.chat.id, message_id: post.message_id, text: next,
      entities: [...(post.entities || []), ...extra], link_preview_options: { is_disabled: true },
    });
  } else {
    await tg(TOKEN, "editMessageCaption", {
      chat_id: post.chat.id, message_id: post.message_id, caption: next,
      caption_entities: [...(post.caption_entities || []), ...extra],
      show_caption_above_media: post.show_caption_above_media || undefined,
    });
  }
}

function customerHeader(from) {
  const name = [from.first_name, from.last_name].filter(Boolean).join(" ") || "អតិថិជន";
  const user = from.username ? ` @${esc(from.username)}` : "";
  return `📩 <b>សារ ពី អតិថិជន</b>\n👤 ${esc(name)}${user}\nID: ${from.id}\n<i>↩️ Reply លើ សារនេះ ដើម្បី ឆ្លើយ ទៅ អតិថិជន</i>`;
}

async function handlePrivate(TOKEN, SHOP, msg) {
  const from = msg.from || {};
  const chatId = msg.chat.id;

  if (msg.text && msg.text.startsWith("/emojiid")) {
    await replyEmojiIds(TOKEN, msg);
    return;
  }

  if (msg.text && msg.text.startsWith("/start")) {
    await tg(TOKEN, "sendMessage", {
      chat_id: chatId,
      text: "សូមស្វាគមន៍ មកកាន់ M Bakery 💚\nនំ ធម្មតា និង នំ Keto គ្មាន ស្ករ។ ចុច ប៊ូតុង ខាងក្រោម ដើម្បី មើល នំ និង កុម្ម៉ង់។\n\nមាន សំណួរ? ផ្ញើ សារ មក Chat នេះ បាន។",
      reply_markup: { inline_keyboard: [[{ text: "🛒 កុម្ម៉ង់នំ", web_app: { url: SHOP_URL } }]] },
    });
    return;
  }

  // សារ ប្រព័ន្ធ (បើក Mini App លើកដំបូង ។ល។) → មិន បញ្ជូន ទៅ Group (កុំ ឲ្យ មាន សារ ទទេ)
  if (!hasContent(msg)) return;

  const header = customerHeader(from);
  if (msg.text) {
    await tg(TOKEN, "sendMessage", { chat_id: SHOP, text: `${header}\n\n💬 ${esc(msg.text)}`, parse_mode: "HTML" });
  } else {
    // រូប ឯកសារ វីដេអូ ... — ចម្លង ទៅ Group ជាមួយ ព័ត៌មាន អតិថិជន
    const caption = header + (msg.caption ? `\n\n💬 ${esc(msg.caption)}` : "");
    try {
      await tg(TOKEN, "copyMessage", { chat_id: SHOP, from_chat_id: chatId, message_id: msg.message_id, caption, parse_mode: "HTML" });
    } catch {
      // Sticker / សំឡេង មួយចំនួន មិនអាច មាន caption — ផ្ញើ ព័ត៌មាន ដាច់ដោយឡែក
      await tg(TOKEN, "sendMessage", { chat_id: SHOP, text: header, parse_mode: "HTML" });
      await tg(TOKEN, "copyMessage", { chat_id: SHOP, from_chat_id: chatId, message_id: msg.message_id });
    }
  }

  const isReceipt = msg.photo || msg.document;
  await tg(TOKEN, "sendMessage", {
    chat_id: chatId,
    text: isReceipt ? "✅ ហាង បាន ទទួល រូប វិក្កយបត្រ របស់អ្នក ហើយ។ អរគុណ! 💚" : "✅ ហាង បាន ទទួល សារ របស់អ្នក ហើយ នឹង ឆ្លើយ ឆាប់ៗ។",
  }).catch(() => {});
}

async function handleShopReply(TOKEN, msg) {
  const replied = msg.reply_to_message;
  if (!replied || !replied.from || !replied.from.is_bot) return;
  const m = ID_RE.exec(replied.text || replied.caption || "");
  if (!m) return;
  const customerId = Number(m[1]);
  try {
    await tg(TOKEN, "copyMessage", { chat_id: customerId, from_chat_id: msg.chat.id, message_id: msg.message_id });
    await tg(TOKEN, "sendMessage", { chat_id: msg.chat.id, text: "✓ បាន ផ្ញើ ទៅ អតិថិជន", reply_parameters: { message_id: msg.message_id } });
  } catch (e) {
    await tg(TOKEN, "sendMessage", {
      chat_id: msg.chat.id,
      text: "⚠️ ផ្ញើ ទៅ អតិថិជន មិនបាន (ប្រហែល អតិថិជន មិនទាន់ ចុច START ក្នុង Bot)",
      reply_parameters: { message_id: msg.message_id },
    }).catch(() => {});
  }
}

export default async function handler(req, res) {
  const TOKEN = process.env.BOT_TOKEN;
  const SHOP = process.env.SHOP_CHAT_ID;
  if (req.method !== "POST") return res.status(200).send("Webhook OK");
  if (!TOKEN || !SHOP) return res.status(200).json({ ok: false });

  if (req.headers["x-telegram-bot-api-secret-token"] !== webhookSecret(TOKEN)) {
    return res.status(401).json({ ok: false });
  }

  const update = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const msg = update.message;

  try {
    if (update.channel_post && update.channel_post.chat) await handleChannelPost(TOKEN, update.channel_post);
    if (msg && msg.chat) {
      if (msg.chat.type === "private") await handlePrivate(TOKEN, SHOP, msg);
      else if (String(msg.chat.id) === String(SHOP)) await handleShopReply(TOKEN, msg);
    }
  } catch (e) {
    console.error(e);
  }
  // ឆ្លើយ 200 ជានិច្ច ដើម្បី កុំ ឲ្យ Telegram ផ្ញើ ម្ដងហើយម្ដងទៀត
  return res.status(200).json({ ok: true });
}
