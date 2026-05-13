import { createOpenAI } from './openai';
import { createOpenAIResponses } from './openai-responses';
import { createAnthropic } from './anthropic';
import { createGoogle } from './google';
import { createOllama } from './ollama';
import { createAIYatteiki4 } from './ai-yatteiki4';
import type { LanguageModel } from '../types';

export type ProviderEnv = {
    providerName: string;
    modelName?: string;
    apiKey?: string;
    baseURL?: string;
    useResponses?: boolean;
};

const SUPPORTED_PROVIDERS = [
    'openai',
    'anthropic',
    'google',
    'ollama',
    'ai-yatteiki4',
] as const;

function requireEnv(value: string | undefined, name: string): string {
    if (!value) {
        throw new Error(`${name} 環境変数が設定されていません`);
    }
    return value;
}

export function getProviderEnv(): ProviderEnv {
    const provider = process.env.LLM_PROVIDER;
    if (!provider) {
        throw new Error('LLM_PROVIDER 環境変数が設定されていません');
    }
    const providerName = provider.toLowerCase();

    switch (providerName) {
        case 'openai':
            return {
                providerName,
                modelName: process.env.OPENAI_MODEL_ID,
                apiKey: process.env.OPENAI_API_KEY,
                baseURL: process.env.OPENAI_BASE_URL,
                useResponses: process.env.OPENAI_USE_RESPONSES_API === 'true',
            };
        case 'anthropic':
            return {
                providerName,
                modelName: process.env.ANTHROPIC_MODEL_ID,
                apiKey: process.env.ANTHROPIC_API_KEY,
                baseURL: process.env.ANTHROPIC_BASE_URL,
            };
        case 'google':
            return {
                providerName,
                modelName: process.env.GEMINI_MODEL_ID,
                apiKey: process.env.GEMINI_API_KEY,
            };
        case 'ollama':
            return {
                providerName,
                modelName: process.env.OLLAMA_MODEL_ID,
                baseURL: process.env.OLLAMA_BASE_URL,
            };
        case 'ai-yatteiki4':
            return {
                providerName,
                modelName: process.env.AI_YATTEIKI_4_MODEL_ID,
                baseURL: process.env.AI_YATTEIKI_4_BASE_URL,
            };
        default:
            throw new Error(
                `未対応のプロバイダ: ${provider}. 対応プロバイダ: ${SUPPORTED_PROVIDERS.join(', ')}`
            );
    }
}

export function createModelFromEnv(options?: {
    useResponses?: boolean;
}): LanguageModel {
    const env = getProviderEnv();

    switch (env.providerName) {
        case 'openai': {
            const apiKey = requireEnv(env.apiKey, 'OPENAI_API_KEY');
            const modelName = requireEnv(env.modelName, 'OPENAI_MODEL_ID');
            const useResponses = options?.useResponses ?? env.useResponses ?? false;
            if (useResponses) {
                return createOpenAIResponses({ apiKey, baseURL: env.baseURL })(modelName);
            }
            return createOpenAI({ apiKey, baseURL: env.baseURL })(modelName);
        }
        case 'anthropic': {
            const apiKey = requireEnv(env.apiKey, 'ANTHROPIC_API_KEY');
            const modelName = requireEnv(env.modelName, 'ANTHROPIC_MODEL_ID');
            return createAnthropic({ apiKey, baseURL: env.baseURL })(modelName);
        }
        case 'google': {
            const apiKey = requireEnv(env.apiKey, 'GEMINI_API_KEY');
            const modelName = requireEnv(env.modelName, 'GEMINI_MODEL_ID');
            return createGoogle({ apiKey })(modelName);
        }
        case 'ollama': {
            const host = requireEnv(env.baseURL, 'OLLAMA_BASE_URL');
            const modelName = requireEnv(env.modelName, 'OLLAMA_MODEL_ID');
            return createOllama({ host })(modelName);
        }
        case 'ai-yatteiki4': {
            const baseURL = requireEnv(env.baseURL, 'AI_YATTEIKI_4_BASE_URL');
            const modelName = requireEnv(env.modelName, 'AI_YATTEIKI_4_MODEL_ID');
            return createAIYatteiki4({ baseURL })(modelName);
        }
        default:
            throw new Error(`未対応のプロバイダ: ${env.providerName}`);
    }
}
