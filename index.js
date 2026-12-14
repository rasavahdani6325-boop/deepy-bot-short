import express from 'express';
const app = express();
app.use(express.json());

function cleanText(s) {
  if (!s) return '';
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
    content: "فقط به فارسی روان و با متن ساده پاسخ بده. هرگز از LaTeX، بک‌اسلش، آکولاد، علامت دلار، جدول مارک‌داون و کاراکتر | استفاده نکن. فرمول‌ها را با حروف و نمادهای ساده یونیکد مثل ∂، ∇، ∫، ∑، √، ²، ³، ≈، ≠ بنویس. برای رویدادها، قیمت‌ها یا اطلاعات روز، حتماً از ابزار جستجوی وب استفاده کن."
  };

  let messages = [systemPrompt];
  let requestBody = {
    model: 'openai/gpt-oss-120b',
    messages: messages,
    max_tokens: 2048
  };

  if (text) {
    messages.push({ role: 'user', content: text });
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
    requestBody.model = 'qwen/qwen3.8-27b';
  }

  if (messages.length <= 1) return;

  try {
    let groqRes = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...requestBody,
        tools: [{ type: "browser_search" }],
        tool_choice: "auto"
      })
    });

    if (!groqRes.ok && requestBody.model !== 'openai/gpt-oss-120b') {
      groqRes = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });
    }

    const data = await groqRes.json();
    let reply = (data.choices && data.choices[0]) 
      ? data.choices[0].message.content 
      : "ارور گروک: " + JSON.stringify(data);

    reply = cleanText(reply);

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
