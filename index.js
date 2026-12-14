import express from 'express';
const app = express();
app.use(express.json());

// حافظه کوتاه‌مدت برای هر چت
const history = new Map();

function cleanText(s) {
  if (!s) return '';
  s = s.replace(/【[^】]*】/g, '');
  s = s.replace(/\*\*(.*?)\*\*/g, '$1');
  s = s.replace(/__(.*?)__/g, '$1');
  s = s.replace(/^#{1,6}\s*/gm, '');
  s = s.replace(/^---+$/gm, '');
  s = s.replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, '');
  s = s.replace(/\|/g, ' - ');
  s = s.replace(/\$\$?/g, '');
  s = s.replace(/\\\[|\\\]|\\\(|\\\)/g, '');

  for (let i = 0; i < 5; i++) {
    s = s.replace(/\\[dt]?frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
    s = s.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
    s = s.replace(/\\(?:text|mathbf|mathrm|mathbb|mathcal|boldsymbol|vec|hat|bar|overline|underline)\{([^{}]*)\}/g, '$1');
  }

  const map = {
    '\\partial': '∂', '\\nabla': '∇', '\\cdot': '·', '\\times': '×', '\\div': '÷',
    '\\approx': '≈', '\\neq': '≠', '\\ne': '≠', '\\leq': '≤', '\\le': '≤',
    '\\geq': '≥', '\\ge': '≥', '\\infty': '∞', '\\sum': '∑', '\\int': '∫',
    '\\Delta': 'Δ', '\\delta': 'δ', '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ',
    '\\theta': 'θ', '\\lambda': 'λ', '\\mu': 'μ', '\\pi': 'π', '\\sigma': 'σ',
    '\\phi': 'φ', '\\omega': 'ω', '\\in': '∈', '\\to': '→', '\\rightarrow': '→',
    '\\left': '', '\\right': '', '\\,': ' ', '\\;': ' ', '\\!': '', '\\quad': '  '
  };
  for (const [k, v] of Object.entries(map)) {
    s = s.replaceAll(k, v);
  }

  s = s.replace(/\^\{2\}/g, '²').replace(/\^\{3\}/g, '³').replace(/\^2/g, '²').replace(/\^3/g, '³');
  s = s.replace(/\^\{([^{}]+)\}/g, '^($1)').replace(/_\{([^{}]+)\}/g, '_$1');
  s = s.replace(/\\[a-zA-Z]+/g, '').replace(/\\/g, '');
  return s.trim();
}

function addToHistory(chatId, role, content) {
  if (!history.has(chatId)) history.set(chatId, []);
  const list = history.get(chatId);
  list.push({ role, content: content.slice(0, 500) });
  if (list.length > 8) list.shift(); // فقط ۴ نوبت آخر ذخیره بشه
}

app.post('/', async (req, res) => {
  res.status(200).send('OK');
  
  const payload = req.body;
  if (!payload || !payload.message) return;

  const chatId = payload.message.chat.id;
  const text = payload.message.text;
  const photo = payload.message.photo;
  const botToken = process.env.TELEGRAM_AVAILABLE_TOKENS;
  const groqKey = process.env.API_KEY;

  if (!groqKey) {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: "ارور: کلید API_KEY تنظیم نشده!" })
    });
    return;
  }

  const apiUrl = 'https://api.groq.com/openai/v1/chat/completions';

  const systemPrompt = {
    role: 'system',
    content: "فقط به فارسی روان و با متن ساده پاسخ بده. هرگز از LaTeX، بک‌اسلش، آکولاد، علامت دلار، جدول مارک‌داون و ستاره (**) استفاده نکن. فرمول‌ها را با نمادهای ساده مثل ∂، ∇، ∫، ∑، √، ²، ³، ≈، ≠ بنویس. اگر کاربر درباره قیمت یا اطلاعات روز پرسید، مستقیم قیمت و جواب اصلی را بگو و لازم نیست نوع سکه را بپرسی؛ قیمت سکه تمام بهار آزادی (طرح جدید) را اعلام کن."
  };

  let messages = [systemPrompt];
  const prev = history.get(chatId) || [];
  messages.push(...prev);

  let model = 'openai/gpt-oss-120b';

  if (text) {
    messages.push({ role: 'user', content: text });
    addToHistory(chatId, 'user', text);
  } else if (photo) {
    const fileId = photo[photo.length - 1].file_id;
    const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`);
    const fileData = await fileRes.json();
    const fileUrl = `https://api.telegram.org/file/bot${botToken}/${fileData.result.file_path}`;
    
    const imgRes = await fetch(fileUrl);
    const imgBuffer = await imgRes.arrayBuffer();
    const base64 = Buffer.from(imgBuffer).toString('base64');
    
    const caption = payload.message.caption || 'این عکس رو برام تحلیل کن.';
    messages.push({
      role: 'user',
      content: [
        { type: 'text', text: caption },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64}` } }
      ]
    });
    addToHistory(chatId, 'user', '[کاربر یک عکس فرستاد: ' + caption + ']');
    model = 'qwen/qwen3.8-27b';
  }

  if (messages.length <= 1) return;

  try {
    const useSearch = Boolean(text && !photo);

    let groqRes = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        max_tokens: 1024,
        ...(useSearch ? { tools: [{ type: "browser_search" }], tool_choice: "auto" } : {})
      })
    });

    let data = await groqRes.json();

    // اگر مدل ۱۲۰بی به خاطر حجم جستجو ارور داد، با مدل سبک‌تر ۲۰بی و جستجو دوباره امتحان کن
    if ((!groqRes.ok || (data.error && data.error.code === 'context_length_exceeded')) && useSearch) {
      groqRes = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai/gpt-oss-20b',
          messages,
          max_tokens: 1024,
          tools: [{ type: "browser_search" }],
          tool_choice: "auto"
        })
      });
      data = await groqRes.json();
    }

    // اگر باز هم ارور داد، بدون ابزار جستجو جواب بده
    if (!groqRes.ok || data.error) {
      groqRes = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai/gpt-oss-120b',
          messages,
          max_tokens: 1024
        })
      });
      data = await groqRes.json();
    }

    let reply = "";
    if (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) {
      reply = data.choices[0].message.content;
    } else {
      reply = "متاسفانه الان نتونستم جواب رو کامل بگیرم. لطفاً دوباره سوالت رو بپرس.";
    }

    reply = cleanText(reply);
    addToHistory(chatId, 'assistant', reply);

    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: reply })
    });
  } catch (error) {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: "ارور شبکه: " + error.message })
    });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Bot running on port ${port}`));
