// Upstash Redis REST 직접 호출 (의존성 없음). Vercel Marketplace 연결 시 환경변수 자동 등록.
// REDIS_URL(rediss://default:토큰@호스트:6379) → Upstash REST 주소/토큰으로 변환 (같은 DB, 의존성 없음)
let URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
let TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
if (!URL_ && process.env.REDIS_URL) {
  const u = new URL(process.env.REDIS_URL);
  URL_ = 'https://' + u.hostname;
  TOKEN = decodeURIComponent(u.password);
}

const redis = async cmds => {
  const r = await fetch(URL_ + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN },
    body: JSON.stringify(cmds),
  });
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error(r.status + ' ' + JSON.stringify(j));
  return j.map(x => x.result);
};

// ponytail: 인증 없음 — 누구나 POST 가능. 악용되면 간단한 비밀키 헤더 추가.
module.exports = async (req, res) => {
  try { await handle(req, res); } catch (e) { res.status(500).json({ error: String(e.message || e) + ' [' + (e.cause?.code || e.cause?.message || '') + '] host=' + (URL_ || '').replace(/^https:\/\//, '') }); }
};
const handle = async (req, res) => {
  if (!URL_) return res.status(500).json({ error: 'redis 미연결' });
  if (req.method === 'POST') {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 10) : '';
    if (name) await redis([['SET', 'name', name]]);
    else await redis([['INCR', 'n']]);
  }
  const [n, name] = await redis([['GET', 'n'], ['GET', 'name']]);
  res.setHeader('Cache-Control', 'no-store');
  res.json({ n: +n || 0, name });
};
