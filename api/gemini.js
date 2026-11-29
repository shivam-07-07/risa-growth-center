// Vercel serverless proxy: keeps GEMINI_API_KEY on the server. The browser runs the tool loop
// over live app data and sends only the conversation + tool results here.
module.exports = async function handler(req, res) {
  const key = process.env.GEMINI_API_KEY;
  if (req.method === 'GET') return res.status(key ? 200 : 503).json({ ok: !!key });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!key) return res.status(503).json({ error: { message: 'GEMINI_API_KEY not configured' } });
  let payload = req.body;
  if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch (e) { payload = {}; } }
  const model = (payload && payload.model) || 'gemini-3.8-flash';
  if (!/^[a-z0-9.\-]+$/i.test(model)) return res.status(400).json({ error: { message: 'bad model' } });
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(payload.body)
    });
    const text = await r.text();
    let j; try { j = JSON.parse(text); } catch (e) { j = { error: { message: 'Gemini returned a non-JSON response (' + r.status + ')' } }; }
    return res.status(r.status).json(j);
  } catch (e) {
    return res.status(502).json({ error: { message: 'Upstream error: ' + e.message } });
  }
};
