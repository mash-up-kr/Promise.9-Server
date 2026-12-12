import { validateDbEnvironment, validateEnvironment } from './environment'

const developmentEnvironment = {
    APP_ENV: 'development',
    DATABASE_URL_DEVELOPMENT: 'postgres://localhost:5432/promise9',
    JWT_ACCESS_SECRET: 'access-secret',
    JWT_REFRESH_SECRET: 'refresh-secret',
    GOOGLE_CLIENT_ID: 'google-client-id',
    KAKAO_CLIENT_ID: 'kakao-client-id',
    KAKAO_NATIVE_APP_KEY: 'kakao-native-app-key',
    APPLE_CLIENT_ID: 'apple-client-id',
}

const productionEnvironment = {
    APP_ENV: 'production',
    DATABASE_URL_PRODUCTION: 'postgres://user:password@db:5432/promise9',
    JWT_ACCESS_SECRET: 'access-secret',
    JWT_REFRESH_SECRET: 'refresh-secret',
    GOOGLE_CLIENT_ID: 'google-client-id',
    KAKAO_CLIENT_ID: 'kakao-client-id',
    KAKAO_NATIVE_APP_KEY: 'kakao-native-app-key',
    APPLE_CLIENT_ID: 'apple-client-id',
    OPENAI_API_KEY: 'openai-api-key',
    EXPO_ACCESS_TOKEN: 'expo-access-token',
}

describe('validateEnvironment', () => {
    it('Expo access token은 선택 사항이며 공백 설정을 거부한다', () => {
        expect(
            validateEnvironment(developmentEnvironment).EXPO_ACCESS_TOKEN,
        ).toBeUndefined()
        expect(
            validateEnvironment({
                ...developmentEnvironment,
                EXPO_ACCESS_TOKEN: ' expo-token ',
            }).EXPO_ACCESS_TOKEN,
        ).toBe('expo-token')
        expect(() =>
            validateEnvironment({
                ...developmentEnvironment,
                EXPO_ACCESS_TOKEN: ' ',
            }),
        ).toThrow('EXPO_ACCESS_TOKEN')
    })

    it('YouTube API key는 선택 사항이며 설정 시 빈 값을 거부한다', () => {
        expect(
            validateEnvironment(developmentEnvironment).YOUTUBE_API_KEY,
        ).toBeUndefined()
        expect(
            validateEnvironment({
                ...developmentEnvironment,
                YOUTUBE_API_KEY: 'youtube-api-key',
            }).YOUTUBE_API_KEY,
        ).toBe('youtube-api-key')
        expect(() =>
            validateEnvironment({
                ...developmentEnvironment,
                YOUTUBE_API_KEY: ' ',
            }),
        ).toThrow()
    })
    it.each([
        'http://example.com',
        'https://user:pass@example.com',
        'https://example.com?token=x',
        'https://example.com/#fragment',
    ])('이메일 에셋 URL의 잘못된 설정을 거부한다: %s', (value) => {
        expect(() =>
            validateEnvironment({
                ...developmentEnvironment,
                EMAIL_ASSET_BASE_URL: value,
            }),
        ).toThrow()
    })
    it('버전 경로가 포함된 HTTPS 에셋 URL을 허용한다', () => {
        const value = 'https://assets.example.com/email/reminder/v1'
        expect(
            validateEnvironment({
                ...developmentEnvironment,
                EMAIL_ASSET_BASE_URL: value,
            }).EMAIL_ASSET_BASE_URL,
        ).toBe(value)
    })

    it('SQS consumer를 기본으로 비활성화한다', () => {
        expect(
            validateEnvironment(developmentEnvironment).SQS_CONSUMER_ENABLED,
        ).toBe(false)
    })

    it('TinyFish API key를 선택적으로 검증한다', () => {
        expect(
            validateEnvironment({
                ...developmentEnvironment,
                TINY_FISH_API_KEY: 'tinyfish-api-key',
            }),
        ).toMatchObject({
            TINY_FISH_API_KEY: 'tinyfish-api-key',
        })
    })

    it('TinyFish 멀티 키 설정을 허용한다', () => {
        expect(
            validateEnvironment({
                ...developmentEnvironment,
                TINY_FISH_API_KEYS: 'key-a, key-b,key-a',
            }).TINY_FISH_API_KEYS,
        ).toBe('key-a, key-b,key-a')
        expect(
            validateEnvironment(developmentEnvironment).TINY_FISH_API_KEYS,
        ).toBeUndefined()
    })

    it.each(['', ' ', ',', 'key-a,', ',key-a', 'key-a,,key-b', 'key a,key-b'])(
        '잘못된 TinyFish 키 목록을 거부한다: %s',
        (keys) => {
            expect(() =>
                validateEnvironment({
                    ...developmentEnvironment,
                    TINY_FISH_API_KEYS: keys,
                }),
            ).toThrow()
        },
    )

    it('development에서 production 링크 분석 큐 consumer 활성화를 거부한다', () => {
        expect(() =>
            validateEnvironment({
                ...developmentEnvironment,
                SQS_LINK_ANALYSIS_QUEUE_URL:
                    'https://sqs.ap-northeast-2.amazonaws.com/123456789012/promise9-link-analysis',
                SQS_CONSUMER_ENABLED: 'true',
            }),
        ).toThrow(
            'development 환경에서 production 링크 분석 큐를 소비할 수 없습니다.',
        )
    })

    it('링크 분석과 일일 배치에 같은 큐를 지정하면 거부한다', () => {
        const queue = 'https://example.org/queue'
        expect(() =>
            validateEnvironment({
                ...productionEnvironment,
                SQS_LINK_ANALYSIS_QUEUE_URL: queue,
                SQS_DAILY_BATCH_QUEUE_URL: queue,
            }),
        ).toThrow('일일 배치 큐와 링크 분석 큐는 서로 달라야 합니다.')
    })

    it('development에서 SQS_ENDPOINT 없이 일일 배치 소비를 시작할 수 없다', () => {
        expect(() =>
            validateEnvironment({
                ...developmentEnvironment,
                SQS_DAILY_BATCH_QUEUE_URL: 'https://example.org/daily',
                SQS_CONSUMER_ENABLED: 'true',
            }),
        ).toThrow(
            '개발 환경의 일일 배치는 LocalStack(SQS_ENDPOINT)이 필요합니다.',
        )
    })

    it('development에서 LocalStack으로 두 큐를 소비할 수 있다', () => {
        expect(
            validateEnvironment({
                ...developmentEnvironment,
                SQS_LINK_ANALYSIS_QUEUE_URL:
                    'http://localhost:4566/000000000000/promise9-link-analysis',
                SQS_DAILY_BATCH_QUEUE_URL:
                    'http://localhost:4566/000000000000/promise9-daily-batch',
                SQS_ENDPOINT: 'http://localhost:4566',
                SQS_CONSUMER_ENABLED: 'true',
            }),
        ).toMatchObject({
            SQS_ENDPOINT: 'http://localhost:4566',
            SQS_CONSUMER_ENABLED: true,
        })
    })

    it('production에서 명시적으로 링크 분석 consumer를 활성화할 수 있다', () => {
        expect(
            validateEnvironment({
                ...productionEnvironment,
                SQS_LINK_ANALYSIS_QUEUE_URL:
                    'https://sqs.ap-northeast-2.amazonaws.com/123456789012/promise9-link-analysis',
                SQS_CONSUMER_ENABLED: 'true',
            }),
        ).toMatchObject({
            APP_ENV: 'production',
            SQS_CONSUMER_ENABLED: true,
        })
    })

    it('SES region 기본값을 적용한다', () => {
        const environment = validateEnvironment(developmentEnvironment)

        expect(environment.EMAIL_SES_REGION).toBe('ap-northeast-2')
    })

    it('AWS access key와 secret key 중 하나만 설정하면 실패한다', () => {
        expect(() =>
            validateEnvironment({
                ...developmentEnvironment,
                AWS_ACCESS_KEY_ID: 'access-key-id',
            }),
        ).toThrow(
            'AWS_ACCESS_KEY_ID와 AWS_SECRET_ACCESS_KEY는 함께 설정해야 합니다.',
        )
    })

    it('AWS 임시 자격 증명 세트를 허용한다', () => {
        const environment = validateEnvironment({
            ...developmentEnvironment,
            AWS_ACCESS_KEY_ID: 'access-key-id',
            AWS_SECRET_ACCESS_KEY: 'secret-access-key',
            AWS_SESSION_TOKEN: 'session-token',
        })

        expect(environment).toMatchObject({
            AWS_ACCESS_KEY_ID: 'access-key-id',
            AWS_SECRET_ACCESS_KEY: 'secret-access-key',
            AWS_SESSION_TOKEN: 'session-token',
        })
    })

    it('production 환경에서 OPENAI_API_KEY를 필수로 검증한다', () => {
        const { OPENAI_API_KEY: _, ...withoutOpenAiApiKey } =
            productionEnvironment

        expect(() => validateEnvironment(withoutOpenAiApiKey)).toThrow(
            'production 환경에서는 OPENAI_API_KEY가 필요합니다.',
        )
    })

    it('production 환경에서 푸시 발송을 인증할 EXPO_ACCESS_TOKEN을 필수로 검증한다', () => {
        const { EXPO_ACCESS_TOKEN: _, ...withoutExpoAccessToken } =
            productionEnvironment

        expect(() => validateEnvironment(withoutExpoAccessToken)).toThrow(
            'production 환경에서는 EXPO_ACCESS_TOKEN이 필요합니다.',
        )
    })

    it('production 필수 환경변수가 모두 있으면 기본값을 적용한다', () => {
        expect(validateEnvironment(productionEnvironment)).toMatchObject({
            APP_ENV: 'production',
            DATABASE_URL: productionEnvironment.DATABASE_URL_PRODUCTION,
            OPENAI_API_KEY: productionEnvironment.OPENAI_API_KEY,
            DB_POOL_SIZE: 5,
            JWT_ACCESS_EXPIRES_IN: '15m',
            JWT_REFRESH_EXPIRES_IN: '30d',
            LLM_REQUEST_TIMEOUT_MS: 30_000,
        })
    })

    it('DB 전용 production 검증은 OPENAI_API_KEY를 요구하지 않는다', () => {
        expect(
            validateDbEnvironment({
                APP_ENV: 'production',
                DATABASE_URL_PRODUCTION:
                    productionEnvironment.DATABASE_URL_PRODUCTION,
            }),
        ).toMatchObject({
            APP_ENV: 'production',
            DATABASE_URL: productionEnvironment.DATABASE_URL_PRODUCTION,
        })
    })
})
