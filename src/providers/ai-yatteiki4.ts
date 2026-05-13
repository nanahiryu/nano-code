import type {
    GenerateParams,
    GenerateTextResult,
    LanguageModel,
    Provider,
    ToolCall,
    StreamChunk,
} from '../types';
import { LLMApiError } from '../types';
import OpenAI from 'openai';

export type ProviderConfig = {
    baseURL?: string;
    maxRetries?: number;
};

function mapAIYatteiki4FinishReason(
    finishReason: string | null | undefined
): GenerateTextResult['finishReason'] {
    switch (finishReason) {
        case 'stop':
            return 'stop';
        case 'length':
            return 'length';
        case 'content_filter':
            return 'content_filter';
        case 'tool_calls':
            return 'tool_calls';
        default:
            return 'stop';
    }
}

function parseToolCallArgs(raw: string): Record<string, unknown> {
    try {
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function mapMessages(messages: GenerateParams['messages']) {
    return messages.map((message): OpenAI.ChatCompletionMessageParam => {
        switch (message.role) {
            case 'assistant': {
                const tool_calls = message.toolCalls?.map(
                    (tc): OpenAI.ChatCompletionMessageFunctionToolCall => ({
                        id: tc.toolCallId,
                        type: 'function',
                        function: {
                            name: tc.name,
                            arguments: JSON.stringify(tc.args),
                        },
                    })
                );
                return {
                    role: 'assistant',
                    content: message.content,
                    ...(tool_calls && tool_calls.length > 0 ? { tool_calls } : {}),
                };
            }
            case 'tool':
                return {
                    role: 'tool',
                    content: message.content,
                    tool_call_id: message.toolCallId,
                };
            case 'user':
                return { role: 'user', content: message.content };
            case 'system':
                return { role: 'system', content: message.content };
        }
    });
}

export function createAIYatteiki4(config: ProviderConfig = {}): Provider {
    const baseURL = config.baseURL;

    if (!baseURL) {
        throw new Error('AI_YATTEIKI_4_BASE_URL 環境変数が設定されていません');
    }

    const client = new OpenAI({
        // 社内エンドポイントは認証不要だが、OpenAI SDK は apiKey 未指定時に
        // OPENAI_API_KEY env を勝手にフォールバックするためダミーを明示的に渡す
        apiKey: 'dummy',
        baseURL,
        maxRetries: config.maxRetries ?? 0,
    });

    const provider = (modelId: string): LanguageModel => ({
        async doGenerate(params: GenerateParams): Promise<GenerateTextResult> {
            const tools =
                params.tools && params.tools.length > 0
                    ? params.tools.map((tool) => ({
                          type: 'function' as const,
                          function: {
                              name: tool.name,
                              description: tool.description,
                              parameters: tool.parameters,
                          },
                      }))
                    : undefined;

            try {
                const completion = await client.chat.completions.create(
                    {
                        model: modelId,
                        messages: mapMessages(params.messages),
                        temperature: params.temperature,
                        ...(params.maxTokens !== undefined && {
                            max_completion_tokens: params.maxTokens,
                        }),
                        ...(tools && { tools }),
                    },
                    { signal: params.signal }
                );

                const choice = completion.choices[0];
                if (!choice) {
                    throw new LLMApiError(500, 'ai-yatteiki-4', undefined, 'APIからの応答がありません');
                }
                const message = choice.message;

                const functionToolCalls =
                    message.tool_calls?.filter(
                        (
                            tc
                        ): tc is OpenAI.ChatCompletionMessageFunctionToolCall =>
                            tc.type === 'function'
                    ) ?? [];

                const toolCalls: ToolCall[] | undefined =
                    functionToolCalls.length > 0
                        ? functionToolCalls.map((tc) => ({
                              toolCallId: tc.id,
                              name: tc.function.name,
                              args: parseToolCallArgs(tc.function.arguments),
                          }))
                        : undefined;

                return {
                    text: message.content ?? '',
                    finishReason: mapAIYatteiki4FinishReason(choice.finish_reason),
                    usage: completion.usage
                        ? {
                              promptTokens: completion.usage.prompt_tokens,
                              completionTokens: completion.usage.completion_tokens,
                              totalTokens: completion.usage.total_tokens,
                          }
                        : undefined,
                    toolCalls,
                };
            } catch (error) {
                if (error instanceof OpenAI.APIError) {
                    const headers = error.headers
                        ? Object.fromEntries(error.headers.entries())
                        : undefined;
                    throw new LLMApiError(
                        error.status ?? 500,
                        'ai-yatteiki-4',
                        error.code ?? undefined,
                        error.message,
                        error.error,
                        headers
                    );
                }
                throw error;
            }
        },
        async *doStream(params: GenerateParams): AsyncIterable<StreamChunk> {
            const tools =
                params.tools && params.tools.length > 0
                    ? params.tools.map((tool) => ({
                          type: 'function' as const,
                          function: {
                              name: tool.name,
                              description: tool.description,
                              parameters: tool.parameters,
                          },
                      }))
                    : undefined;

            try {
                const stream = await client.chat.completions.create(
                    {
                        model: modelId,
                        messages: mapMessages(params.messages),
                        temperature: params.temperature,
                        ...(params.maxTokens !== undefined && {
                            max_completion_tokens: params.maxTokens,
                        }),
                        stream: true,
                        stream_options: { include_usage: true },
                        ...(tools && { tools }),
                    },
                    { signal: params.signal }
                );

                const toolCallBuffer: Record<
                    string,
                    { id: string; name: string; argsText: string }
                > = {};
                let toolCallIndex = 0;
                let finishReason: StreamChunk['finishReason'];
                let usage: StreamChunk['usage'];

                for await (const chunk of stream) {
                    const choice = chunk.choices?.[0];

                    if (choice?.delta?.content) {
                        yield { kind: 'delta', text: choice.delta.content };
                    }

                    if (choice?.delta?.tool_calls) {
                        for (const tc of choice.delta.tool_calls) {
                            const key = tc.id || String(tc.index ?? toolCallIndex++);
                            const existing = toolCallBuffer[key] || {
                                id: tc.id || key,
                                name: '',
                                argsText: '',
                            };

                            if (tc.function?.name) existing.name = tc.function.name;
                            if (tc.function?.arguments) {
                                existing.argsText += tc.function.arguments;
                            }

                            toolCallBuffer[key] = existing;
                        }
                    }

                    if (choice?.finish_reason) {
                        finishReason = mapAIYatteiki4FinishReason(choice.finish_reason);
                    }

                    if (chunk.usage) {
                        usage = {
                            promptTokens: chunk.usage.prompt_tokens,
                            completionTokens: chunk.usage.completion_tokens,
                            totalTokens: chunk.usage.total_tokens,
                        };
                    }
                }

                const toolCalls = Object.values(toolCallBuffer).map((tc) => ({
                    toolCallId: tc.id,
                    name: tc.name,
                    args: parseToolCallArgs(tc.argsText),
                }));

                yield {
                    kind: 'done',
                    finishReason,
                    usage,
                    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
                };
            } catch (error) {
                if (error instanceof OpenAI.APIError) {
                    const headers = error.headers
                        ? Object.fromEntries(error.headers.entries())
                        : undefined;
                    throw new LLMApiError(
                        error.status ?? 500,
                        'ai-yatteiki-4',
                        error.code ?? undefined,
                        error.message,
                        error.error,
                        headers
                    );
                }
                throw error;
            }
        },
    });
    return provider;
}
