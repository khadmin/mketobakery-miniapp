// POST /api/webhook — Telegram ផ្ញើ សារ ដែល អតិថិជន ផ្ញើ មក Bot មកទីនេះ
//
// • អតិថិជន ផ្ញើ រូប វិក្កយបត្រ KHQR ឬ សារ មក Bot  → Bot បញ្ជូន ចូល Group ហាង
// • បុគ្គលិក ហាង Reply លើ សារ នោះ ក្នុង Group      → Bot ផ្ញើ ចម្លើយ ទៅ អតិថិជន វិញ
// • អតិថិជន ចុច /start                              → Bot ស្វាគមន៍ និង បង្ហាញ ប៊ូតុង កុម្ម៉ង់
// • ហាង Post ក្នុង Channel @mbakeryshop              → ប៊ូតុង "ទិញឥឡូវនេះ" + /info → ព័ត៌មានហាង
// • ម្ចាស់ហាង ផ្ញើ រូប/អក្សរ មក Bot                    → គំរូ + ប៊ូតុង Post ទៅ Channel (Emoji Premium)

import { tg, webhookSecret, orderActionSign, esc } from "./_tg.js";
import { sendAnswer, sendWelcome } from "./_texts.js";

const ID_RE = /ID:\s*(\d+)/;

// ហាងថ្មី (Mini App ពិត) — អាចប្ដូរ ដោយ Environment Variable APP_URL នៅ Vercel
const SHOP_URL = process.env.APP_URL || "https://mbakerykh.com";

// សារ ដែល អតិថិជន សរសេរ/ផ្ញើ ពិតប្រាកដ (មិនមែន សារ ប្រព័ន្ធ ដូចជា write_access_allowed
// ដែល Telegram ផ្ញើ ពេល អតិថិជន បើក Mini App លើកដំបូង)
const CONTENT_KEYS = ["text", "photo", "document", "video", "voice", "audio", "sticker",
  "animation", "video_note", "contact", "location", "venue"];
const hasContent = (msg) => CONTENT_KEYS.some((k) => msg[k] !== undefined);
// ប្រភេទ សារ ដែល គ្មាន caption (ដាក់ ឈ្មោះ អតិថិជន ជាមួយ មិនបាន)
const NO_CAPTION_KEYS = ["sticker", "video_note", "location", "venue", "contact", "dice"];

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

// ប្ដូរ /info ក្នុង អក្សរ ទៅជា footer (កែ ទីតាំង entities ឲ្យ ត្រូវ)
// append=true: បើ គ្មាន /info ដាក់ footer ខាងចុង; append=false: គ្មាន /info → null
const INFO_RE = /\/info\b/i;
function insertInfo(body, entities, append) {
  body = body || "";
  const ents = entities || [];
  const idx = body.search(INFO_RE);
  if (idx === -1) {
    if (!append) return null;
    const prefix = body ? `${body}\n\n` : "";
    return { text: prefix + channelFooter(), entities: [...ents, ...footerEntities(prefix.length)] };
  }
  const end = idx + 5;
  const lead = idx > 0 && body[idx - 1] !== "\n" ? "\n" : "";
  const ins = lead + channelFooter();
  const delta = ins.length - 5;
  const out = [];
  for (const e of ents) {
    const eEnd = e.offset + e.length;
    if (eEnd <= idx) out.push(e);
    else if (e.offset >= end) out.push({ ...e, offset: e.offset + delta });
    else if (e.offset < idx && eEnd > end) out.push({ ...e, length: e.length + delta });
    // entity ដែល ជាន់ /info (ឧ. bot_command) → លុប ចោល
  }
  return {
    text: body.slice(0, idx) + ins + body.slice(end),
    entities: [...out, ...footerEntities(idx + lead.length)].sort((a, b) => a.offset - b.offset),
  };
}

// ប៊ូតុង ក្រោម Post ក្នុង Channel → បើក Mini App (Channel ប្រើ web_app មិនបាន ត្រូវ ប្រើ Link t.me/...?startapp)
const BUY_TEXT = "ទិញឥឡូវនេះ 🛒";
const BUY_URL = "https://t.me/mketobakerybot?startapp";
const BUY_BUTTON = { inline_keyboard: [[{ text: BUY_TEXT, url: BUY_URL }]] };
const NOBTN_TAG = "#nobtn";

async function handleChannelPost(TOKEN, post) {
  const uname = (post.chat.username || "").toLowerCase();
  if (uname !== CHANNEL) return;

  const isText = typeof post.text === "string";
  const body = isText ? post.text : post.caption || "";
  const canCaption = ["photo", "video", "document", "animation", "audio"].some((k) => post[k]);
  // Telegram មិន អនុញ្ញាត ប៊ូតុង លើ Album (រូប ច្រើន) ទេ
  const markup = post.media_group_id || body.includes(NOBTN_TAG) ? undefined : BUY_BUTTON;

  // /info → ប្ដូរ ទៅជា ព័ត៌មានហាង (Emoji ក្លាយ ជា ធម្មតា ព្រោះ Bot កែ អក្សរ)
  const r = (isText || canCaption) && !body.includes(SKIP_TAG)
    ? insertInfo(body, isText ? post.entities : post.caption_entities, false) : null;
  if (r && r.text.length <= (isText ? 4096 : 1024)) {
    if (isText) {
      await tg(TOKEN, "editMessageText", {
        chat_id: post.chat.id, message_id: post.message_id, text: r.text,
        entities: r.entities, link_preview_options: { is_disabled: true }, reply_markup: markup,
      });
    } else {
      await tg(TOKEN, "editMessageCaption", {
        chat_id: post.chat.id, message_id: post.message_id, caption: r.text,
        caption_entities: r.entities, reply_markup: markup,
        show_caption_above_media: post.show_caption_above_media || undefined,
      });
    }
    return;
  }

  // គ្មាន /info → បន្ថែម តែ ប៊ូតុង (មិន ប៉ះ អក្សរ → Emoji Premium នៅ ដដែល)
  if (markup) {
    await tg(TOKEN, "editMessageReplyMarkup", { chat_id: post.chat.id, message_id: post.message_id, reply_markup: markup });
  }
}

// ===== ម្ចាស់ហាង Post ទៅ Channel តាម Bot (រក្សា Emoji Premium) =====
// ម្ចាស់ផ្ញើ រូប/Album/អក្សរ ទៅ Bot → Bot បង្ហាញ គំរូ (មាន footer) + ប៊ូតុង Post
// ID Telegram របស់ម្ចាស់ (មិនមែន លេខសម្ងាត់) — បន្ថែម បាន ដោយ OWNER_IDS នៅ Vercel (ចុច /myid ដើម្បី ដឹង ID)
const OWNER_IDS = (process.env.OWNER_IDS || "7580489624").split(",").map((x) => x.trim()).filter(Boolean);
const isOwner = (id) => OWNER_IDS.includes(String(id));
const CHANNEL_CHAT = "@" + CHANNEL;
const CAPTION_MAX = 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withFooter(body, entities) {
  return insertInfo(body, entities, true);
}

// យក រូប ទាំងអស់ ក្នុង Album (Telegram មិនផ្ញើ មកជាមួយគ្នា) — ប្រើ forwardMessage រួច លុប ចោល ភ្លាម
async function collectAlbum(TOKEN, chatId, msg) {
  const items = [msg];
  const grab = async (id) => {
    try {
      const f = await tg(TOKEN, "forwardMessage", { chat_id: chatId, from_chat_id: chatId, message_id: id, disable_notification: true });
      tg(TOKEN, "deleteMessage", { chat_id: chatId, message_id: f.message_id }).catch(() => {});
      // forward ម្ដង មួយ បាត់ media_group_id — ប្រើ ម៉ោង ផ្ញើ ដើម (Album មាន ម៉ោង ដូចគ្នា)
      const sameAlbum = f.forward_origin && f.forward_origin.date === msg.date && mediaOf(f);
      return sameAlbum ? { ...f, message_id: id } : null;
    } catch { return null; }
  };
  for (let id = msg.message_id - 1; id >= msg.message_id - 9; id--) { const m = await grab(id); if (!m) break; items.unshift(m); }
  for (let id = msg.message_id + 1; id <= msg.message_id + 9 && items.length < 10; id++) { const m = await grab(id); if (!m) break; items.push(m); }
  return items;
}

function mediaOf(m) {
  if (m.photo) return { type: "photo", media: m.photo[m.photo.length - 1].file_id };
  if (m.video) return { type: "video", media: m.video.file_id };
  if (m.document) return { type: "document", media: m.document.file_id };
  if (m.audio) return { type: "audio", media: m.audio.file_id };
  return null;
}

async function sendPostButtons(TOKEN, chatId, firstId, count) {
  await tg(TOKEN, "sendMessage", {
    chat_id: chatId,
    text: "☝️ គំរូ Post ខាងលើ។ ចុច ↪️ ដើម្បី Forward ទៅ Channel M Bakery Shop (រក្សា Emoji Premium)",
    reply_markup: { inline_keyboard: [[
      { text: "↪️ Forward ទៅ Channel", callback_data: `post:${firstId}:${count}` },
      { text: "❌ បោះបង់", callback_data: `cancel:${firstId}:${count}` },
    ]] },
  });
}

async function handleOwnerPost(TOKEN, msg) {
  const chatId = msg.chat.id;
  // Album: តែ រូប ដែល មាន អក្សរ ប៉ុណ្ណោះ ជា អ្នក ដឹកនាំ (រូប ផ្សេង រំលង)
  if (msg.media_group_id) {
    if (!msg.caption) return;
    await sleep(1200);
    const items = await collectAlbum(TOKEN, chatId, msg);
    const cap = withFooter(msg.caption, msg.caption_entities);
    if (cap.text.length > CAPTION_MAX) return tooLong(TOKEN, chatId);
    const media = items.map(mediaOf).filter(Boolean);
    const first = media.findIndex((_, i) => items[i].message_id === msg.message_id);
    const k = first >= 0 ? first : 0;
    media[k] = { ...media[k], caption: cap.text, caption_entities: cap.entities };
    const sent = await tg(TOKEN, "sendMediaGroup", { chat_id: chatId, media });
    return sendPostButtons(TOKEN, chatId, sent[0].message_id, sent.length);
  }
  if (typeof msg.text === "string") {
    const t = withFooter(msg.text, msg.entities);
    if (t.text.length > 4096) return tooLong(TOKEN, chatId);
    const sent = await tg(TOKEN, "sendMessage", { chat_id: chatId, text: t.text, entities: t.entities, link_preview_options: { is_disabled: true } });
    return sendPostButtons(TOKEN, chatId, sent.message_id, 1);
  }
  if (mediaOf(msg) || msg.animation) {
    const cap = withFooter(msg.caption || "", msg.caption_entities);
    if (cap.text.length > CAPTION_MAX) return tooLong(TOKEN, chatId);
    const sent = await tg(TOKEN, "copyMessage", { chat_id: chatId, from_chat_id: chatId, message_id: msg.message_id, caption: cap.text, caption_entities: cap.entities });
    return sendPostButtons(TOKEN, chatId, sent.message_id, 1);
  }
  await tg(TOKEN, "sendMessage", { chat_id: chatId, text: "ប្រភេទ សារ នេះ Post តាម Bot មិនបាន ទេ (ផ្ញើ រូប វីដេអូ ឬ អក្សរ)។" });
}

async function tooLong(TOKEN, chatId) {
  await tg(TOKEN, "sendMessage", { chat_id: chatId, text: `⚠️ អក្សរ វែង ពេក។ រួម ជាមួយ footer ត្រូវ តិច ជាង ${CAPTION_MAX} តួ (សម្រាប់ រូប)។ សូម កាត់ អក្សរ ខ្លះ។` });
}

// អាន សារ គំរូ (forward រួច លុប) ហើយ ផ្ញើ ផ្ទាល់ ទៅ Channel ដោយ Bot (មិនមែន copy) ដើម្បី រក្សា Emoji Premium
async function readMessage(TOKEN, chatId, id) {
  const f = await tg(TOKEN, "forwardMessage", { chat_id: chatId, from_chat_id: chatId, message_id: id, disable_notification: true });
  tg(TOKEN, "deleteMessage", { chat_id: chatId, message_id: f.message_id }).catch(() => {});
  return f;
}

async function publishDirect(TOKEN, chatId, ids) {
  const msgs = [];
  for (const id of ids) msgs.push(await readMessage(TOKEN, chatId, id));
  const to = CHANNEL_CHAT;
  if (msgs.length === 1 && typeof msgs[0].text === "string") {
    const m = msgs[0];
    return tg(TOKEN, "sendMessage", { chat_id: to, text: m.text, entities: m.entities || [], link_preview_options: { is_disabled: true } });
  }
  const media = msgs.map((m) => {
    const x = mediaOf(m) || (m.animation ? { type: "animation", media: m.animation.file_id } : null);
    if (x && m.caption) Object.assign(x, { caption: m.caption, caption_entities: m.caption_entities || [] });
    return x;
  }).filter(Boolean);
  if (media.length === 1) {
    const x = media[0];
    const method = { photo: "sendPhoto", video: "sendVideo", document: "sendDocument", audio: "sendAudio", animation: "sendAnimation" }[x.type];
    return tg(TOKEN, method, { chat_id: to, [x.type]: x.media, caption: x.caption, caption_entities: x.caption_entities });
  }
  return tg(TOKEN, "sendMediaGroup", { chat_id: to, media });
}

// ===== ប៊ូតុង ក្រោម សារ Order ក្នុង Group ហាង =====
// callback_data = "ord:<ស្ថានភាព>:<orderId>" → ផ្ញើ ទៅ Firebase (ប្ដូរ ស្ថានភាព + ប្រាប់ អតិថិជន + ប្ដូរ ប៊ូតុង)
const ORDER_ACTION_URL = process.env.ORDER_ACTION_URL
  || "https://asia-southeast1-mbakery-305a1.cloudfunctions.net/tgOrderAction";

async function handleOrderButton(TOKEN, SHOP, cq) {
  const [, status, orderId] = String(cq.data).split(":");
  let text = "⚠️ មិន ទាន់ ដឹង លទ្ធផល។ សូម មើល ប៊ូតុង ក្រោម សារ ឬ Admin";
  let ok = false;
  // តែ អ្នក ក្នុង Group ហាង ប៉ុណ្ណោះ
  if (!cq.message || String(cq.message.chat.id) !== String(SHOP)) {
    return tg(TOKEN, "answerCallbackQuery", { callback_query_id: cq.id });
  }
  try {
    const body = JSON.stringify({
      ts: Date.now(), chatId: cq.message.chat.id, orderId, status,
      userId: cq.from.id, userName: cq.from.first_name || cq.from.username || "",
    });
    const r = await fetch(ORDER_ACTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-mb-sign": orderActionSign(TOKEN, body) },
      body,
      signal: AbortSignal.timeout(9000),
    });
    const d = await r.json().catch(() => ({}));
    ok = d.ok === true;
    if (d.text) text = d.text;
    else console.error("tgOrderAction", r.status);
  } catch (e) {
    console.error("tgOrderAction", e);
  }
  // ជោគជ័យ = សារ ខ្លី ខាងលើ · បរាជ័យ = ផ្ទាំង ត្រូវ ចុច OK
  return tg(TOKEN, "answerCallbackQuery", { callback_query_id: cq.id, text: text.slice(0, 190), show_alert: !ok });
}

async function handleCallback(TOKEN, SHOP, cq) {
  if (String(cq.data || "").startsWith("ord:")) return handleOrderButton(TOKEN, SHOP, cq);
  const [action, a, b] = String(cq.data || "").split(":");
  const chatId = cq.message && cq.message.chat.id;
  if (!isOwner(cq.from.id) || !chatId || !["post", "cancel"].includes(action)) {
    return tg(TOKEN, "answerCallbackQuery", { callback_query_id: cq.id });
  }
  const ids = Array.from({ length: Number(b) || 1 }, (_, i) => Number(a) + i);
  if (action === "cancel") {
    await tg(TOKEN, "deleteMessages", { chat_id: chatId, message_ids: [...ids, cq.message.message_id] }).catch(() => {});
    return tg(TOKEN, "answerCallbackQuery", { callback_query_id: cq.id, text: "បាន បោះបង់" });
  }
  try {
    // Forward រក្សា Emoji Premium (Bot ផ្ញើ ឬ copy ទៅ Channel → Emoji ក្លាយ ជា ធម្មតា)
    await tg(TOKEN, "forwardMessages", { chat_id: CHANNEL_CHAT, from_chat_id: chatId, message_ids: ids });
    await tg(TOKEN, "editMessageText", { chat_id: chatId, message_id: cq.message.message_id, text: "✅ បាន Forward ទៅ Channel M Bakery Shop ហើយ" });
    await tg(TOKEN, "answerCallbackQuery", { callback_query_id: cq.id, text: "✅ Forward រួច" });
  } catch (e) {
    await tg(TOKEN, "answerCallbackQuery", { callback_query_id: cq.id, text: "❌ Post មិនបាន", show_alert: true });
    await tg(TOKEN, "sendMessage", { chat_id: chatId, text: `❌ Post មិនបាន: ${String(e.message).slice(0, 300)}` });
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

  if (msg.text && msg.text.startsWith("/myid")) {
    await tg(TOKEN, "sendMessage", { chat_id: chatId, text: `ID Telegram របស់អ្នក: ${from.id}` });
    return;
  }

  // ម្ចាស់ហាង → Post ទៅ Channel (មិន បញ្ជូន ទៅ Group ជា សារ អតិថិជន)
  if (isOwner(from.id) && !(msg.text && msg.text.startsWith("/"))) {
    if (!hasContent(msg)) return;
    await handleOwnerPost(TOKEN, msg);
    return;
  }

  if (msg.text && msg.text.startsWith("/start")) {
    await sendWelcome(TOKEN, chatId, from.first_name || "", SHOP_URL);
    return;
  }

  // សារ ប្រព័ន្ធ (បើក Mini App លើកដំបូង ។ល។) → មិន បញ្ជូន ទៅ Group (កុំ ឲ្យ មាន សារ ទទេ)
  if (!hasContent(msg)) return;
  // អតិថិជន ចុច "ប្រើលេខ Telegram" ពេលទូទាត់ ក្នុង Mini App → Telegram ផ្ញើ Contact ខ្លួនឯង មក Bot
  // (មិនមែន សារ ពី អតិថិជន ទេ) → កុំ បញ្ជូន ទៅ Group
  if (msg.contact && msg.contact.user_id === from.id) return;

  const header = customerHeader(from);
  if (msg.text) {
    await tg(TOKEN, "sendMessage", { chat_id: SHOP, text: `${header}\n\n💬 ${esc(msg.text)}`, parse_mode: "HTML" });
  } else if (NO_CAPTION_KEYS.some((k) => msg[k] !== undefined)) {
    // Sticker / វីដេអូរង្វង់ / ទីតាំង / Contact — Telegram មិនអនុញ្ញាត caption
    // (copyMessage មិនបង្ហាញ error ទេ គ្រាន់តែបោះ caption ចោល → មើលទៅដូចជា Bot ផ្ញើ)
    // → ផ្ញើ ព័ត៌មាន អតិថិជន មុន រួច ចម្លង សារ ជា Reply លើ ព័ត៌មាន នោះ
    const info = await tg(TOKEN, "sendMessage", { chat_id: SHOP, text: header, parse_mode: "HTML" });
    await tg(TOKEN, "copyMessage", {
      chat_id: SHOP, from_chat_id: chatId, message_id: msg.message_id,
      reply_parameters: { message_id: info.message_id, allow_sending_without_reply: true },
    });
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

  // ឆ្លើយ ទៅ អតិថិជន៖ ចម្លើយ ស្វ័យប្រវត្តិ តាម ពាក្យ (កំណត់ ក្នុង Admin) ឬ "ហាង បាន ទទួល សារ"
  // សារ នៅតែ បញ្ជូន ទៅ Group ហាង ខាងលើ ដដែល
  await sendAnswer(TOKEN, chatId, from.first_name || "", {
    text: msg.text, isReceipt: Boolean(msg.photo || msg.document),
  }).catch((e) => console.error("sendAnswer", String(e)));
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
    if (update.callback_query) await handleCallback(TOKEN, SHOP, update.callback_query);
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
