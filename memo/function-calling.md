# function-calling の実装の仕組み

このリポジトリの function-calling は、`Agent.generate()` が **LLM への問い合わせ → tool_calls の受け取り → ローカルでツール実行 → 結果を会話履歴に追加 → 再び LLM へ** というループを回すことで実現している。

## シーケンス図

```mermaid
sequenceDiagram
    participant U as User
    participant A as Agent
    participant LLM as LLM
    participant T as Tool

    U->>A: generate(userPrompt)

    loop tool_calls が無くなるまで
        A->>LLM: messages + tools 定義
        LLM-->>A: text / tool_calls

        alt tool_calls あり
            loop 各 toolCall
                opt needsApproval
                    A->>U: 実行確認
                    U-->>A: 承認 / 却下
                end
                A->>T: execute(args)
                T-->>A: result
                A->>A: messages に tool 結果を追加
            end
        else tool_calls なし
            A-->>U: 最終応答
        end
    end
```

## ポイント解説

### 1. ツール定義の構造 (`src/types.ts:2`)

`Tool` は `{ name, description, parameters(JSONスキーマ), execute, needsApproval }` の 5 要素。LLM には `name / description / parameters` だけを渡す。

### 2. LLM からのツール呼び出し (`core/agent.ts:148`)

LLM が `tool_calls` を返したら、

1. `assistant` メッセージとして tool_calls を会話履歴に積む
2. ツール名で `this.tools` から該当ツールを検索
3. `tool.execute(args)` を呼ぶ
4. 結果を `role:'tool'` メッセージとして履歴に積む

### 3. 承認フロー (`core/agent.ts:160`)

`needsApproval:true` のツール（例: `execCommand`）は実行前にユーザー確認する。却下されると「キャンセルされました」を `role:'tool'` で返し、LLM に再考を促す。

### 4. エラーハンドリング (`core/agent.ts:182-194`)

ツール実行が throw した場合は `エラー: ...` 文字列を `role:'tool'` で返す。LLM はエラーを見て次の手を考えられる。

### 5. ループの停止条件 (`core/agent.ts:213-226`)

| 条件 | 挙動 |
| --- | --- |
| `tool_calls` あり | ループ継続 |
| `finishReason === 'stop'` | 正常終了 |
| `maxSteps` 到達 | 強制終了 |
