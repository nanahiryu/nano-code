import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as fs from 'fs/promises';
import * as path from 'path';
import { execCommand } from './execCommand';

const WORKSPACE_ROOT = path.resolve(process.cwd(), './workspace');
const LARGE_FILE = path.join(WORKSPACE_ROOT, 'very-large.txt');

describe('execCommand', () => {
    beforeAll(async () => {
        // 約 50,000 文字（MAX_OUTPUT_LENGTH=2000 を確実に超える）かつ
        // readFile の上限 100KB は超えないファイルを用意する
        const line =
            'これは長いファイルのコンテキスト溢れを検証するためのダミー行です。lorem ipsum dolor sit amet.\n';
        const content = line.repeat(500);
        await fs.writeFile(LARGE_FILE, content, 'utf-8');
    });

    afterAll(async () => {
        await fs.rm(LARGE_FILE, { force: true });
    });


    it('正常系: cat で workspace 内のファイルを読める', async () => {
        const result = await execCommand.execute({ command: 'cat hello.txt' });
        expect(result.length).toBeGreaterThan(0);
    });

    it('異常系: 禁止コマンドはエラーになる', async () => {
        await expect(execCommand.execute({ command: 'rm hello.txt' })).rejects.toThrow(
            'コマンド rm は許可されていません'
        );
    });

    it('異常系: シェルメタ文字を使ったコマンドインジェクションは弾かれる', async () => {
        await expect(
            execCommand.execute({ command: 'cat hello.txt; rm hello.txt' })
        ).rejects.toThrow('シェルメタ文字');
    });

    it('異常系: パイプは弾かれずに spawn に到達し、ファイル名として解釈されて失敗する', async () => {
        // shell: false なので "|" はパイプではなく単なる引数。
        // cat は "|" という名前のファイルを探そうとして見つからず、異常終了する。
        await expect(
            execCommand.execute({ command: 'cat hello.txt | grep foo' })
        ).rejects.toThrow('コマンドが異常終了しました');
    });

    it('異常系: パストラバーサルでワークスペース外を参照しようとすると弾かれる', async () => {
        await expect(
            execCommand.execute({ command: 'cat ../../../etc/passwd' })
        ).rejects.toThrow('ワークスペース外');
    });

    it('巨大な出力は MAX_OUTPUT_LENGTH で切り詰められる', async () => {
        // very-large.txt は約 50,000 文字あるが、stdout は 2000 文字で打ち切られる
        const result = await execCommand.execute({ command: 'cat very-large.txt' });
        expect(result).toContain('出力が長いため省略されました');
        expect(result.length).toBeLessThan(2200);
    });
});
