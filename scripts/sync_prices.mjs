#!/usr/bin/env node
/**
 * 지금사 OpenPrice — 동기화 스크립트
 *
 * 지금사 API를 사용한다. 전체 카탈로그(/api/catalog)는 462차부터 사이트 내부(bulk) 전용이라
 * GitHub Actions 시크릿 JIGUMBUY_API_KEY(지금사 워커의 파트너 키)를 x-jigumbuy-key 헤더로 보낸다.
 * 나머지 공개 API(/api/price-history 등)는 키 없이도 열려 있다. 워커 D1 부담을 줄이기 위해
 *  ① 호출 간격을 두고(기본 1.2초) ② 캐시를 깨는 파라미터(?v=·타임스탬프)를 붙이지 않고
 *  ③ 하루 한 번만 90일 이력을, 나머지 실행은 카탈로그 현재가만 받는다.
 *
 * 사용:
 *   node scripts/sync_prices.mjs --mode=index     # /api/catalog 1회 → data/index.json
 *   node scripts/sync_prices.mjs --mode=history   # + /api/price-history (선별 상품)
 *   node scripts/sync_prices.mjs --mode=auto      # UTC 18시대면 history, 그 외 index
 *
 * 옵션: --limit=250 --delay=1200 --categories=cpu,gpu,ram,ssd --dry-run
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const API = 'https://jigumbuy.com';
const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');
const USER_AGENT = 'jigumbuy-openprice-sync/1.0 (+https://github.com/suhany558-cmd/jigumbuy-openprice)';
const API_KEY = String(process.env.JIGUMBUY_API_KEY || '').trim();

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    return m ? [m[1], m[2] ?? 'true'] : [a, 'true'];
  }),
);
const MODE = String(args.mode || 'auto');
const DRY = args['dry-run'] === 'true';
const DELAY = Number(args.delay || 1200);
const LIMIT = Number(args.limit || 320);
const OFFSET = Number(args.offset || 0);
const ONLY_CATEGORIES = args.categories ? String(args.categories).split(',').map((s) => s.trim()).filter(Boolean) : null;

/** PC 부품은 이력이 쓸모가 커서 먼저 담는다. 나머지는 판매처 수가 많은 순으로 채운다. */
const PC_FIRST = ['cpu', 'gpu', 'ram', 'ssd', 'motherboard', 'power', 'cooler', 'case', 'monitor', 'laptop', 'mac', 'mini-pc'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, {
        headers: {
          accept: 'application/json',
          'user-agent': USER_AGENT,
          origin: API,
          ...(API_KEY ? { 'x-jigumbuy-key': API_KEY } : {}),
        },
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) {
        console.warn(`! ${url} — HTTP ${res.status}`);
        return null;
      }
      return await res.json();
    } catch (e) {
      if (i === tries - 1) {
        console.warn(`! ${url} — ${e.message}`);
        return null;
      }
      await sleep(1500 * (i + 1));
    }
  }
  return null;
}

const kstDay = (iso) => {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
};

async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 1) + '\n');
}

function pickTargets(products) {
  const rank = (p) => {
    const i = PC_FIRST.indexOf(String(p.category || '').toLowerCase());
    return i === -1 ? PC_FIRST.length : i;
  };
  const sorted = [...products].sort((a, b) => {
    const dr = rank(a) - rank(b);
    if (dr) return dr;
    const da = Number(a.offer_count) || 0;
    const db = Number(b.offer_count) || 0;
    if (db !== da) return db - da;
    return String(a.product_id).localeCompare(String(b.product_id));
  });
  const filtered = ONLY_CATEGORIES
    ? sorted.filter((p) => ONLY_CATEGORIES.includes(String(p.category || '').toLowerCase()))
    : sorted;
  return filtered.slice(OFFSET, OFFSET + LIMIT);
}

async function syncIndex() {
  const catalog = await getJson(`${API}/api/catalog`);
  if (!Array.isArray(catalog) || !catalog.length) throw new Error('/api/catalog 응답이 비었습니다');
  const products = catalog
    .filter((r) => r && r.product_id && r.product_name)
    .map((r) => ({
      product_id: String(r.product_id),
      name: String(r.product_name).replace(/\s+/g, ' ').trim(),
      category: String(r.category || ''),
      brand: String(r.brand || ''),
      pcode: String(r.pcode || ''),
      slug: String(r.sku_key || ''),
      // 카탈로그 응답에는 정식 /p/ 슬러그가 없어서(한글 슬러그는 로마자화됨) 사람이 열 수 있는 검색 링크를 기본으로 두고,
      // 기계용으로 제품 API 주소를 함께 남긴다. 정식 /p/ 주소는 history 파일의 url 필드에 있다.
      url: `${API}/search?q=${encodeURIComponent(String(r.product_name).replace(/\s+/g, ' ').trim())}`,
      api_product: `${API}/api/ext/product?pid=${encodeURIComponent(String(r.product_id))}`,
      price_history_api: `${API}/api/price-history?product_id=${encodeURIComponent(String(r.product_id))}`,
      price_krw: Number(r.current_price) || 0,
      observed_day: kstDay(r.price_observed_at || r.last_collected_at || ''),
      offer_count: Number(r.offer_count) || 0,
    }));
  const index = {
    generated_at: new Date().toISOString(),
    generated_at_kst: new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace('Z', '+09:00'),
    source: API,
    license: 'CC BY 4.0',
    attribution_required: true,
    attribution: '출처: 지금사(jigumbuy.com) — 제품 페이지 링크와 관측일(KST)을 함께 표기하세요.',
    currency: 'KRW',
    price_includes_shipping: true,
    price_note: '판매처에서 확인한 배송비 포함 확인가입니다. 쿠폰·카드·재고에 따라 결제 금액은 달라집니다.',
    count: products.length,
    products,
  };
  if (!DRY) await writeJson(path.join(DATA, 'index.json'), index);
  return index;
}

async function syncHistory(index) {
  const targets = pickTargets(index.products);
  const meta = (await readJson(path.join(DATA, 'meta.json'), {})) || {};
  const prev = new Map((meta.history_products || []).map((x) => [x.product_id, x]));
  const done = new Map(prev); // 이전 실행(다른 offset)에서 받은 목록도 유지한다
  let fetched = 0;
  let unchanged = 0;

  for (const p of targets) {
    const file = path.join(DATA, 'history', p.category || 'etc', `${p.product_id}.json`);
    const doc = await getJson(`${API}/api/price-history?product_id=${encodeURIComponent(p.product_id)}`);
    fetched += 1;
    if (!doc || doc.ok !== true || !Array.isArray(doc.history) || !doc.history.length) {
      const old = prev.get(p.product_id);
      if (old) done.set(p.product_id, old);
      await sleep(DELAY);
      continue;
    }
    const fingerprint = `${doc.days}:${doc.summary?.last_day || ''}:${doc.summary?.median || 0}`;
    const old = prev.get(p.product_id);
    if (old && old.fingerprint === fingerprint) {
      unchanged += 1;
      done.set(p.product_id, old);
      await sleep(DELAY);
      continue;
    }
    const out = {
      product_id: String(doc.product_id || p.product_id),
      name: String(doc.product?.name || p.name),
      slug: String(doc.product?.slug || p.slug || ''),
      category: p.category,
      url: doc.product?.slug
        ? `${API}/p/${encodeURIComponent(String(doc.product.slug))}`
        : `${API}/search?q=${encodeURIComponent(String(doc.product?.name || p.name))}`,
      source: API,
      license: 'CC BY 4.0',
      attribution: '출처: 지금사(jigumbuy.com) — 링크와 관측일(KST)을 함께 표기하세요.',
      currency: 'KRW',
      price_includes_shipping: true,
      observed_days: doc.days || doc.history.length,
      summary: doc.summary || null,
      history: doc.history.map((h) => ({
        day: h.day,
        low: Number(h.low),
        high: Number(h.high),
        observations: Number(h.observations || 0),
      })),
      updated_at: new Date().toISOString(),
    };
    if (!DRY) await writeJson(file, out);
    done.set(out.product_id, { product_id: out.product_id, category: p.category, fingerprint, days: out.history.length });
    await sleep(DELAY);
  }

  meta.history_products = [...done.values()].sort((a, b) => String(a.product_id).localeCompare(String(b.product_id)));
  meta.updated_at = new Date().toISOString();
  meta.requests_this_run = fetched;
  if (!DRY) await writeJson(path.join(DATA, 'meta.json'), meta);
  return { fetched, unchanged, written: done.size };
}

/** 네트워크 없이 data/history/*.json 만 훑어 meta.json 을 다시 만든다(수동 보정용). */
async function rebuildMeta() {
  const { readdir } = await import('node:fs/promises');
  const entries = [];
  for (const cat of await readdir(path.join(DATA, 'history')).catch(() => [])) {
    const dir = path.join(DATA, 'history', cat);
    for (const f of await readdir(dir).catch(() => [])) {
      if (!f.endsWith('.json')) continue;
      const doc = await readJson(path.join(dir, f), null);
      if (!doc) continue;
      entries.push({
        product_id: doc.product_id,
        category: cat,
        days: Array.isArray(doc.history) ? doc.history.length : 0,
        fingerprint: `${doc.observed_days}:${doc.summary?.last_day || ''}:${doc.summary?.median || 0}`,
      });
    }
  }
  const meta = (await readJson(path.join(DATA, 'meta.json'), {})) || {};
  meta.history_products = entries.sort((a, b) => String(a.product_id).localeCompare(String(b.product_id)));
  meta.updated_at = new Date().toISOString();
  meta.rebuilt_from_files = entries.length;
  if (!DRY) await writeJson(path.join(DATA, 'meta.json'), meta);
  console.log(`meta: ${entries.length} history files`);
  return entries.length;
}

async function main() {
  if (MODE === 'meta') {
    await rebuildMeta();
    return;
  }
  const startUtcHour = new Date().getUTCHours();
  const runHistory = MODE === 'history' || (MODE === 'auto' && startUtcHour >= 18 && startUtcHour < 20);
  console.log(`mode=${MODE} history=${runHistory} limit=${LIMIT} delay=${DELAY}ms dry=${DRY}`);

  const index = await syncIndex();
  console.log(`index: ${index.count} products`);

  if (runHistory) {
    const r = await syncHistory(index);
    console.log(`history: fetched ${r.fetched} · unchanged ${r.unchanged} · files ${r.written}`);
  } else {
    console.log('history: skipped (index-only run)');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
