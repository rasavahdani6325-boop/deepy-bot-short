import express from 'express';
const app = express();
app.use(express.json());

const history = new Map();
const searchState = new Map();
const lastUserMsg = new Map();
const mediaGroups = new Map();
let ownerId = process.env.ALLOWED_USERS
  ? Number(process.env.ALLOWED_USERS.split(',')[0].trim())
  : 6518045125;
let botUsername = null;

const MAX_HISTORY_ITEMS = 16;
const MAX_HISTORY_CHARS = 14000;

const GROQ_API_KEY = process.env.API_KEY;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const SYMBOL_MAP = {
  '\\partial': '∂', '\\nabla': '∇', '\\cdot': '·', '\\times': '×', '\\div': '÷',
  '\\approx': '≈', '\\neq': '≠', '\\ne': '≠', '\\leq': '≤', '\\le': '≤',
  '\\geq': '≥', '\\ge': '≥', '\\infty': '∞', '\\sum': '∑', '\\prod': '∏',
  '\\int': '∫', '\\oint': '∮', '\\pm': '±', '\\mp': '∓', '\\propto': '∝', '\\equiv': '≡',
  '\\in': '∈', '\\notin': '∉', '\\subset': '⊂', '\\subseteq': '⊆', '\\supset': '⊃',
  '\\cup': '∪', '\\cap': '∩', '\\bigcup': '∪', '\\bigcap': '∩',
  '\\emptyset': '∅', '\\varnothing': '∅',
  '\\to': '→', '\\rightarrow': '→', '\\Rightarrow': '⇒', '\\leftarrow': '←', '\\leftrightarrow': '↔',
  '\\cdots': '...', '\\ldots': '...', '\\dots': '...', '\\vdots': '⋮', '\\ddots': '⋱',
  '\\ln': 'ln', '\\log': 'log', '\\lg': 'lg', '\\exp': 'exp',
  '\\sin': 'sin', '\\cos': 'cos', '\\tan': 'tan', '\\cot': 'cot', '\\sec': 'sec', '\\csc': 'csc',
  '\\arcsin': 'arcsin', '\\arccos': 'arccos', '\\arctan': 'arctan',
  '\\sinh': 'sinh', '\\cosh': 'cosh', '\\tanh': 'tanh',
  '\\lim': 'lim', '\\max': 'max', '\\min': 'min', '\\det': 'det', '\\sup': 'sup', '\\inf': 'inf',
  '\\zeta': 'ζ', '\\eta': 'η', '\\Delta': 'Δ', '\\delta': 'δ', '\\Gamma': 'Γ', '\\gamma': 'γ',
  '\\Theta': 'Θ', '\\theta': 'θ', '\\vartheta': 'θ', '\\Lambda': 'Λ', '\\lambda': 'λ',
  '\\mu': 'μ', '\\Pi': 'Π', '\\pi': 'π', '\\rho': 'ρ', '\\Sigma': 'Σ', '\\sigma': 'σ',
  '\\tau': 'τ', '\\phi': 'φ', '\\varphi': 'φ', '\\Phi': 'Φ', '\\chi': 'χ',
  '\\psi': 'ψ', '\\Psi': 'Ψ', '\\omega': 'ω', '\\Omega': 'Ω',
  '\\alpha': 'α', '\\beta': 'β', '\\epsilon': 'ε', '\\varepsilon': 'ε',
  '\\xi': 'ξ', '\\kappa': 'κ', '\\nu': 'ν'
};

function findMatchingBrace(s, openIdx) {
  if (s[openIdx] !== '{') return -1;
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function convertLatex(s) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '\\') {
      if (s.slice(i, i + 2) === '\\\\') {
        i += 2;
        while (s[i] === ' ') i++;
        if (s[i] === '[') {
          const endB = s.indexOf(']', i);
          if (endB !== -1) i = endB + 1;
        }
        out += '\n';
        continue;
      }

      const next = s[i + 1];
      if (next === ',' || next === ';' || next === ':' || next === ' ') {
        out += ' ';
        i += 2;
        continue;
      }
      if (next === '!') {
        i += 2;
        continue;
      }
      if (next === '{' || next === '}' || next === '%' || next === '$' || next === '&' || next === '#' || next === '_') {
        out += next;
        i += 2;
        continue;
      }

      let m = s.slice(i).match(/^\\([dt]?frac)(?![a-zA-Z])/);
      if (m) {
        i += m[0].length;
        while (s[i] === ' ') i++;
        let num = '';
        if (s[i] === '{') {
          const end = findMatchingBrace(s, i);
          if (end !== -1) {
            num = convertLatex(s.slice(i + 1, end));
            i = end + 1;
          }
        } else if (i < s.length) {
          num = s[i++];
        }
        while (s[i] === ' ') i++;
        let den = '';
        if (s[i] === '{') {
          const end = findMatchingBrace(s, i);
          if (end !== -1) {
            den = convertLatex(s.slice(i + 1, end));
            i = end + 1;
          }
        } else if (i < s.length) {
          den = s[i++];
        }
        const wrap = (x) => /^[0-9a-zA-Zα-ωΑ-Ω∂√]+$/.test(x) ? x : `(${x})`;
        out += `${wrap(num)}/${wrap(den)}`;
        if (i < s.length && /[a-zA-Z0-9\\]/.test(s[i])) out += ' ';
        continue;
      }

      m = s.slice(i).match(/^\\sqrt(?![a-zA-Z])/);
      if (m) {
        i += m[0].length;
        while (s[i] === ' ') i++;
        let rootN = '';
        if (s[i] === '[') {
          const endB = s.indexOf(']', i);
          if (endB !== -1) {
            rootN = convertLatex(s.slice(i + 1, endB));
            i = endB + 1;
            while (s[i] === ' ') i++;
          }
        }
        let body = '';
        if (s[i] === '{') {
          const end = findMatchingBrace(s, i);
          if (end !== -1) {
            body = convertLatex(s.slice(i + 1, end));
            i = end + 1;
          }
        } else if (i < s.length) {
          const tok = s.slice(i).match(/^[a-zA-Z0-9α-ωΑ-Ω]+/);
          if (tok) {
            body = tok[0];
            i += body.length;
          } else {
            body = s[i++];
          }
        }
        out += rootN ? `(${rootN})√(${body})` : `√(${body})`;
        continue;
      }

      m = s.slice(i).match(/^\\(?:tag|label)(?![a-zA-Z])/);
      if (m) {
        i += m[0].length;
        while (s[i] === ' ') i++;
        if (s[i] === '{') {
          const end = findMatchingBrace(s, i);
          if (end !== -1) {
            const inner = s.slice(i + 1, end).trim();
            if (m[0].includes('tag')) out += ` (${inner})`;
            i = end + 1;
          }
        }
        continue;
      }

      m = s.slice(i).match(/^\\(?:nonumber|notag)(?![a-zA-Z])/);
      if (m) {
        i += m[0].length;
        continue;
      }

      m = s.slice(i).match(/^\\(?:text|textbf|textit|mathbf|mathrm|mathbb|mathcal|boldsymbol|vec|hat|bar|overline|underline|operatorname|mbox|boxed|fbox)(?![a-zA-Z])/);
      if (m) {
        i += m[0].length;
        while (s[i] === ' ') i++;
        if (s[i] === '{') {
          const end = findMatchingBrace(s, i);
          if (end !== -1) {
            out += convertLatex(s.slice(i + 1, end));
            i = end + 1;
            continue;
          }
        }
      }

      m = s.slice(i).match(/^\\(?:big|Big)(?:g|G)?(?:l|r)?(?![a-zA-Z])|^\\(?:middle|left|right)(?![a-zA-Z])/);
      if (m) {
        const matched = m[0];
        i += matched.length;
        if (matched === '\\left' || matched === '\\right') {
          if (s[i] === '.') i++;
        }
        continue;
      }

      m = s.slice(i).match(/^\\(display[sz]tyle|limits|nolimits|quad|qquad)(?![a-zA-Z])/);
      if (m) {
        const cmd = m[1];
        i += m[0].length;
        if (cmd === 'quad') out += '  ';
        else if (cmd === 'qquad') out += '   ';
        continue;
      }

      m = s.slice(i).match(/^\\(begin|end)(?![a-zA-Z])/);
      if (m) {
        i += m[0].length;
        while (s[i] === ' ') i++;
        if (s[i] === '{') {
          const end = findMatchingBrace(s, i);
          if (end !== -1) i = end + 1;
        }
        continue;
      }

      m = s.slice(i).match(/^\\([a-zA-Z]+)/);
      if (m) {
        const cmd = '\\' + m[1];
        out += SYMBOL_MAP[cmd] !== undefined ? SYMBOL_MAP[cmd] : m[1];
        i += m[0].length;
        continue;
      }

      i++;
      continue;
    }

    if (s[i] === '^' || s[i] === '_') {
      const op = s[i++];
      while (s[i] === ' ') i++;
      let arg = '';
      if (s[i] === '{') {
        const end = findMatchingBrace(s, i);
        if (end !== -1) {
          arg = convertLatex(s.slice(i + 1, end));
          i = end + 1;
        }
      } else if (i < s.length) {
        const tok = s.slice(i).match(/^[a-zA-Z0-9α-ωΑ-Ω∞+\-]+/);
        if (tok) {
          arg = tok[0];
          i += arg.length;
        } else {
          arg = s[i++];
        }
      }
      if (op === '^') {
        if (arg === '2') out += '²';
        else if (arg === '3') out += '³';
        else if (/^[a-zA-Z0-9α-ωΑ-Ω∞+\-]+$/.test(arg)) out += '^' + arg;
        else out += '^(' + arg + ')';
      } else {
        out += '_' + (/^[a-zA-Z0-9α-ωΑ-Ω∞+\-]+$/.test(arg) ? arg : '(' + arg + ')');
      }
      continue;
    }

    out += s[i++];
  }
  return out;
}

function applyBidiFix(text) {
  if (!text) return '';
  return text.split('\n').map((line) => {
    if (!line.trim()) return line;
    const hasPersian = /[\u0600-\u06FF]/.test(line);
    if (!hasPersian) {
      return '\u2066' + line + '\u2069';
    }
    const tokens = line.split(/(\s+)/);
    let out = '';
    let buf = '';
    const isMathToken = (t) =>
      /[A-Za-z0-9∑∏∫∂∇√π∞≈≠≤≥×÷±·^_=+\-/()[\].,]/.test(t) &&
      !/[\u0600-\u06FF]/.test(t);
    const flush = () => {
      if (buf) {
        out += '\u2066' + buf + '\u2069';
        buf = '';
      }
    };
    for (const t of tokens) {
      if (/^\s+$/.test(t)) {
        if (buf) buf += t;
        else out += t;
      } else if (isMathToken(t)) {
        buf += t;
      } else {
        flush();
        out += t;
      }
    }
    flush();
    return out;
  }).join('\n');
}

function cleanText(s) {
  if (!s) return '';
  s = s.replace(/【[^】]*】/g, '');
  s = s.replace(/\*\*(.*?)\*\*/g, '$1');
  s = s.replace(/__(.*?)__/g, '$1');
  s = s.replace(/^#{1,6}\s*/gm, '');
  s = s.replace(/^---+$/gm, '');
  s = s.replace(/\\\\\s*\[[^\]]*\]/g, '\n');
  s = s.replace(/\\\\/g, '\n');
  s = s.replace(/\$\$?/g, '');
  s = s.replace(/\\\[|\\\]|\\\(|\\\)/g, '');
  s = s.replace(/\s*&\s*/g, ' ');
  s = s.replace(/^\s*\|.*\|\s*$/gm, (line) => line.replace(/\|/g, ' - '));
  s = s.replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, '');

  s = convertLatex(s);

  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  s = applyBidiFix(s);
  return s.trim();
}

function escapeHtml(s) {
  return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function splitMessage(text, limit = 3800) {
  const chunks = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf('\n', limit);
    if (cut < limit * 0.5) cut = rest.lastIndexOf(' ', limit);
    if (cut < limit * 0.5) cut = limit;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function tg(botToken, method, body) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return await r.json();
  } catch {
    return { ok: false };
  }
}

async function sendLong(botToken, chatId, text, replyMarkup) {
  const clean = cleanText(text);
  const chunks = splitMessage(clean);
  for (let i = 0; i < chunks.length; i++) {
    await tg(botToken, 'sendChatAction', { chat_id: chatId, action: 'typing' });
    await tg(botToken, 'sendMessage', {
      chat_id: chatId,
      text: escapeHtml(chunks[i]),
      parse_mode: 'HTML',
      ...(i === chunks.length - 1 && replyMarkup ? { reply_markup: replyMarkup } : {})
    });
  }
}

function addHistory(chatId, role, content) {
  if (!history.has(chatId)) history.set(chatId, []);
  const list = history.get(chatId);
  list.push({ role, content: content.slice(0, 1200) });
  while (list.length > MAX_HISTORY_ITEMS) list.shift();

  let total = list.reduce((acc, m) => acc + m.content.length, 0);
  while (list.length > 4 && total > MAX_HISTORY_CHARS) {
    const removed = list.shift();
    total -= removed.content.length;
  }
}

async function downloadTelegramFile(botToken, fileId) {
  const fileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${fileId}`);
  const fileData = await fileRes.json();
  const fileUrl = `https://api.telegram.org/file/bot${botToken}/${fileData.result.file_path}`;
  const r = await fetch(fileUrl);
  const buf = Buffer.from(await r.arrayBuffer());
  return { buf, path: fileData.result.file_path };
}

async function transcribeVoice(botToken, groqKey, fileId) {
  const { buf } = await downloadTelegramFile(botToken, fileId);
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'audio/ogg' }), 'voice.ogg');
  form.append('model', 'whisper-large-v3-turbo');
  form.append('language', 'fa');
  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${groqKey}` },
    body: form
  });
  const data = await res.json();
  return data.text || '';
}

async function askOpenRouter(messages) {
  if (!OPENROUTER_API_KEY) return null;
  const models = ['deepseek/deepseek-r1:free', 'deepseek/deepseek-chat-v3-0324:free', 'deepseek/deepseek-chat:free'];
  for (const m of models) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://t.me/Deepy1_bot',
          'X-Title': 'Deepy Bot'
        },
        body: JSON.stringify({ model: m, messages, max_tokens: 4096, temperature: 0.6 })
      });
      const data = await res.json();
      if (res.ok && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) {
        return data;
      }
    } catch {}
  }
  return null;
}

async function askGemini(messages) {
  if (!GEMINI_API_KEY) return null;
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${GEMINI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ model: 'gemini-2.0-flash', messages, max_tokens: 4096, temperature: 0.6 })
    });
    const data = await res.json();
    if (res.ok && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) {
      return data;
    }
  } catch {}
  return null;
}

async function askGroq(messages, modelType, useSearch) {
  if (!GROQ_API_KEY) return null;
  const apiUrl = 'https://api.groq.com/openai/v1/chat/completions';
  const model = modelType === 'vision' ? 'qwen/qwen3.8-27b' : 'openai/gpt-oss-120b';
  const payload = { model, messages, max_tokens: 4096, temperature: 0.6 };
  if (useSearch && modelType === 'text') {
    payload.tools = [{ type: 'browser_search' }];
    payload.tool_choice = 'auto';
  }
  try {
    let res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    let data = await res.json();
    if (res.ok && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) {
      return data;
    }
    if (modelType === 'text') {
      res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${GROQ_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'openai/gpt-oss-20b', messages, max_tokens: 4096 })
      });
      data = await res.json();
      if (res.ok && data.choices && data.choices[0]) return data;
    }
  } catch {}
  return null;
}

function makeKeyboard(chatId) {
  const on = searchState.get(chatId) !== false;
  return {
    inline_keyboard: [[
      { text: '🔄 دوباره', callback_data: 'retry' },
      { text: on ? '🌐 وب‌گردی: روشن' : '🌐 وب‌گردی: خاموش', callback_data: 'toggle_search' },
      { text: '🧹 پاک کردن حافظه', callback_data: 'clear' }
    ]]
  };
}

async function processRequest({ botToken, chatId, text, images, isCallback, cbId }) {
  try {
    const useSearch = searchState.get(chatId) !== false;
    const systemPrompt = {
      role: 'system',
      content: 'تو یک دستیار علمی، ریاضی و عمومی بسیار دقیق هستی. به فارسی روان پاسخ بده و کامل و گام‌به‌گام استدلال کن. برای نمایش فرمول‌ها در تلگرام، از LaTeX سنگین یا جدول مارک‌داون و ستاره استفاده نکن؛ به جای آن از نمادهای ساده مثل ∂، ∇، ∫، ∑، √، ²، ³، ≈، ≠، / و پرانتز استفاده کن. توابع مثلثاتی و لگاریتمی را به صورت ln، sin، cos، tan، cot، sec بنویس و متغیرهای یونانی مثل θ، π، α، β را کامل بنویس. اگر سوال مربوط به قیمت، خبر یا اطلاعات لحظه‌ای است، جواب را مستقیم بگو و در صورت نیاز از جستجوی وب استفاده کن.'
    };

    let messages = [systemPrompt, ...(history.get(chatId) || [])];
    let modelType = 'text';

    if (text) {
      messages.push({ role: 'user', content: text });
      addHistory(chatId, 'user', text);
      lastUserMsg.set(chatId, text);
    } else if (images && images.list && images.list.length > 0) {
      const content = [{ type: 'text', text: images.caption || 'این عکس را کامل و دقیق تحلیل کن.' }];
      for (const img of images.list) {
        content.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${img}` } });
      }
      messages.push({ role: 'user', content });
      addHistory(chatId, 'user', '[عکس] ' + (images.caption || ''));
      modelType = 'vision';
    }

    await tg(botToken, 'sendChatAction', { chat_id: chatId, action: 'typing' });

    let data = null;
    if (modelType === 'text') {
      data = await askOpenRouter(messages) || await askGemini(messages) || await askGroq(messages, 'text', useSearch);
    } else {
      data = await askGroq(messages, 'vision', false);
    }

    let reply = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content)
      ? data.choices[0].message.content
      : 'متاسفانه الان نتوانستم جواب کامل بدهم. لطفاً دوباره بپرس.';

    addHistory(chatId, 'assistant', reply);
    await sendLong(botToken, chatId, reply, makeKeyboard(chatId));

    if (isCallback && cbId) await tg(botToken, 'answerCallbackQuery', { callback_query_id: cbId });
  } catch (err) {
    await tg(botToken, 'sendMessage', { chat_id: chatId, text: 'خطای موقت در پردازش: ' + err.message });
  }
}

app.post('/', async (req, res) => {
  res.status(200).send('OK');
  try {
    const payload = req.body;
    const botToken = process.env.TELEGRAM_AVAILABLE_TOKENS;
    if (!botToken) return;

    if (payload.callback_query) {
      const cb = payload.callback_query;
      const chatId = cb.message.chat.id;
      const userId = cb.from.id;
      if (ownerId && userId !== ownerId) {
        await tg(botToken, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'این بات شخصی است!' });
        return;
      }
      if (cb.data === 'clear') {
        history.delete(chatId);
        await tg(botToken, 'answerCallbackQuery', { callback_query_id: cb.id, text: '🧹 حافظه پاک شد' });
        await tg(botToken, 'sendMessage', { chat_id: chatId, text: '🧹 حافظه گفتگو پاک شد.' });
      } else if (cb.data === 'toggle_search') {
        const cur = searchState.get(chatId) !== false;
        searchState.set(chatId, !cur);
        await tg(botToken, 'answerCallbackQuery', { callback_query_id: cb.id, text: !cur ? 'وب‌گردی روشن شد' : 'وب‌گردی خاموش شد' });
        await tg(botToken, 'editMessageReplyMarkup', { chat_id: chatId, message_id: cb.message.message_id, reply_markup: makeKeyboard(chatId) });
      } else if (cb.data === 'retry') {
        const last = lastUserMsg.get(chatId);
        if (last) await processRequest({ botToken, chatId, text: last, isCallback: true, cbId: cb.id });
        else await tg(botToken, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'پیام قبلی پیدا نشد' });
      }
      return;
    }

    if (!payload.message) return;
    const msg = payload.message;
    const chatId = msg.chat.id;
    const userId = msg.from ? msg.from.id : chatId;
    let text = msg.text || '';
    const chatType = msg.chat.type;

    if (!botUsername) {
      const me = await tg(botToken, 'getMe', {});
      if (me.ok) botUsername = me.result.username;
    }

    if (text === '/id' || text.startsWith('/id@')) {
      await tg(botToken, 'sendMessage', { chat_id: chatId, text: `آیدی عددی شما: ${userId}\nآیدی چت: ${chatId}` });
      return;
    }

    if (ownerId && userId !== ownerId && chatType === 'private') {
      await tg(botToken, 'sendMessage', { chat_id: chatId, text: '⛔️ این بات شخصی است و به شما دسترسی ندارد.' });
      return;
    }

    if (chatType === 'group' || chatType === 'supergroup') {
      const isReplyToBot = msg.reply_to_message && msg.reply_to_message.from && msg.reply_to_message.from.is_bot;
      const isMention = text && botUsername && text.includes('@' + botUsername);
      const isCmd = text.startsWith('/');
      if (!isReplyToBot && !isMention && !isCmd) return;
      if (botUsername) text = text.replace(new RegExp('@' + botUsername, 'gi'), '').trim();
    }

    if (text === '/start') {
      await tg(botToken, 'sendMessage', { chat_id: chatId, text: 'سلام! من Deepy هستم. متن بفرست، عکس بفرست، یا ویس بگیر و بفرست تا جوابت رو بدم. 🌟' });
      return;
    }

    const voiceId = msg.voice?.file_id || msg.audio?.file_id || msg.video_note?.file_id;
    if (voiceId) {
      await tg(botToken, 'sendChatAction', { chat_id: chatId, action: 'typing' });
      const tr = await transcribeVoice(botToken, GROQ_API_KEY, voiceId);
      if (!tr) {
        await tg(botToken, 'sendMessage', { chat_id: chatId, text: 'نتونستم صدای ویس رو تشخیص بدم.' });
        return;
      }
      await tg(botToken, 'sendMessage', { chat_id: chatId, text: `🎤 متن ویس:\n${tr}` });
      await processRequest({ botToken, chatId, text: tr });
      return;
    }

    if (msg.document) {
      const doc = msg.document;
      const mime = doc.mime_type || '';
      const fileName = doc.file_name || '';
      await tg(botToken, 'sendChatAction', { chat_id: chatId, action: 'typing' });
      const { buf } = await downloadTelegramFile(botToken, doc.file_id);
      if (mime.startsWith('image/')) {
        await processRequest({ botToken, chatId, images: { list: [buf.toString('base64')], caption: msg.caption || 'این عکس رو تحلیل کن.' } });
      } else if (mime.startsWith('text/') || /\.(txt|md|csv|json|js|py|html)$/i.test(fileName)) {
        const contentText = buf.toString('utf8').slice(0, 6000);
        const prompt = `محتوای فایل (${fileName}):\n${contentText}\n\n${msg.caption || 'این فایل رو تحلیل کن.'}`;
        await processRequest({ botToken, chatId, text: prompt });
      } else if (mime === 'application/pdf' || /\.pdf$/i.test(fileName)) {
        try {
          const pdfMod = await import('pdf-parse');
          const pdfData = await pdfMod.default(buf);
          const contentText = (pdfData.text || '').slice(0, 6000);
          const prompt = `محتوای PDF (${fileName}):\n${contentText}\n\n${msg.caption || 'این PDF رو خلاصه کن.'}`;
          await processRequest({ botToken, chatId, text: prompt });
        } catch {
          await tg(botToken, 'sendMessage', { chat_id: chatId, text: 'برای خواندن PDF باید کتابخانه pdf-parse را به package.json اضافه کنی.' });
        }
      } else {
        await tg(botToken, 'sendMessage', { chat_id: chatId, text: 'فعلاً فقط عکس، فایل متنی و PDF پشتیبانی می‌شود.' });
      }
      return;
    }

    if (msg.photo && msg.photo.length > 0) {
      const fileId = msg.photo[msg.photo.length - 1].file_id;
      const caption = msg.caption || '';
      const groupId = msg.media_group_id;
      if (groupId) {
        if (!mediaGroups.has(groupId)) mediaGroups.set(groupId, { chatId, ids: [], caption, timer: null });
        const g = mediaGroups.get(groupId);
        g.ids.push(fileId);
        if (caption) g.caption = caption;
        if (g.timer) clearTimeout(g.timer);
        g.timer = setTimeout(async () => {
          mediaGroups.delete(groupId);
          const list = [];
          for (const id of g.ids.slice(0, 5)) {
            try {
              const { buf } = await downloadTelegramFile(botToken, id);
              list.push(buf.toString('base64'));
            } catch {}
          }
          if (list.length) await processRequest({ botToken, chatId: g.chatId, images: { list, caption: g.caption } });
        }, 1500);
        return;
      } else {
        const { buf } = await downloadTelegramFile(botToken, fileId);
        await processRequest({ botToken, chatId, images: { list: [buf.toString('base64')], caption } });
        return;
      }
    }

    if (text) {
      await processRequest({ botToken, chatId, text });
    }
  } catch (err) {
    console.error(err);
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Bot running on port ${port}`));
