import { HttpStatus } from '@nestjs/common'

export const FOLDER_ERROR = {
    NOT_FOUND: {
        code: HttpStatus.NOT_FOUND,
        errorCode: 920001,
        message: '폴더를 찾을 수 없습니다.',
    },
    REORDER_MISMATCH: {
        code: HttpStatus.BAD_REQUEST,
        errorCode: 920003,
        message: '폴더 순서 목록이 현재 폴더 전체와 일치하지 않습니다.',
    },
    SHARE_NOT_FOUND: {
        code: HttpStatus.NOT_FOUND,
        errorCode: 920004,
        message: '공유되지 않았거나 공유가 끝난 폴더입니다.',
    },
    LIMIT_EXCEEDED: {
        code: HttpStatus.CONFLICT,
        errorCode: 920005,
        message: '폴더는 최대 30개까지 만들 수 있습니다.',
    },
} as const
