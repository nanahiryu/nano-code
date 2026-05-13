import type {
    GenerateParams,
    GenerateTextResult,
    LanguageModel,
    Provider,
    ToolCall,
} from '../types';
import { LLMApiError } from '../types';
import {
    Ollama,
    type Message as OllamaMessage,
    type Tool as OllamaTool,
} from 'ollama';

export type ProviderConfig = {
    apiKey?: string;
    host?: string;
};

function mapOllamaFinishReason(
    doneReason: string | null | undefined,
    hasToolCalls: boolean
): GenerateTextResult['finishReason'] {
    if (hasToolCalls) return 'tool_calls';
    switch (doneReason) {
        case 'stop':
            return 'stop';
        case 'length':
            return 'length';
        default:
            return 'stop';
    }
}

function mapMessages(messages: GenerateParams['messages']): OllamaMessage[] {
    return messages.map((message): OllamaMessage => {
        switch (message.role) {
            case 'assistant': {
                const tool_calls = message.toolCalls?.map((tc) => ({
                    function: {
                        name: tc.name,
                        arguments: tc.args,
                    },
                }));
                return {
                    role: 'assistant',
                    content: message.content,
                    ...(tool_calls && tool_calls.length > 0
                        ? { tool_calls }
                        : {}),
                };
            }
            case 'tool':
                return {
                    role: 'tool',
                    content: message.content,
                    tool_name: message.name,
                };
            case 'user':
                return { role: 'user', content: message.content };
            case 'system':
                return { role: 'system', content: message.content };
        }
    });
}

export function createOllama(config: ProviderConfig = {}): Provider {
    const host = config.host ?? process.env.OLLAMA_BASE_URL;

    if (!host) {
        throw new Error('OLLAMA_BASE_URL 環境変数が設定されていません');
    }

    const client = new Ollama({ host });

    return (modelId: string): LanguageModel => ({
        async doGenerate(params: GenerateParams): Promise<GenerateTextResult> {
            const tools: OllamaTool[] | undefined =
                params.tools && params.tools.length > 0
                    ? params.tools.map((tool) => ({
                          type: 'function',
                          function: {
                              name: tool.name,
                              description: tool.description,
                              parameters:
                                  tool.parameters as OllamaTool['function']['parameters'],
                          },
                      }))
                    : undefined;

            // Ollama SDK は request 単位の signal を受けないので、
            // abort されたらクライアント全体を中断する。
            const onAbort = () => client.abort();
            params.signal?.addEventListener('abort', onAbort);

            try {
                const response = await client.chat({
                    model: modelId,
                    messages: mapMessages(params.messages),
                    stream: false,
                    options: {
                        ...(params.temperature !== undefined && {
                            temperature: params.temperature,
                        }),
                        ...(params.maxTokens !== undefined && {
                            num_predict: params.maxTokens,
                        }),
                    },
                    ...(tools && { tools }),
                });

                const message = response.message;
                const rawToolCalls = message.tool_calls ?? [];

                const toolCalls: ToolCall[] | undefined =
                    rawToolCalls.length > 0
                        ? rawToolCalls.map((tc, index) => ({
                              toolCallId: `call_${index}`,
                              name: tc.function.name,
                              args: tc.function.arguments ?? {},
                          }))
                        : undefined;

                const promptTokens = response.prompt_eval_count;
                const completionTokens = response.eval_count;

                return {
                    text: message.content ?? '',
                    finishReason: mapOllamaFinishReason(
                        response.done_reason,
                        !!toolCalls?.length
                    ),
                    usage: {
                        promptTokens,
                        completionTokens,
                        totalTokens:
                            (promptTokens ?? 0) + (completionTokens ?? 0),
                    },
                    toolCalls,
                };
            } catch (error) {
                throw new LLMApiError(
                    500,
                    'ollama',
                    undefined,
                    error instanceof Error ? error.message : String(error),
                    error
                );
            } finally {
                params.signal?.removeEventListener('abort', onAbort);
            }
        },
    });
}
