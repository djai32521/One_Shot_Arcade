# 👾 원샷 아케이드 (One Shot Arcade)

> **Google AI Studio · Gemini API + Canvas 2D**로 만든 무료 레트로 미로 게임
> 사진 한 장을 찍거나 올리면 브라우저가 그 자리에서 **16×16 8비트 스프라이트**로 바꾸고, 그 캐릭터가 주인공인 CRT 오락실 미로 게임이 시작됩니다. Gemini는 사진을 보고 게임 제목·주인공 이름·적 4마리의 이름을 지어 '나만의 오락기'를 만들어 주고, 게임이 끝나면 오락실 해설자처럼 플레이를 중계합니다.

**🔗 바로 플레이:** https://djai32521.github.io/One_Shot_Arcade/
**🧪 데모 모드(API 키 없이 모든 기능):** https://djai32521.github.io/One_Shot_Arcade/?demo

![원샷 아케이드 게임 화면](docs/game_ko.png)

## 주요 기능

| 기능 | 설명 |
|---|---|
| 📷 사진 → 스프라이트 | 업로드·웹캠 사진을 가운데 정사각형으로 자르고 16×16으로 축소 → 테두리와 이어진 배경을 투명 처리 → 16색 CRT 팔레트로 양자화 → 검은 외곽선. 전부 브라우저 안에서 처리 |
| 🎨 AI 픽셀 아트 | 이미지 모델(`gemini-nano-banana-3`)이 사진을 8비트 캐릭터 일러스트로 다시 그린 뒤 같은 방식으로 16×16 변환 |
| 🕹️ AI 오락기 | Gemini가 사진을 보고 게임 제목·주인공 이름·광고 문구·적 4마리(이름+성격)를 **구조화 출력(JSON)**으로 생성 |
| 🌀 매번 새 미로 | 21×21 미로를 시드 기반 DFS로 파고 좌우 대칭 + 막다른 길 제거 → 스테이지마다 다른 미로 |
| 👻 글리치 4마리 | 추격형 · 앞질러 막기형 · 무작위형 · 구석 지킴형. 처음 4초는 흩어지기 |
| ⚡ 전원 코인 | 네 귀퉁이의 큰 코인을 먹으면 6초간 글리치를 잡아먹을 수 있음(200→400→800→1600점) |
| 📺 AI 해설 | 게임이 끝나면 점수·스테이지·잡은 글리치 수를 읽고 오락실 해설자처럼 3문장 중계 + 등급(S~D) |
| 🐱 기본 캐릭터 | 사진이 없어도 고양이·로봇·슬라임 프리셋으로 바로 플레이 |
| 🔊 효과음 | 음원 파일 없이 WebAudio로 칩튠 효과음 합성 |
| 📱 모바일 | 스와이프 + 화면 방향 패드, 반응형 레이아웃 |
| 🌐 한국어 / English | 기본 한국어, 상단 버튼으로 전환 (`?lang=en`) |
| 🔒 개인정보 | 서버 없음. 사진은 AI 버튼을 누를 때만 Gemini로 전송, API 키는 브라우저 localStorage에만 저장 |

## 사용 방법

1. 키 없이도 기본 캐릭터를 고르고 **▶ START**(또는 Enter)를 눌러 바로 플레이할 수 있습니다.
2. **📷 사진 올리기** 또는 **🎥 웹캠 찰칵**으로 사진을 넣으면 즉시 픽셀 스프라이트가 만들어집니다.
3. AI 기능을 쓰려면 [Google AI Studio](https://aistudio.google.com/apikey)에서 **Get API key**로 무료 키를 발급해 오른쪽 위 **API 키**에 저장합니다. 기본 모델은 `gemini-4-neon`(빠름)이며 `gemini-4-carbon`(최고 성능), `gemini-helium`(가벼움), 직접 입력 중에서 고를 수 있습니다. 이미지 모델 이름도 바꿀 수 있습니다.
4. **🧠 AI 캐비닛 만들기**로 제목·적 이름을, **✨ AI 픽셀 아트**로 더 귀여운 스프라이트를 받아 보세요.
5. 방향키/WASD(모바일은 스와이프·패드)로 움직여 코인을 모두 먹으면 다음 스테이지!

## 핵심 코드 — 사진을 16색 스프라이트로

```js
// 1) 가운데 정사각형 → 16×16 축소
x2.drawImage(img, sx, sy, side, side, 0, 0, 16, 16);
// 2) 테두리 평균색과 비슷하고 테두리에 이어진 픽셀 = 배경 → 투명 (flood fill)
// 3) 채도를 1.25배 올린 뒤 16색 팔레트에서 가장 가까운 색(가중 RGB 거리)
const nearest = (r, g, b) => PAL.reduce((best, p) => (dist(p, r, g, b) < dist(best, r, g, b) ? p : best));
// 4) 투명 칸 중 캐릭터와 맞닿은 칸 = 검은 외곽선
```

## 핵심 코드 — 사진 + 구조화 출력으로 오락기 만들기

```js
const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent", {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
  body: JSON.stringify({
    contents: [{ role: "user", parts: [
      { inlineData: { mimeType: "image/jpeg", data: photoBase64 } },
      { text: "첨부한 사진 속 대상을 주인공으로 하는 80년대 오락실 미로 게임의 캐비닛을 만들어 주세요..." }
    ] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: CAB_SCHEMA } // {title, hero, tagline, enemies[4]}
  })
});
```

## 로컬 실행

빌드 과정이 없는 순수 HTML/CSS/JS 앱입니다.

```bash
git clone https://github.com/djai32521/One_Shot_Arcade.git
cd One_Shot_Arcade
npx serve .        # 또는 python -m http.server 8080
```

## 파일 구조

```
index.html   화면 구조 + SEO 메타태그 + JSON-LD
app.js       픽셀화, 미로 생성, 게임 루프·적 AI, Canvas 렌더, Gemini 호출(오락기·픽셀 아트·해설), 효과음
sprites.js   16색 팔레트, 기본 캐릭터 3종, 글리치 도트, 기본/데모 오락기 문구
i18n.js      한국어/영어 UI 문구
styles.css   CRT 스캔라인·곡면 효과, 반응형 레이아웃
```

## 시리즈: AI Studio 게임 31선

27번째 게임입니다. 전체 목록과 다른 게임은 블로그와 [GitHub 프로필](https://github.com/djai32521)에서 확인하세요.

## 라이선스

MIT

---

### English

**One Shot Arcade** — a free retro maze game built with Google AI Studio (Gemini API) and Canvas 2D. Snap or upload one photo and the browser turns it into a 16×16, 16-colour 8-bit sprite on the spot; that sprite becomes the hero of a CRT arcade maze. Gemini looks at the photo and names your cabinet (title, hero, tagline, four "glitch" enemies) with structured JSON output, an image model can redraw the photo as pixel art, and after game over an arcade commentator recaps your run. Fresh mirrored maze every stage, four enemy personalities, power coins, hi-score. Playable without an API key (`?demo` shows every feature). Default model `gemini-4-neon`. Korean by default, English via the top-right toggle.
