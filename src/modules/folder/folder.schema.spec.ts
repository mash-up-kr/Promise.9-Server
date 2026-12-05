import { getTableColumns } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'

import { folders } from './folder.schema'

describe('folders 스키마', () => {
    it('공유 토큰과 공유 시작 시각 열은 비어 있을 수 있다', () => {
        const columns = getTableColumns(folders)

        expect(columns.shareToken.notNull).toBe(false)
        expect(columns.sharedAt.notNull).toBe(false)
    })

    it('같은 이름의 폴더를 허용하도록 이름 유일 인덱스를 두지 않는다', () => {
        const { indexes } = getTableConfig(folders)
        const unique = indexes.filter((index) => index.config.unique)

        expect(unique.map((index) => index.config.name)).toEqual([
            'folders_share_token_idx',
            'folders_user_id_source_folder_id_idx',
        ])
    })
})
