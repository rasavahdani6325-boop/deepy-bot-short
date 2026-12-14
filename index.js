import express from 'express';
const app = express();
app.use(express.json());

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
      body: JSON.stringify({ chat_id: chatId, text: "ارور: کلید API_KEY در رندر تنظیم نشده!" })
    });
    return;
  }

  const apiUrl = 'https://api.groq.com/openai/v1/chat/completions';

  const systemPrompt = {
    role: 'system',
    content: "تو یک دستیار فارسی‌زبان هستی. پاسخ‌ها را به فارسی روان بنویس. قانون بسیار مهم: هرگز از فرمول‌های لاتک (LaTeX) مثل \\(، \\)، \\[، \\]، $، \\frac، \\int، \\sum، \\partial و یا جدول‌های مارک‌داون (|) و علامت‌های ** استفاده نکن. به جای آن‌ها از نمادهای ساده یونیکد مثل ∫، ∑، √، ²، ³، ∂، dy/dx، Δ و متن ساده استفاده کن. فرمول‌ها را در خط جداگانه و ساده بنویس."
  };

  let messages = [systemPrompt];
  let model = 'openai/gpt-oss-120b';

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
    model = 'qwen/qwen3.8-27b';
  }

  if (messages.length <= 1) return;

  try {
    const groqRes = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, max_tokens: 2048 })
    });

    const data = await groqRes.json();
    let reply = (data.choices && data.choices[0]) 
      ? data.choices[0].message.content 
      : "ارور گروک: " + JSON.stringify(data);

    reply = reply.replace(/\*\*/g, '').replace(/\\\(/g, '').replace(/\\\)/g, '').replace(/\\\[/g, '').replace(/\\\]/g, '');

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
