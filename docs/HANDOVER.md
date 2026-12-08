# 인수인계장 (HANDOVER)

## 1. 지금 상태

- 브랜치: `main` (`HEAD`는 `4b3de14`, 작업 트리에 수정사항 반영 — 커밋/푸시하지 않음)
- 원인 파악:
  - 기존 작업 트리에는 `agent/075da440`(`ce31f07`, "글자 크기")의 파일이 `main`(`4b3de14`) 위에 그대로 덮어씌워져 있어, `main`에 이미 머지되어 있던 **PR #6(시계와 포스트잇 위젯을 한 창에서 여러 개 띄우기)** 및 **PR #7(작은 위젯 창에서 시계와 포스트잇 나란히 표시)** 기능이 전부 유실된 상태였습니다.
  - 또한 `agent/075da440` 자체에도 자동 정렬 시 `maxY` 제한으로 하단 위젯이 겹칠 수 있는 버그, PiP 실패 시 스트림 트랙 미정리 등 자잘한 결함이 있었습니다.
- 현재 상태:
  - `main`의 **시계·포스트잇 함께 띄우기(`?widgets=both`, Document PiP, 컴팩트 시계 `?widget=clock`, 작은 창 2열/축소 표시)** 기능과 `agent/075da440`의 **6종 시계 디자인·큰 시/분 글자 크기·다중 시계 위젯(최대 6개)·세계 시간대·12시간제 앞자리 0 제거·단일/전체 캔버스 PiP** 기능을 충돌 없이 하나로 통합했습니다.

## 2. 이번 변경

- `index.html`:
  - 메인 컨테이너 ID를 `clock-workspace`로 통일하고 상단 도구 모음에 `시계·포스트잇 함께 띄우기`(`#paired-open`, `href="?widgets=both"`)를 복원.
  - `#paired-workspace`와 `<template id="paired-views">`를 복원하되, 메인 툴바의 `#widget-count`와 ID가 중복되지 않도록 템플릿 내부 요소에 `data-role` 사용.
- `app.js`:
  - `?widgets=both`(포스트잇·시계 함께 보기), `?widget=clock` 및 `?widget=clock&clock=<id>`(컴팩트 시계 위젯), Document Picture-in-Picture(`openPairedWindow`, `createPairedViews`, `창 키우기`, `시계와 포스트잇 함께 추가`) 로직 복원 및 통합.
  - 메인 첫 번째 시계(`widgets[0]`)와 컴팩트 기본 시계(`main-clock`) 간 `my-clock-format` / `my-clock-face` / `my-clock-timezone` 양방향 `localStorage` + `storage` 이벤트 동기화 추가.
  - `crypto.randomUUID` 미지원 환경(`file://` 등)을 대비한 `createUniqueId()` 폴백 추가 및 `file://` 경로 안전 처리.
  - `moveWidgetTo()`의 `maxY` 계산을 위젯 수에 맞게 확장해 `자동 정렬` 시 하단 위젯 겹침 버그 수정.
  - `openPiP()` 실패 시 `video.srcObject` 트랙 정리 및 `removeWidget()`의 PiP 상태 전환 조건 보강.
- `style.css`:
  - `#paired-open` 툴바 버튼 스타일 및 `a:focus-visible` 포커스 스타일 추가.
  - `.paired-window`, `.paired-floating`, `.widget-board`, `.widget-panel`, `.clock-compact` 스타일을 `@media (max-width: 760px)` 뒤에 배치해 좁은 iframe에서도 모바일 레이아웃 규칙에 덮이지 않도록 정리.
  - 작은 창(`@media (max-width: 240px), (max-height: 185px)`)에서 6종 시계(플립·아날로그·스퀘어·로마·링·네온)가 모두 잘리지 않게 축소되도록 대응.
- `README.md`, `docs/USER_GUIDE.md`, `docs/HANDOVER.md`:
  - 통합된 기능 전체에 맞게 사용법과 문서 작성·갱신.

## 3. 남은 일

- 사용자가 변경 내역을 확인한 뒤 git commit·push 및 GitHub Pages 반영 여부를 결정.
- 원격/로컬에 남아 있는 오래된 `agent/*` 브랜치 정리 여부는 사용자가 직접 결정.

## 4. 확인하지 못한 것

- 본 실행 환경에는 헤드리스 브라우저 실행 도구가 허용되어 있지 않아 실제 브라우저(Chrome/Edge 데스크톱, iPad Safari, 모바일 브라우저)에서의 시각 렌더링, 드래그 인터랙션, Canvas PiP, Document PiP, `../my-memo/` 연동 동작은 직접 화면으로 실행 검증하지 못했습니다.
- `node --check app.js` 문법 검사와 HTML/CSS/JS 정적 참조·상대 경로·ID 중복 검증만 완료했습니다.
