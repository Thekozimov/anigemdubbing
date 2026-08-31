require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const mongoose = require('mongoose');
const express = require('express');

// Express Veb-Server (Render va UptimeRobot uchun)
const app = express();
const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => {
  res.send('⚡️ Anigem Bot Server Active!');
});

app.listen(PORT, () => {
  console.log(`🌐 Web-server ${PORT}-portda ishga tushdi.`);
});

// O'zgaruvchilar
const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const ADMIN_ID = String(process.env.ADMIN_ID).trim(); // Matn ko'rinishida xavfsiz saqlash
const CHANNEL_ID = process.env.CHANNEL_ID || '@anigem_channel';
const MONGO_URI = process.env.MONGO_URI;

if (!TELEGRAM_TOKEN || !ADMIN_ID || !MONGO_URI) {
  console.error("❌ Xatolik: .env faylida o'zgaruvchilar to'liq ko'rsatilmadi!");
  process.exit(1);
}

// MongoDB Serverga Ulash
mongoose.connect(MONGO_URI)
  .then(() => console.log('🍃 MongoDB bazasiga muvaffaqiyatli ulandi!'))
  .catch(err => console.error('❌ MongoDB ulanishda xatolik:', err));

// Database Schemas
const UserSchema = new mongoose.Schema({
  userId: { type: Number, unique: true, required: true },
  bookmarks: [{ type: String }]
});

const AnimeSchema = new mongoose.Schema({
  animeId: { type: String, unique: true, required: true },
  title: String,
  code: { type: String, unique: true },
  type: String,
  poster_id: String,
  description: String,
  episodes: [{
    title: String,
    file_id: String,
    likes: { type: Number, default: 0 },
    dislikes: { type: Number, default: 0 }
  }]
});

const User = mongoose.model('User', UserSchema);
const Anime = mongoose.model('Anime', AnimeSchema);

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const userState = {};

// Yordamchi funksiyalar
async function saveUser(userId) {
  try {
    let user = await User.findOne({ userId });
    if (!user) {
      await User.create({ userId, bookmarks: [] });
    }
  } catch (e) {
    console.error("User saqlashda xato:", e);
  }
}

async function checkSubscription(userId) {
  if (String(userId) === ADMIN_ID) return true;
  try {
    const member = await bot.getChatMember(CHANNEL_ID, userId);
    return ['creator', 'administrator', 'member'].includes(member.status);
  } catch (e) {
    return true;
  }
}

async function sendSubWarning(chatId) {
  const inline_keyboard = [
    [{ text: "📢 Kanalga obuna bo'lish", url: `https://t.me/${CHANNEL_ID.replace('@', '')}` }],
    [{ text: "✅ Tekshirish", callback_data: "check_sub" }]
  ];
  return bot.sendMessage(
    chatId,
    "⚠️ Botingizdan foydalanish uchun rasmiy kanalimizga obuna bo'ling va **'Tekshirish'** tugmasini bosing:",
    { parse_mode: 'Markdown', reply_markup: { inline_keyboard } }
  );
}

const mainMenu = {
  reply_markup: {
    keyboard: [
      ['🎬 Animelar katalogi', '🔍 Qidiruv'],
      ['⭐️ Saqlanganlar', '💎 Anigem Haqida'],
      ['💬 Aloqa']
    ],
    resize_keyboard: true
  }
};

const adminMenu = {
  reply_markup: {
    keyboard: [
      ['➕ Yangi Anime Qo\'shish', '🗑 Anime o\'chirish'],
      ['📊 Statistika', '📢 Ommaviy Xabar'],
      ['📋 Animelar ro\'yxati', '❌ Chiqish']
    ],
    resize_keyboard: true
  }
};

// Inline Qidiruv
bot.on('inline_query', async (query) => {
  const searchText = query.query.toLowerCase();
  const animes = await Anime.find();
  
  const results = animes
    .filter(a => a.title.toLowerCase().includes(searchText) || a.code.toLowerCase().includes(searchText))
    .slice(0, 10)
    .map(a => ({
      type: 'article',
      id: a.animeId,
      title: a.title,
      description: `Kodi: ${a.code} | Qismlar: ${a.episodes.length} ta`,
      thumb_url: 'https://cdn-icons-png.flaticon.com/512/3172/3172522.png',
      input_message_content: {
        message_text: `💎 **${a.title}**\n🔑 KOD: \`${a.code}\`\n🎭 Turi: ${a.type}\n📌 Qismlar soni: ${a.episodes.length} ta\n\n📖 ${a.description}`,
        parse_mode: 'Markdown'
      }
    }));

  bot.answerInlineQuery(query.id, results);
});

// Start
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  await saveUser(chatId);

  const isSubbed = await checkSubscription(chatId);
  if (!isSubbed) return sendSubWarning(chatId);

  bot.sendMessage(
    chatId,
    "💎 **Anigem Studio** rasmiy botiga xush kelibsiz!\n\nBiz bilan eng sara animelarni o'zbek tilida yuqori sifatda tomosha qiling.",
    { parse_mode: 'Markdown', ...mainMenu }
  );
});

// Admin buyrug'i (/admin)
bot.onText(/\/admin/, (msg) => {
  if (String(msg.chat.id) !== ADMIN_ID) {
    return bot.sendMessage(msg.chat.id, "❌ Siz admin emassiz!");
  }
  bot.sendMessage(msg.chat.id, "💼 **Anigem Admin Panel**", { parse_mode: 'Markdown', ...adminMenu });
});

// Callbacks
bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;

  if (data === 'check_sub') {
    const isSubbed = await checkSubscription(chatId);
    if (isSubbed) {
      await bot.deleteMessage(chatId, query.message.message_id);
      return bot.sendMessage(chatId, "✅ Rahmat! Botingizdan foydalanishingiz mumkin.", mainMenu);
    } else {
      return bot.answerCallbackQuery(query.id, { text: "❌ Hali obuna bo'lmadingiz!", show_alert: true });
    }
  }

  if (String(chatId) !== ADMIN_ID) {
    const isSubbed = await checkSubscription(chatId);
    if (!isSubbed) return sendSubWarning(chatId);
  }

  // Anime sahifasi
  if (data.startsWith('anime_')) {
    const animeId = data.replace('anime_', '');
    const anime = await Anime.findOne({ animeId });

    if (!anime) return bot.sendMessage(chatId, "❌ Anime topilmadi.");

    const user = await User.findOne({ userId: chatId });
    const isBookmarked = user && user.bookmarks && user.bookmarks.includes(anime.animeId);

    let text = `💎 **${anime.title}**\n\n🔑 KOD: \`${anime.code}\`\n🎭 Turi: ${anime.type}\n📌 Qismlar soni: ${anime.episodes.length} ta\n\n📖 **Tavsif:**\n${anime.description}`;
    
    const inline_keyboard = anime.episodes.map((ep, index) => [
      { text: `▶️ ${index + 1}-qismni tomosha qilish`, callback_data: `ep_${anime.animeId}_${index}` }
    ]);

    inline_keyboard.push([
      { text: isBookmarked ? "❌ Saqlanganlardan o'chirish" : "⭐️ Saqlanganlarga qo'shish", callback_data: `bm_${anime.animeId}` }
    ]);

    if (anime.poster_id) {
      return bot.sendPhoto(chatId, anime.poster_id, { caption: text, parse_mode: 'Markdown', reply_markup: { inline_keyboard } });
    } else {
      return bot.sendMessage(chatId, text, { parse_mode: 'Markdown', reply_markup: { inline_keyboard } });
    }
  }

  // Bookmark qo'shish / o'chirish
  if (data.startsWith('bm_')) {
    const animeId = data.replace('bm_', '');
    let user = await User.findOne({ userId: chatId });

    if (user) {
      const bmIndex = user.bookmarks.indexOf(animeId);
      let alertMsg = "";

      if (bmIndex === -1) {
        user.bookmarks.push(animeId);
        alertMsg = "⭐️ Saqlanganlarga qo'shildi!";
      } else {
        user.bookmarks.splice(bmIndex, 1);
        alertMsg = "❌ Saqlanganlardan olib tashlandi.";
      }

      await user.save();
      return bot.answerCallbackQuery(query.id, { text: alertMsg, show_alert: true });
    }
  }

  // Qism yuborish
  if (data.startsWith('ep_')) {
    const parts = data.split('_');
    const animeId = parts[1];
    const epIndex = Number(parts[2]);

    const anime = await Anime.findOne({ animeId });

    if (anime && anime.episodes[epIndex]) {
      const ep = anime.episodes[epIndex];
      bot.sendMessage(chatId, `⏳ **Anigem:** ${anime.title} — ${epIndex + 1}-qism yuklanmoqda...`, { parse_mode: 'Markdown' });

      const inline_keyboard = [
        [
          { text: `👍 ${ep.likes || 0}`, callback_data: `like_${anime.animeId}_${epIndex}` },
          { text: `👎 ${ep.dislikes || 0}`, callback_data: `dislike_${anime.animeId}_${epIndex}` }
        ],
        [
          { text: "📲 Do'stlarga ulashish", switch_inline_query: anime.title }
        ]
      ];

      return bot.sendVideo(chatId, ep.file_id, {
        caption: `💎 **Anigem Studio**\n\n🎬 **${anime.title}**\n▶️ ${epIndex + 1}-qism`,
        reply_markup: { inline_keyboard }
      });
    }
  }

  // Like / Dislike
  if (data.startsWith('like_') || data.startsWith('dislike_')) {
    const isLike = data.startsWith('like_');
    const parts = data.split('_');
    const animeId = parts[1];
    const epIndex = Number(parts[2]);

    const anime = await Anime.findOne({ animeId });

    if (anime && anime.episodes[epIndex]) {
      if (isLike) anime.episodes[epIndex].likes += 1;
      else anime.episodes[epIndex].dislikes += 1;

      await anime.save();

      const updatedKeyboard = [
        [
          { text: `👍 ${anime.episodes[epIndex].likes}`, callback_data: `like_${anime.animeId}_${epIndex}` },
          { text: `👎 ${anime.episodes[epIndex].dislikes}`, callback_data: `dislike_${anime.animeId}_${epIndex}` }
        ],
        [
          { text: "📲 Do'stlarga ulashish", switch_inline_query: anime.title }
        ]
      ];

      await bot.editMessageReplyMarkup({ inline_keyboard: updatedKeyboard }, { chat_id: chatId, message_id: query.message.message_id });
      return bot.answerCallbackQuery(query.id, { text: "Ovozingiz qabul qilindi!" });
    }
  }
});

// Broadcast
async function broadcastMessage(adminMsg) {
  const users = await User.find();
  let success = 0;
  let failed = 0;

  for (const u of users) {
    try {
      await bot.copyMessage(u.userId, adminMsg.chat.id, adminMsg.message_id);
      success++;
    } catch (e) {
      failed++;
    }
  }

  bot.sendMessage(Number(ADMIN_ID), `📢 **Ommaviy Xabar Yakunlandi!**\n\n✅ Muvaffaqiyatli: ${success} ta\n❌ Yetib bormadi: ${failed} ta`, { parse_mode: 'Markdown', ...adminMenu });
}

async function notifyNewAnime(anime) {
  const users = await User.find();
  const text = `🔥 **YANGI ANIME QO'SHILDI!**\n\n💎 **${anime.title}**\n🔑 KOD: \`${anime.code}\`\n📌 Epizodlar: ${anime.episodes.length} ta\n\n🍿 Tomosha qilish uchun botga kiring!`;

  for (const u of users) {
    try {
      if (anime.poster_id) {
        await bot.sendPhoto(u.userId, anime.poster_id, { caption: text, parse_mode: 'Markdown' });
      } else {
        await bot.sendMessage(u.userId, text, { parse_mode: 'Markdown' });
      }
    } catch (e) {}
  }
}

// Media File ID Catchers
bot.on('photo', (msg) => {
  if (String(msg.chat.id) === ADMIN_ID) {
    const photo = msg.photo[msg.photo.length - 1];
    bot.sendMessage(msg.chat.id, `🖼 **Foto File_ID:**\n\`${photo.file_id}\``, { parse_mode: 'Markdown' });
  }
});

bot.on('video', (msg) => {
  if (String(msg.chat.id) === ADMIN_ID && (!userState[ADMIN_ID] || userState[ADMIN_ID] !== 'broadcast')) {
    bot.sendMessage(msg.chat.id, `📹 **Video File_ID:**\n\`${msg.video.file_id}\``, { parse_mode: 'Markdown' });
  }
});

// Messages
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text;

  if (!text || text.startsWith('/')) return;

  await saveUser(chatId);

  if (String(chatId) !== ADMIN_ID) {
    const isSubbed = await checkSubscription(chatId);
    if (!isSubbed) return sendSubWarning(chatId);
  }

  if (text === '🎬 Animelar katalogi') {
    const animes = await Anime.find();
    if (animes.length === 0) return bot.sendMessage(chatId, "Hozircha bazada animelar yo'q.");

    const inline_keyboard = animes.map(a => [
      { text: `💎 ${a.title} (${a.code})`, callback_data: `anime_${a.animeId}` }
    ]);

    return bot.sendMessage(chatId, "🍿 Tomosha qilish uchun animeni tanlang:", { reply_markup: { inline_keyboard } });
  }

  if (text === '⭐️ Saqlanganlar') {
    const user = await User.findOne({ userId: chatId });
    if (!user || !user.bookmarks || user.bookmarks.length === 0) {
      return bot.sendMessage(chatId, "⭐️ Saqlangan animelaringiz ro'yxati bo'sh.");
    }

    const bookmarkedAnimes = await Anime.find({ animeId: { $in: user.bookmarks } });

    const inline_keyboard = bookmarkedAnimes.map(a => [
      { text: `💎 ${a.title} (${a.code})`, callback_data: `anime_${a.animeId}` }
    ]);

    return bot.sendMessage(chatId, "⭐️ **Siz saqlagan animelar:**", { parse_mode: 'Markdown', reply_markup: { inline_keyboard } });
  }

  if (text === '🔍 Qidiruv') {
    userState[chatId] = 'search';
    return bot.sendMessage(chatId, "Anime nomini yoki kodini kiriting:");
  }

  if (userState[chatId] === 'search') {
    delete userState[chatId];
    const query = text.toLowerCase();
    const results = await Anime.find({
      $or: [
        { title: { $regex: query, $options: 'i' } },
        { code: { $regex: query, $options: 'i' } }
      ]
    });

    if (results.length === 0) {
      return bot.sendMessage(chatId, "❌ Hech narsa topilmadi.", mainMenu);
    }

    const inline_keyboard = results.map(a => [
      { text: `💎 ${a.title} (${a.code})`, callback_data: `anime_${a.animeId}` }
    ]);

    return bot.sendMessage(chatId, `🔍 Qidiruv natijalari (${results.length} ta):`, { reply_markup: { inline_keyboard } });
  }

  if (text === '💎 Anigem Haqida') {
    return bot.sendMessage(chatId, "💎 **Anigem Studio**\n\nAnime durdonalari va eksklyuziv dublyajlar olami. Har bir epizod — haqiqiy sifat!", { parse_mode: 'Markdown' });
  }

  if (text === '💬 Aloqa') {
    return bot.sendMessage(chatId, "🎙 Savollar, takliflar yoki hamkorlik uchun admin bilan bog'laning.");
  }

  // ADMIN SECTION
  if (String(chatId) === ADMIN_ID) {
    if (text === '📊 Statistika') {
      const usersCount = await User.countDocuments();
      const animes = await Anime.find();
      let totalEpisodes = 0;
      animes.forEach(a => totalEpisodes += a.episodes.length);

      const stats = `📊 **Anigem Bot Statistikasi:**\n\n👤 Jami Foydalanuvchilar: **${usersCount}** ta\n🎬 Animelar soni: **${animes.length}** ta\n📹 Epizodlar soni: **${totalEpisodes}** ta`;
      return bot.sendMessage(chatId, stats, { parse_mode: 'Markdown' });
    }

    if (text === '🗑 Anime o\'chirish') {
      userState[chatId] = 'delete_anime';
      return bot.sendMessage(chatId, "O'chirmoqchi bo'lgan animening **Kodi** yoki **ID si**ni yuboring:");
    }

    if (userState[chatId] === 'delete_anime') {
      delete userState[chatId];
      const target = text.trim();
      const deleted = await Anime.findOneAndDelete({ $or: [{ animeId: target }, { code: target }] });

      if (!deleted) {
        return bot.sendMessage(chatId, "❌ Topilmadi.", adminMenu);
      }

      return bot.sendMessage(chatId, `✅ **${deleted.title}** bazadan o'chirildi!`, adminMenu);
    }

    if (text === '📢 Ommaviy Xabar') {
      userState[chatId] = 'broadcast';
      return bot.sendMessage(chatId, "Barcha foydalanuvchilarga yubormoqchi bo'lgan xabaringizni yuboring:");
    }

    if (userState[chatId] === 'broadcast') {
      delete userState[chatId];
      bot.sendMessage(chatId, "⏳ Xabar tarqatilmoqda...");
      return broadcastMessage(msg);
    }

    if (text === '➕ Yangi Anime Qo\'shish') {
      userState[chatId] = 'add_anime_single_line';
      const helpText = "Ma'lumotlarni bitta xabarda quyidagi formatda yuboring:\n\n" +
        "`Nomi | Kodi | Turi | Poster_File_ID | Video_File_IDs | Tavsif`\n\n" +
        "📌 *Eslatma:* Bir nechta videolarni vergul (,) bilan ajratib yuboring.";
      return bot.sendMessage(chatId, helpText, { parse_mode: 'Markdown' });
    }

    if (userState[chatId] === 'add_anime_single_line') {
      delete userState[chatId];
      const parts = text.split('|').map(p => p.trim());

      if (parts.length < 6) {
        return bot.sendMessage(chatId, "❌ Format noto'g'ri.", adminMenu);
      }

      const [title, code, type, poster_id, video_ids_raw, description] = parts;
      const videoIds = video_ids_raw.split(',').map(v => v.trim()).filter(v => v.length > 0);

      const episodes = videoIds.map((file_id, index) => ({
        title: `${index + 1}-qism`,
        file_id: file_id,
        likes: 0,
        dislikes: 0
      }));

      const newAnime = await Anime.create({
        animeId: Date.now().toString(),
        title,
        code,
        type,
        poster_id,
        description,
        episodes
      });

      bot.sendMessage(chatId, `✅ **${title}** saqlandi!\n🔑 Kodi: \`${code}\``, { parse_mode: 'Markdown', ...adminMenu });
      return notifyNewAnime(newAnime);
    }

    if (text === '📋 Animelar ro\'yxati') {
      const animes = await Anime.find();
      if (animes.length === 0) return bot.sendMessage(chatId, "Baza bo'sh.");

      let list = "📋 **Mavjud Animelar:**\n\n";
      animes.forEach(a => {
        list += `🆔 \`${a.animeId}\` | Kod: \`${a.code}\` — **${a.title}** (${a.episodes.length} qism)\n`;
      });
      return bot.sendMessage(chatId, list, { parse_mode: 'Markdown' });
    }

    if (text === '❌ Chiqish') {
      delete userState[chatId];
      return bot.sendMessage(chatId, "Admin panel yopildi.", mainMenu);
    }
  }
});

console.log("🚀 Anigem Bot (Optimallashtirilgan) ishga tushdi!");