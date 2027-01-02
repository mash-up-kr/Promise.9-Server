import { parseInstagramCaption } from './instagram-caption.parser'

// 실제 embed 구조에서 계정명과 본문을 바꾼 예시. 빈 줄도 단락의 일부다.
const hiddenLikes = String.raw`city\_guide
Seoul
View profile
city\_guide
42 posts · 3K followers
View more on Instagram
city\_guide

비 오는 날 걷는 길

@city\_guide #산책

View all 2 comments
Add a comment…*Instagram*`

const reel = `film.club
Original audio
View profile
Play
Watch on Instagram
film.club
42 posts · 3K followers
View more on Instagram
Follow
Like
Comment
Share
Save
291 likes
film.club
이번 주 상영작
View all 3 comments
reader
다음 주에도 상영하나요?
Add a comment...
Instagram`

describe('Instagram 캡션 추출', () => {
    it('좋아요를 숨긴 게시물에서 단락과 계정 언급을 보존한다', () => {
        expect(parseInstagramCaption(hiddenLikes)).toBe(
            '비 오는 날 걷는 길\n\n@city_guide #산책',
        )
    })

    it('릴스의 반응 버튼과 다른 사람의 댓글을 모두 제외한다', () => {
        expect(parseInstagramCaption(reel)).toBe('이번 주 상영작')
    })

    it('캡션에 인용한 UI 문구는 댓글 영역과 구분한다', () => {
        const text = `author
View profile
1 like
author
View profile
123 likes
View all 3 comments

이 문구가 보이면 참여 완료
View all 1 comment
Add a comment…`
        expect(parseInstagramCaption(text)).toBe(
            'View profile\n123 likes\nView all 3 comments\n\n이 문구가 보이면 참여 완료',
        )
    })

    it('공동 작성자 표기와 인증 배지가 있어도 캡션을 찾는다', () => {
        const text = [
            'collab and studio',
            'View profile',
            '*Play*Watch on Instagram',
            '2.1K likes',
            'studio*Verified*',
            '오늘의 작업  ',
            'View all 1 comment',
            'Instagram',
        ].join('\r\n')
        expect(parseInstagramCaption(text)).toBe('오늘의 작업')
    })

    it('작성자 표시가 빠져도 영문 첫 줄을 임의로 버리지 않는다', () => {
        const text = `View more on Instagram
Hello
두 번째 줄
Add a comment...`
        expect(parseInstagramCaption(text)).toBe('Hello\n두 번째 줄')
    })

    it('작성자 뒤에 나오는 한 단어 캡션은 버튼으로 처리하지 않는다', () => {
        const text = `studio
View profile
Be the first to like this
studio
Save
Add a comment...`
        expect(parseInstagramCaption(text)).toBe('Save')
    })

    it('프로필과 좋아요가 생략된 게시물도 댓글 링크까지 읽는다', () => {
        const text = `writer
View more on Instagram
writer
🍓
View all 48 comments`
        expect(parseInstagramCaption(text)).toBe('🍓')
    })

    it.each([
        [
            '공통 화면',
            'Instagram\nView this post on Instagram\nA post shared by example\nInstagram',
        ],
        [
            '버튼과 좋아요만 남은 화면',
            'View profile\nView more on Instagram\nPlay\n291 likes\nAdd a comment...',
        ],
        [
            '프로필 카드만 있는 화면',
            'View more on Instagram\nwriter\n42 posts · 3K followers\nLike\nComment\nShare\nSave\nAdd a comment…',
        ],
        [
            '댓글만 있는 게시물',
            'View more on Instagram\nwriter\nView all 2 comments\nreader\n다른 사람의 댓글\nAdd a comment...',
        ],
        [
            '캡션 끝을 확인할 수 없는 응답',
            'View profile\n1 like\nwriter\n본문\n알 수 없는 하단 영역',
        ],
    ])('%s에서는 캡션을 반환하지 않는다', (_, text) => {
        expect(parseInstagramCaption(text)).toBeNull()
    })
})
