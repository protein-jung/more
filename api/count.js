const { createClient } = require('redis');

// 함수 인스턴스 재사용을 위해 연결을 모듈 범위에 캐시
let client;
const db = async () => {
  if (!client) {
    client = createClient({ url: process.env.REDIS_URL });
    client.on('error', () => { client = null; }); // 끊기면 다음 요청에서 재연결
    await client.connect();
  }
  return client;
};

// ponytail: 인증 없음 — 누구나 POST 가능. 악용되면 간단한 비밀키 헤더 추가.
module.exports = async (req, res) => {
  try {
    if (!process.env.REDIS_URL) return res.status(500).json({ error: 'redis 미연결' });
    const r = await db();
    if (req.method === 'POST') {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 10) : '';
      if (name) await r.set('name', name);
      else await r.incr('n');
    }
    const [n, name] = await Promise.all([r.get('n'), r.get('name')]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ n: +n || 0, name });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
