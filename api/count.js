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

const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜

// 저장: hash "days" { 'YYYY-MM-DD': 그날 클릭 수 }. 총합은 합산해서 계산.
// ponytail: 인증 없음 — 누구나 POST 가능. 악용되면 간단한 비밀키 헤더 추가.
module.exports = async (req, res) => {
  try {
    if (!process.env.REDIS_URL) return res.status(500).json({ error: 'redis 미연결' });
    const r = await db();
    // 날짜 기록 도입 전 총합(n)은 오늘 날짜로 한 번 옮김
    const old = +(await r.get('n')) || 0;
    if (old) { await r.hIncrBy('days', today(), old); await r.del('n'); }
    if (req.method === 'POST') {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 10) : '';
      if (name) await r.set('name', name);
      else await Promise.all([r.hIncrBy('days', today(), 1), r.rPush('clicks', String(Date.now()))]); // 클릭 시각(epoch ms)
    }
    const [days, name, clicks] = await Promise.all([r.hGetAll('days'), r.get('name'), r.lRange('clicks', 0, -1)]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ days, name, clicks: clicks.map(Number), today: today() });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
