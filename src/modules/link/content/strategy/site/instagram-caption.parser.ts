const VIEW_MORE = 'View more on Instagram'
const LIKES = /^(?:[\d,.]+[KM]? likes?|Be the first to like this)$/i
const ACTION = /^(?:Like|Comment|Share|Save|Follow|Play)$/
const ACCOUNT = /^(?!\.+$)[A-Za-z0-9_.]{1,30}(?:\*?Verified\*?)?$/
const PROFILE_STATS = /^[\d,.]+[KM]? posts? · [\d,.]+[KM]? followers?$/i
const COMMENT_INPUT = /^Add a comment(?:\.\.\.|…)(?:\*?Instagram\*?)?$/
const COMMENT_LINK = /^View all [\d,.]+ comments?$/

// 본문 단락은 그대로 두고 헤더와 댓글 경계를 찾을 때만 빈 줄을 건너뛴다.
function nextLine(lines: string[], from: number): number {
    while (lines[from] === '') from++
    return from
}

function skipActions(lines: string[], from: number): number {
    let i = from
    while (ACTION.test(lines[i])) i = nextLine(lines, i + 1)
    return i
}

function findCaptionStart(lines: string[]): number | null {
    const profile = lines.indexOf('View profile')
    const marker = lines.findIndex(
        (line, i) =>
            line === VIEW_MORE ||
            (profile !== -1 && i > profile && LIKES.test(line)),
    )
    if (marker === -1) return null

    const first = nextLine(lines, marker + 1)
    const afterButton = lines[marker] === VIEW_MORE
    let i = afterButton ? skipActions(lines, first) : first
    const header = lines.slice(0, marker)

    // 낯선 버튼이 섞여도 이어지는 좋아요 줄로 작성자 위치를 찾는다.
    // 이미 확인된 작성자 뒤의 '123 likes'는 본문으로 남긴다.
    if (afterButton && !LIKES.test(lines[i]) && !header.includes(lines[i])) {
        const following = skipActions(lines, nextLine(lines, i + 1))
        if (LIKES.test(lines[following])) i = following
    }
    if (afterButton && LIKES.test(lines[i])) i = nextLine(lines, i + 1)
    const candidate = lines[i]
    if (!candidate || candidate === VIEW_MORE) return null
    if (!ACCOUNT.test(candidate)) return i

    const next = nextLine(lines, i + 1)
    if (PROFILE_STATS.test(lines[next])) {
        return skipActions(lines, nextLine(lines, next + 1))
    }

    const afterControls = !afterButton || i !== first
    if (
        afterControls ||
        header.includes(candidate) ||
        candidate.endsWith('*Verified*')
    ) {
        return next
    }

    // 계정명처럼 보이는 첫 줄뿐이라면 작성자 정보를 본문으로 쓰지 않는다.
    // 뒤에 문장이 이어지면 첫 줄도 제목일 수 있으므로 함께 보존한다.
    return lines.slice(next).some((line) => /[\p{L}\p{N}]/u.test(line))
        ? i
        : next
}

function findCaptionEnd(lines: string[]): number | null {
    let end = lines.length
    if (lines[end - 1] === 'Instagram') {
        end--
        while (lines[end - 1] === '') end--
    }
    const input = COMMENT_INPUT.test(lines[end - 1])
    if (input) end--

    // 마지막 댓글 링크 뒤에 계정명과 댓글이 이어지면 해당 블록을 통째로 제외한다.
    for (let i = end - 1; i >= 0; i--) {
        if (!COMMENT_LINK.test(lines[i])) continue
        const next = nextLine(lines, i + 1)
        if (
            next >= end ||
            (ACCOUNT.test(lines[next]) && nextLine(lines, next + 1) < end)
        ) {
            return i
        }
    }
    return input ? end : null
}

export function parseInstagramCaption(text: string | null): string | null {
    if (!text) return null
    const lines = text
        .replace(/\r\n?/g, '\n')
        .trim()
        .split('\n')
        .map((line) => line.trim().replace(/\\([\\`*_[\]{}()#+.!<>~-])/g, '$1'))
    const end = findCaptionEnd(lines)
    if (end === null) return null
    const post = lines.slice(0, end)
    const start = findCaptionStart(post)
    return start === null ? null : post.slice(start).join('\n').trim() || null
}
