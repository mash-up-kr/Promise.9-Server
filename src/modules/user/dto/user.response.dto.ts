import { ApiProperty } from '@nestjs/swagger'

const TIMESTAMP_EXAMPLE = '2026-07-06T12:34:56.000Z'

export class MeResponseDto {
    @ApiProperty({ example: 1 })
    userId!: number

    @ApiProperty({ example: 'user@example.com', description: '대표 이메일' })
    email!: string

    @ApiProperty({ example: 'google', description: '소셜 로그인 제공자' })
    provider!: string

    @ApiProperty({
        type: String,
        format: 'date-time',
        example: TIMESTAMP_EXAMPLE,
        description: '가입 일시 (ISO 8601)',
    })
    createdAt!: string

    @ApiProperty({
        type: String,
        format: 'date-time',
        nullable: true,
        example: null,
        description:
            '앱 튜토리얼을 끝내거나 건너뛴 일시 (ISO 8601). null 이면 아직 보지 않은 사용자',
    })
    appTutorialFinishedAt!: string | null
}

export class AppTutorialResponseDto {
    @ApiProperty({
        type: String,
        format: 'date-time',
        example: TIMESTAMP_EXAMPLE,
        description: '처음 기록된 튜토리얼 완료 일시 (ISO 8601)',
    })
    appTutorialFinishedAt!: string
}
