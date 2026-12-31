# 지금사 OpenPrice — 한국 PC 부품·IT 기기 가격 공개 데이터

**BuildCores OpenDB 와 정반대를 엽니다.** 그쪽은 부품 스펙만 열고 가격은 "제약 때문에 제공할 수 없다"고 닫았습니다. 지금사는 **가격만** 엽니다 — 부품마다 일별 최저·최고 확인가와 90일 중위가, 판매처 수, 관측일.

- 원천: [지금사(jigumbuy.com)](https://jigumbuy.com) — 판매처에서 실제로 확인한 **배송비 포함 확인가**
- 갱신: GitHub Actions 가 하루 3회(이력은 하루 1회) 동기화
- 라이선스: **CC BY 4.0** (출처 표기 조건, 비상업 제한 없음)
- 규모: 카탈로그 890종 현재가 + PC 부품 중심 300여 종의 90일 일별 이력

```
data/index.json                     전체 제품 현재가 + 관측일 + 판매처 수
data/history/<category>/<id>.json   제품별 90일 일별 low/high + 중위가 요약
data/meta.json                      수록 제품 목록·갱신 시각
schema/*.json                       위 파일들의 JSON Schema
```

---

## 왜 열었나

가격 비교에서 가장 비싼 것은 **가격이 아니라 "같은 모델인지"를 확인한 기록**입니다. 지금사는 2026년 9월부터 같은 제품 ID로 매일 확인가를 쌓아 왔고, 그 기록을 링크 조건 하나로 공개합니다. AI 검색·봇·블로거·B2B 견적 도구가 이 데이터를 인용할 때 `jigumbuy.com` 링크가 따라오는 구조입니다.

## 바로 쓰는 법

### 1) 파일로 (git clone / raw URL)

```bash
curl -s https://raw.githubusercontent.com/suhany558-cmd/jigumbuy-openprice/main/data/index.json | jq '.products[] | select(.category=="gpu") | {name, price_krw, observed_day}' | head
```

```jsonc
// data/history/gpu/gpu_5070.json
{
  "product_id": "gpu_5070",
  "name": "COLORFUL RTX 5070 GAMING 12GB",
  "slug": "rtx-5070",
  "category": "gpu",
  "url": "https://jigumbuy.com/p/rtx-5070",
  "license": "CC BY 4.0",
  "currency": "KRW",
  "price_includes_shipping": true,
  "observed_days": 61,
  "summary": { "median": 1299000, "q1": 1268980, "q3": 1429990, "period_low": 1231800, "period_high": 1561990, "last_low": 1430000, "last_day": "2026-12-14", "vs_median_pct": 10.1 },
  "history": [ { "day": "2026-09-18", "low": 1254860, "high": 1270000, "observations": 3 }, ... ]
}
```

### 2) 실시간 API (키·로그인 없음, CORS 허용)

| 엔드포인트 | 무엇을 |
|---|---|
| `GET https://jigumbuy.com/api/search?q=<상품명>&limit=12` | 모델명·긴 상품명 검색 → `id`·`slug`·확인가·관측일. 정규화 사다리(exact→relaxed→model)로 0건을 줄였고, `match.confidence`·`observed_label` 을 함께 줍니다. |
| `GET https://jigumbuy.com/api/price-history?product_id=<id 또는 slug>` | 90일 일별 low/high + `summary`(중위가·사분위·기간 최저). |
| `GET https://jigumbuy.com/api/ext/product?pid=<id>` | 현재 확인가·최근 90일 최저/최고·판매처 수. |
| `GET https://jigumbuy.com/api/deals` | 오늘 실제로 내린 제품(의심가·단일 판매처 제외). |
| `GET https://jigumbuy.com/feed.xml` | 급락 RSS. |
| `POST https://jigumbuy.com/mcp` | MCP(JSON-RPC). 공식 Registry `com.jigumbuy/price`. 도구: `search_products`·`compare_products`·`get_price_history`·`what_changed_since`·`recommend_3d_build`·`check_compatibility`. |

> **전체 카탈로그 `GET https://jigumbuy.com/api/catalog` 은 2026-12-31(462차)부터 공개 호출이 닫혔습니다.** 지금사 페이지(브라우저) 내부용 bulk 목록이라 외부에서 그대로 부르면 `403 bulk_api_restricted` 가 돌아옵니다. 등록 제품 전체와 현재가는 이 저장소의 `data/index.json` 을 쓰세요 — 그 파일은 지금사 소유 동기화 파이프라인이 전용 파트너 키(`x-jigumbuy-key`)로 `/api/catalog` 을 하루 3회 받아 갱신합니다. 제품 단건 조회는 위의 공개 엔드포인트(`/api/search`·`/api/price-history`·`/api/ext/product`)를 쓰면 됩니다.

### 3) AI에게 물어보기

```
POST https://jigumbuy.com/mcp
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_products","arguments":{"query":"삼성전자 DDR5 16GB PC5-44800"}}}
```

---

## 이 데이터로 만든 것 (Showcase)

이 저장소 데이터를 쓰는 사이트·봇·도구를 여기에 모읍니다. 직접 만들었으면 PR 로 한 줄 추가해 주세요 — 이 목록이 곧 이 데이터의 인용 표면입니다.

| 프로젝트 | 무엇을 | 링크 |
|---|---|---|
| 지금사 가격 배지 | 다나와·스마트스토어·쿠팡 상품 페이지에 90일 중위가를 한 줄로 표시하는 브라우저 확장·유저스크립트 | [저장소](https://github.com/suhany558-cmd/jigumbuy/tree/main/jigumbuy-badge-extension) |
| 지금사 MCP | ChatGPT·Claude 등에서 한국 PC 부품 가격을 조회하는 원격 MCP 서버(`com.jigumbuy/price`) | [문서](https://jigumbuy.com/mcp) |
| 지금사 3D 쇼룸 | 부품을 조립해 보고 치수·호환성을 확인하는 3D 미리보기 | [쇼룸](https://jigumbuy.com/showroom) |
| _(여기에 당신의 프로젝트를)_ | PR 환영 | — |

> **제보**: 이 데이터를 쓰는 프로젝트를 알려 주시면 목록에 올리고, 데이터 구조 변경 시 미리 알려 드립니다. [이슈](https://github.com/suhany558-cmd/jigumbuy-openprice/issues) 또는 [문의](https://jigumbuy.com/contact).

---

## 데이터를 읽을 때 지켜야 할 것

1. **관측일(KST)을 항상 함께 표기**하세요. 관측이 없는 날은 비워 두었고, 값을 채우거나 보간하지 않았습니다.
2. 가격은 **배송비 포함 확인가**입니다. 쿠폰·카드·재고에 따라 실제 결제 금액은 달라집니다.
3. **과거 최저가를 현재 판매가나 미래 예측으로 쓰지 마세요.**
4. 인용할 때 출처 `지금사(jigumbuy.com)` 과 해당 제품 링크를 남겨 주세요(CC BY 4.0 조건).
5. 왜곡·재조합해 "지금사가 말했다"는 형태로 쓰지 마세요.

## 갱신 방식

`.github/workflows/sync.yml` 이 하루 3회(03:10 / 11:10 / 19:10 KST) 실행됩니다.

- 매 실행: `/api/catalog` 1회(사이트 내부 bulk 목록 · GitHub Actions 시크릿 `JIGUMBUY_API_KEY` 를 `x-jigumbuy-key` 헤더로) → `data/index.json`
- UTC 18시대 실행(03:10 KST)만: `/api/price-history` 로 90일 이력 동기화(호출 간 1.2초 간격, 캐시 파괴 파라미터 없음)
- 변경분만 파일이 바뀌고 커밋 메시지에 `[skip ci]` 를 붙입니다.

로컬 실행:

```bash
node scripts/sync_prices.mjs --mode=index
node scripts/sync_prices.mjs --mode=history --limit=110 --offset=0
node scripts/sync_prices.mjs --mode=meta   # 파일에서 meta.json 재구성(네트워크 0)
```

---

## English

**OpenPrice** is an open price dataset for Korean PC parts and IT devices, published by [jigumbuy.com](https://jigumbuy.com). Where BuildCores OpenDB opens specs but withholds prices, we open **prices only**: per-product daily low/high, 90-day median with quartiles, seller counts, and the KST observation date.

- `data/index.json` — current price for all 890 catalog products
- `data/history/<category>/<id>.json` — 90-day daily low/high + summary
- Live, keyless, CORS-enabled API: `/api/search`, `/api/price-history`, `/api/ext/product`, `/api/deals`, and an MCP server at `/mcp`
- The full catalog dump `GET /api/catalog` is site-internal since 2026-12-31 (462nd deploy) and returns `403 bulk_api_restricted` to outside callers; use `data/index.json` in this repo instead (refreshed 3×/day by the owner's pipeline with a dedicated partner key)
- License: **CC BY 4.0** — attribution to `jigumbuy.com` with a product link required; commercial use allowed
- Prices include shipping as observed at the seller. Always show the observation date; never interpolate missing days or present a historical low as a current or future price.

Built something with this data? Add a row to the **Showcase** table above via PR — we will list it, and we will tell you before changing the data format.

---

## 라이선스

데이터: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · 수집 스크립트: MIT.
출처 표기: `지금사(jigumbuy.com)` + 제품 링크.
