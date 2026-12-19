// 메모 최대 길이
export const LINK_MEMO_MAX_LENGTH = 1000

// 한 요청에서 원자적으로 폴더를 이동할 수 있는 최대 링크 수
export const MAX_BULK_MOVE_LINKS = 100

// 직접 일치하는 키워드 후보는 모두 찾고, 의미 검색에서만 가까운 30개를 추가한다.
export const SEARCH_VECTOR_CANDIDATE_LIMIT = 30

// 하이브리드 검색: 점수 반올림 자릿수(1e5 = 소수점 5자리).
// 응답 값과 커서 비교 값에 같은 정밀도를 써서 페이지 경계가 어긋나지 않게 한다.
export const LINK_SEARCH_SCORE_PRECISION = 1e5
