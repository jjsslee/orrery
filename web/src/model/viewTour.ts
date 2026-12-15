import { uiText } from '../i18n';
import type { ViewMode } from './store';

export interface TourStep { target: string; title: string; body: string }

export function tourSteps(view: ViewMode, hasCleanup = true): TourStep[] {
  const search = {
    target: '.rail .search',
    title: uiText('원하는 자원 찾기'),
    body: uiText('이름이나 ID로 찾고 망 구분과 외부 접근 경로를 함께 선택하세요. 유형·상태·태그로도 좁힐 수 있습니다. 검색창이 안 보이면 상단 필터를 여세요.'),
  };
  switch (view) {
    case 'topology': return [
      search,
      { target: '.map-modes', title: uiText('지도 보기 방식'),
        body: uiText('경로 보기에서 한 경로를 따라가거나 자원 지도에서 전체 자원을 2D·3D로 살펴보세요. 전체 지도에서는 개별 연결을 볼 수 있습니다.') },
      { target: '.path-card, .group-node, .path-empty button, .full-map .canvas-toolbar', title: uiText('연결 따라가기'),
        body: uiText('자원을 선택하면 상세 패널이 열립니다. 연결된 자원 이름을 눌러 이동하세요. 선과 색의 의미는 도식 가이드에서 볼 수 있습니다.') },
    ];
    case 'types': return [
      search,
      { target: '.tv-sort', title: uiText('목록 정렬하기'),
        body: uiText('상태순으로 위험·주의 자원을 먼저 보거나 이름순으로 정렬하세요. 활동량순은 조회한 지표를 사용합니다.') },
      { target: '.tv-table tbody tr, .tv-empty', title: uiText('상세 정보와 위치 보기'),
        body: uiText('행을 누르면 자원 설정과 관계를 볼 수 있습니다. 이름 옆 조준 아이콘을 누르면 지도에서 해당 자원을 찾습니다.') },
    ];
    case 'monitoring': return [
      { target: '.mw-search', title: uiText('비교할 자원 찾기'),
        body: uiText('이름이나 태그로 검색하고 결과에서 추가를 누르세요. 최대 8개까지 함께 볼 수 있습니다. CloudWatch 지표 조회에는 비용이 발생할 수 있습니다.') },
      { target: '.mw-tray-head', title: uiText('자주 보는 조합 저장하기'),
        body: uiText('구성 저장을 누르면 같은 자원을 다시 불러올 수 있습니다. 선택한 자원 이름을 누르면 해당 자원을 기준으로 관련 자원이 표시됩니다.') },
      { target: '.mw-toolbar', title: uiText('같은 기간으로 지표 비교하기'),
        body: uiText('기간을 바꾸면 선택한 자원의 지표를 다시 조회합니다. 자동 갱신을 켜면 이 화면이 보이는 동안 주기적으로 조회합니다.') },
      { target: '.mw-related > header', title: uiText('관련 자원 함께 보기'),
        body: uiText('연결 관계나 같은 태그로 찾은 자원을 비교에 추가하세요. 구성에 표시된 연결만으로 실제 통신 여부를 알 수는 없습니다.') },
    ];
    case 'pipelines': return [
      { target: '.pipeline-toolbar > button', title: uiText('배포 보드 구성하기'),
        body: uiText('파이프라인 추가에서 이름이나 태그로 찾아 선택하세요. 선택 목록은 프로필·계정·리전별로 저장됩니다.') },
      { target: '.pipeline-summary', title: uiText('진행 중이거나 실패한 배포 찾기'),
        body: uiText('상태를 눌러 해당 파이프라인만 보세요. 전체를 누르면 저장한 목록이 다시 보입니다.') },
      { target: '.pipeline-inspector header, .pipeline-inspector .pipeline-empty', title: uiText('실패 원인과 이력 확인하기'),
        body: uiText('보드에서 파이프라인 이름을 누르면 단계별 결과와 최근 실행이 여기에 표시됩니다. 과거 실행을 선택해도 보드는 최신 상태를 유지합니다.') },
    ];
    case 'security': return [
      { target: '.sec-shortcut', title: uiText('WAF가 빠진 진입점 찾기'),
        body: uiText('적용 누락 후보를 누르면 WAF가 직접 연결되지 않은 진입점만 보입니다. 정책 이름을 누르면 규칙과 기본 동작을 볼 수 있습니다.') },
      { target: '.sec-inventory header', title: uiText('점검할 설정 고르기'),
        body: uiText('데이터를 선택하면 디스크 암호화와 S3 공개 차단 설정을 볼 수 있습니다. 검색창에는 자원 이름이나 볼륨 ID를 입력하세요.') },
      { target: '.sec-results', title: uiText('누락과 미확인 구분하기'),
        body: uiText('적용 누락 후보는 설정이 빠진 것으로 확인된 항목입니다. 미확인은 판단할 정보가 부족한 항목입니다.') },
      { target: '.sec-table .sec-reason, .sec-table p', title: uiText('판단 근거 읽기'),
        body: uiText('설명 아래에서 대상 디스크와 같은 세부 정보를 확인하세요. 자원 이름을 누르면 설정과 연결 관계가 열립니다.') },
    ];
    case 'cleanup': return hasCleanup ? [
      { target: '.cleanup-toolbar', title: uiText('점검할 자원 좁히기'),
        body: uiText('이름이나 ID로 검색하거나 점검 유형을 고르세요. 현재 상태만으로 미사용 여부를 확정할 수는 없습니다.') },
      { target: '.cleanup-row, .cleanup-list-empty', title: uiText('자원별 근거 살펴보기'),
        body: uiText('목록에서 자원을 선택하면 현재 상태와 연결 관계를 볼 수 있습니다. 이력 조회·30일 분석을 누르면 관리 변경 기록을 조회합니다.') },
      { target: '.cleanup-toolbar button', title: uiText('목록 이력 한 번에 조회하기'),
        body: uiText('현재 목록에서 최대 20개의 CloudTrail 관리 이력을 조회합니다. 실제 사용량은 별도로 확인하세요. 여기서 자원이 삭제되지는 않습니다.') },
    ] : [
      { target: '.cleanup-heading button', title: uiText('점검 정보 불러오기'),
        body: uiText('구성 다시 수집으로 현재 계정의 점검 정보를 불러오세요. 목록이 표시되면 상단 사용법에서 이력 분석 방법을 볼 수 있습니다.') },
    ];
  }
}

const sessionViews = new Set<ViewMode>();
const storageKey = (view: ViewMode) => 'orrery.tour.' + view;

export function tourSeen(view: ViewMode): boolean {
  if (sessionViews.has(view)) return true;
  try { return window.localStorage.getItem(storageKey(view)) === '1'; }
  catch { return false; }
}

// Recognize visits from previous versions too. Other tabs keep their manual help.
export function shouldStartTour(): boolean {
  const views: ViewMode[] = ['topology', 'types', 'monitoring', 'pipelines', 'security', 'cleanup'];
  return !views.some(tourSeen);
}

export function markTourSeen(view: ViewMode) {
  sessionViews.add(view);
  try { window.localStorage.setItem(storageKey(view), '1'); }
  catch { /* Keep the per-view session fallback when storage is blocked. */ }
}
