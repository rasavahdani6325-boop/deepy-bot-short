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
  
  // چک میکنیم کلید خونده میشه یا نه
  if (!groqKey) {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: "ارور: کلید API_KEY در رندر تنظیم نشده!" })
    });
    return;
  }

  const apiUrl = 'https://api.groq.com/openai/v1/chat/completions';

  let messages = [];
  let model = 'llama-3.3-70b-versatile';

  if (text) {
    messages = [{ role: 'user', content: text }];
  } else if (photo) {
    const fileId = photo[photo.length - 1].file_id;
    const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`);
    const fileData = await fileRes.json();
    const fileUrl = `https://api.telegram.org/file/bot${botToken}/${fileData.result.file_path}`;
    
    const imgRes = await fetch(fileUrl);
    const imgBuffer = await imgRes.arrayBuffer();
    const base64 = Buffer.from(imgBuffer).toString('base64');
    
    const caption = payload.message.caption || 'این عکس رو برام تحلیل کن.';
    messages = [{
      role: 'user',
      content: [
        { type: 'text', text: caption },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64}` } }
      ]
    }];
    model = 'llama-3.2-11b-vision-preview';
  }

  if (messages.length === 0) return;

  try {
    const groqRes = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, max_tokens: 1024 })
    });

    const data = await groqRes.json();
    let reply = "";
    
    if (data.choices && data.choices[0]) {
      reply = data.choices[0].message.content;
    } else {
      // اینجا دقیقا ارور گروک رو نشون میده
      reply = "ارور دقیق گروک: " + JSON.stringify(data);
    }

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
