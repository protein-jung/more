const crypto = require('crypto');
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
const hash = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString('hex');

// 이름+PIN(4자리)으로 열기. 없는 이름이면 그 PIN으로 새로 만든다.
// 저장: u:이름 {pin, name}, u:이름:days {날짜: 개수}, u:이름:clicks [epoch ms]
// ponytail: 요청마다 이름+PIN을 보내는 무상태 방식(세션 없음). 5회 실패 시 10분 잠금.
module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
    if (!process.env.REDIS_URL) return res.status(500).json({ error: 'redis 미연결' });
    const { name: raw, pin, click } = req.body || {};
    const name = typeof raw === 'string' ? raw.trim().slice(0, 10) : '';
    if (!name || !/^\d{4}$/.test(pin)) return res.status(400).json({ error: '이름과 숫자 4자리 PIN을 입력해 주세요' });

    const r = await db();
    const key = 'u:' + encodeURIComponent(name.toLowerCase()), fk = 'fail:' + key;
    if ((+(await r.get(fk)) || 0) >= 5) return res.status(429).json({ error: '너무 많이 틀렸어요. 10분 뒤에 다시 해보세요' });

    const u = await r.hGetAll(key);
    let display = u.name;
    if (!u.pin) {
      const salt = crypto.randomBytes(8).toString('hex');
      await r.hSet(key, { pin: salt + ':' + hash(pin, salt), name });
      display = name;
      // PIN 도입 전 기록(전역 days/clicks/name)은 같은 이름의 첫 계정이 가져간다
      const old = await r.get('name');
      if (old && old.toLowerCase() === name.toLowerCase()) {
        if (await r.exists('days')) await r.rename('days', key + ':days');
        if (await r.exists('clicks')) await r.rename('clicks', key + ':clicks');
        await r.del('name');
      }
    } else {
      const [salt, h] = u.pin.split(':'), mine = Buffer.from(hash(pin, salt));
      if (!crypto.timingSafeEqual(mine, Buffer.from(h))) {
        await r.incr(fk); await r.expire(fk, 600);
        return res.status(401).json({ error: 'PIN이 맞지 않아요' });
      }
    }
    await r.del(fk);

    if (click) await Promise.all([r.hIncrBy(key + ':days', today(), 1), r.rPush(key + ':clicks', String(Date.now()))]);
    const [days, clicks] = await Promise.all([r.hGetAll(key + ':days'), r.lRange(key + ':clicks', 0, -1)]);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ days, clicks: clicks.map(Number), name: display, today: today() });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
};
