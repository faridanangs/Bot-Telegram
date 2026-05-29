import 'dotenv/config'; 
import { Telegraf } from 'telegraf';
import { OpenAI } from 'openai';
import { GoogleSpreadsheet } from 'google-spreadsheet';
import { JWT } from 'google-auth-library';

const bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN);

const ai = new OpenAI({
  baseURL: "https://api.sambanova.ai/v1",
  apiKey: process.env.AI_API_KEY,
});

// SYSTEM PROMPT DIUBAH: Menghapus tanggal_jam agar AI lebih fokus
const SYSTEM_PROMPT = `
Kamu adalah asisten Jurnal Trading profesional. Tugasmu adalah mengekstrak informasi dari pesan user ke dalam format JSON yang valid. 
Jangan tambahkan teks apapun selain objek JSON.

Kunci (keys) JSON harus persis seperti ini berdasarkan kolom spreadsheet:
- "symbol": (Pasangan aset, misal "XAUUSD")
- "buy_sell": (Hanya isi dengan "BUY" atau "SELL")
- "lot_size": (Angka ukuran lot, misal "0.01")
- "rr": (Risk Reward, misal "1:2")
- "time_frame": (Waktu grafik, misal "1 min")
- "alasan_trade": (Alasan entry)
- "win_lose": (Hanya isi dengan "WIN" atau "LOSE")
- "profit_loss": (Nominal untung/rugi)
- "trade_note": (Catatan evaluasi trade)
- "strategi": (Nama strategi)
- "trend": (Hanya isi dengan "UP TREND" atau "DOWN TREND")

Jika ada informasi yang tidak disebutkan oleh user, isi valuenya dengan string kosong "".
`;

function bersihkanJSON(teks) {
  const match = teks.match(/\{[\s\S]*\}/);
  return match ? match[0] : teks;
}

bot.on('text', async (ctx) => {
  try {
    const pesanUser = ctx.message.text;
    const loadingMsg = await ctx.reply("🤖 Llama 3.3 sedang memproses jurnal tradingmu...");

    const response = await ai.chat.completions.create({
      model: "Meta-Llama-3.3-70B-Instruct",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: pesanUser }
      ],
      temperature: 0.1,
    });

    const aiOutput = response.choices[0].message.content;
    const dataTrade = JSON.parse(bersihkanJSON(aiOutput));
    
    let rawKey = process.env.GOOGLE_PRIVATE_KEY || '';
    const formattedPrivateKey = rawKey.replace(/\\n/g, '\n').replace(/"/g, '')

    const serviceAccountAuth = new JWT({
      email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      key: formattedPrivateKey,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    const doc = new GoogleSpreadsheet(process.env.SPREADSHEET_ID, serviceAccountAuth);
    await doc.loadInfo(); 
    const sheet = doc.sheetsByIndex[0];

    // Mengunci posisi judul kolom (Pastikan ini sesuai dengan baris di sheets-mu, 15 atau 16)
    await sheet.loadHeaderRow(15);

    // ==========================================
    // 1. LOGIKA JAM OTOMATIS (Format HH:mm)
    // ==========================================
const waktuSekarang = new Date();
    
    // Ambil Tanggal, Bulan, Tahun
    const tanggal = String(waktuSekarang.getDate()).padStart(2, '0');
    const bulan = String(waktuSekarang.getMonth() + 1).padStart(2, '0'); // Bulan dimulai dari 0
    const tahun = waktuSekarang.getFullYear();

    // Ambil Jam dan Menit
    const jam = String(waktuSekarang.getHours()).padStart(2, '0');
    const menit = String(waktuSekarang.getMinutes()).padStart(2, '0');

    // Gabungkan jadi format persis seperti di spreadsheet: DD/MM/YYYY HH:mm
    const jamFormat = `${tanggal}/${bulan}/${tahun} ${jam}:${menit}`; 

    // ==========================================
    // 2. LOGIKA NOMOR URUT OTOMATIS
    // ==========================================
    // Mengambil semua baris data yang sudah ada untuk mencari tahu nomor terakhir
    const barisData = await sheet.getRows();
    const nomorSelanjutnya = barisData.length + 1; // Jika ada 10 data, ini jadi 11

    // Memasukkan data ke spreadsheet
    await sheet.addRow({
      'NO': nomorSelanjutnya,                  // Diisi otomatis oleh sistem
      'Tanggal & Jam UTC-5': jamFormat,        // Diisi otomatis oleh sistem
      'Symbol': dataTrade.symbol,
      'BUY / SELL': dataTrade.buy_sell,
      'LOT SIZE': dataTrade.lot_size,
      'RR': dataTrade.rr,
      'TIME FRAME': dataTrade.time_frame,
      'ALASAN TRADE': dataTrade.alasan_trade,
      'WIN / LOSE': dataTrade.win_lose,
      'PROFIT / LOSS': dataTrade.profit_loss,
      'TRADE NOTE': dataTrade.trade_note,
      'STRATEGI': dataTrade.strategi,
      'TREND': dataTrade.trend
    });

    await ctx.telegram.editMessageText(
      ctx.chat.id, 
      loadingMsg.message_id, 
      null, 
      `✅ Jurnal Berhasil Dicatat!\n\nNo: ${nomorSelanjutnya}\nJam: ${jamFormat}\nSymbol: ${dataTrade.symbol}\nPosisi: ${dataTrade.buy_sell}\nHasil: ${dataTrade.win_lose} (${dataTrade.profit_loss})`
    );

  } catch (error) {
    console.error("Error Detail:", error);
    await ctx.reply("❌ Gagal memproses data. Cek terminal VS Code.");
  }
});

bot.launch();
console.log("🚀 Bot Jurnal Trading berjalan di lokal...");

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));