import { Telegraf } from 'telegraf';
import { OpenAI } from 'openai';
import { GoogleSpreadsheet } from 'google-spreadsheet';
import { JWT } from 'google-auth-library';

const bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN);

const ai = new OpenAI({
  baseURL: "https://api.groq.com/openai/v1",
  apiKey: process.env.AI_API_KEY,
});

const SYSTEM_PROMPT = `
Kamu adalah asisten Jurnal Trading profesional. Tugasmu adalah mengekstrak informasi dari pesan user ke dalam format JSON yang valid. 
Jangan tambahkan teks apapun selain objek JSON.

Kunci (keys) JSON harus persis seperti ini berdasarkan kolom spreadsheet:
- "symbol": (Pasangan aset, misal "XAUUSD")
- "buy_sell": (Hanya isi dengan "BUY" atau "SELL")
- "lot_size": (Angka ukuran lot, misal "0.01")
- "rr": (Risk Reward, misal "1:2")
- "time_frame": (Waktu grafik, misal "1 min")
- "alasan_trade": (Alasan entry trade, catet saja semua bagian catatan jangan di potong, tapi jika ada typo perbaiki saja asalkan tidak terlalu jauh melenceng)
- "win_lose": (Hanya isi dengan "WIN" atau "LOSE")
- "profit_loss": (Nominal untung/rugi, jika untungya cen gunakan koma 0,7 intinya gunakan koma jangan 0.7)
- "trade_note": (Catatan evaluasi trade, catet saja semua bagian catatan jangan di potong)
- "strategi": (Nama strategi)
- "trend": (Hanya isi dengan "UP TREND" atau "DOWN TREND")

Jika ada informasi yang tidak disebutkan oleh user, isi valuenya dengan string kosong dan jika ada typo perbaiki saja asalkan tidak terlalu jauh melenceng.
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
      model: "llama-3.3-70b-versatile",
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

    await sheet.loadHeaderRow(15);

    // ==========================================
    // 1. LOGIKA JAM OTOMATIS (Penyesuaian UTC-5 untuk Vercel)
    // ==========================================
    // Mengambil waktu saat ini di zona waktu New York (UTC-5)
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/New_York',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false
    });
    
    // Hasilnya: "29/05/2026, 11:00" -> Kita ubah koma menjadi spasi
    const jamFormat = formatter.format(new Date()).replace(',', ''); 

    // ==========================================
    // 2. LOGIKA NOMOR URUT OTOMATIS
    // ==========================================
    const barisData = await sheet.getRows();
    const nomorSelanjutnya = barisData.length + 1; 

    // Memasukkan data ke spreadsheet
    await sheet.addRow({
      'NO': nomorSelanjutnya,
      'Tanggal & Jam UTC-5': jamFormat,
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
    await ctx.reply("❌ Gagal memproses data.");
  }
});

// ==========================================
// 3. FUNGSI HANDLER WAJIB UNTUK VERCEL
// ==========================================
// ==========================================
// 3. FUNGSI HANDLER WAJIB UNTUK VERCEL
// ==========================================
// ==========================================
// 3. FUNGSI HANDLER WAJIB UNTUK VERCEL (Super Kebal)
// ==========================================
export default async function handler(req, res) {
  if (req.method === 'POST') {
    try {
      // Node.js murni tidak otomatis mem-parsing JSON, jadi kita tangkap manual
      let body = req.body;
      
      if (!body) {
        const buffers = [];
        for await (const chunk of req) {
          buffers.push(chunk);
        }
        // Menggabungkan potongan data dan mengubahnya jadi objek JSON
        body = JSON.parse(Buffer.concat(buffers).toString());
      }

      // Serahkan data yang sudah utuh ke bot Telegraf
      await bot.handleUpdate(body, res);
      
      res.statusCode = 200;
      res.end('OK');
    } catch (error) {
      console.error('Error handling update:', error);
      res.statusCode = 500;
      res.end('Something went wrong');
    }
  } else {
    // Tampilan jika link Vercel dibuka di browser
    res.statusCode = 200;
    res.end('Bot Jurnal Trading Aktif di Vercel!');
  }
}